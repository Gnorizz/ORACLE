import { performance } from 'node:perf_hooks';
import {
  isFilesystemRootPath,
  isPathWithinBase,
  normalizePathForComparison,
} from '../../security/validators.js';
import { runAllowlistedPowerShellQuery } from '../system/powershell.js';
import type { OracleLogger } from '../../main/logger';
import type {
  ApplicationsDiscoverySnapshot,
  InstalledApplicationInfo,
  ApplicationCategory,
  ApplicationScope,
  ProcessDiscoverySnapshot,
  ProcessInfo,
} from '../../../src/types/oracle';

import type { ApplicationServerMetadata } from './actions.js';

export const APPLICATIONS_REFRESH_INTERVAL_MS = 60_000;
export const APPLICATIONS_MAX_ITEMS = 500;

export interface ApplicationsMonitorServiceOptions {
  logger?: OracleLogger;
  platform?: NodeJS.Platform;
  queryApps?: (signal?: AbortSignal) => Promise<{ ok: boolean; data: any; message?: string }>;
  getProcessSnapshot?: () => Promise<ProcessDiscoverySnapshot> | ProcessDiscoverySnapshot;
  nowMs?: () => number;
}

const GENERIC_SYSTEM_ROOT_SUFFIXES_WIN32 = new Set([
  'program files',
  'program files (x86)',
  'programdata',
  'windows',
  'windows\\system32',
  'windows\\syswow64',
  'users',
]);

function cleanString(value: unknown, maxLen = 250): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  return trimmed.slice(0, maxLen);
}

function isUsableInstallLocation(
  installLocation: string | null,
  platform: NodeJS.Platform
): installLocation is string {
  if (!installLocation) return false;
  const trimmed = installLocation.trim();
  if (trimmed.length < 4) return false;
  if (isFilesystemRootPath(trimmed, platform)) return false;

  const norm = normalizePathForComparison(trimmed, platform);
  if (platform === 'win32') {
    // Reject bare top-level generic directories like C:\Program Files or C:\Windows
    const driveStripped = norm.replace(/^[a-z]:\\/, '');
    if (GENERIC_SYSTEM_ROOT_SUFFIXES_WIN32.has(driveStripped)) {
      return false;
    }
    return /^[a-z]:\\/.test(norm) || /^\\\\[^\\]+\\[^\\]+/.test(norm);
  }
  return norm.startsWith('/') && norm !== '/' && norm.split('/').filter(Boolean).length >= 2;
}

export function classifyApplicationCategory(name: string, publisher: string | null): ApplicationCategory {
  const n = name.toLowerCase();
  const p = (publisher ?? '').toLowerCase();
  const combined = `${n} ${p}`;

  if (
    combined.includes('game') ||
    combined.includes('steam') ||
    combined.includes('epic games') ||
    combined.includes('riot games') ||
    combined.includes('minecraft') ||
    combined.includes('electronic arts') ||
    combined.includes('ubisoft')
  ) {
    return 'Games';
  }

  if (
    combined.includes('visual studio') ||
    combined.includes('vscode') ||
    /\bgit\b/.test(combined) ||
    combined.includes('node.js') ||
    combined.includes('python') ||
    combined.includes('intellij') ||
    combined.includes('docker') ||
    combined.includes('postman') ||
    combined.includes('compiler') ||
    /\bsdk\b/.test(combined)
  ) {
    return 'Development Tools';
  }

  // Classify desktop productivity/communication/browser apps BEFORE broad vendor keywords
  // (e.g. Microsoft Word, Microsoft Excel, Microsoft Edge, Microsoft Teams).
  if (
    combined.includes('browser') ||
    combined.includes('chrome') ||
    combined.includes('firefox') ||
    /\bedge\b/.test(combined) ||
    combined.includes('discord') ||
    combined.includes('slack') ||
    /\bteams\b/.test(combined) ||
    /\bzoom\b/.test(combined) ||
    combined.includes('office') ||
    /\bword\b/.test(combined) ||
    /\bexcel\b/.test(combined) ||
    combined.includes('powerpoint') ||
    combined.includes('outlook') ||
    combined.includes('onenote') ||
    combined.includes('spotify') ||
    /\bvlc\b/.test(combined) ||
    combined.includes('media') ||
    combined.includes('player') ||
    combined.includes('reader')
  ) {
    return 'Desktop Applications';
  }

  if (
    combined.includes('driver') ||
    combined.includes('runtime') ||
    combined.includes('redis') ||
    combined.includes('postgresql') ||
    combined.includes('mysql') ||
    combined.includes('service') ||
    combined.includes('utility') ||
    combined.includes('tool') ||
    combined.includes('hardware') ||
    combined.includes('intel') ||
    combined.includes('nvidia') ||
    /\bamd\b/.test(combined) ||
    combined.includes('microsoft') ||
    combined.includes('windows')
  ) {
    return 'System Utilities';
  }

  return 'Other';
}

function normalizeInstallDate(value: unknown): string | null {
  const raw = cleanString(value, 32);
  if (!raw) return null;
  // Windows Uninstall registry InstallDate is typically YYYYMMDD
  const compact = raw.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    return `${compact[1]}-${compact[2]}-${compact[3]}`;
  }
  const iso = raw.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  return raw;
}

export function normalizeInstalledApplications(rawPayload: any): {
  applications: InstalledApplicationInfo[];
  warnings: string[];
  serverMetadata: Map<string, ApplicationServerMetadata>;
} {
  const warnings: string[] = [];
  if (rawPayload && Array.isArray(rawPayload.warnings)) {
    for (const w of rawPayload.warnings) {
      const msg = cleanString(w);
      if (msg) warnings.push(msg);
    }
  }

  const rawList = Array.isArray(rawPayload?.applications) ? rawPayload.applications : [];
  const apps: InstalledApplicationInfo[] = [];
  const serverMetadata = new Map<string, ApplicationServerMetadata>();
  const seenIds = new Set<string>();
  const seenCompositeKeys = new Set<string>();

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const name = cleanString(item.name, 160);
    if (!name) continue;

    const publisher = cleanString(item.publisher, 120);
    const version = cleanString(item.version, 64);
    const installLocation = cleanString(item.installLocation, 300);
    const scope: ApplicationScope = item.scope === 'user' ? 'user' : 'system';
    const source: 'registry' | 'msix' =
      item.source === 'msix' || item.registryKey === 'AppxPackage' ? 'msix' : 'registry';
    const registryHint = cleanString(item.registryKey, 200) ?? '';
    const installDate = normalizeInstallDate(item.installDate);
    const sizeKb =
      typeof item.estimatedSizeKb === 'number' && Number.isFinite(item.estimatedSizeKb) && item.estimatedSizeKb >= 0
        ? Math.round(item.estimatedSizeKb)
        : null;
    const estimatedSizeBytes = sizeKb !== null ? sizeKb * 1024 : null;
    const packageFamilyName = cleanString(item.packageFamilyName, 200);
    const packageFullName = cleanString(item.packageFullName, 260);
    const hasUninstall = source === 'msix' ? true : item.hasUninstall === true;
    const hasModify = source === 'registry' && item.hasModify === true;

    const compositeKey = [
      source,
      scope,
      name.toLowerCase(),
      (publisher ?? '').toLowerCase(),
      (version ?? '').toLowerCase(),
      registryHint.toLowerCase(),
    ].join('|');
    if (seenCompositeKeys.has(compositeKey)) {
      continue;
    }
    seenCompositeKeys.add(compositeKey);

    const category = classifyApplicationCategory(name, publisher);

    const safeNameId = name
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    let id = `app-${safeNameId || 'software'}`;
    if (seenIds.has(id)) {
      let suffix = 2;
      while (seenIds.has(`${id}-${suffix}`)) suffix += 1;
      id = `${id}-${suffix}`;
    }
    seenIds.add(id);

    const canLaunch =
      (source === 'msix' && Boolean(packageFamilyName)) ||
      (source === 'registry' && Boolean(installLocation));

    apps.push({
      id,
      name,
      publisher,
      version,
      installLocation,
      scope,
      category,
      installDate,
      estimatedSizeBytes,
      source,
      running: false,
      activePids: [],
      cpuUsagePercent: null,
      memoryUsageBytes: null,
      uninstallAvailable: hasUninstall,
      modifyAvailable: hasModify,
      canLaunch,
      uninstallKind: source === 'msix' ? 'msix' : hasUninstall ? 'win32' : 'settings-only',
      registryKey: registryHint || null,
      packageFamilyName,
    });

    serverMetadata.set(id, {
      id,
      name,
      source,
      scope,
      installLocation,
      registryKey: registryHint || null,
      packageFamilyName,
      packageFullName,
      hasUninstall,
      hasModify,
    });
  }

  apps.sort((a, b) => a.name.localeCompare(b.name));
  return { applications: apps, warnings, serverMetadata };
}

/**
 * Associates running processes with installed applications strictly by verified
 * canonical executable-path containment within a usable installLocation.
 * Each PID is attributed to at most one application (deepest/most specific path match)
 * to eliminate CPU and memory double-counting across overlapping entries.
 */
export function associateProcessesWithApplications(
  applications: InstalledApplicationInfo[],
  processes: ProcessInfo[],
  platform: NodeJS.Platform = process.platform
): void {
  // Reset any prior attribution before computing fresh correlation
  for (const app of applications) {
    app.running = false;
    app.activePids = [];
    app.cpuUsagePercent = null;
    app.memoryUsageBytes = null;
  }

  const eligibleApps = applications
    .filter((app) => isUsableInstallLocation(app.installLocation, platform))
    .map((app) => ({
      app,
      normalizedBase: normalizePathForComparison(app.installLocation!, platform),
    }));

  if (eligibleApps.length === 0 || processes.length === 0) {
    return;
  }

  const matchedByApp = new Map<string, ProcessInfo[]>();
  const seenPids = new Set<number>();

  for (const proc of processes) {
    if (!proc || typeof proc.pid !== 'number' || !Number.isInteger(proc.pid) || proc.pid <= 0) {
      continue;
    }
    if (seenPids.has(proc.pid)) continue;
    if (!proc.executablePath || typeof proc.executablePath !== 'string') continue;

    const trimmedExec = proc.executablePath.trim();
    if (!trimmedExec) continue;

    let bestMatch: { app: InstalledApplicationInfo; baseLen: number } | null = null;
    for (const candidate of eligibleApps) {
      if (isPathWithinBase(trimmedExec, candidate.app.installLocation!, platform)) {
        const baseLen = candidate.normalizedBase.length;
        if (!bestMatch || baseLen > bestMatch.baseLen) {
          bestMatch = { app: candidate.app, baseLen };
        }
      }
    }

    if (bestMatch) {
      seenPids.add(proc.pid);
      const list = matchedByApp.get(bestMatch.app.id);
      if (list) {
        list.push(proc);
      } else {
        matchedByApp.set(bestMatch.app.id, [proc]);
      }
    }
  }

  for (const app of applications) {
    const matched = matchedByApp.get(app.id);
    if (!matched || matched.length === 0) continue;

    app.running = true;
    app.activePids = matched.map((p) => p.pid).sort((a, b) => a - b);

    const hasCpu = matched.some((p) => typeof p.cpuUsagePercent === 'number' && Number.isFinite(p.cpuUsagePercent));
    if (hasCpu) {
      const totalCpu = matched.reduce((sum, p) => sum + (p.cpuUsagePercent ?? 0), 0);
      app.cpuUsagePercent = Math.round(totalCpu * 10) / 10;
    }

    const hasMem = matched.some((p) => typeof p.workingSetBytes === 'number' && Number.isFinite(p.workingSetBytes));
    if (hasMem) {
      const totalMem = matched.reduce((sum, p) => sum + (p.workingSetBytes ?? 0), 0);
      app.memoryUsageBytes = totalMem > 0 ? totalMem : 0;
    }
  }
}

export class ApplicationsMonitorService {
  private readonly logger?: OracleLogger;
  private readonly platform: NodeJS.Platform;
  private readonly queryApps: (signal?: AbortSignal) => Promise<{ ok: boolean; data: any; message?: string }>;
  private readonly getProcessSnapshot?: () => Promise<ProcessDiscoverySnapshot> | ProcessDiscoverySnapshot;
  private readonly nowMs: () => number;

  private shuttingDown = false;
  private activeController: AbortController | null = null;
  private cachedSnapshot: ApplicationsDiscoverySnapshot | null = null;
  private inFlightScan: Promise<ApplicationsDiscoverySnapshot> | null = null;
  private lastScanMono = -Infinity;

  constructor(options: ApplicationsMonitorServiceOptions = {}) {
    this.logger = options.logger;
    this.platform = options.platform ?? process.platform;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.getProcessSnapshot = options.getProcessSnapshot;
    this.queryApps =
      options.queryApps ??
      (async (signal?: AbortSignal) => {
        if (this.platform !== 'win32') {
          return { ok: false, data: null, message: 'Applications discovery is available only on Windows.' };
        }
        return runAllowlistedPowerShellQuery(
          'applications-list',
          12_000,
          4 * 1024 * 1024,
          { signal }
        );
      });
  }

  beginShutdown(): void {
    this.shuttingDown = true;
    this.activeController?.abort();
  }

  private serverMetadataMap = new Map<string, ApplicationServerMetadata>();

  getServerMetadata(appId: string): ApplicationServerMetadata | null {
    return this.serverMetadataMap.get(appId) ?? null;
  }

  getApplicationInfo(appId: string): InstalledApplicationInfo | null {
    return this.cachedSnapshot?.applications.find((a) => a.id === appId) ?? null;
  }

  async drainPendingOperations(): Promise<void> {
    if (this.inFlightScan) {
      await Promise.allSettled([this.inFlightScan]);
    }
  }

  async getSnapshot(options?: { forceRefresh?: boolean }): Promise<ApplicationsDiscoverySnapshot> {
    if (this.shuttingDown) {
      return (
        this.cachedSnapshot ?? {
          available: false,
          running: false,
          runtime: 'electron',
          collectedAt: null,
          reason: 'Applications inspection unavailable while application shutdown is in progress.',
          warnings: [],
          totalCount: 0,
          truncated: false,
          applications: [],
        }
      );
    }

    const force = Boolean(options?.forceRefresh);
    if (!force && this.cachedSnapshot && performance.now() - this.lastScanMono < APPLICATIONS_REFRESH_INTERVAL_MS) {
      return this.cachedSnapshot;
    }

    if (this.inFlightScan) {
      return this.inFlightScan;
    }

    const controller = new AbortController();
    this.activeController = controller;

    const work = (async (): Promise<ApplicationsDiscoverySnapshot> => {
      const wallMs = this.nowMs();
      const collectedAt = new Date(wallMs).toISOString();

      const result = await this.queryApps(controller.signal);
      if (this.shuttingDown || controller.signal.aborted) {
        return {
          available: false,
          running: false,
          runtime: 'electron',
          collectedAt,
          reason: 'Application shutdown in progress.',
          warnings: [],
          totalCount: 0,
          truncated: false,
          applications: [],
        };
      }

      if (!result.ok || !result.data) {
        const fallbackApps = this.cachedSnapshot?.applications ?? [];
        const fallbackTotal = this.cachedSnapshot?.totalCount ?? fallbackApps.length;
        const fallbackTruncated = this.cachedSnapshot?.truncated ?? false;
        this.logger?.warn('applications', `Application inventory query failed: ${result.message ?? 'unknown error'}`);
        return {
          available: false,
          running: false,
          runtime: 'electron',
          collectedAt,
          reason: result.message || 'Registry discovery query failed.',
          warnings: [result.message || 'Registry query failed'],
          totalCount: fallbackTotal,
          truncated: fallbackTruncated,
          applications: fallbackApps,
        };
      }

      const normalized = normalizeInstalledApplications(result.data);
      let runningProcesses: ProcessDiscoverySnapshot | null = null;
      if (this.getProcessSnapshot) {
        try {
          runningProcesses = await this.getProcessSnapshot();
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Process snapshot unavailable during correlation.';
          normalized.warnings.push(`Process correlation skipped: ${msg}`);
        }
      }

      if (this.shuttingDown || controller.signal.aborted) {
        return {
          available: false,
          running: false,
          runtime: 'electron',
          collectedAt,
          reason: 'Application shutdown in progress.',
          warnings: [],
          totalCount: 0,
          truncated: false,
          applications: [],
        };
      }

      associateProcessesWithApplications(
        normalized.applications,
        runningProcesses?.processes ?? [],
        this.platform
      );

      const totalCount = normalized.applications.length;
      const truncated = totalCount > APPLICATIONS_MAX_ITEMS;
      const limitedApps = normalized.applications.slice(0, APPLICATIONS_MAX_ITEMS);

      const snapshot: ApplicationsDiscoverySnapshot = {
        available: true,
        running: true,
        runtime: 'electron',
        collectedAt,
        warnings: normalized.warnings,
        totalCount,
        truncated,
        applications: limitedApps,
      };

      this.serverMetadataMap = normalized.serverMetadata;
      this.cachedSnapshot = snapshot;
      this.lastScanMono = performance.now();
      return snapshot;
    })();

    this.inFlightScan = work;
    try {
      return await work;
    } finally {
      if (this.inFlightScan === work) {
        this.inFlightScan = null;
      }
      if (this.activeController === controller) {
        this.activeController = null;
      }
    }
  }
}
