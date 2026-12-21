import path from 'node:path';
import { BrowserWindow, shell } from 'electron';
import type { AppSettings, WindowState } from '../../src/types/oracle';
import { assertSafeExternalUrl, isTrustedNavigationUrl } from '../security/validators.js';

export interface WindowController {
  window: BrowserWindow;
  isQuitting: boolean;
  setQuitting: (value: boolean) => void;
  showAndFocus: () => void;
  isDev: boolean;
  rendererDistPath: string;
}

export function createMainWindow(options: {
  isDev: boolean;
  preloadPath: string;
  rendererDistPath: string;
  getSettings: () => AppSettings;
}): WindowController {
  const settings = options.getSettings();

  const mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    frame: false,
    titleBarStyle: 'hidden',
    show: !settings.application.startMinimised,
    backgroundColor: '#101114',
    autoHideMenuBar: true,
    webPreferences: {
      preload: options.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      devTools: options.isDev,
    },
  });

  const controller: WindowController = {
    window: mainWindow,
    isQuitting: false,
    setQuitting(value: boolean) {
      controller.isQuitting = value;
    },
    showAndFocus() {
      if (mainWindow.isMinimized()) {
        mainWindow.restore();
      }
      mainWindow.show();
      mainWindow.focus();
    },
    isDev: options.isDev,
    rendererDistPath: options.rendererDistPath,
  };

  const emitState = () => {
    const state: WindowState = {
      isMaximised: mainWindow.isMaximized(),
      isMinimised: mainWindow.isMinimized(),
    };
    if (!mainWindow.isDestroyed()) {
      mainWindow.webContents.send('oracle:window-state', state);
    }
  };

  mainWindow.on('maximize', emitState);
  mainWindow.on('unmaximize', emitState);
  mainWindow.on('minimize', emitState);
  mainWindow.on('restore', emitState);

  mainWindow.on('close', (event) => {
    const current = options.getSettings();
    const shouldHideToTray =
      !controller.isQuitting &&
      current.application.minimiseToTray &&
      current.application.closeBehaviour === 'tray';

    if (shouldHideToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  // Prevent arbitrary navigation or untrusted popup windows
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const safeUrl = assertSafeExternalUrl(url);
      void shell.openExternal(safeUrl);
    } catch {
      // Blocked unsafe scheme
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (
      !isTrustedNavigationUrl(targetUrl, {
        isDev: options.isDev,
        rendererDistPath: options.rendererDistPath,
      })
    ) {
      event.preventDefault();
    }
  });

  if (options.isDev) {
    void mainWindow.loadURL('http://localhost:3000');
  } else {
    void mainWindow.loadFile(path.join(options.rendererDistPath, 'index.html'));
  }

  return controller;
}
