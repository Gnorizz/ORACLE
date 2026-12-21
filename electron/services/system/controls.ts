import { execFile } from 'node:child_process';
import type {
  SystemControlDescriptor,
  SystemControlId,
  SystemControlRequest,
  SystemControlResult,
} from '../../../src/types/oracle';
import { DISRUPTIVE_SYSTEM_CONTROLS } from '../../security/validators.js';
import {
  assertAllowedSettingsUri,
  resolveSystem32Executable,
} from './windowsPaths.js';

export const SYSTEM_CONTROL_REGISTRY: readonly SystemControlDescriptor[] = [
  {
    id: 'lock-workstation',
    label: 'Lock Workstation',
    description: 'Immediately lock the active Windows session without closing open apps.',
    kind: 'reversible',
    requiresConfirmation: false,
    windowsOnly: true,
  },
  {
    id: 'sleep',
    label: 'Sleep',
    description: 'Put the PC into a low-power sleep state while preserving open work.',
    kind: 'reversible',
    requiresConfirmation: true,
    windowsOnly: true,
    confirmationWarning: 'Your session will suspend immediately. Network activity and active tasks may pause.',
  },
  {
    id: 'display-off',
    label: 'Turn Off Display',
    description: 'Power down connected monitors without locking or interrupting background tasks.',
    kind: 'reversible',
    requiresConfirmation: false,
    windowsOnly: true,
  },
  {
    id: 'sign-out',
    label: 'Sign Out',
    description: 'Close your active Windows user session and return to the sign-in screen.',
    kind: 'disruptive',
    requiresConfirmation: true,
    windowsOnly: true,
    confirmationWarning: 'Signing out closes all open applications. Save your work before continuing.',
  },
  {
    id: 'restart',
    label: 'Restart',
    description: 'Reboot Windows cleanly. All running applications will close.',
    kind: 'disruptive',
    requiresConfirmation: true,
    windowsOnly: true,
    confirmationWarning: 'Restarting will close all open apps and interrupt running jobs. Make sure your work is saved.',
  },
  {
    id: 'shutdown',
    label: 'Shut Down',
    description: 'Power off Windows safely. All open applications will close.',
    kind: 'disruptive',
    requiresConfirmation: true,
    windowsOnly: true,
    confirmationWarning: 'Shutting down powers off this PC completely and closes all open applications. Save your work first.',
  },
  {
    id: 'open-power-settings',
    label: 'Power & Battery Settings',
    description: 'Open Windows Power & Sleep settings to adjust screen timeout and power mode.',
    kind: 'settings',
    requiresConfirmation: false,
    windowsOnly: true,
  },
  {
    id: 'open-display-settings',
    label: 'Display Settings',
    description: 'Adjust brightness, resolution, scaling, and multi-monitor layout.',
    kind: 'settings',
    requiresConfirmation: false,
    windowsOnly: true,
  },
  {
    id: 'open-sound-settings',
    label: 'Sound Settings',
    description: 'Configure audio output, input devices, and application volume levels.',
    kind: 'settings',
    requiresConfirmation: false,
    windowsOnly: true,
  },
  {
    id: 'open-bluetooth-settings',
    label: 'Bluetooth & Devices',
    description: 'Manage paired Bluetooth peripherals and connected hardware.',
    kind: 'settings',
    requiresConfirmation: false,
    windowsOnly: true,
  },
  {
    id: 'open-windows-update',
    label: 'Windows Update',
    description: 'Review pending operating system updates and restart schedules.',
    kind: 'settings',
    requiresConfirmation: false,
    windowsOnly: true,
  },
];

const CONTROL_MAP = new Map<SystemControlId, SystemControlDescriptor>(
  SYSTEM_CONTROL_REGISTRY.map((c) => [c.id, c])
);

export interface SystemControlExecutor {
  execPinned: (executablePath: string, args: string[]) => Promise<{ ok: boolean; message?: string }>;
  openSettingsUri: (uri: string) => Promise<{ ok: boolean; message?: string }>;
}

function defaultExecutor(): SystemControlExecutor {
  return {
    execPinned(executablePath, args) {
      return new Promise((resolve) => {
        execFile(executablePath, args, { windowsHide: true, timeout: 6000 }, (err) => {
          if (err) {
            resolve({ ok: false, message: 'Windows declined or failed to execute the requested control.' });
          } else {
            resolve({ ok: true });
          }
        });
      });
    },
    async openSettingsUri(uri) {
      try {
        const safeUri = assertAllowedSettingsUri(uri);
        const { shell } = await import('electron');
        await shell.openExternal(safeUri);
        return { ok: true };
      } catch {
        return { ok: false, message: 'Unable to open the requested Windows Settings page.' };
      }
    },
  };
}

export class SystemControlsService {
  private readonly executor: SystemControlExecutor;
  private readonly platform: NodeJS.Platform;
  private inFlight = false;
  private lastExecutedAt = 0;
  private readonly cooldownMs: number;
  private shuttingDown = false;
  private pendingOps = new Set<Promise<unknown>>();

  constructor(options?: {
    executor?: SystemControlExecutor;
    platform?: NodeJS.Platform;
    cooldownMs?: number;
  }) {
    this.executor = options?.executor ?? defaultExecutor();
    this.platform = options?.platform ?? process.platform;
    this.cooldownMs = options?.cooldownMs ?? 1200;
  }

  beginShutdown(): void {
    this.shuttingDown = true;
  }

  async drainPendingOperations(): Promise<void> {
    if (this.pendingOps.size === 0) return;
    await Promise.allSettled(Array.from(this.pendingOps));
  }

  listControls(): SystemControlDescriptor[] {
    return SYSTEM_CONTROL_REGISTRY.map((c) => ({ ...c }));
  }

  async execute(request: SystemControlRequest): Promise<SystemControlResult> {
    if (this.shuttingDown) {
      return {
        ok: false,
        controlId: request.controlId,
        code: 'SHUTDOWN_IN_PROGRESS',
        message: 'Application shutdown is in progress.',
      };
    }

    const descriptor = CONTROL_MAP.get(request.controlId);
    if (!descriptor) {
      return {
        ok: false,
        controlId: request.controlId,
        code: 'EXEC_FAILED',
        message: 'Requested system control is not on the approved registry.',
      };
    }

    if ((descriptor.requiresConfirmation || DISRUPTIVE_SYSTEM_CONTROLS.has(request.controlId)) && !request.confirmed) {
      return {
        ok: false,
        controlId: request.controlId,
        code: 'CONFIRMATION_REQUIRED',
        message: `Explicit confirmation is required before running "${descriptor.label}".`,
      };
    }

    if (this.inFlight) {
      return {
        ok: false,
        controlId: request.controlId,
        code: 'BUSY',
        message: 'A system control command is already being processed.',
      };
    }

    const nowMs = Date.now();
    if (nowMs - this.lastExecutedAt < this.cooldownMs) {
      return {
        ok: false,
        controlId: request.controlId,
        code: 'BUSY',
        message: 'Please wait a moment before triggering another system control.',
      };
    }

    if (this.platform !== 'win32') {
      return {
        ok: false,
        controlId: request.controlId,
        code: 'WINDOWS_ONLY',
        message: `${descriptor.label} is available only on Windows.`,
      };
    }

    this.inFlight = true;
    this.lastExecutedAt = nowMs;

    const task = (async (): Promise<SystemControlResult> => {
      try {
        switch (request.controlId) {
          case 'lock-workstation': {
            const res = await this.executor.execPinned(
              resolveSystem32Executable('rundll32.exe'),
              ['user32.dll,LockWorkStation']
            );
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Workstation locked.' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not lock workstation.' };
          }
          case 'sleep': {
            // SetSuspendState(hibernate=0, forceCritical=1, disableWakeEvent=0)
            const res = await this.executor.execPinned(
              resolveSystem32Executable('rundll32.exe'),
              ['powrprof.dll,SetSuspendState', '0,1,0']
            );
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Sleep command sent to Windows.' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not enter sleep mode.' };
          }
          case 'display-off': {
            const { resolveWindowsPowerShellPath } = await import('./powershell.js');
            const psPath = resolveWindowsPowerShellPath();
            const script =
              'Add-Type -TypeDefinition "using System; using System.Runtime.InteropServices; public class D { [DllImport(\\"user32.dll\\")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l); }"; [void][D]::SendMessage([IntPtr]0xffff, 0x0112, [IntPtr]0xF170, [IntPtr]2)';
            const res = await this.executor.execPinned(psPath, [
              '-NoProfile',
              '-NonInteractive',
              '-WindowStyle',
              'Hidden',
              '-Command',
              script,
            ]);
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Display power-off signal sent.' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not turn off display.' };
          }
          case 'sign-out': {
            const res = await this.executor.execPinned(resolveSystem32Executable('shutdown.exe'), ['/l']);
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Signing out of Windows...' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not sign out.' };
          }
          case 'restart': {
            const res = await this.executor.execPinned(resolveSystem32Executable('shutdown.exe'), ['/r', '/t', '5', '/c', 'ORACLE requested a system restart.']);
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Restart scheduled in 5 seconds.' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not restart Windows.' };
          }
          case 'shutdown': {
            const res = await this.executor.execPinned(resolveSystem32Executable('shutdown.exe'), ['/s', '/t', '5', '/c', 'ORACLE requested a system shutdown.']);
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Shutdown scheduled in 5 seconds.' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not shut down Windows.' };
          }
          case 'open-power-settings': {
            const res = await this.executor.openSettingsUri('ms-settings:powersleep');
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Opened Power & Battery Settings.' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not open settings.' };
          }
          case 'open-display-settings': {
            const res = await this.executor.openSettingsUri('ms-settings:display');
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Opened Display Settings.' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not open settings.' };
          }
          case 'open-sound-settings': {
            const res = await this.executor.openSettingsUri('ms-settings:sound');
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Opened Sound Settings.' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not open settings.' };
          }
          case 'open-bluetooth-settings': {
            const res = await this.executor.openSettingsUri('ms-settings:bluetooth');
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Opened Bluetooth & Devices.' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not open settings.' };
          }
          case 'open-windows-update': {
            const res = await this.executor.openSettingsUri('ms-settings:windowsupdate');
            return res.ok
              ? { ok: true, controlId: request.controlId, code: 'OK', message: 'Opened Windows Update.' }
              : { ok: false, controlId: request.controlId, code: 'EXEC_FAILED', message: res.message || 'Could not open settings.' };
          }
        }
      } finally {
        this.inFlight = false;
      }
    })();

    this.pendingOps.add(task);
    task.finally(() => this.pendingOps.delete(task)).catch(() => {});
    return task;
  }
}
