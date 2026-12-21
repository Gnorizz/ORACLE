import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import type {
  ApplicationActionRequest,
  ApplicationActionResult,
  InstalledApplicationInfo,
} from '../../../src/types/oracle';
import { assertAllowedSettingsUri, resolveWindowsRootExecutable } from '../system/windowsPaths.js';
import { resolveWindowsPowerShellPath } from '../system/powershell.js';

export interface ApplicationServerMetadata {
  id: string;
  name: string;
  source: 'registry' | 'msix';
  scope: 'system' | 'user';
  installLocation: string | null;
  registryKey: string | null;
  packageFamilyName: string | null;
  packageFullName: string | null;
  hasUninstall: boolean;
  hasModify: boolean;
}

export interface ApplicationActionsExecutor {
  openPath: (targetPath: string) => Promise<{ ok: boolean; message?: string }>;
  openSettingsUri: (uri: string) => Promise<{ ok: boolean; message?: string }>;
  launchMsixApp: (packageFamilyName: string) => Promise<{ ok: boolean; message?: string }>;
  removeMsixPackage: (packageFullName: string) => Promise<{ ok: boolean; accessDenied?: boolean; message?: string }>;
  findPrimaryExecutable: (installLocation: string, appName: string) => string | null;
  pathExists: (targetPath: string) => boolean;
}

function findExecutableCandidate(installLocation: string, appName: string): string | null {
  try {
    if (!fs.existsSync(installLocation)) return null;
    const stat = fs.statSync(installLocation);
    if (stat.isFile() && /\.exe$/i.test(installLocation)) return installLocation;
    if (!stat.isDirectory()) return null;

    const entries = fs.readdirSync(installLocation, { withFileTypes: true });
    const exes = entries
      .filter((e) => e.isFile() && /\.exe$/i.test(e.name))
      .map((e) => e.name)
      .filter((name) => !/unins|uninstall|setup|update|crashpad|helper|elevate|reporter/i.test(name));

    if (exes.length === 0) return null;

    const cleanName = appName.toLowerCase().replace(/[^a-z0-9]/g, '');
    const exactMatch = exes.find((name) => {
      const stem = name.replace(/\.exe$/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      return stem === cleanName || cleanName.includes(stem) || stem.includes(cleanName);
    });
    return path.join(installLocation, exactMatch ?? exes[0]);
  } catch {
    return null;
  }
}

function defaultExecutor(): ApplicationActionsExecutor {
  return {
    async openPath(targetPath) {
      const { shell } = await import('electron');
      const error = await shell.openPath(targetPath);
      return error ? { ok: false, message: error } : { ok: true };
    },
    async openSettingsUri(uri) {
      try {
        const { shell } = await import('electron');
        await shell.openExternal(assertAllowedSettingsUri(uri));
        return { ok: true };
      } catch {
        return { ok: false, message: 'Could not open Windows Installed Apps settings.' };
      }
    },
    launchMsixApp(packageFamilyName) {
      return new Promise((resolve) => {
        if (!/^[a-zA-Z0-9._-]+$/.test(packageFamilyName)) {
          resolve({ ok: false, message: 'Invalid package family identifier.' });
          return;
        }
        const explorerExe = resolveWindowsRootExecutable('explorer.exe');
        execFile(explorerExe, [`shell:AppsFolder\\${packageFamilyName}!App`], { windowsHide: false, timeout: 6000 }, (err) => {
          resolve(err ? { ok: false, message: 'Unable to launch Microsoft Store application.' } : { ok: true });
        });
      });
    },
    removeMsixPackage(packageFullName) {
      return new Promise((resolve) => {
        // Strict allowlist regex for Appx PackageFullName — prevents any command injection
        if (!/^[a-zA-Z0-9._-]+$/.test(packageFullName)) {
          resolve({ ok: false, message: 'Package identifier failed validation.' });
          return;
        }
        const psPath = resolveWindowsPowerShellPath();
        const command = `Remove-AppxPackage -Package '${packageFullName}' -ErrorAction Stop`;
        execFile(
          psPath,
          ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', command],
          { windowsHide: true, timeout: 25_000 },
          (err, _stdout, stderr) => {
            if (err) {
              const text = `${err.message} ${stderr || ''}`.toLowerCase();
              const accessDenied = text.includes('access is denied') || text.includes('requires elevation');
              resolve({
                ok: false,
                accessDenied,
                message: accessDenied
                  ? 'Administrator privileges are required to remove this package.'
                  : 'Windows could not uninstall this package automatically.',
              });
            } else {
              resolve({ ok: true });
            }
          }
        );
      });
    },
    findPrimaryExecutable: findExecutableCandidate,
    pathExists: (targetPath) => {
      try {
        return fs.existsSync(targetPath);
      } catch {
        return false;
      }
    },
  };
}

export class ApplicationActionsService {
  private readonly executor: ApplicationActionsExecutor;
  private readonly platform: NodeJS.Platform;
  private readonly metadataLookup: (appId: string) => ApplicationServerMetadata | null;
  private readonly appLookup: (appId: string) => InstalledApplicationInfo | null;
  private inFlight = false;
  private shuttingDown = false;

  constructor(options: {
    metadataLookup: (appId: string) => ApplicationServerMetadata | null;
    appLookup?: (appId: string) => InstalledApplicationInfo | null;
    executor?: ApplicationActionsExecutor;
    platform?: NodeJS.Platform;
  }) {
    this.metadataLookup = options.metadataLookup;
    this.appLookup = options.appLookup ?? (() => null);
    this.executor = options.executor ?? defaultExecutor();
    this.platform = options.platform ?? process.platform;
  }

  beginShutdown(): void {
    this.shuttingDown = true;
  }

  async performAction(request: ApplicationActionRequest): Promise<ApplicationActionResult> {
    if (this.shuttingDown) {
      return {
        ok: false,
        appId: request.appId,
        action: request.action,
        code: 'SHUTDOWN_IN_PROGRESS',
        message: 'Application shutdown is in progress.',
      };
    }

    const meta = this.metadataLookup(request.appId);
    const appInfo = this.appLookup(request.appId);
    if (!meta) {
      return {
        ok: false,
        appId: request.appId,
        action: request.action,
        code: 'NOT_FOUND',
        message: 'Application entry was not found in the current inventory. Refresh Applications and try again.',
      };
    }

    if ((request.action === 'uninstall' || request.action === 'modify') && !request.confirmed) {
      return {
        ok: false,
        appId: request.appId,
        action: request.action,
        code: 'CONFIRMATION_REQUIRED',
        message: `Explicit confirmation is required to ${request.action} "${meta.name}".`,
      };
    }

    if (this.platform !== 'win32') {
      return {
        ok: false,
        appId: request.appId,
        action: request.action,
        code: 'WINDOWS_ONLY',
        message: `Application "${request.action}" actions are available only on Windows.`,
      };
    }

    if (this.inFlight) {
      return {
        ok: false,
        appId: request.appId,
        action: request.action,
        code: 'BUSY',
        message: 'Another application action is currently running.',
      };
    }

    this.inFlight = true;
    try {
      switch (request.action) {
        case 'open-settings': {
          const res = await this.executor.openSettingsUri('ms-settings:appsfeatures');
          return res.ok
            ? {
                ok: true,
                appId: request.appId,
                action: request.action,
                code: 'OK',
                message: 'Opened Windows Installed Apps settings.',
              }
            : {
                ok: false,
                appId: request.appId,
                action: request.action,
                code: 'EXEC_FAILED',
                message: res.message || 'Could not open Windows Installed Apps settings.',
              };
        }
        case 'open-location': {
          const loc = meta.installLocation ?? appInfo?.installLocation;
          if (!loc || !this.executor.pathExists(loc)) {
            return {
              ok: false,
              appId: request.appId,
              action: request.action,
              code: 'UNSUPPORTED',
              message: 'Install location is not recorded or does not exist on disk.',
            };
          }
          const res = await this.executor.openPath(loc);
          return res.ok
            ? {
                ok: true,
                appId: request.appId,
                action: request.action,
                code: 'OK',
                message: `Opened install folder for "${meta.name}".`,
              }
            : {
                ok: false,
                appId: request.appId,
                action: request.action,
                code: 'EXEC_FAILED',
                message: res.message || 'Could not open install folder.',
              };
        }
        case 'open': {
          if (meta.source === 'msix' && meta.packageFamilyName) {
            const res = await this.executor.launchMsixApp(meta.packageFamilyName);
            return res.ok
              ? {
                  ok: true,
                  appId: request.appId,
                  action: request.action,
                  code: 'OK',
                  message: `Launched "${meta.name}".`,
                }
              : {
                  ok: false,
                  appId: request.appId,
                  action: request.action,
                  code: 'EXEC_FAILED',
                  message: res.message || `Could not launch "${meta.name}".`,
                };
          }
          if (meta.installLocation) {
            const exe = this.executor.findPrimaryExecutable(meta.installLocation, meta.name);
            if (exe) {
              const res = await this.executor.openPath(exe);
              return res.ok
                ? {
                    ok: true,
                    appId: request.appId,
                    action: request.action,
                    code: 'OK',
                    message: `Launched "${meta.name}".`,
                  }
                : {
                    ok: false,
                    appId: request.appId,
                    action: request.action,
                    code: 'EXEC_FAILED',
                    message: res.message || `Could not launch "${meta.name}".`,
                  };
            }
          }
          return {
            ok: false,
            appId: request.appId,
            action: request.action,
            code: 'UNSUPPORTED',
            message: `No safe launch target was found for "${meta.name}".`,
          };
        }
        case 'modify': {
          // Safe approach: route Win32 modify requests directly to Windows Installed Apps so
          // official vendor installers handle elevation and never execute arbitrary registry strings.
          const res = await this.executor.openSettingsUri('ms-settings:appsfeatures');
          return res.ok
            ? {
                ok: true,
                appId: request.appId,
                action: request.action,
                code: 'OPENED_SETTINGS_FALLBACK',
                usedSettingsFallback: true,
                message: `Opened Windows Installed Apps so you can safely modify "${meta.name}".`,
              }
            : {
                ok: false,
                appId: request.appId,
                action: request.action,
                code: 'EXEC_FAILED',
                message: res.message || 'Unable to open Windows Installed Apps.',
              };
        }
        case 'uninstall': {
          if (meta.source === 'msix' && meta.packageFullName) {
            const res = await this.executor.removeMsixPackage(meta.packageFullName);
            if (res.ok) {
              return {
                ok: true,
                appId: request.appId,
                action: request.action,
                code: 'OK',
                message: `Removed Microsoft Store package "${meta.name}". Refresh to update the inventory.`,
              };
            }
            // Safe fallback to Windows Installed Apps when elevation or policy prevents direct removal
            await this.executor.openSettingsUri('ms-settings:appsfeatures');
            return {
              ok: false,
              appId: request.appId,
              action: request.action,
              code: res.accessDenied ? 'ACCESS_DENIED' : 'OPENED_SETTINGS_FALLBACK',
              usedSettingsFallback: true,
              message:
                res.message ||
                `Opened Windows Installed Apps so you can complete uninstalling "${meta.name}".`,
            };
          }

          // For Win32 desktop applications, route safely through Windows Installed Apps rather than
          // parsing and executing arbitrary uninstaller command lines without shell sandboxing.
          const res = await this.executor.openSettingsUri('ms-settings:appsfeatures');
          return res.ok
            ? {
                ok: true,
                appId: request.appId,
                action: request.action,
                code: 'OPENED_SETTINGS_FALLBACK',
                usedSettingsFallback: true,
                message: `Opened Windows Installed Apps so you can safely uninstall "${meta.name}" using its official uninstaller (user data is not removed silently).`,
              }
            : {
                ok: false,
                appId: request.appId,
                action: request.action,
                code: 'EXEC_FAILED',
                message: res.message || 'Could not open Windows Installed Apps.',
              };
        }
      }
    } finally {
      this.inFlight = false;
    }
  }
}
