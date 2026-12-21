import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import type {
  StartupBackupRecord,
  StartupCategory,
  StartupDiscoverySnapshot,
  StartupEntryInfo,
  StartupScope,
  StartupSourceKind,
  StartupToggleRequest,
  StartupToggleResult,
} from '../../../src/types/oracle';
import type { OracleLogger } from '../../main/logger';
import { runAllowlistedPowerShellQuery, type PowerShellQueryResult } from '../system/powershell.js';
import { resolveSystem32Executable } from '../system/windowsPaths.js';

export interface RawStartupListPayload {
  capturedAt?: string;
  entries?: Array<{
    name?: unknown;
    command?: unknown;
    location?: unknown;
    scope?: unknown;
    sourceKind?: unknown;
    enabled?: unknown;
  }>;
  warnings?: unknown[];
}

export interface StartupBackupStore {
  list: () => StartupBackupRecord[];
  get: (entryId: string) => StartupBackupRecord | null;
  upsert: (input: Omit<StartupBackupRecord, 'updatedAt'>) => StartupBackupRecord;
  remove: (entryId: string) => void;
}

export interface StartupRunnerAdapter {
  queryEntries: (signal?: AbortSignal) => Promise<PowerShellQueryResult<RawStartupListPayload>>;
  setStartupApprovedState: (
    entry: StartupEntryInfo,
    enabled: boolean,
    signal?: AbortSignal
  ) => Promise<{ ok: boolean; accessDenied?: boolean; message?: string }>;
  checkFileExists: (filePath: string) => boolean;
}

export function extractExecutablePath(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed) return null;

  // Quoted executable path: "C:\Program Files\App\app.exe" --flag
  if (trimmed.startsWith('"')) {
    const endQuote = trimmed.indexOf('"', 1);
    if (endQuote > 1) {
      return trimmed.slice(1, endQuote).trim() || null;
    }
  }

  // Unquoted path ending in .exe/.lnk/.bat/.cmd/.vbs/.msc
  const match = trimmed.match(/^(.+?\.(?:exe|lnk|bat|cmd|vbs|ps1|msc))(?:\s|$)/i);
  if (match && match[1]) {
    return match[1].trim();
  }

  // Fallback to first whitespace-delimited token
  const firstToken = trimmed.split(/\s+/)[0];
  return firstToken || null;
}

export function inferStartupCategory(name: string, command: string): StartupCategory {
  const hay = `${name} ${command}`.toLowerCase();
  if (/defender|security|antivirus|malware|bitdefender|norton|kaspersky|1password|bitwarden|keepass/.test(hay)) {
    return 'Security';
  }
  if (/teams|slack|discord|zoom|skype|telegram|whatsapp|signal|outlook|thunderbird/.test(hay)) {
    return 'Communication';
  }
  if (/code|vscode|docker|git|node|jetbrains|python|postgres|sql|postman|wsl|terminal/.test(hay)) {
    return 'Development';
  }
  if (/nvidia|amd|intel|realtek|logitech|razer|corsair|synaptics|hp |dell |lenovo|asus|driver|audio|bluetooth/.test(hay)) {
    return 'Hardware & Drivers';
  }
  if (/spotify|steam|epic|gog|riot|battle\.net|ubisoft|vlc|obs|itunes|plex|xbox/.test(hay)) {
    return 'Media & Gaming';
  }
  if (/onedrive|dropbox|google drive|icloud|notion|obsidian|evernote|office|adobe|acrobat|grammarly/.test(hay)) {
    return 'Productivity';
  }
  if (/powertoys|everything|autohotkey|7-zip|sharex|f\.lux|clipboard|winget|update|helper|tray/.test(hay)) {
    return 'System Utilities';
  }
  return 'Other';
}

export function inferStartupPublisher(name: string, command: string): string | null {
  const hay = `${name} ${command}`.toLowerCase();
  if (hay.includes('\\microsoft\\') || /onedrive|teams|edge|windows security/.test(hay)) return 'Microsoft';
  if (hay.includes('\\google\\')) return 'Google';
  if (hay.includes('\\adobe\\')) return 'Adobe';
  if (hay.includes('\\nvidia')) return 'NVIDIA';
  if (hay.includes('\\intel\\')) return 'Intel';
  if (hay.includes('\\amd\\')) return 'AMD';
  if (hay.includes('\\realtek\\')) return 'Realtek';
  if (hay.includes('\\logitech\\') || hay.includes('\\lghub\\')) return 'Logitech';
  if (hay.includes('\\valve\\') || hay.includes('\\steam\\')) return 'Valve';
  if (hay.includes('\\discord\\')) return 'Discord Inc.';
  if (hay.includes('\\spotify\\')) return 'Spotify';
  if (hay.includes('\\docker\\')) return 'Docker Inc.';
  if (hay.includes('\\jetbrains\\')) return 'JetBrains';
  return null;
}

export function buildStartupEntryId(
  scope: StartupScope,
  sourceKind: StartupSourceKind,
  location: string,
  name: string
): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${scope}|${sourceKind}|${location.toLowerCase()}|${name.toLowerCase()}`)
    .digest('hex')
    .slice(0, 16);
  return `su-${hash}`;
}

function getStartupApprovedRegistryKey(entry: StartupEntryInfo): string | null {
  if (entry.sourceKind === 'registry-run' && entry.scope === 'user') {
    return 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
  }
  if (entry.sourceKind === 'registry-run' && entry.scope === 'system') {
    return 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
  }
  if (entry.sourceKind === 'registry-run32' && entry.scope === 'system') {
    return 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run32';
  }
  if (entry.sourceKind === 'startup-folder' && entry.scope === 'user') {
    return 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder';
  }
  if (entry.sourceKind === 'startup-folder' && entry.scope === 'system') {
    return 'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\StartupFolder';
  }
  return null;
}

function buildStartupApprovedHex(enabled: boolean): string {
  // 12-byte Windows StartupApproved binary value (02=enabled, 03=disabled followed by 11 zero bytes)
  return enabled ? '020000000000000000000000' : '030000000000000000000000';
}

function defaultWindowsRunner(): StartupRunnerAdapter {
  return {
    queryEntries(signal) {
      return runAllowlistedPowerShellQuery<RawStartupListPayload>('startup-list', 8000, 1024 * 1024, { signal });
    },
    setStartupApprovedState(entry, enabled, signal) {
      return new Promise((resolve) => {
        if (process.platform !== 'win32') {
          resolve({ ok: false, message: 'Startup entry modification is available only on Windows.' });
          return;
        }
        const regKey = getStartupApprovedRegistryKey(entry);
        if (!regKey) {
          resolve({ ok: false, message: 'Unsupported startup entry source.' });
          return;
        }
        const valueName =
          entry.sourceKind === 'startup-folder' && entry.executablePath
            ? entry.executablePath.split(/[\\/]/).pop() || entry.name
            : entry.name;
        if (/[\x00-\x1f\x7f]/.test(valueName) || valueName.length > 256) {
          resolve({ ok: false, message: 'Startup entry name contains invalid characters.' });
          return;
        }
        const regExe = resolveSystem32Executable('reg.exe');
        const hexData = buildStartupApprovedHex(enabled);
        const child = execFile(
          regExe,
          ['add', regKey, '/v', valueName, '/t', 'REG_BINARY', '/d', hexData, '/f'],
          { windowsHide: true, timeout: 6000 },
          (err, _stdout, stderr) => {
            if (err) {
              const errText = `${err.message} ${stderr || ''}`.toLowerCase();
              const accessDenied = errText.includes('access is denied') || errText.includes('eperm') || errText.includes('eacces');
              resolve({
                ok: false,
                accessDenied,
                message: accessDenied
                  ? 'Administrator privileges are required to modify this system-wide startup entry.'
                  : 'Unable to update Windows startup state.',
              });
              return;
            }
            resolve({ ok: true });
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
      });
    },
    checkFileExists(filePath) {
      try {
        return fs.existsSync(filePath);
      } catch {
        return false;
      }
    },
  };
}

export class StartupManagerService {
  private readonly runner: StartupRunnerAdapter;
  private readonly backupStore: StartupBackupStore | null;
  private readonly logger?: OracleLogger;
  private readonly platform: NodeJS.Platform;
  private lastSnapshot: StartupDiscoverySnapshot | null = null;
  private entryMap = new Map<string, StartupEntryInfo>();
  private inFlightToggle = false;
  private shuttingDown = false;
  private activeControllers = new Set<AbortController>();
  private pendingOps = new Set<Promise<unknown>>();

  constructor(options?: {
    runner?: StartupRunnerAdapter;
    backupStore?: StartupBackupStore | null;
    logger?: OracleLogger;
    platform?: NodeJS.Platform;
  }) {
    this.runner = options?.runner ?? defaultWindowsRunner();
    this.backupStore = options?.backupStore ?? null;
    this.logger = options?.logger;
    this.platform = options?.platform ?? process.platform;
  }

  private track<T>(promise: Promise<T>): Promise<T> {
    this.pendingOps.add(promise);
    promise.finally(() => this.pendingOps.delete(promise)).catch(() => {});
    return promise;
  }

  beginShutdown(): void {
    this.shuttingDown = true;
    for (const ctrl of this.activeControllers) {
      ctrl.abort();
    }
    this.activeControllers.clear();
  }

  async drainPendingOperations(): Promise<void> {
    if (this.pendingOps.size === 0) return;
    await Promise.allSettled(Array.from(this.pendingOps));
  }

  async getSnapshot(forceRefresh = false): Promise<StartupDiscoverySnapshot> {
    if (this.shuttingDown) {
      return (
        this.lastSnapshot ?? {
          available: false,
          runtime: 'electron',
          collectedAt: null,
          reason: 'Application shutdown is in progress.',
          warnings: [],
          totalCount: 0,
          enabledCount: 0,
          disabledCount: 0,
          missingTargetCount: 0,
          entries: [],
        }
      );
    }

    if (!forceRefresh && this.lastSnapshot) {
      return this.lastSnapshot;
    }

    if (this.platform !== 'win32') {
      const snapshot: StartupDiscoverySnapshot = {
        available: false,
        runtime: 'electron',
        collectedAt: new Date().toISOString(),
        reason: 'Windows Startup Manager discovery runs on Windows 10/11.',
        warnings: ['Non-Windows runtime detected; startup registry entries cannot be queried here.'],
        totalCount: 0,
        enabledCount: 0,
        disabledCount: 0,
        missingTargetCount: 0,
        entries: [],
      };
      this.lastSnapshot = snapshot;
      return snapshot;
    }

    const controller = new AbortController();
    this.activeControllers.add(controller);

    const task = (async (): Promise<StartupDiscoverySnapshot> => {
      try {
        const res = await this.runner.queryEntries(controller.signal);
        if (!res.ok || !res.data) {
          return {
            available: false,
            runtime: 'electron',
            collectedAt: new Date().toISOString(),
            reason: res.message || 'Unable to query Windows startup entries.',
            warnings: res.message ? [res.message] : [],
            totalCount: 0,
            enabledCount: 0,
            disabledCount: 0,
            missingTargetCount: 0,
            entries: [],
          };
        }

        const warnings: string[] = Array.isArray(res.data.warnings)
          ? res.data.warnings.filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
          : [];

        const backups = new Map<string, StartupBackupRecord>();
        if (this.backupStore) {
          for (const b of this.backupStore.list()) {
            backups.set(b.entryId, b);
          }
        }

        const entries: StartupEntryInfo[] = [];
        const nextMap = new Map<string, StartupEntryInfo>();
        const rawEntries = Array.isArray(res.data.entries) ? res.data.entries : [];

        for (const raw of rawEntries) {
          const name = typeof raw?.name === 'string' ? raw.name.trim() : '';
          const command = typeof raw?.command === 'string' ? raw.command.trim() : '';
          if (!name || !command) continue;

          const location = typeof raw?.location === 'string' ? raw.location.trim() : 'Unknown';
          const scope: StartupScope = raw?.scope === 'system' ? 'system' : 'user';
          const sourceKind: StartupSourceKind =
            raw?.sourceKind === 'registry-run32' || raw?.sourceKind === 'startup-folder'
              ? raw.sourceKind
              : 'registry-run';
          const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : true;

          const id = buildStartupEntryId(scope, sourceKind, location, name);
          const executablePath = extractExecutablePath(command);
          const hasEnvVar = executablePath ? /%[^%]+%/.test(executablePath) : false;
          const executableExists =
            executablePath && !hasEnvVar ? this.runner.checkFileExists(executablePath) : null;

          let warning: string | null = null;
          if (executableExists === false) {
            warning = 'Referenced executable or shortcut target could not be found on disk.';
          } else if (scope === 'system') {
            warning = 'System-wide entry; changing its state may require administrator privileges.';
          }

          const info: StartupEntryInfo = {
            id,
            name,
            command,
            executablePath,
            publisher: inferStartupPublisher(name, command),
            location,
            scope,
            sourceKind,
            category: inferStartupCategory(name, command),
            enabled,
            executableExists,
            warning,
            hasBackup: backups.has(id),
            requiresElevation: scope === 'system',
            impactNote: 'Not measured (Windows does not expose exact boot-time impact to standard queries).',
          };

          if (!nextMap.has(id)) {
            nextMap.set(id, info);
            entries.push(info);
          }
        }

        entries.sort((a, b) => a.name.localeCompare(b.name));
        this.entryMap = nextMap;

        const enabledCount = entries.filter((e) => e.enabled).length;
        const missingTargetCount = entries.filter((e) => e.executableExists === false).length;

        const snapshot: StartupDiscoverySnapshot = {
          available: true,
          runtime: 'electron',
          collectedAt: res.data.capturedAt ?? new Date().toISOString(),
          warnings,
          totalCount: entries.length,
          enabledCount,
          disabledCount: entries.length - enabledCount,
          missingTargetCount,
          entries,
        };
        this.lastSnapshot = snapshot;
        return snapshot;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unexpected startup discovery error.';
        this.logger?.error('startup', message);
        return {
          available: false,
          runtime: 'electron',
          collectedAt: new Date().toISOString(),
          reason: message,
          warnings: [message],
          totalCount: 0,
          enabledCount: 0,
          disabledCount: 0,
          missingTargetCount: 0,
          entries: [],
        };
      } finally {
        this.activeControllers.delete(controller);
      }
    })();

    return this.track(task);
  }

  async toggleEntry(request: StartupToggleRequest): Promise<StartupToggleResult> {
    if (this.shuttingDown) {
      return {
        ok: false,
        entryId: request.entryId,
        enabled: request.enabled,
        code: 'SHUTDOWN_IN_PROGRESS',
        message: 'Application shutdown is in progress.',
      };
    }

    if (this.platform !== 'win32') {
      return {
        ok: false,
        entryId: request.entryId,
        enabled: request.enabled,
        code: 'WINDOWS_ONLY',
        message: 'Modifying startup entries is available only on Windows.',
      };
    }

    if (this.inFlightToggle) {
      return {
        ok: false,
        entryId: request.entryId,
        enabled: request.enabled,
        code: 'BUSY',
        message: 'Another startup entry update is already in progress.',
      };
    }

    const entry = this.entryMap.get(request.entryId);
    if (!entry) {
      return {
        ok: false,
        entryId: request.entryId,
        enabled: request.enabled,
        code: 'NOT_FOUND',
        message: 'Startup entry was not found. Refresh the list and try again.',
      };
    }

    if (entry.scope === 'system' && !request.confirmed) {
      return {
        ok: false,
        entryId: entry.id,
        enabled: entry.enabled,
        code: 'CONFIRMATION_REQUIRED',
        message: 'Explicit confirmation is required before modifying a system-wide startup entry.',
      };
    }

    this.inFlightToggle = true;
    const controller = new AbortController();
    this.activeControllers.add(controller);

    const task = (async (): Promise<StartupToggleResult> => {
      try {
        // Preserve original value before disabling — never delete the registry entry itself.
        if (!request.enabled && this.backupStore) {
          this.backupStore.upsert({
            entryId: entry.id,
            originalName: entry.name,
            originalLocation: entry.location,
            originalValue: entry.command,
            scope: entry.scope,
            sourceKind: entry.sourceKind,
            disabledAt: new Date().toISOString(),
          });
        }

        const result = await this.runner.setStartupApprovedState(entry, request.enabled, controller.signal);
        if (!result.ok) {
          return {
            ok: false,
            entryId: entry.id,
            enabled: entry.enabled,
            code: result.accessDenied ? 'ACCESS_DENIED' : 'EXEC_FAILED',
            message: result.message || 'Could not update startup entry state.',
          };
        }

        if (request.enabled && this.backupStore) {
          this.backupStore.remove(entry.id);
        }

        const updated: StartupEntryInfo = {
          ...entry,
          enabled: request.enabled,
          hasBackup: !request.enabled && Boolean(this.backupStore),
        };
        this.entryMap.set(entry.id, updated);

        if (this.lastSnapshot) {
          const nextEntries = this.lastSnapshot.entries.map((e) => (e.id === entry.id ? updated : e));
          const enabledCount = nextEntries.filter((e) => e.enabled).length;
          this.lastSnapshot = {
            ...this.lastSnapshot,
            entries: nextEntries,
            enabledCount,
            disabledCount: nextEntries.length - enabledCount,
          };
        }

        return {
          ok: true,
          entryId: entry.id,
          enabled: request.enabled,
          code: 'OK',
          message: request.enabled
            ? `Enabled "${entry.name}" for Windows sign-in.`
            : `Disabled "${entry.name}" using Windows StartupApproved without deleting its entry.`,
        };
      } finally {
        this.activeControllers.delete(controller);
        this.inFlightToggle = false;
      }
    })();

    return this.track(task);
  }
}
