import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, session } from 'electron';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import { initOracleDatabase } from '../../database/migrations/index.js';
import { applySecurityHeaders } from '../security/csp.js';
import { AISecretStore } from '../services/ai/provider.js';
import { getSystemMetricSnapshot } from '../services/system/index.js';
import { DEFAULT_SETTINGS, registerIpcHandlers } from './ipc/index.js';
import { OracleLogger } from './logger.js';
import { createSystemTray } from './tray.js';
import { createMainWindow } from './window.js';

const isDev = !app.isPackaged;

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  let mainController: ReturnType<typeof createMainWindow> | null = null;
  let dbHandle: ReturnType<typeof initOracleDatabase> | null = null;
  let logger: OracleLogger | null = null;

  app.on('second-instance', () => {
    mainController?.showAndFocus();
  });

  app.whenReady().then(() => {
    const userDataDir = app.getPath('userData');
    logger = new OracleLogger(userDataDir);
    logger.info('boot', `Starting ORACLE ${app.getVersion()} (isDev=${isDev})`);

    const schemaRoot = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar', 'database', 'schema')
      : path.join(app.getAppPath(), 'database', 'schema');

    dbHandle = initOracleDatabase(userDataDir, schemaRoot);
    const secretStore = new AISecretStore(userDataDir);

    applySecurityHeaders(session.defaultSession, isDev);

    const preloadPath = path.join(__dirname, '..', 'preload', 'index.js');
    const rendererDistPath = path.join(app.getAppPath(), 'dist');

    mainController = createMainWindow({
      isDev,
      preloadPath,
      rendererDistPath,
      getSettings: () => dbHandle!.settings.get(DEFAULT_SETTINGS),
    });

    registerIpcHandlers({
      db: dbHandle,
      windowController: mainController,
      secretStore,
      logger,
    });

    const iconPath = path.join(app.getAppPath(), 'public', 'assets', 'oracle-icon.svg');
    createSystemTray({
      windowController: mainController,
      iconPath,
      getQuickStatus: () => {
        const snapshot = getSystemMetricSnapshot();
        const mem = snapshot.memory.usagePercent !== null ? `${snapshot.memory.usagePercent}% RAM` : 'RAM unavailable';
        return `Status: ${mem}`;
      },
      onExit: () => {
        mainController?.setQuitting(true);
        app.quit();
      },
    });

    app.on('before-quit', () => {
      mainController?.setQuitting(true);
      dbHandle?.close();
      logger?.info('boot', 'ORACLE exited cleanly');
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && mainController?.isQuitting) {
      app.quit();
    }
  });
}
