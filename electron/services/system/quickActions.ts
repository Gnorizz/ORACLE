import { execFile } from 'node:child_process';
import type {
  ActionResult,
  QuickActionCategory,
  QuickActionDescriptor,
  QuickActionId,
  QuickActionPreference,
  QuickActionPreferenceUpdateRequest,
} from '../../../src/types/oracle';
import { assertQuickAction } from '../../security/validators.js';
import {
  assertAllowedSettingsUri,
  resolveSystem32Executable,
  resolveWindowsRootExecutable,
} from './windowsPaths.js';

export interface QuickActionRegistryItem {
  id: QuickActionId;
  label: string;
  description: string;
  category: QuickActionCategory;
  windowsOnly: boolean;
  defaultFavorite: boolean;
  defaultOrder: number;
}

export const QUICK_ACTION_REGISTRY: readonly QuickActionRegistryItem[] = [
  {
    id: 'open-task-manager',
    label: 'Task Manager',
    description: 'Inspect running Windows applications, services, and startup performance.',
    category: 'System Tools',
    windowsOnly: true,
    defaultFavorite: true,
    defaultOrder: 0,
  },
  {
    id: 'open-downloads',
    label: 'Downloads Folder',
    description: 'Open your user Downloads directory in the system file manager.',
    category: 'Storage & Files',
    windowsOnly: false,
    defaultFavorite: true,
    defaultOrder: 1,
  },
  {
    id: 'open-windows-settings',
    label: 'Windows Settings',
    description: 'Launch the native Windows Settings application.',
    category: 'Settings',
    windowsOnly: true,
    defaultFavorite: true,
    defaultOrder: 2,
  },
  {
    id: 'open-device-manager',
    label: 'Device Manager',
    description: 'Review hardware drivers, status warnings, and attached peripherals.',
    category: 'Hardware & Network',
    windowsOnly: true,
    defaultFavorite: true,
    defaultOrder: 3,
  },
  {
    id: 'open-control-panel',
    label: 'Control Panel',
    description: 'Open the classic Windows Control Panel.',
    category: 'Settings',
    windowsOnly: true,
    defaultFavorite: false,
    defaultOrder: 4,
  },
  {
    id: 'open-file-explorer',
    label: 'File Explorer',
    description: 'Open Windows File Explorer to browse local drives and folders.',
    category: 'Storage & Files',
    windowsOnly: true,
    defaultFavorite: false,
    defaultOrder: 5,
  },
  {
    id: 'open-network-connections',
    label: 'Network Connections',
    description: 'Open Windows network adapter and status settings.',
    category: 'Hardware & Network',
    windowsOnly: true,
    defaultFavorite: false,
    defaultOrder: 6,
  },
  {
    id: 'open-disk-management',
    label: 'Disk Management',
    description: 'Inspect partitions, drive letters, and attached storage volumes.',
    category: 'Storage & Files',
    windowsOnly: true,
    defaultFavorite: false,
    defaultOrder: 7,
  },
  {
    id: 'open-installed-apps',
    label: 'Installed Apps Settings',
    description: 'Open Windows Apps & Features to manage installed software.',
    category: 'Settings',
    windowsOnly: true,
    defaultFavorite: false,
    defaultOrder: 8,
  },
  {
    id: 'open-event-viewer',
    label: 'Event Viewer',
    description: 'Inspect Windows system, security, and application event logs.',
    category: 'System Tools',
    windowsOnly: true,
    defaultFavorite: false,
    defaultOrder: 9,
  },
  {
    id: 'open-services',
    label: 'Services Console',
    description: 'View configured Windows background services and startup types.',
    category: 'System Tools',
    windowsOnly: true,
    defaultFavorite: false,
    defaultOrder: 10,
  },
  {
    id: 'lock-workstation',
    label: 'Lock Screen',
    description: 'Lock your Windows workstation immediately.',
    category: 'Security',
    windowsOnly: true,
    defaultFavorite: false,
    defaultOrder: 11,
  },
];

export interface QuickActionPreferenceStore {
  list: () => QuickActionPreference[];
  upsert: (input: {
    actionId: QuickActionId;
    isFavorite?: boolean;
    sortOrder?: number;
    enabled?: boolean;
  }) => QuickActionPreference;
  reorder: (orderedIds: QuickActionId[]) => QuickActionPreference[];
  recordUse: (actionId: QuickActionId) => QuickActionPreference;
}

export interface QuickActionExecutor {
  execPinned: (executablePath: string, args: string[]) => Promise<{ ok: boolean; message?: string }>;
  openPath: (targetPath: string) => Promise<{ ok: boolean; message?: string }>;
  openSettingsUri: (uri: string) => Promise<{ ok: boolean; message?: string }>;
}

function defaultExecutor(): QuickActionExecutor {
  return {
    execPinned(executablePath, args) {
      return new Promise((resolve) => {
        execFile(executablePath, args, { windowsHide: false, timeout: 6000 }, (err) => {
          if (err) {
            resolve({ ok: false, message: 'Unable to launch the requested Windows tool.' });
          } else {
            resolve({ ok: true });
          }
        });
      });
    },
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
        return { ok: false, message: 'Could not open Windows Settings page.' };
      }
    },
  };
}

export class QuickActionsService {
  private readonly store: QuickActionPreferenceStore | null;
  private readonly executor: QuickActionExecutor;
  private readonly platform: NodeJS.Platform;
  private shuttingDown = false;

  constructor(options?: {
    store?: QuickActionPreferenceStore | null;
    executor?: QuickActionExecutor;
    platform?: NodeJS.Platform;
  }) {
    this.store = options?.store ?? null;
    this.executor = options?.executor ?? defaultExecutor();
    this.platform = options?.platform ?? process.platform;
  }

  beginShutdown(): void {
    this.shuttingDown = true;
  }

  list(): QuickActionDescriptor[] {
    const prefMap = new Map<QuickActionId, QuickActionPreference>();
    if (this.store) {
      for (const p of this.store.list()) {
        prefMap.set(p.actionId, p);
      }
    }

    return QUICK_ACTION_REGISTRY.map((item) => {
      const pref = prefMap.get(item.id);
      return {
        id: item.id,
        label: item.label,
        description: item.description,
        category: item.category,
        windowsOnly: item.windowsOnly,
        isFavorite: pref ? pref.isFavorite : item.defaultFavorite,
        sortOrder: pref ? pref.sortOrder : item.defaultOrder,
        enabled: pref ? pref.enabled : true,
        lastUsedAt: pref?.lastUsedAt ?? null,
        useCount: pref?.useCount ?? 0,
      };
    }).sort((a, b) => {
      if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.label.localeCompare(b.label);
    });
  }

  updatePreference(request: QuickActionPreferenceUpdateRequest): QuickActionDescriptor[] {
    const actionId = assertQuickAction(request.actionId);
    if (this.store) {
      this.store.upsert({
        actionId,
        isFavorite: request.isFavorite,
        sortOrder: request.sortOrder,
        enabled: request.enabled,
      });
    }
    return this.list();
  }

  reorder(orderedIds: QuickActionId[]): QuickActionDescriptor[] {
    const safeIds = orderedIds.map((id) => assertQuickAction(id));
    if (this.store) {
      this.store.reorder(safeIds);
    }
    return this.list();
  }

  async execute(rawActionId: QuickActionId): Promise<ActionResult> {
    if (this.shuttingDown) {
      return { ok: false, message: 'Application shutdown is in progress.', code: 'SHUTDOWN_IN_PROGRESS' };
    }
    const actionId = assertQuickAction(rawActionId);
    const isWindows = this.platform === 'win32';

    const finish = (result: ActionResult): ActionResult => {
      if (result.ok && this.store) {
        this.store.recordUse(actionId);
      }
      return result;
    };

    switch (actionId) {
      case 'open-downloads': {
        const { app } = await import('electron');
        const downloadsPath = app.getPath('downloads');
        const res = await this.executor.openPath(downloadsPath);
        return finish(
          res.ok
            ? { ok: true, message: 'Opened Downloads folder.' }
            : { ok: false, message: `Could not open Downloads folder: ${res.message ?? 'unknown error'}`, code: 'SHELL_OPEN_FAILED' }
        );
      }
      case 'open-task-manager': {
        if (!isWindows) return { ok: false, message: 'Task Manager is available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.execPinned(resolveSystem32Executable('taskmgr.exe'), []);
        return finish(res.ok ? { ok: true, message: 'Launched Windows Task Manager.' } : { ok: false, message: res.message || 'Unable to launch Task Manager.', code: 'EXEC_FAILED' });
      }
      case 'open-windows-settings': {
        if (!isWindows) return { ok: false, message: 'Windows Settings is available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.openSettingsUri('ms-settings:');
        return finish(res.ok ? { ok: true, message: 'Opened Windows Settings.' } : { ok: false, message: res.message || 'Unable to open Windows Settings.', code: 'EXEC_FAILED' });
      }
      case 'open-device-manager': {
        if (!isWindows) return { ok: false, message: 'Device Manager is available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.execPinned(resolveSystem32Executable('mmc.exe'), ['devmgmt.msc']);
        return finish(res.ok ? { ok: true, message: 'Opened Windows Device Manager.' } : { ok: false, message: res.message || 'Unable to launch Device Manager.', code: 'EXEC_FAILED' });
      }
      case 'open-control-panel': {
        if (!isWindows) return { ok: false, message: 'Control Panel is available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.execPinned(resolveSystem32Executable('control.exe'), []);
        return finish(res.ok ? { ok: true, message: 'Opened Windows Control Panel.' } : { ok: false, message: res.message || 'Unable to launch Control Panel.', code: 'EXEC_FAILED' });
      }
      case 'open-file-explorer': {
        if (!isWindows) return { ok: false, message: 'File Explorer is available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.execPinned(resolveWindowsRootExecutable('explorer.exe'), []);
        return finish(res.ok ? { ok: true, message: 'Opened Windows File Explorer.' } : { ok: false, message: res.message || 'Unable to launch File Explorer.', code: 'EXEC_FAILED' });
      }
      case 'open-network-connections': {
        if (!isWindows) return { ok: false, message: 'Network Settings is available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.openSettingsUri('ms-settings:network-status');
        return finish(res.ok ? { ok: true, message: 'Opened Network & Internet Settings.' } : { ok: false, message: res.message || 'Unable to open Network Settings.', code: 'EXEC_FAILED' });
      }
      case 'open-disk-management': {
        if (!isWindows) return { ok: false, message: 'Disk Management is available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.execPinned(resolveSystem32Executable('mmc.exe'), ['diskmgmt.msc']);
        return finish(res.ok ? { ok: true, message: 'Opened Disk Management.' } : { ok: false, message: res.message || 'Unable to launch Disk Management.', code: 'EXEC_FAILED' });
      }
      case 'open-installed-apps': {
        if (!isWindows) return { ok: false, message: 'Installed Apps settings are available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.openSettingsUri('ms-settings:appsfeatures');
        return finish(res.ok ? { ok: true, message: 'Opened Windows Installed Apps settings.' } : { ok: false, message: res.message || 'Unable to open Installed Apps settings.', code: 'EXEC_FAILED' });
      }
      case 'open-event-viewer': {
        if (!isWindows) return { ok: false, message: 'Event Viewer is available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.execPinned(resolveSystem32Executable('mmc.exe'), ['eventvwr.msc']);
        return finish(res.ok ? { ok: true, message: 'Opened Event Viewer.' } : { ok: false, message: res.message || 'Unable to launch Event Viewer.', code: 'EXEC_FAILED' });
      }
      case 'open-services': {
        if (!isWindows) return { ok: false, message: 'Services Console is available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.execPinned(resolveSystem32Executable('mmc.exe'), ['services.msc']);
        return finish(res.ok ? { ok: true, message: 'Opened Services Console.' } : { ok: false, message: res.message || 'Unable to launch Services Console.', code: 'EXEC_FAILED' });
      }
      case 'lock-workstation': {
        if (!isWindows) return { ok: false, message: 'Lock Screen is available only on Windows.', code: 'WINDOWS_ONLY' };
        const res = await this.executor.execPinned(resolveSystem32Executable('rundll32.exe'), ['user32.dll,LockWorkStation']);
        return finish(res.ok ? { ok: true, message: 'Workstation locked.' } : { ok: false, message: res.message || 'Unable to lock workstation.', code: 'EXEC_FAILED' });
      }
    }
  }
}
