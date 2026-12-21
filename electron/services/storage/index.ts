import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import type {
  ActionResult,
  StorageApprovedRoot,
  StorageApprovedRootId,
  StorageConsumerItem,
  StorageConsumerScanRequest,
  StorageConsumerScanResult,
  StorageCustomRootResult,
  StorageDeviceProfile,
  StorageOperationCode,
  StorageReviewStatus,
  StorageScanKind,
  StorageTempCandidate,
  StorageTempClassification,
  StorageTempQueueState,
  StorageTempQueueUpdateRequest,
  StorageTempScanResult,
  StorageVolumeDriveType,
  StorageVolumeInfo,
  StorageVolumesSnapshot,
  StorageVolumeStatus,
} from '../../../src/types/oracle';
import type { OracleLogger } from '../../main/logger';
import {
  assertStoragePathString,
  assertStorageScanKind,
  assertStorageScanRequest,
  assertStorageTempQueueUpdate,
  isProtectedSystemPath,
  normalizePathForComparison,
  STORAGE_SCAN_DEFAULT_LIMITS,
  STORAGE_SCAN_HARD_LIMITS,
} from '../../security/validators.js';
import { runAllowlistedPowerShellQuery, type PowerShellQueryResult } from '../system/powershell.js';
import {
  inspectEntrySafety,
  isApprovedRootPath,
  resolveCanonicalStoragePath,
  StoragePathSafetyError,
  validateCustomRootDirectory,
} from './pathSafety.js';

export const MAX_TEMP_QUEUE_SIZE = 250;
export const MAX_CUSTOM_ROOTS = 10;

interface RawStorageVolumesPayload {
  devices?: Array<{
    name?: unknown;
    model?: unknown;
    interfaceType?: unknown;
    mediaType?: unknown;
    sizeBytes?: unknown;
  }> | null;
  volumes?: Array<{
    mount?: unknown;
    label?: unknown;
    fileSystem?: unknown;
    driveType?: unknown;
    totalBytes?: unknown;
    freeBytes?: unknown;
  }> | null;
  warnings?: unknown[];
}

export interface StorageStatFsResult {
  bsize: number;
  blocks: number;
  bavail: number;
  bfree: number;
}

export interface StorageAuditEntry {
  action: 'custom-root-added' | 'custom-root-removed' | 'consumer-scan' | 'temp-scan' | 'temp-queue-update';
  detail: string;
}

export interface StorageMonitorServiceOptions {
  logger?: OracleLogger;
  platform?: NodeJS.Platform;
  getWarningThreshold?: () => number;
  getApprovedDirectories?: () => Array<{
    id: StorageApprovedRootId;
    label: string;
    path: string;
    kind: 'user-directory' | 'temporary';
  }>;
  pickDirectory?: () => Promise<string | null>;
  queryVolumes?: () => Promise<PowerShellQueryResult<RawStorageVolumesPayload>>;
  statfsFn?: (targetPath: string) => Promise<StorageStatFsResult>;
  nowMs?: () => number;
  nowMonotonicMs?: () => number;
  auditLog?: (entry: StorageAuditEntry) => void;
}

interface ActiveScanHandle {
  scanId: string;
  controller: AbortController;
  kind: StorageScanKind;
  rootPath: string | null;
}

interface FolderAccum {
  name: string;
  relativePath: string;
  fullPath: string;
  sizeBytes: number;
  itemCount: number;
  modifiedAt: string | null;
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function cleanPositiveInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return Math.round(value);
}

function cleanNonNegativeInt(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

function clampThreshold(raw: number): number {
  if (!Number.isFinite(raw)) return 90;
  return Math.max(50, Math.min(98, Math.round(raw)));
}

export function computeCriticalStorageThreshold(warningThreshold: number): number {
  const safe = clampThreshold(warningThreshold);
  return Math.max(97, Math.min(99, safe + 5));
}

export function classifyVolumeStatus(
  usagePercent: number | null,
  warningThreshold: number
): StorageVolumeStatus {
  if (usagePercent === null || !Number.isFinite(usagePercent)) {
    return 'unavailable';
  }
  const safeWarn = clampThreshold(warningThreshold);
  const critical = computeCriticalStorageThreshold(safeWarn);
  if (usagePercent >= critical) return 'critical';
  if (usagePercent >= safeWarn) return 'warning';
  return 'ok';
}

function computeUsagePercent(usedBytes: number | null, totalBytes: number | null): number | null {
  if (
    usedBytes === null ||
    totalBytes === null ||
    !Number.isFinite(usedBytes) ||
    !Number.isFinite(totalBytes) ||
    totalBytes <= 0
  ) {
    return null;
  }
  const pct = (Math.max(0, usedBytes) / totalBytes) * 100;
  return Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
}

function makeTempCandidateId(fullPath: string, platform: NodeJS.Platform): string {
  const norm = normalizePathForComparison(fullPath, platform);
  const digest = crypto.createHash('sha256').update(norm).digest('hex').slice(0, 16);
  return `tmp_${digest}`;
}

/**
 * Checks whether a directory at the depth boundary actually has at least one child entry
 * without reading the entire directory contents, avoiding false-positive depth truncation
 * reports on empty leaf directories.
 */
async function probeDirectoryHasChildren(
  dirPath: string
): Promise<'non-empty' | 'empty' | 'inaccessible'> {
  let dir: Awaited<ReturnType<typeof fs.opendir>> | null = null;
  try {
    dir = await fs.opendir(dirPath);
    const first = await dir.read();
    return first !== null ? 'non-empty' : 'empty';
  } catch {
    return 'inaccessible';
  } finally {
    if (dir) {
      try {
        await dir.close();
      } catch {
        // Ignore close error on read-only probe handle
      }
    }
  }
}

function classifyTempCandidate(
  name: string,
  relativePath: string,
  sizeBytes: number,
  ageDays: number | null,
  platform: NodeJS.Platform
): { classification: StorageTempClassification; reason: string } | null {
  if (sizeBytes <= 0) return null;
  const lowerName = name.toLowerCase();
  const ext = (platform === 'win32' ? path.win32.extname(lowerName) : path.posix.extname(lowerName)).toLowerCase();
  const lowerRel = relativePath.toLowerCase();
  const age = ageDays ?? 0;

  if (
    (ext === '.dmp' || ext === '.mdmp' || ext === '.hdmp') &&
    (sizeBytes >= 64 * 1024 || age >= 1)
  ) {
    return {
      classification: 'crash-dump',
      reason: `Crash dump file (${ext}) older than ${Math.floor(age)}d or >= 64 KB`,
    };
  }

  if (
    (ext === '.msi' || ext === '.msix' || ext === '.exe' || ext === '.cab' || ext === '.zip') &&
    age >= 14 &&
    sizeBytes >= 1024 * 1024
  ) {
    return {
      classification: 'old-installer',
      reason: `Installer/archive package (${ext}) in temp folder, untouched for ${Math.floor(age)} days`,
    };
  }

  if (
    (ext === '.tmp' || ext === '.temp' || ext === '.bak' || ext === '.old' || ext === '.part' || ext === '.crdownload') &&
    age >= 7
  ) {
    return {
      classification: 'stale-temp-file',
      reason: `Temporary file (${ext}) untouched for ${Math.floor(age)} days`,
    };
  }

  if (
    (ext === '.log' || ext === '.etl' || ext === '.trace') &&
    age >= 14 &&
    sizeBytes >= 256 * 1024
  ) {
    return {
      classification: 'log-artifact',
      reason: `Diagnostic log (${ext}) older than 14 days (${Math.floor(age)} days)`,
    };
  }

  const inCacheDir = /(^|[\\/])(cache|caches|thumbnails)([\\/]|$)/.test(lowerRel);
  if ((inCacheDir || ext === '.cache') && age >= 14 && sizeBytes >= 256 * 1024) {
    return {
      classification: 'cache-artifact',
      reason: `Cache artifact untouched for ${Math.floor(age)} days`,
    };
  }

  if (sizeBytes >= 50 * 1024 * 1024 && age >= 7) {
    return {
      classification: 'large-temp-file',
      reason: `Large file (>= 50 MB) inside temporary directory, untouched for ${Math.floor(age)} days`,
    };
  }

  return null;
}

/**
 * Main-process read-only Storage analysis service (Phase 2, Module 3).
 *
 * Security guarantees:
 * - Never deletes, moves, or modifies any file on disk.
 * - Fixed and removable local drives only (network/UNC drives excluded).
 * - Strict canonical path containment rejecting symlinks, NTFS junctions, and reparse points.
 * - Demand-driven, strictly bounded, cancellable scans wired into ShutdownCoordinator.
 */
export class StorageMonitorService {
  private readonly logger?: OracleLogger;
  private readonly platform: NodeJS.Platform;
  private readonly getWarningThreshold: () => number;
  private readonly getApprovedDirectories: () => Array<{
    id: StorageApprovedRootId;
    label: string;
    path: string;
    kind: 'user-directory' | 'temporary';
  }>;
  private readonly pickDirectory?: () => Promise<string | null>;
  private readonly queryVolumes: () => Promise<PowerShellQueryResult<RawStorageVolumesPayload>>;
  private readonly statfsFn: (targetPath: string) => Promise<StorageStatFsResult>;
  private readonly nowMs: () => number;
  private readonly nowMonotonicMs: () => number;
  private readonly auditLog?: (entry: StorageAuditEntry) => void;

  // Intentionally session-scoped in-memory state (read-only analysis; no automatic file deletion).
  private readonly customRoots = new Map<string, StorageApprovedRoot>();
  private readonly activeScans = new Map<string, ActiveScanHandle>();
  private readonly activeScanKinds = new Set<StorageScanKind>();
  private readonly inFlightOperations = new Set<Promise<void>>();
  private tempQueue: StorageTempCandidate[] = [];
  private tempQueueUpdatedAt: string | null = null;
  private tempQueueClearGeneration = 0;
  private customRootPickInFlight = false;
  private shuttingDown = false;
  private scanCounter = 0;

  constructor(options?: StorageMonitorServiceOptions) {
    this.logger = options?.logger;
    this.platform = options?.platform ?? process.platform;
    this.getWarningThreshold = options?.getWarningThreshold ?? (() => 90);
    this.getApprovedDirectories =
      options?.getApprovedDirectories ??
      (() => [
        {
          id: 'temp',
          label: 'Temporary directory',
          path: os.tmpdir(),
          kind: 'temporary',
        },
      ]);
    this.pickDirectory = options?.pickDirectory;
    this.queryVolumes =
      options?.queryVolumes ??
      (() => runAllowlistedPowerShellQuery<RawStorageVolumesPayload>('storage-volumes'));
    this.statfsFn = options?.statfsFn ?? ((targetPath) => fs.statfs(targetPath));
    this.nowMs = options?.nowMs ?? (() => Date.now());
    this.nowMonotonicMs = options?.nowMonotonicMs ?? (() => performance.now());
    this.auditLog = options?.auditLog;
  }

  private nextScanId(prefix: string): string {
    this.scanCounter += 1;
    return `${prefix}_${this.nowMs()}_${this.scanCounter}`;
  }

  private trackInFlight<T>(promise: Promise<T>): Promise<T> {
    const settled = promise.then(
      () => undefined,
      () => undefined
    );
    this.inFlightOperations.add(settled);
    void settled.finally(() => {
      this.inFlightOperations.delete(settled);
    });
    return promise;
  }

  private getPrimaryMount(): string {
    const root = path.parse(os.homedir()).root;
    if (this.platform === 'win32') {
      const m = /^[a-zA-Z]:/.exec(root);
      return m ? `${m[0].toUpperCase()}:` : root;
    }
    return root || '/';
  }

  beginShutdown(): void {
    this.shuttingDown = true;
    for (const handle of this.activeScans.values()) {
      handle.controller.abort();
    }
  }

  async drainPendingOperations(): Promise<void> {
    while (this.inFlightOperations.size > 0) {
      await Promise.allSettled(Array.from(this.inFlightOperations));
    }
  }

  async cancelScan(scanId?: string): Promise<ActionResult> {
    if (scanId) {
      const handle = this.activeScans.get(scanId);
      if (!handle) {
        return { ok: false, code: 'SCAN_NOT_FOUND', message: 'Scan is no longer running.' };
      }
      handle.controller.abort();
      return { ok: true, code: 'CANCELLED', message: 'Cancellation requested for active scan.' };
    }

    if (this.activeScans.size === 0) {
      return { ok: false, code: 'SCAN_NOT_FOUND', message: 'No active storage scan to cancel.' };
    }
    for (const handle of this.activeScans.values()) {
      handle.controller.abort();
    }
    return { ok: true, code: 'CANCELLED', message: 'Cancellation requested for active storage scans.' };
  }

  async cancelScanByKind(rawKind: StorageScanKind): Promise<ActionResult> {
    const kind = assertStorageScanKind(rawKind);
    let aborted = 0;
    for (const handle of this.activeScans.values()) {
      if (handle.kind === kind) {
        handle.controller.abort();
        aborted += 1;
      }
    }
    if (aborted === 0) {
      return {
        ok: false,
        code: 'SCAN_NOT_FOUND',
        message:
          kind === 'consumers'
            ? 'No active top-consumer scan to cancel.'
            : 'No active temporary-file scan to cancel.',
      };
    }
    return {
      ok: true,
      code: 'CANCELLED',
      message:
        kind === 'consumers'
          ? 'Cancellation requested for top-consumer scan.'
          : 'Cancellation requested for temporary-file scan.',
    };
  }

  // -------------------------------------------------------------------------
  // Stage 1: Multi-volume capacity discovery (fixed + removable local drives)
  // -------------------------------------------------------------------------
  async getVolumesSnapshot(): Promise<StorageVolumesSnapshot> {
    const warningThreshold = clampThreshold(this.getWarningThreshold());
    const criticalThreshold = computeCriticalStorageThreshold(warningThreshold);
    const primaryMount = this.getPrimaryMount();
    const collectedAt = new Date(this.nowMs()).toISOString();

    if (this.shuttingDown) {
      return {
        available: false,
        runtime: 'electron',
        collectedAt,
        reason: 'Cannot inspect storage volumes while application shutdown is in progress.',
        powershellAvailable: false,
        warnings: [],
        primaryMount,
        warningThreshold,
        criticalThreshold,
        devices: [],
        volumes: [],
      };
    }

    return this.trackInFlight(
      this.collectVolumesSnapshot(warningThreshold, criticalThreshold, primaryMount, collectedAt)
    );
  }

  private async collectVolumesSnapshot(
    warningThreshold: number,
    criticalThreshold: number,
    primaryMount: string,
    collectedAt: string
  ): Promise<StorageVolumesSnapshot> {
    const warnings: string[] = [];

    let devices: StorageDeviceProfile[] = [];
    const volumes: StorageVolumeInfo[] = [];
    let powershellAvailable = false;

    if (this.platform === 'win32') {
      const psResult = await this.queryVolumes();
      if (psResult.ok && psResult.data) {
        powershellAvailable = true;
        if (Array.isArray(psResult.data.warnings)) {
          for (const w of psResult.data.warnings) {
            const msg = cleanString(w);
            if (msg) warnings.push(msg);
          }
        }

        if (Array.isArray(psResult.data.devices)) {
          devices = psResult.data.devices
            .map((disk): StorageDeviceProfile | null => {
              const name = cleanString(disk?.name) ?? cleanString(disk?.model);
              if (!name) return null;
              return {
                name,
                model: cleanString(disk?.model),
                interfaceType: cleanString(disk?.interfaceType),
                mediaType: cleanString(disk?.mediaType),
                sizeBytes: cleanPositiveInt(disk?.sizeBytes),
              };
            })
            .filter((item): item is StorageDeviceProfile => item !== null);
        }

        const rawVols = Array.isArray(psResult.data.volumes) ? psResult.data.volumes : [];
        for (const vol of rawVols) {
          const mount = cleanString(vol?.mount);
          if (!mount) continue;
          const driveType: StorageVolumeDriveType =
            vol?.driveType === 'removable'
              ? 'removable'
              : vol?.driveType === 'fixed'
              ? 'fixed'
              : 'unknown';

          let totalBytes = cleanPositiveInt(vol?.totalBytes);
          let freeBytes = cleanNonNegativeInt(vol?.freeBytes);
          let error: string | null = null;

          // Refresh live capacity via fs.statfs where possible (e.g. fast accurate free bytes)
          const statTarget = /^[a-zA-Z]:$/.test(mount) ? `${mount}\\` : mount;
          try {
            const stat = await this.statfsFn(statTarget);
            const statTotal = stat.blocks * stat.bsize;
            const statFree = stat.bavail * stat.bsize;
            if (Number.isFinite(statTotal) && statTotal > 0 && Number.isFinite(statFree) && statFree >= 0) {
              totalBytes = Math.round(statTotal);
              freeBytes = Math.round(statFree);
            }
          } catch (err) {
            const errCode = (err as NodeJS.ErrnoException)?.code;
            if (driveType === 'removable' && totalBytes === null) {
              error = 'No media inserted or drive not ready.';
            } else if (errCode) {
              error = `Live statfs refresh unavailable (${errCode}).`;
            }
          }

          const usedBytes =
            totalBytes !== null && freeBytes !== null ? Math.max(0, totalBytes - freeBytes) : null;
          const usagePercent = computeUsagePercent(usedBytes, totalBytes);
          const isPrimary =
            normalizePathForComparison(mount, this.platform) ===
            normalizePathForComparison(primaryMount, this.platform);

          volumes.push({
            mount,
            label: cleanString(vol?.label),
            fileSystem: cleanString(vol?.fileSystem),
            driveType,
            totalBytes,
            freeBytes,
            usedBytes,
            usagePercent,
            isPrimary,
            status: classifyVolumeStatus(usagePercent, warningThreshold),
            error,
          });
        }
      } else if (psResult.message) {
        warnings.push(psResult.message);
        if (psResult.code !== 'WINDOWS_ONLY') {
          this.logger?.warn('storage', `Storage volumes PowerShell fallback: ${psResult.message}`);
        }
      }
    }

    // Fallback: if no volumes discovered from WMI (e.g., non-Windows dev host or PS fallback),
    // inspect the primary OS root directly via fs.statfs honestly.
    if (volumes.length === 0) {
      const statTarget =
        this.platform === 'win32' && /^[a-zA-Z]:$/.test(primaryMount)
          ? `${primaryMount}\\`
          : primaryMount;
      try {
        const stat = await this.statfsFn(statTarget);
        const totalBytes = Math.round(stat.blocks * stat.bsize);
        const freeBytes = Math.round(stat.bavail * stat.bsize);
        const usedBytes = Math.max(0, totalBytes - freeBytes);
        const usagePercent = computeUsagePercent(usedBytes, totalBytes);
        volumes.push({
          mount: primaryMount,
          label: null,
          fileSystem: null,
          driveType: 'fixed',
          totalBytes: Number.isFinite(totalBytes) && totalBytes > 0 ? totalBytes : null,
          freeBytes: Number.isFinite(freeBytes) && freeBytes >= 0 ? freeBytes : null,
          usedBytes: Number.isFinite(usedBytes) && usedBytes >= 0 ? usedBytes : null,
          usagePercent,
          isPrimary: true,
          status: classifyVolumeStatus(usagePercent, warningThreshold),
          error: null,
        });
        if (this.platform !== 'win32') {
          warnings.push(
            'Non-Windows host detected: showing primary root volume via fs.statfs only. Full Windows fixed/removable drive enumeration requires Windows.'
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        warnings.push(`Primary volume statfs check failed: ${msg}`);
        volumes.push({
          mount: primaryMount,
          label: null,
          fileSystem: null,
          driveType: 'unknown',
          totalBytes: null,
          freeBytes: null,
          usedBytes: null,
          usagePercent: null,
          isPrimary: true,
          status: 'unavailable',
          error: msg,
        });
      }
    }

    volumes.sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      if (a.driveType !== b.driveType) {
        if (a.driveType === 'fixed') return -1;
        if (b.driveType === 'fixed') return 1;
      }
      return a.mount.localeCompare(b.mount);
    });

    return {
      available: true,
      runtime: 'electron',
      collectedAt,
      powershellAvailable,
      warnings,
      primaryMount,
      warningThreshold,
      criticalThreshold,
      devices,
      volumes,
    };
  }

  // -------------------------------------------------------------------------
  // Approved Roots (Stage 3 & Stage 4)
  // -------------------------------------------------------------------------
  async getApprovedRoots(): Promise<StorageApprovedRoot[]> {
    const result: StorageApprovedRoot[] = [];
    const seen = new Set<string>();

    for (const def of this.getApprovedDirectories()) {
      const norm = normalizePathForComparison(def.path, this.platform);
      if (seen.has(norm)) continue;
      seen.add(norm);

      try {
        await resolveCanonicalStoragePath(def.path, def.path, {
          platform: this.platform,
        });
        result.push({
          id: def.id,
          label: def.label,
          path: def.path,
          kind: def.kind,
          available: true,
          reason: null,
        });
      } catch (err) {
        result.push({
          id: def.id,
          label: def.label,
          path: def.path,
          kind: def.kind,
          available: false,
          reason: err instanceof Error ? err.message : 'Directory is unavailable.',
        });
      }
    }

    for (const custom of this.customRoots.values()) {
      const norm = normalizePathForComparison(custom.path, this.platform);
      if (seen.has(norm)) continue;
      seen.add(norm);

      try {
        await resolveCanonicalStoragePath(custom.path, custom.path, {
          platform: this.platform,
        });
        result.push({
          ...custom,
          available: true,
          reason: null,
        });
      } catch (err) {
        result.push({
          ...custom,
          available: false,
          reason: err instanceof Error ? err.message : 'Custom directory is unavailable.',
        });
      }
    }

    return result;
  }

  async addCustomRoot(): Promise<StorageCustomRootResult> {
    if (this.shuttingDown) {
      return {
        ok: false,
        cancelled: false,
        root: null,
        code: 'SHUTDOWN_IN_PROGRESS',
        message: 'Cannot add scan folder while ORACLE is shutting down.',
      };
    }

    if (this.customRootPickInFlight) {
      return {
        ok: false,
        cancelled: false,
        root: null,
        code: 'BUSY',
        message: 'A folder selection dialog is already in progress.',
      };
    }

    if (this.customRoots.size >= MAX_CUSTOM_ROOTS) {
      return {
        ok: false,
        cancelled: false,
        root: null,
        code: 'INVALID_ROOT',
        message: `Maximum of ${MAX_CUSTOM_ROOTS} custom approved folders reached.`,
      };
    }

    if (!this.pickDirectory) {
      return {
        ok: false,
        cancelled: false,
        root: null,
        code: 'WINDOWS_ONLY',
        message: 'Native directory picker is unavailable in this environment.',
      };
    }

    this.customRootPickInFlight = true;
    const executePick = async (): Promise<StorageCustomRootResult> => {
      const picked = await this.pickDirectory!();
      if (this.shuttingDown) {
        return {
          ok: false,
          cancelled: false,
          root: null,
          code: 'SHUTDOWN_IN_PROGRESS',
          message: 'Cannot add scan folder while ORACLE is shutting down.',
        };
      }
      if (!picked) {
        return {
          ok: false,
          cancelled: true,
          root: null,
          code: 'CANCELLED',
          message: 'Folder selection cancelled.',
        };
      }

      const check = await validateCustomRootDirectory(picked, this.platform);
      if (this.shuttingDown) {
        return {
          ok: false,
          cancelled: false,
          root: null,
          code: 'SHUTDOWN_IN_PROGRESS',
          message: 'Cannot add scan folder while ORACLE is shutting down.',
        };
      }
      if (!check.ok || !check.canonicalPath) {
        return {
          ok: false,
          cancelled: false,
          root: null,
          code: check.code,
          message: check.message,
        };
      }

      const norm = normalizePathForComparison(check.canonicalPath, this.platform);
      const existing = (await this.getApprovedRoots()).find(
        (r) => normalizePathForComparison(r.path, this.platform) === norm
      );
      if (this.shuttingDown) {
        return {
          ok: false,
          cancelled: false,
          root: null,
          code: 'SHUTDOWN_IN_PROGRESS',
          message: 'Cannot add scan folder while ORACLE is shutting down.',
        };
      }
      if (existing) {
        return {
          ok: true,
          cancelled: false,
          root: existing,
          code: 'OK',
          message: `${existing.label} is already in your approved directories.`,
        };
      }

      // Re-check MAX_CUSTOM_ROOTS immediately before mutating customRoots
      if (this.customRoots.size >= MAX_CUSTOM_ROOTS) {
        return {
          ok: false,
          cancelled: false,
          root: null,
          code: 'INVALID_ROOT',
          message: `Maximum of ${MAX_CUSTOM_ROOTS} custom approved folders reached.`,
        };
      }

      const p = this.platform === 'win32' ? path.win32 : path.posix;
      const baseName = p.basename(check.canonicalPath) || check.canonicalPath;
      const root: StorageApprovedRoot = {
        id: 'custom',
        label: baseName,
        path: check.canonicalPath,
        kind: 'custom',
        available: true,
        reason: null,
      };
      this.customRoots.set(norm, root);
      this.auditLog?.({
        action: 'custom-root-added',
        detail: 'Added a custom approved scan directory.',
      });
      return {
        ok: true,
        cancelled: false,
        root,
        code: 'OK',
        message: check.message,
      };
    };

    try {
      return await this.trackInFlight(executePick());
    } finally {
      this.customRootPickInFlight = false;
    }
  }

  removeCustomRoot(rawRootPath: string): ActionResult {
    if (this.shuttingDown) {
      return {
        ok: false,
        code: 'SHUTDOWN_IN_PROGRESS',
        message: 'Cannot remove approved folders while ORACLE is shutting down.',
      };
    }
    const rootPath = assertStoragePathString(rawRootPath, 'rootPath');
    const norm = normalizePathForComparison(rootPath, this.platform);
    const existing = this.customRoots.get(norm);
    if (!existing) {
      return { ok: false, code: 'INVALID_ROOT', message: 'Custom directory was not found.' };
    }
    this.customRoots.delete(norm);

    // Abort any active consumer scan targeting the removed custom root
    for (const handle of this.activeScans.values()) {
      if (handle.kind === 'consumers' && handle.rootPath === norm) {
        handle.controller.abort();
      }
    }

    this.auditLog?.({
      action: 'custom-root-removed',
      detail: 'Removed a custom approved scan directory.',
    });
    return { ok: true, code: 'OK', message: `Removed "${existing.label}" from approved scan roots.` };
  }

  // -------------------------------------------------------------------------
  // Stage 3: Demand-driven, bounded, cancellable top-consumer scanner
  // -------------------------------------------------------------------------
  async scanTopConsumers(rawRequest: StorageConsumerScanRequest): Promise<StorageConsumerScanResult> {
    const request = assertStorageScanRequest(rawRequest);
    const startedMs = this.nowMs();
    const startedMonoMs = this.nowMonotonicMs();
    const startedAt = new Date(startedMs).toISOString();

    const makeErrorResult = (
      code: StorageOperationCode,
      message: string,
      rootLabel = request.rootPath
    ): StorageConsumerScanResult => ({
      ok: false,
      available: true,
      runtime: 'electron',
      code,
      scanId: null,
      rootPath: request.rootPath,
      rootLabel,
      startedAt,
      completedAt: new Date(this.nowMs()).toISOString(),
      durationMs: Math.max(0, Math.round(this.nowMonotonicMs() - startedMonoMs)),
      cancelled: code === 'CANCELLED',
      truncated: false,
      truncationReasons: [],
      entriesVisited: 0,
      accessibleEntries: 0,
      skippedEntries: 0,
      skippedSymlinks: 0,
      skippedProtected: 0,
      totalMeasuredBytes: 0,
      topFolders: [],
      topFiles: [],
      warnings: [message],
      reason: message,
    });

    if (this.shuttingDown) {
      return makeErrorResult(
        'SHUTDOWN_IN_PROGRESS',
        'Cannot start a storage scan while application shutdown is in progress.'
      );
    }

    // Reserve consumer scan slot synchronously before any await to prevent race-based overlap.
    if (this.activeScanKinds.has('consumers')) {
      return makeErrorResult(
        'BUSY',
        'A top-consumer storage scan is already in progress. Wait for it to finish or cancel it first.'
      );
    }

    const scanId = this.nextScanId('cscan');
    const controller = new AbortController();
    const initialNormRoot = normalizePathForComparison(request.rootPath, this.platform);
    const scanHandle: ActiveScanHandle = {
      scanId,
      controller,
      kind: 'consumers',
      rootPath: initialNormRoot,
    };
    this.activeScanKinds.add('consumers');
    this.activeScans.set(scanId, scanHandle);

    const maxDepth = Math.min(
      STORAGE_SCAN_HARD_LIMITS.maxDepth,
      Math.max(1, request.maxDepth ?? STORAGE_SCAN_DEFAULT_LIMITS.maxDepth)
    );
    const maxEntries = Math.min(
      STORAGE_SCAN_HARD_LIMITS.maxEntries,
      Math.max(50, request.maxEntries ?? STORAGE_SCAN_DEFAULT_LIMITS.maxEntries)
    );
    const maxDurationMs = Math.min(
      STORAGE_SCAN_HARD_LIMITS.maxDurationMs,
      Math.max(500, request.maxDurationMs ?? STORAGE_SCAN_DEFAULT_LIMITS.maxDurationMs)
    );
    const maxResults = Math.min(
      STORAGE_SCAN_HARD_LIMITS.maxResults,
      Math.max(1, request.maxResults ?? STORAGE_SCAN_DEFAULT_LIMITS.maxResults)
    );

    let matchedLabel = request.rootPath;

    const execute = async (): Promise<StorageConsumerScanResult> => {
      const approvedRoots = await this.getApprovedRoots();
      if (this.shuttingDown) {
        return makeErrorResult(
          'SHUTDOWN_IN_PROGRESS',
          'Cannot start a storage scan while application shutdown is in progress.'
        );
      }
      if (controller.signal.aborted) {
        return makeErrorResult('CANCELLED', 'Scan cancelled before traversal began.');
      }

      const approvedPaths = approvedRoots.map((r) => r.path);
      const matchedRoot = approvedRoots.find(
        (r) =>
          normalizePathForComparison(r.path, this.platform) ===
          normalizePathForComparison(request.rootPath, this.platform)
      );

      if (!matchedRoot || !isApprovedRootPath(request.rootPath, approvedPaths, this.platform)) {
        return makeErrorResult(
          'INVALID_ROOT',
          'Directory is not on the approved Storage scan list. Add it via the native folder picker first.'
        );
      }

      matchedLabel = matchedRoot.label;

      let canonicalRoot: string;
      try {
        canonicalRoot = await resolveCanonicalStoragePath(matchedRoot.path, matchedRoot.path, {
          platform: this.platform,
        });
      } catch (err) {
        if (err instanceof StoragePathSafetyError) {
          return makeErrorResult(err.code, err.message, matchedRoot.label);
        }
        return makeErrorResult(
          'ACCESS_DENIED',
          err instanceof Error ? err.message : 'Root directory is inaccessible.',
          matchedRoot.label
        );
      }

      scanHandle.rootPath = normalizePathForComparison(canonicalRoot, this.platform);

      if (this.shuttingDown) {
        return makeErrorResult(
          'SHUTDOWN_IN_PROGRESS',
          'Cannot start a storage scan while application shutdown is in progress.',
          matchedRoot.label
        );
      }
      if (controller.signal.aborted) {
        return makeErrorResult(
          'CANCELLED',
          'Scan cancelled before traversal began.',
          matchedRoot.label
        );
      }

      const p = this.platform === 'win32' ? path.win32 : path.posix;
      const warnings: string[] = [];
      const truncationReasons = new Set<string>();
      const folderAccums = new Map<string, FolderAccum>();
      const topFiles: StorageConsumerItem[] = [];

      let entriesVisited = 0;
      let accessibleEntries = 0;
      let skippedEntries = 0;
      let skippedSymlinks = 0;
      let skippedProtected = 0;
      let totalMeasuredBytes = 0;
      let cancelled = false;
      let depthHit = false;
      let entriesHit = false;
      let durationHit = false;

      const pushTopFile = (item: StorageConsumerItem) => {
        if (topFiles.length < maxResults) {
          topFiles.push(item);
          topFiles.sort((a, b) => b.sizeBytes - a.sizeBytes);
          return;
        }
        if (item.sizeBytes > topFiles[topFiles.length - 1].sizeBytes) {
          topFiles[topFiles.length - 1] = item;
          topFiles.sort((a, b) => b.sizeBytes - a.sizeBytes);
        }
      };

      const checkStop = (): boolean => {
        if (controller.signal.aborted || this.shuttingDown) {
          cancelled = true;
          return true;
        }
        if (this.nowMonotonicMs() - startedMonoMs >= maxDurationMs) {
          durationHit = true;
          truncationReasons.add(`Execution time limit reached (${maxDurationMs} ms).`);
          return true;
        }
        if (entriesVisited >= maxEntries) {
          entriesHit = true;
          truncationReasons.add(`Entry limit reached (${maxEntries.toLocaleString()} entries).`);
          return true;
        }
        return false;
      };

      const stack: Array<{ dirPath: string; depth: number; ancestorKeys: string[] }> = [
        { dirPath: canonicalRoot, depth: 0, ancestorKeys: [] },
      ];

      while (stack.length > 0) {
        if (checkStop()) break;
        const current = stack.pop()!;

        let dirents;
        try {
          dirents = await fs.readdir(current.dirPath, { withFileTypes: true });
        } catch (err) {
          skippedEntries += 1;
          if (warnings.length < 5) {
            const errCode = (err as NodeJS.ErrnoException)?.code ?? 'ERR';
            warnings.push(`Skipped unreadable directory (${errCode}).`);
          }
          continue;
        }

        for (const dirent of dirents) {
          if (checkStop()) break;
          entriesVisited += 1;

          const entryName = dirent.name;
          const entryFullPath = p.join(current.dirPath, entryName);

          if (isProtectedSystemPath(entryFullPath, this.platform)) {
            skippedProtected += 1;
            continue;
          }

          const safety = await inspectEntrySafety(entryFullPath, {
            platform: this.platform,
            parentCanonicalPath: current.dirPath,
            knownIsSymlink: dirent.isSymbolicLink(),
          });

          if (safety.isProtected) {
            skippedProtected += 1;
            continue;
          }
          if (safety.isSymlinkOrReparse) {
            skippedSymlinks += 1;
            continue;
          }
          if (!safety.allowed || !safety.stat) {
            skippedEntries += 1;
            continue;
          }

          accessibleEntries += 1;
          const relativePath = p.relative(canonicalRoot, entryFullPath);
          const modifiedAt = Number.isFinite(safety.stat.mtimeMs)
            ? new Date(safety.stat.mtimeMs).toISOString()
            : null;

          if (safety.isFile) {
            const fileSize = Math.max(0, safety.stat.size);
            totalMeasuredBytes += fileSize;

            for (const key of current.ancestorKeys) {
              const acc = folderAccums.get(key);
              if (acc) {
                acc.sizeBytes += fileSize;
                acc.itemCount += 1;
                if (modifiedAt && (!acc.modifiedAt || modifiedAt > acc.modifiedAt)) {
                  acc.modifiedAt = modifiedAt;
                }
              }
            }

            pushTopFile({
              name: entryName,
              relativePath,
              fullPath: entryFullPath,
              rootPath: canonicalRoot,
              type: 'file',
              sizeBytes: fileSize,
              itemCount: null,
              modifiedAt,
              shareOfRootPercent: null,
            });
          } else if (safety.isDirectory) {
            const folderKey = normalizePathForComparison(entryFullPath, this.platform);
            if (!folderAccums.has(folderKey)) {
              folderAccums.set(folderKey, {
                name: entryName,
                relativePath,
                fullPath: entryFullPath,
                sizeBytes: 0,
                itemCount: 0,
                modifiedAt,
              });
            }

            if (current.depth + 1 >= maxDepth) {
              const probe = await probeDirectoryHasChildren(entryFullPath);
              if (probe === 'non-empty') {
                depthHit = true;
              } else if (probe === 'inaccessible') {
                skippedEntries += 1;
              }
              continue;
            }

            // Cap tracked folder map to prevent unbounded memory growth
            if (folderAccums.size <= maxEntries) {
              stack.push({
                dirPath: entryFullPath,
                depth: current.depth + 1,
                ancestorKeys: [...current.ancestorKeys, folderKey],
              });
            } else {
              entriesHit = true;
              truncationReasons.add(`Folder tracking limit reached (${maxEntries.toLocaleString()} entries).`);
            }
          }
        }
      }

      if (depthHit) {
        truncationReasons.add(`Maximum scan depth reached (${maxDepth} levels).`);
      }

      const sortedFolders: StorageConsumerItem[] = Array.from(folderAccums.values())
        .filter((f) => f.sizeBytes > 0)
        .sort((a, b) => b.sizeBytes - a.sizeBytes)
        .slice(0, maxResults)
        .map((f) => ({
          name: f.name,
          relativePath: f.relativePath,
          fullPath: f.fullPath,
          rootPath: canonicalRoot,
          type: 'directory',
          sizeBytes: f.sizeBytes,
          itemCount: f.itemCount,
          modifiedAt: f.modifiedAt,
          shareOfRootPercent:
            totalMeasuredBytes > 0
              ? Math.round((f.sizeBytes / totalMeasuredBytes) * 1000) / 10
              : null,
        }));

      for (const file of topFiles) {
        file.shareOfRootPercent =
          totalMeasuredBytes > 0
            ? Math.round((file.sizeBytes / totalMeasuredBytes) * 1000) / 10
            : null;
      }

      const truncated = depthHit || entriesHit || durationHit;
      if (skippedSymlinks > 0) {
        warnings.push(
          `Skipped ${skippedSymlinks} symbolic link/junction entr${skippedSymlinks === 1 ? 'y' : 'ies'} to prevent boundary escapes.`
        );
      }
      if (skippedProtected > 0) {
        warnings.push(
          `Skipped ${skippedProtected} protected OS entr${skippedProtected === 1 ? 'y' : 'ies'}.`
        );
      }
      if (skippedEntries > 0) {
        warnings.push(
          `${skippedEntries} entr${skippedEntries === 1 ? 'y was' : 'ies were'} inaccessible and skipped.`
        );
      }

      const completedMs = this.nowMs();
      this.auditLog?.({
        action: 'consumer-scan',
        detail: `${matchedRoot.label}: visited ${entriesVisited} entries${cancelled ? ' (cancelled)' : truncated ? ' (partial)' : ''}.`,
      });

      return {
        ok: !cancelled,
        available: true,
        runtime: 'electron',
        code: cancelled ? 'CANCELLED' : 'OK',
        scanId,
        rootPath: canonicalRoot,
        rootLabel: matchedRoot.label,
        startedAt,
        completedAt: new Date(completedMs).toISOString(),
        durationMs: Math.max(0, Math.round(this.nowMonotonicMs() - startedMonoMs)),
        cancelled,
        truncated,
        truncationReasons: Array.from(truncationReasons),
        entriesVisited,
        accessibleEntries,
        skippedEntries,
        skippedSymlinks,
        skippedProtected,
        totalMeasuredBytes,
        topFolders: sortedFolders,
        topFiles,
        warnings,
        reason: cancelled ? 'Scan cancelled before completion. Partial results shown.' : undefined,
      };
    };

    try {
      return await this.trackInFlight(execute());
    } catch (err) {
      this.logger?.warn(
        'storage',
        `Top-consumer scan failed: ${err instanceof Error ? err.message : String(err)}`
      );
      return makeErrorResult(
        'SCAN_FAILED',
        err instanceof Error ? err.message : 'Storage scan failed unexpectedly.',
        matchedLabel
      );
    } finally {
      this.activeScans.delete(scanId);
      this.activeScanKinds.delete('consumers');
    }
  }

  // -------------------------------------------------------------------------
  // Stage 4: Read-only temporary-file candidate discovery & review queue
  // -------------------------------------------------------------------------
  getTempQueueState(): StorageTempQueueState {
    let pendingCount = 0;
    let markedCount = 0;
    let ignoredCount = 0;
    let totalCandidateBytes = 0;
    let totalMarkedBytes = 0;

    for (const item of this.tempQueue) {
      totalCandidateBytes += item.sizeBytes;
      if (item.reviewStatus === 'marked') {
        markedCount += 1;
        totalMarkedBytes += item.sizeBytes;
      } else if (item.reviewStatus === 'ignored') {
        ignoredCount += 1;
      } else {
        pendingCount += 1;
      }
    }

    return {
      updatedAt: this.tempQueueUpdatedAt,
      maxQueueSize: MAX_TEMP_QUEUE_SIZE,
      totalCount: this.tempQueue.length,
      pendingCount,
      markedCount,
      ignoredCount,
      totalCandidateBytes,
      totalMarkedBytes,
      candidates: this.tempQueue.map((c) => ({ ...c })),
    };
  }

  updateTempQueue(rawRequest: StorageTempQueueUpdateRequest): StorageTempQueueState {
    const request = assertStorageTempQueueUpdate(rawRequest);
    if (this.shuttingDown) {
      return this.getTempQueueState();
    }
    const nowIso = new Date(this.nowMs()).toISOString();

    if (request.action === 'clear') {
      this.tempQueue = [];
      this.tempQueueClearGeneration += 1;
      this.tempQueueUpdatedAt = nowIso;
      this.auditLog?.({
        action: 'temp-queue-update',
        detail: 'Cleared temporary-file review queue (no files deleted).',
      });
      return this.getTempQueueState();
    }

    const nextStatus: StorageReviewStatus =
      request.action === 'mark'
        ? 'marked'
        : request.action === 'ignore'
        ? 'ignored'
        : 'pending';

    const target = this.tempQueue.find((c) => c.id === request.candidateId);
    if (target) {
      target.reviewStatus = nextStatus;
      this.tempQueueUpdatedAt = nowIso;
      this.auditLog?.({
        action: 'temp-queue-update',
        detail: `Updated a queued temporary-file candidate status to ${nextStatus} (no files modified).`,
      });
    }
    return this.getTempQueueState();
  }

  async scanTempCandidates(): Promise<StorageTempScanResult> {
    const startedMs = this.nowMs();
    const startedMonoMs = this.nowMonotonicMs();
    const startedAt = new Date(startedMs).toISOString();

    const makeError = (code: StorageOperationCode, message: string): StorageTempScanResult => ({
      ok: false,
      available: true,
      runtime: 'electron',
      code,
      scanId: null,
      rootsScanned: [],
      startedAt,
      completedAt: new Date(this.nowMs()).toISOString(),
      durationMs: Math.max(0, Math.round(this.nowMonotonicMs() - startedMonoMs)),
      cancelled: code === 'CANCELLED',
      truncated: false,
      truncationReasons: [],
      entriesVisited: 0,
      skippedEntries: 0,
      skippedSymlinks: 0,
      skippedProtected: 0,
      candidateCount: 0,
      totalCandidateBytes: 0,
      maxQueueSize: MAX_TEMP_QUEUE_SIZE,
      candidates: [],
      warnings: [message],
      reason: message,
    });

    if (this.shuttingDown) {
      return makeError(
        'SHUTDOWN_IN_PROGRESS',
        'Cannot start a temporary-file scan while application shutdown is in progress.'
      );
    }

    // Never permit overlapping temporary-file scans; reserve slot synchronously before any await.
    if (this.activeScanKinds.has('temp')) {
      return makeError(
        'BUSY',
        'A temporary-file candidate scan is already in progress. Wait for it to finish or cancel it first.'
      );
    }

    const scanId = this.nextScanId('tscan');
    const controller = new AbortController();
    const startClearGeneration = this.tempQueueClearGeneration;
    this.activeScanKinds.add('temp');
    this.activeScans.set(scanId, { scanId, controller, kind: 'temp', rootPath: null });

    const maxDepth = 4;
    const maxEntries = STORAGE_SCAN_DEFAULT_LIMITS.maxEntries;
    const maxDurationMs = STORAGE_SCAN_DEFAULT_LIMITS.maxDurationMs;

    const execute = async (): Promise<StorageTempScanResult> => {
      const approvedRoots = await this.getApprovedRoots();
      if (this.shuttingDown) {
        return makeError(
          'SHUTDOWN_IN_PROGRESS',
          'Cannot start a temporary-file scan while application shutdown is in progress.'
        );
      }
      if (controller.signal.aborted) {
        return makeError('CANCELLED', 'Temporary-file scan cancelled before traversal began.');
      }

      const tempRoots = approvedRoots.filter((r) => r.kind === 'temporary' && r.available);

      if (tempRoots.length === 0) {
        return makeError(
          'INVALID_ROOT',
          'No accessible approved temporary directory is available on this system.'
        );
      }

      const p = this.platform === 'win32' ? path.win32 : path.posix;
      const discovered = new Map<string, StorageTempCandidate>();
      const rootsScanned: string[] = [];
      const warnings: string[] = [];
      const truncationReasons = new Set<string>();

      let entriesVisited = 0;
      let skippedEntries = 0;
      let skippedSymlinks = 0;
      let skippedProtected = 0;
      let cancelled = false;
      let truncated = false;

      const checkStop = (): boolean => {
        if (controller.signal.aborted || this.shuttingDown) {
          cancelled = true;
          return true;
        }
        if (this.nowMonotonicMs() - startedMonoMs >= maxDurationMs) {
          truncated = true;
          truncationReasons.add(`Execution time limit reached (${maxDurationMs} ms).`);
          return true;
        }
        if (entriesVisited >= maxEntries) {
          truncated = true;
          truncationReasons.add(`Entry limit reached (${maxEntries.toLocaleString()} entries).`);
          return true;
        }
        return false;
      };

      for (const tempRoot of tempRoots) {
        if (checkStop()) break;
        let canonicalRoot: string;
        try {
          canonicalRoot = await resolveCanonicalStoragePath(tempRoot.path, tempRoot.path, {
            platform: this.platform,
          });
        } catch (err) {
          warnings.push(
            `Skipped temp root "${tempRoot.label}": ${err instanceof Error ? err.message : 'inaccessible'}.`
          );
          continue;
        }

        rootsScanned.push(canonicalRoot);
        const stack: Array<{ dirPath: string; depth: number }> = [
          { dirPath: canonicalRoot, depth: 0 },
        ];

        while (stack.length > 0) {
          if (checkStop()) break;
          const current = stack.pop()!;

          let dirents;
          try {
            dirents = await fs.readdir(current.dirPath, { withFileTypes: true });
          } catch {
            skippedEntries += 1;
            continue;
          }

          for (const dirent of dirents) {
            if (checkStop()) break;
            entriesVisited += 1;

            const entryFullPath = p.join(current.dirPath, dirent.name);
            if (isProtectedSystemPath(entryFullPath, this.platform)) {
              skippedProtected += 1;
              continue;
            }

            const safety = await inspectEntrySafety(entryFullPath, {
              platform: this.platform,
              parentCanonicalPath: current.dirPath,
              knownIsSymlink: dirent.isSymbolicLink(),
            });

            if (safety.isProtected) {
              skippedProtected += 1;
              continue;
            }
            if (safety.isSymlinkOrReparse) {
              skippedSymlinks += 1;
              continue;
            }
            if (!safety.allowed || !safety.stat) {
              skippedEntries += 1;
              continue;
            }

            if (safety.isDirectory) {
              if (current.depth + 1 < maxDepth) {
                stack.push({ dirPath: entryFullPath, depth: current.depth + 1 });
              } else {
                const probe = await probeDirectoryHasChildren(entryFullPath);
                if (probe === 'non-empty') {
                  truncated = true;
                  truncationReasons.add(`Temporary scan depth capped at ${maxDepth} levels.`);
                } else if (probe === 'inaccessible') {
                  skippedEntries += 1;
                }
              }
              continue;
            }

            if (!safety.isFile) continue;

            const sizeBytes = Math.max(0, safety.stat.size);
            const mtimeMs = Number.isFinite(safety.stat.mtimeMs) ? safety.stat.mtimeMs : null;
            const ageDays =
              mtimeMs !== null ? Math.max(0, (this.nowMs() - mtimeMs) / 86_400_000) : null;
            const relativePath = p.relative(canonicalRoot, entryFullPath);

            const match = classifyTempCandidate(
              dirent.name,
              relativePath,
              sizeBytes,
              ageDays,
              this.platform
            );
            if (!match) continue;

            const id = makeTempCandidateId(entryFullPath, this.platform);
            if (discovered.has(id)) continue;

            discovered.set(id, {
              id,
              name: dirent.name,
              relativePath,
              fullPath: entryFullPath,
              rootPath: canonicalRoot,
              sizeBytes,
              modifiedAt: mtimeMs !== null ? new Date(mtimeMs).toISOString() : null,
              ageDays: ageDays !== null ? Math.round(ageDays * 10) / 10 : null,
              classification: match.classification,
              reason: match.reason,
              reviewStatus: 'pending',
              safeToDeleteVerified: false,
            });
          }
        }
      }

      const sorted = Array.from(discovered.values()).sort((a, b) => b.sizeBytes - a.sizeBytes);
      if (sorted.length > MAX_TEMP_QUEUE_SIZE) {
        truncated = true;
        truncationReasons.add(`Review queue capped at top ${MAX_TEMP_QUEUE_SIZE} candidates by size.`);
      }

      const bounded = sorted.slice(0, MAX_TEMP_QUEUE_SIZE);
      const totalCandidateBytes = bounded.reduce((sum, item) => sum + item.sizeBytes, 0);

      // Merge live review statuses synchronously at commit time so mark/ignore/reset actions
      // executed during the scan are never overwritten by a stale pre-scan snapshot.
      const clearedDuringScan = this.tempQueueClearGeneration !== startClearGeneration;
      const liveStatuses = new Map<string, StorageReviewStatus>(
        this.tempQueue.map((item) => [item.id, item.reviewStatus])
      );
      const mergedBounded: StorageTempCandidate[] = bounded.map((item) => ({
        ...item,
        reviewStatus: liveStatuses.get(item.id) ?? 'pending',
      }));

      // Update in-memory review queue only on non-cancelled, non-shutdown scan when not cleared mid-scan
      if (!cancelled && !this.shuttingDown) {
        if (clearedDuringScan) {
          warnings.push(
            'Review queue was cleared during this scan; discovered candidates were not re-added.'
          );
        } else {
          this.tempQueue = mergedBounded;
          this.tempQueueUpdatedAt = new Date(this.nowMs()).toISOString();
        }
      }

      if (skippedSymlinks > 0) {
        warnings.push(
          `Skipped ${skippedSymlinks} symbolic link/junction entr${skippedSymlinks === 1 ? 'y' : 'ies'}.`
        );
      }
      if (skippedEntries > 0) {
        warnings.push(
          `${skippedEntries} entr${skippedEntries === 1 ? 'y was' : 'ies were'} inaccessible and skipped.`
        );
      }

      const completedMs = this.nowMs();
      this.auditLog?.({
        action: 'temp-scan',
        detail: `Scanned ${rootsScanned.length} temp root(s): ${mergedBounded.length} candidate(s)${
          cancelled
            ? ' (cancelled)'
            : clearedDuringScan
            ? ' (queue cleared during scan)'
            : truncated
            ? ' (partial)'
            : ' queued for manual review'
        }.`,
      });

      return {
        ok: !cancelled,
        available: true,
        runtime: 'electron',
        code: cancelled ? 'CANCELLED' : 'OK',
        scanId,
        rootsScanned,
        startedAt,
        completedAt: new Date(completedMs).toISOString(),
        durationMs: Math.max(0, completedMs - startedMs),
        cancelled,
        truncated,
        truncationReasons: Array.from(truncationReasons),
        entriesVisited,
        skippedEntries,
        skippedSymlinks,
        skippedProtected,
        candidateCount: mergedBounded.length,
        totalCandidateBytes,
        maxQueueSize: MAX_TEMP_QUEUE_SIZE,
        candidates: mergedBounded,
        warnings,
        reason: cancelled ? 'Temporary-file scan cancelled before completion.' : undefined,
      };
    };

    try {
      return await this.trackInFlight(execute());
    } catch (err) {
      this.logger?.warn(
        'storage',
        `Temp candidate scan failed: ${err instanceof Error ? err.message : String(err)}`
      );
      return makeError(
        'SCAN_FAILED',
        err instanceof Error ? err.message : 'Temporary-file scan failed unexpectedly.'
      );
    } finally {
      this.activeScans.delete(scanId);
      this.activeScanKinds.delete('temp');
    }
  }
}
