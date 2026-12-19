import os from 'node:os';
import { execFile } from 'node:child_process';
import { app, shell } from 'electron';
import type { ActionResult, QuickActionId, SystemIdentity, SystemMetricSnapshot } from '../../../src/types/oracle';

let previousCpuSample: { idle: number; total: number } | null = null;

function sampleCpuPercent(): number | null {
  const cpus = os.cpus();
  if (!cpus || cpus.length === 0) return null;

  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }

  if (!previousCpuSample) {
    previousCpuSample = { idle, total };
    return null;
  }

  const idleDelta = idle - previousCpuSample.idle;
  const totalDelta = total - previousCpuSample.total;
  previousCpuSample = { idle, total };

  if (totalDelta <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((1 - idleDelta / totalDelta) * 1000) / 10));
}

export function getSystemIdentity(appVersion: string, schemaVersion: number): SystemIdentity {
  return {
    runtime: 'electron',
    platform: os.platform(),
    osVersion: `${os.type()} ${os.release()}`,
    hostname: os.hostname(),
    arch: os.arch(),
    appVersion,
    schemaVersion,
  };
}

export function getSystemMetricSnapshot(): SystemMetricSnapshot {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);

  return {
    available: true,
    capturedAt: new Date().toISOString(),
    cpu: {
      usagePercent: sampleCpuPercent(),
      cores: cpus.length || null,
      model: cpus[0]?.model?.trim() || null,
    },
    memory: {
      usedBytes: usedMem,
      totalBytes: totalMem,
      usagePercent: totalMem > 0 ? Math.round((usedMem / totalMem) * 1000) / 10 : null,
    },
    storage: {
      usedBytes: null,
      totalBytes: null,
      usagePercent: null,
      volume: null,
    },
    gpu: {
      name: null,
      driverVersion: null,
      available: false,
    },
  };
}

export async function executeAllowlistedQuickAction(actionId: QuickActionId): Promise<ActionResult> {
  const isWindows = process.platform === 'win32';

  switch (actionId) {
    case 'open-downloads': {
      const downloadsPath = app.getPath('downloads');
      const error = await shell.openPath(downloadsPath);
      if (error) {
        return { ok: false, message: `Could not open Downloads folder: ${error}`, code: 'SHELL_OPEN_FAILED' };
      }
      return { ok: true, message: 'Opened Downloads folder.' };
    }
    case 'open-task-manager': {
      if (!isWindows) {
        return { ok: false, message: 'Task Manager is available only on Windows.', code: 'WINDOWS_ONLY' };
      }
      return new Promise((resolve) => {
        execFile('taskmgr.exe', [], { windowsHide: false }, (err) => {
          if (err) {
            resolve({ ok: false, message: 'Unable to launch Task Manager.', code: 'EXEC_FAILED' });
          } else {
            resolve({ ok: true, message: 'Launched Windows Task Manager.' });
          }
        });
      });
    }
    case 'open-windows-settings': {
      if (!isWindows) {
        return { ok: false, message: 'Windows Settings is available only on Windows.', code: 'WINDOWS_ONLY' };
      }
      await shell.openExternal('ms-settings:');
      return { ok: true, message: 'Opened Windows Settings.' };
    }
    case 'open-device-manager': {
      if (!isWindows) {
        return { ok: false, message: 'Device Manager is available only on Windows.', code: 'WINDOWS_ONLY' };
      }
      return new Promise((resolve) => {
        execFile('mmc.exe', ['devmgmt.msc'], { windowsHide: false }, (err) => {
          if (err) {
            resolve({ ok: false, message: 'Unable to launch Device Manager.', code: 'EXEC_FAILED' });
          } else {
            resolve({ ok: true, message: 'Opened Windows Device Manager.' });
          }
        });
      });
    }
  }
}
