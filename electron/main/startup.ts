import { app } from 'electron';
import type { ActionResult } from '../../src/types/oracle';

export function applyStartWithWindows(enabled: boolean): ActionResult {
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return {
      ok: false,
      code: 'PLATFORM_UNSUPPORTED',
      message: 'Login-item startup is supported on Windows and macOS builds.',
    };
  }
  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      
    });
    return {
      ok: true,
      message: enabled
        ? 'ORACLE will launch when you sign in to Windows.'
        : 'Removed ORACLE from Windows startup.',
    };
  } catch (error) {
    return {
      ok: false,
      code: 'LOGIN_ITEM_FAILED',
      message: error instanceof Error ? error.message : 'Could not update Windows startup setting.',
    };
  }
}
