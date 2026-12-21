import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type {
  ActionResult,
  MaintenanceCategoryId,
  MaintenanceCategoryInspection,
  MaintenanceCleanupCategoryResult,
  MaintenanceCleanupRequest,
  MaintenanceCleanupResult,
  MaintenanceDiskHealthItem,
  MaintenanceHistoryEntry,
  MaintenanceHistoryStatus,
  MaintenanceInspectionSnapshot,
  MaintenanceRecommendation,
  MaintenanceToolId,
} from '../../../src/types/oracle';
import { isProtectedSystemPath } from '../../security/validators.js';
import { inspectEntrySafety, resolveCanonicalStoragePath } from '../storage/pathSafety.js';
import { runAllowlistedPowerShellQuery, type PowerShellQueryResult } from '../system/powershell.js';
import { assertAllowedSettingsUri, resolveSystem32Executable } from '../system/windowsPaths.js';

export interface MaintenanceHistoryStore {
  list: (limit?: number) => MaintenanceHistoryEntry[];
  append: (input: {
    actionType: string;
    summary: string;
    itemsAffected: number;
    bytesBefore: number;
    bytesAfter: number;
    bytesReclaimed: number;
    status: MaintenanceHistoryStatus;
    details?: Record<string, unknown>;
  }) => MaintenanceHistoryEntry;
  clear: () => void;
}

export interface MaintenanceTargetDirs {
  userTemp: string[];
  chromeCache: string[];
  edgeCache: string[];
  firefoxCache: string[];
}

interface RawMaintenanceInspectPayload {
  capturedAt?: string;
  recycleBin?: {
    available?: boolean;
    itemCount?: number;
    estimatedBytes?: number;
  };
  warnings?: string[];
}

interface RawDiskHealthPayload {
  capturedAt?: string;
  disks?: Array<{
    deviceId?: unknown;
    friendlyName?: unknown;
    mediaType?: unknown;
    busType?: unknown;
    healthStatus?: unknown;
    operationalStatus?: unknown;
    sizeBytes?: unknown;
    temperatureC?: unknown;
    wearPercent?: unknown;
  }>;
  warnings?: string[];
}

export interface MaintenanceRunnerAdapter {
  inspectRecycleBin: (signal?: AbortSignal) => Promise<PowerShellQueryResult<RawMaintenanceInspectPayload>>;
  queryDiskHealth: (signal?: AbortSignal) => Promise<PowerShellQueryResult<RawDiskHealthPayload>>;
  emptyRecycleBin: (signal?: AbortSignal) => Promise<{ ok: boolean; message?: string }>;
  getTargetDirs: () => Promise<MaintenanceTargetDirs>;
  execPinned: (executablePath: string, args: string[]) => Promise<{ ok: boolean; message?: string }>;
  openSettingsUri: (uri: string) => Promise<{ ok: boolean; message?: string }>;
}

const MAX_SCAN_ENTRIES = 12_000;
const MAX_SCAN_DEPTH = 6;
const LOCKED_CODES = new Set(['EBUSY', 'EPERM', 'EACCES', 'ETXTBSY']);

async function discoverDefaultTargetDirs(): Promise<MaintenanceTargetDirs> {
  const localAppData = process.env.LOCALAPPDATA || '';
  const userTempDirs: string[] = [];
  const tmpDir = os.tmpdir();
  if (tmpDir) userTempDirs.push(path.resolve(tmpDir));

  // STRICT SAFETY: Only explicit disposable browser cache subdirectories — NEVER
  // cookies, History, Login Data, Bookmarks, Preferences, Extensions, or root profiles!
  const chromeCache: string[] = [];
  const edgeCache: string[] = [];
  const firefoxCache: string[] = [];

  if (localAppData) {
    const chromeRoot = path.join(localAppData, 'Google', 'Chrome', 'User Data', 'Default');
    chromeCache.push(
      path.join(chromeRoot, 'Cache', 'Cache_Data'),
      path.join(chromeRoot, 'Code Cache'),
      path.join(chromeRoot, 'GPUCache')
    );

    const edgeRoot = path.join(localAppData, 'Microsoft', 'Edge', 'User Data', 'Default');
    edgeCache.push(
      path.join(edgeRoot, 'Cache', 'Cache_Data'),
      path.join(edgeRoot, 'Code Cache'),
      path.join(edgeRoot, 'GPUCache')
    );

    const ffProfilesDir = path.join(localAppData, 'Mozilla', 'Firefox', 'Profiles');
    try {
      const profiles = await fs.readdir(ffProfilesDir, { withFileTypes: true });
      for (const entry of profiles) {
        if (entry.isDirectory() && !entry.isSymbolicLink()) {
          firefoxCache.push(path.join(ffProfilesDir, entry.name, 'cache2', 'entries'));
        }
      }
    } catch {
      // Firefox not installed or inaccessible
    }
  }

  return { userTemp: userTempDirs, chromeCache, edgeCache, firefoxCache };
}

function defaultRunner(): MaintenanceRunnerAdapter {
  return {
    inspectRecycleBin(signal) {
      return runAllowlistedPowerShellQuery<RawMaintenanceInspectPayload>('maintenance-inspect', 8000, 512 * 1024, {
        signal,
      });
    },
    queryDiskHealth(signal) {
      return runAllowlistedPowerShellQuery<RawDiskHealthPayload>('disk-health', 8000, 512 * 1024, { signal });
    },
    emptyRecycleBin(signal) {
      return new Promise((resolve) => {
        if (process.platform !== 'win32') {
          resolve({ ok: false, message: 'Emptying the Recycle Bin is available only on Windows.' });
          return;
        }
        import('../system/powershell.js')
          .then(({ resolveWindowsPowerShellPath }) => {
            const psPath = resolveWindowsPowerShellPath();
            const child = execFile(
              psPath,
              ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', 'Clear-RecycleBin -Force -ErrorAction Stop'],
              { windowsHide: true, timeout: 15_000 },
              (err) => {
                if (err) {
                  resolve({ ok: false, message: 'Recycle Bin could not be emptied (it may already be empty or require permissions).' });
                } else {
                  resolve({ ok: true });
                }
              }
            );
            if (signal) {
              const onAbort = () => {
                try {
                  child.kill();
                } catch {
                  // ignore
                }
              };
              signal.addEventListener('abort', onAbort, { once: true });
              child.once('exit', () => signal.removeEventListener('abort', onAbort));
            }
          })
          .catch(() => resolve({ ok: false, message: 'PowerShell executable could not be resolved.' }));
      });
    },
    getTargetDirs: discoverDefaultTargetDirs,
    execPinned(executablePath, args) {
      return new Promise((resolve) => {
        execFile(executablePath, args, { windowsHide: false, timeout: 6000 }, (err) => {
          resolve(err ? { ok: false, message: 'Unable to open the requested maintenance utility.' } : { ok: true });
        });
      });
    },
    async openSettingsUri(uri) {
      try {
        const { shell } = await import('electron');
        await shell.openExternal(assertAllowedSettingsUri(uri));
        return { ok: true };
      } catch {
        return { ok: false, message: 'Unable to open the requested Windows Settings page.' };
      }
    },
  };
}

interface DirStats {
  available: boolean;
  itemCount: number;
  bytes: number;
  lockedOrSkipped: number;
}

async function scanDirectoryStats(
  dirPaths: string[],
  platform: NodeJS.Platform,
  signal?: AbortSignal
): Promise<DirStats> {
  let available = false;
  let itemCount = 0;
  let bytes = 0;
  let lockedOrSkipped = 0;
  let visited = 0;

  for (const rawDir of dirPaths) {
    if (signal?.aborted) break;
    if (isProtectedSystemPath(rawDir, platform)) {
      lockedOrSkipped++;
      continue;
    }

    let baseStat;
    try {
      baseStat = await fs.lstat(rawDir);
      if (baseStat.isSymbolicLink() || !baseStat.isDirectory()) continue;
    } catch {
      continue;
    }

    available = true;
    const baseReal = await fs.realpath(rawDir).catch(() => null);
    if (!baseReal) continue;

    const stack: Array<{ dir: string; depth: number }> = [{ dir: baseReal, depth: 0 }];
    while (stack.length > 0 && visited < MAX_SCAN_ENTRIES) {
      if (signal?.aborted) break;
      const current = stack.pop()!;
      let dirents;
      try {
        dirents = await fs.readdir(current.dir, { withFileTypes: true });
      } catch {
        lockedOrSkipped++;
        continue;
      }

      for (const d of dirents) {
        if (signal?.aborted || visited >= MAX_SCAN_ENTRIES) break;
        visited++;
        const fullPath = path.join(current.dir, d.name);
        if (d.isSymbolicLink()) {
          lockedOrSkipped++;
          continue;
        }
        const safety = await inspectEntrySafety(fullPath, {
          platform,
          parentCanonicalPath: current.dir,
          knownIsSymlink: d.isSymbolicLink(),
        });
        if (!safety.allowed || !safety.stat) {
          lockedOrSkipped++;
          continue;
        }
        if (safety.isFile) {
          itemCount++;
          bytes += safety.stat.size;
        } else if (safety.isDirectory && current.depth < MAX_SCAN_DEPTH) {
          stack.push({ dir: fullPath, depth: current.depth + 1 });
        }
      }
    }
  }

  return { available, itemCount, bytes, lockedOrSkipped };
}

async function cleanDirectoryContents(
  dirPaths: string[],
  platform: NodeJS.Platform,
  signal?: AbortSignal
): Promise<{ itemsRemoved: number; itemsSkipped: number; bytesRemoved: number }> {
  let itemsRemoved = 0;
  let itemsSkipped = 0;
  let bytesRemoved = 0;

  for (const rawDir of dirPaths) {
    if (signal?.aborted) break;
    if (isProtectedSystemPath(rawDir, platform)) {
      itemsSkipped++;
      continue;
    }

    let baseReal: string;
    try {
      const st = await fs.lstat(rawDir);
      if (st.isSymbolicLink() || !st.isDirectory()) continue;
      baseReal = await fs.realpath(rawDir);
    } catch {
      continue;
    }

    const walkAndRemove = async (dirPath: string, depth: number): Promise<void> => {
      if (signal?.aborted || depth > MAX_SCAN_DEPTH) return;
      let dirents;
      try {
        dirents = await fs.readdir(dirPath, { withFileTypes: true });
      } catch {
        itemsSkipped++;
        return;
      }

      for (const d of dirents) {
        if (signal?.aborted) return;
        const candidate = path.join(dirPath, d.name);
        if (d.isSymbolicLink()) {
          itemsSkipped++;
          continue;
        }

        let canonical: string;
        try {
          canonical = await resolveCanonicalStoragePath(candidate, baseReal, {
            platform,
            rejectProtected: true,
          });
        } catch {
          itemsSkipped++;
          continue;
        }

        const safety = await inspectEntrySafety(canonical, {
          platform,
          parentCanonicalPath: dirPath,
        });
        if (!safety.allowed || !safety.stat) {
          itemsSkipped++;
          continue;
        }

        if (safety.isDirectory) {
          await walkAndRemove(canonical, depth + 1);
          // Only remove empty subdirectories (never recursive force delete that could skip checks)
          try {
            const remaining = await fs.readdir(canonical);
            if (remaining.length === 0) {
              await fs.rmdir(canonical);
            }
          } catch {
            // Leave non-empty or locked dir intact
          }
        } else if (safety.isFile) {
          try {
            await fs.unlink(canonical);
            itemsRemoved++;
            bytesRemoved += safety.stat.size;
          } catch (err) {
            const code = (err as NodeJS.ErrnoException)?.code ?? '';
            if (LOCKED_CODES.has(code)) {
              itemsSkipped++;
            } else {
              itemsSkipped++;
            }
          }
        }
      }
    };

    await walkAndRemove(baseReal, 0);
  }

  return { itemsRemoved, itemsSkipped, bytesRemoved };
}

export class MaintenanceService {
  private readonly runner: MaintenanceRunnerAdapter;
  private readonly historyStore: MaintenanceHistoryStore | null;
  private readonly platform: NodeJS.Platform;
  private activeController: AbortController | null = null;
  private busy = false;
  private shuttingDown = false;
  private pendingOps = new Set<Promise<unknown>>();

  constructor(options?: {
    runner?: MaintenanceRunnerAdapter;
    historyStore?: MaintenanceHistoryStore | null;
    platform?: NodeJS.Platform;
  }) {
    this.runner = options?.runner ?? defaultRunner();
    this.historyStore = options?.historyStore ?? null;
    this.platform = options?.platform ?? process.platform;
  }

  beginShutdown(): void {
    this.shuttingDown = true;
    this.cancelActive();
  }

  cancelActive(): ActionResult {
    if (this.activeController) {
      this.activeController.abort();
      this.activeController = null;
      return { ok: true, message: 'Cancelled active maintenance operation.' };
    }
    return { ok: true, message: 'No maintenance operation is currently running.' };
  }

  async drainPendingOperations(): Promise<void> {
    if (this.pendingOps.size === 0) return;
    await Promise.allSettled(Array.from(this.pendingOps));
  }

  getHistory(limit = 50): MaintenanceHistoryEntry[] {
    return this.historyStore ? this.historyStore.list(limit) : [];
  }

  clearHistory(): ActionResult {
    this.historyStore?.clear();
    return { ok: true, message: 'Cleared maintenance history.' };
  }

  async inspect(): Promise<MaintenanceInspectionSnapshot> {
    if (this.shuttingDown) {
      return {
        available: false,
        runtime: 'electron',
        collectedAt: null,
        reason: 'Application shutdown is in progress.',
        warnings: [],
        totalEstimatedBytes: 0,
        categories: [],
        diskHealth: [],
        recommendations: [],
      };
    }

    const controller = new AbortController();
    this.activeController = controller;

    const task = (async (): Promise<MaintenanceInspectionSnapshot> => {
      try {
        const warnings: string[] = [];
        const dirs = await this.runner.getTargetDirs();

        const [tempStats, chromeStats, edgeStats, ffStats, rbResult, diskResult] = await Promise.all([
          scanDirectoryStats(dirs.userTemp, this.platform, controller.signal),
          scanDirectoryStats(dirs.chromeCache, this.platform, controller.signal),
          scanDirectoryStats(dirs.edgeCache, this.platform, controller.signal),
          scanDirectoryStats(dirs.firefoxCache, this.platform, controller.signal),
          this.platform === 'win32'
            ? this.runner.inspectRecycleBin(controller.signal)
            : Promise.resolve({ ok: false, data: null, code: 'WINDOWS_ONLY' as const, message: 'Recycle Bin inspection requires Windows.' }),
          this.platform === 'win32'
            ? this.runner.queryDiskHealth(controller.signal)
            : Promise.resolve({ ok: false, data: null, code: 'WINDOWS_ONLY' as const, message: 'Physical disk health checks require Windows.' }),
        ]);

        if (!rbResult.ok && rbResult.message) warnings.push(rbResult.message);
        if (!diskResult.ok && diskResult.message) warnings.push(diskResult.message);
        if (Array.isArray(rbResult.data?.warnings)) warnings.push(...rbResult.data!.warnings!);
        if (Array.isArray(diskResult.data?.warnings)) warnings.push(...diskResult.data!.warnings!);

        const rbAvailable = Boolean(rbResult.ok && rbResult.data?.recycleBin?.available);
        const rbCount = rbAvailable ? Math.max(0, Math.floor(Number(rbResult.data?.recycleBin?.itemCount ?? 0))) : 0;
        const rbBytes = rbAvailable ? Math.max(0, Math.floor(Number(rbResult.data?.recycleBin?.estimatedBytes ?? 0))) : 0;

        const categories: MaintenanceCategoryInspection[] = [
          {
            id: 'user-temp',
            label: 'User Temporary Files',
            description: 'Disposable files created by apps in your user Temp directory.',
            available: tempStats.available,
            cleanable: tempStats.available && tempStats.itemCount > 0,
            itemCount: tempStats.itemCount,
            estimatedBytes: tempStats.bytes,
            lockedOrSkippedCount: tempStats.lockedOrSkipped,
            safeNote: 'Files actively locked by running applications are automatically skipped.',
            reason: tempStats.available ? null : 'User temporary folder was not accessible.',
          },
          {
            id: 'recycle-bin',
            label: 'Recycle Bin',
            description: 'Deleted files currently held in the Windows Recycle Bin.',
            available: rbAvailable,
            cleanable: rbAvailable && rbCount > 0,
            itemCount: rbCount,
            estimatedBytes: rbBytes,
            lockedOrSkippedCount: 0,
            safeNote: 'Emptying the Recycle Bin permanently removes deleted items.',
            reason: rbAvailable ? null : rbResult.message || 'Recycle Bin inspection unavailable.',
          },
          {
            id: 'browser-cache-chrome',
            label: 'Chrome Cache (Safe Subset)',
            description: 'HTTP, GPU, and code cache subdirectories only.',
            available: chromeStats.available,
            cleanable: chromeStats.available && chromeStats.itemCount > 0,
            itemCount: chromeStats.itemCount,
            estimatedBytes: chromeStats.bytes,
            lockedOrSkippedCount: chromeStats.lockedOrSkipped,
            safeNote: 'Never touches cookies, saved passwords, history, bookmarks, or extensions.',
            reason: chromeStats.available ? null : 'No Chrome cache directory detected.',
          },
          {
            id: 'browser-cache-edge',
            label: 'Edge Cache (Safe Subset)',
            description: 'HTTP, GPU, and code cache subdirectories only.',
            available: edgeStats.available,
            cleanable: edgeStats.available && edgeStats.itemCount > 0,
            itemCount: edgeStats.itemCount,
            estimatedBytes: edgeStats.bytes,
            lockedOrSkippedCount: edgeStats.lockedOrSkipped,
            safeNote: 'Never touches cookies, saved passwords, history, bookmarks, or extensions.',
            reason: edgeStats.available ? null : 'No Edge cache directory detected.',
          },
          {
            id: 'browser-cache-firefox',
            label: 'Firefox Cache (Safe Subset)',
            description: 'Disposable cache2/entries subdirectories only.',
            available: ffStats.available,
            cleanable: ffStats.available && ffStats.itemCount > 0,
            itemCount: ffStats.itemCount,
            estimatedBytes: ffStats.bytes,
            lockedOrSkippedCount: ffStats.lockedOrSkipped,
            safeNote: 'Never touches cookies, logins, history, bookmarks, or add-ons.',
            reason: ffStats.available ? null : 'No Firefox cache directory detected.',
          },
        ];

        const diskHealth: MaintenanceDiskHealthItem[] = Array.isArray(diskResult.data?.disks)
          ? diskResult.data!.disks!.map((d) => ({
              deviceId: typeof d?.deviceId === 'string' ? d.deviceId : null,
              friendlyName: typeof d?.friendlyName === 'string' && d.friendlyName.trim() ? d.friendlyName.trim() : 'Physical Disk',
              mediaType: typeof d?.mediaType === 'string' ? d.mediaType : null,
              busType: typeof d?.busType === 'string' ? d.busType : null,
              healthStatus: typeof d?.healthStatus === 'string' ? d.healthStatus : null,
              operationalStatus: typeof d?.operationalStatus === 'string' ? d.operationalStatus : null,
              sizeBytes: typeof d?.sizeBytes === 'number' && Number.isFinite(d.sizeBytes) ? d.sizeBytes : null,
              temperatureC: typeof d?.temperatureC === 'number' && Number.isFinite(d.temperatureC) ? d.temperatureC : null,
              wearPercent: typeof d?.wearPercent === 'number' && Number.isFinite(d.wearPercent) ? d.wearPercent : null,
            }))
          : [];

        const totalEstimatedBytes = categories.reduce((sum, c) => sum + c.estimatedBytes, 0);
        const recommendations: MaintenanceRecommendation[] = [];

        if (tempStats.bytes > 250 * 1024 * 1024) {
          recommendations.push({
            id: 'rec-temp',
            title: 'Clear stale temporary files',
            detail: 'Your user Temp directory holds over 250 MB of disposable files.',
            estimatedReclaimBytes: tempStats.bytes,
            severity: 'warning',
            actionCategoryId: 'user-temp',
          });
        }
        if (rbBytes > 100 * 1024 * 1024) {
          recommendations.push({
            id: 'rec-rb',
            title: 'Review and empty Recycle Bin',
            detail: 'Deleted items in the Recycle Bin are consuming significant disk space.',
            estimatedReclaimBytes: rbBytes,
            severity: 'info',
            actionCategoryId: 'recycle-bin',
          });
        }
        for (const disk of diskHealth) {
          if (disk.healthStatus && disk.healthStatus.toLowerCase() !== 'healthy') {
            recommendations.push({
              id: `rec-disk-${disk.deviceId ?? disk.friendlyName}`,
              title: `Check disk health: ${disk.friendlyName}`,
              detail: `Windows reported health status "${disk.healthStatus}". Back up important files and review hardware diagnostics.`,
              estimatedReclaimBytes: null,
              severity: 'warning',
            });
          }
        }
        if (recommendations.length === 0) {
          recommendations.push({
            id: 'rec-clean',
            title: 'Routine storage hygiene looks healthy',
            detail: 'No large disposable caches or disk health warnings were flagged.',
            estimatedReclaimBytes: null,
            severity: 'info',
          });
        }

        return {
          available: true,
          runtime: 'electron',
          collectedAt: new Date().toISOString(),
          warnings,
          totalEstimatedBytes,
          categories,
          diskHealth,
          recommendations,
        };
      } finally {
        if (this.activeController === controller) {
          this.activeController = null;
        }
      }
    })();

    this.pendingOps.add(task);
    task.finally(() => this.pendingOps.delete(task)).catch(() => {});
    return task;
  }

  async cleanup(request: MaintenanceCleanupRequest): Promise<MaintenanceCleanupResult> {
    if (this.shuttingDown) {
      return {
        ok: false,
        status: 'cancelled',
        code: 'SHUTDOWN_IN_PROGRESS',
        message: 'Application shutdown is in progress.',
        bytesBefore: 0,
        bytesAfter: 0,
        bytesReclaimed: 0,
        itemsRemoved: 0,
        itemsSkipped: 0,
        categories: [],
        historyEntry: null,
      };
    }

    if (!request.confirmed) {
      return {
        ok: false,
        status: 'cancelled',
        code: 'CONFIRMATION_REQUIRED',
        message: 'Explicit confirmation is required before cleaning selected categories.',
        bytesBefore: 0,
        bytesAfter: 0,
        bytesReclaimed: 0,
        itemsRemoved: 0,
        itemsSkipped: 0,
        categories: [],
        historyEntry: null,
      };
    }

    if (this.busy) {
      return {
        ok: false,
        status: 'cancelled',
        code: 'BUSY',
        message: 'Another maintenance operation is already running.',
        bytesBefore: 0,
        bytesAfter: 0,
        bytesReclaimed: 0,
        itemsRemoved: 0,
        itemsSkipped: 0,
        categories: [],
        historyEntry: null,
      };
    }

    this.busy = true;
    const controller = new AbortController();
    this.activeController = controller;

    const task = (async (): Promise<MaintenanceCleanupResult> => {
      try {
        const dirs = await this.runner.getTargetDirs();
        const results: MaintenanceCleanupCategoryResult[] = [];
        let totalBefore = 0;
        let totalAfter = 0;
        let totalRemoved = 0;
        let totalSkipped = 0;
        let anyFailed = false;
        let anyPartial = false;

        const dirForCategory: Partial<Record<MaintenanceCategoryId, { label: string; paths: string[] }>> = {
          'user-temp': { label: 'User Temporary Files', paths: dirs.userTemp },
          'browser-cache-chrome': { label: 'Chrome Cache (Safe Subset)', paths: dirs.chromeCache },
          'browser-cache-edge': { label: 'Edge Cache (Safe Subset)', paths: dirs.edgeCache },
          'browser-cache-firefox': { label: 'Firefox Cache (Safe Subset)', paths: dirs.firefoxCache },
        };

        for (const catId of request.categoryIds) {
          if (controller.signal.aborted) {
            anyPartial = true;
            break;
          }

          if (catId === 'recycle-bin') {
            if (this.platform !== 'win32') {
              anyPartial = true;
              results.push({
                id: 'recycle-bin',
                label: 'Recycle Bin',
                status: 'failed',
                itemsRemoved: 0,
                itemsSkipped: 0,
                bytesBefore: 0,
                bytesAfter: 0,
                bytesReclaimed: 0,
                message: 'Recycle Bin cleanup is available only on Windows.',
              });
              continue;
            }
            const beforeRes = await this.runner.inspectRecycleBin(controller.signal);
            const bytesBefore = Math.max(0, Math.floor(Number(beforeRes.data?.recycleBin?.estimatedBytes ?? 0)));
            const itemsBefore = Math.max(0, Math.floor(Number(beforeRes.data?.recycleBin?.itemCount ?? 0)));
            const emptyRes = await this.runner.emptyRecycleBin(controller.signal);
            const afterRes = await this.runner.inspectRecycleBin(controller.signal);
            const bytesAfter = emptyRes.ok
              ? Math.max(0, Math.floor(Number(afterRes.data?.recycleBin?.estimatedBytes ?? 0)))
              : bytesBefore;
            const reclaimed = Math.max(0, bytesBefore - bytesAfter);
            totalBefore += bytesBefore;
            totalAfter += bytesAfter;
            if (emptyRes.ok) {
              totalRemoved += itemsBefore;
            } else {
              anyFailed = true;
            }
            results.push({
              id: 'recycle-bin',
              label: 'Recycle Bin',
              status: emptyRes.ok ? 'completed' : 'failed',
              itemsRemoved: emptyRes.ok ? itemsBefore : 0,
              itemsSkipped: 0,
              bytesBefore,
              bytesAfter,
              bytesReclaimed: reclaimed,
              message: emptyRes.ok ? 'Recycle Bin emptied.' : emptyRes.message || 'Recycle Bin cleanup failed.',
            });
            continue;
          }

          const target = dirForCategory[catId];
          if (!target) continue;

          const before = await scanDirectoryStats(target.paths, this.platform, controller.signal);
          const cleaned = await cleanDirectoryContents(target.paths, this.platform, controller.signal);
          const after = await scanDirectoryStats(target.paths, this.platform, controller.signal);
          const reclaimed = Math.max(0, before.bytes - after.bytes, cleaned.bytesRemoved);

          totalBefore += before.bytes;
          totalAfter += after.bytes;
          totalRemoved += cleaned.itemsRemoved;
          totalSkipped += cleaned.itemsSkipped;
          if (cleaned.itemsSkipped > 0) anyPartial = true;

          results.push({
            id: catId,
            label: target.label,
            status: cleaned.itemsSkipped > 0 ? 'partial' : 'completed',
            itemsRemoved: cleaned.itemsRemoved,
            itemsSkipped: cleaned.itemsSkipped,
            bytesBefore: before.bytes,
            bytesAfter: after.bytes,
            bytesReclaimed: reclaimed,
            message:
              cleaned.itemsSkipped > 0
                ? `Removed ${cleaned.itemsRemoved} item(s); skipped ${cleaned.itemsSkipped} locked or protected item(s).`
                : `Removed ${cleaned.itemsRemoved} item(s).`,
          });
        }

        const totalReclaimed = Math.max(0, totalBefore - totalAfter);
        const status: MaintenanceHistoryStatus = controller.signal.aborted
          ? 'cancelled'
          : anyFailed && totalRemoved === 0
            ? 'failed'
            : anyFailed || anyPartial
              ? 'partial'
              : 'completed';

        const summary = `Cleaned ${request.categoryIds.length} category(s): ${totalRemoved} removed, ${totalSkipped} skipped.`;
        const historyEntry = this.historyStore
          ? this.historyStore.append({
              actionType: 'cleanup',
              summary,
              itemsAffected: totalRemoved,
              bytesBefore: totalBefore,
              bytesAfter: totalAfter,
              bytesReclaimed: totalReclaimed,
              status,
              details: {
                categories: results.map((r) => ({
                  id: r.id,
                  status: r.status,
                  itemsRemoved: r.itemsRemoved,
                  itemsSkipped: r.itemsSkipped,
                  bytesReclaimed: r.bytesReclaimed,
                })),
              },
            })
          : null;

        return {
          ok: status !== 'failed' && status !== 'cancelled',
          status,
          code: status === 'cancelled' ? 'CANCELLED' : 'OK',
          message: summary,
          bytesBefore: totalBefore,
          bytesAfter: totalAfter,
          bytesReclaimed: totalReclaimed,
          itemsRemoved: totalRemoved,
          itemsSkipped: totalSkipped,
          categories: results,
          historyEntry,
        };
      } finally {
        if (this.activeController === controller) {
          this.activeController = null;
        }
        this.busy = false;
      }
    })();

    this.pendingOps.add(task);
    task.finally(() => this.pendingOps.delete(task)).catch(() => {});
    return task;
  }

  async openTool(toolId: MaintenanceToolId): Promise<ActionResult> {
    if (this.platform !== 'win32') {
      return {
        ok: false,
        code: 'WINDOWS_ONLY',
        message: 'This Windows maintenance utility is available only on Windows.',
      };
    }

    switch (toolId) {
      case 'open-disk-cleanup': {
        const res = await this.runner.execPinned(resolveSystem32Executable('cleanmgr.exe'), []);
        return res.ok
          ? { ok: true, message: 'Opened Windows Disk Cleanup.' }
          : { ok: false, code: 'EXEC_FAILED', message: res.message || 'Could not launch Disk Cleanup.' };
      }
      case 'open-storage-sense': {
        const res = await this.runner.openSettingsUri('ms-settings:storagesense');
        return res.ok
          ? { ok: true, message: 'Opened Windows Storage Sense settings.' }
          : { ok: false, code: 'EXEC_FAILED', message: res.message || 'Could not open Storage Sense.' };
      }
      case 'open-defrag-optimize': {
        const res = await this.runner.execPinned(resolveSystem32Executable('dfrgui.exe'), []);
        return res.ok
          ? { ok: true, message: 'Opened Optimize Drives.' }
          : { ok: false, code: 'EXEC_FAILED', message: res.message || 'Could not open Optimize Drives.' };
      }
      case 'open-windows-security': {
        try {
          const { shell } = await import('electron');
          await shell.openExternal('windowsdefender:');
          return { ok: true, message: 'Opened Windows Security.' };
        } catch {
          return { ok: false, code: 'EXEC_FAILED', message: 'Could not open Windows Security.' };
        }
      }
      case 'open-resource-monitor': {
        const res = await this.runner.execPinned(resolveSystem32Executable('resmon.exe'), []);
        return res.ok
          ? { ok: true, message: 'Opened Windows Resource Monitor.' }
          : { ok: false, code: 'EXEC_FAILED', message: res.message || 'Could not open Resource Monitor.' };
      }
    }
  }
}
