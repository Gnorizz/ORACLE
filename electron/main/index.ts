import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, dialog, session } from 'electron';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import { initOracleDatabase } from '../../database/migrations/index.js';
import { applySecurityHeaders } from '../security/csp.js';
import { AISecretStore, AIProviderService } from '../services/ai/provider.js';
import { SystemTimeMachineService } from '../services/ai/timeMachine.js';
import { BlackBoxService } from '../services/ai/blackBox.js';
import { SystemIntelligenceService } from '../services/ai/intelligence.js';
import { CommandArchitectService } from '../services/ai/commandArchitect.js';
import { ControlledAutomationService } from '../services/ai/automation.js';
import { SimulationChamberService } from '../services/ai/simulationChamber.js';
import type { SystemAlert } from '../../src/types/oracle';
import type { CommandExecutionRuntime } from '../services/ai/commandRegistry.js';
import { createCpuSampler, getSystemHardwareProfile, getSystemMetricSnapshot } from '../services/system/index.js';
import { NetworkDiagnosticsService } from '../services/network/diagnostics.js';
import { NetworkExportService } from '../services/network/export.js';
import { NetworkMonitorService } from '../services/network/index.js';
import { ProcessMonitorService } from '../services/processes/index.js';
import { StorageMonitorService } from '../services/storage/index.js';
import { ApplicationsMonitorService } from '../services/applications/index.js';
import { ApplicationActionsService } from '../services/applications/actions.js';
import { FileManagerService } from '../services/files/index.js';
import { MaintenanceService } from '../services/maintenance/index.js';
import { StartupManagerService } from '../services/startup/index.js';
import { SystemControlsService } from '../services/system/controls.js';
import { QuickActionsService } from '../services/system/quickActions.js';
import { SystemAlertService } from '../services/system/alerts.js';
import { SystemTelemetryService } from '../services/system/telemetry.js';
import { DEFAULT_SETTINGS, registerIpcHandlers } from './ipc/index.js';
import { OracleLogger } from './logger.js';
import { createSystemTray } from './tray.js';
import { createMainWindow } from './window.js';
import { ShutdownCoordinator } from './shutdown.js';

const isDev = !app.isPackaged;

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
} else {
  let mainController: ReturnType<typeof createMainWindow> | null = null;
  let dbHandle: ReturnType<typeof initOracleDatabase> | null = null;
  let telemetryService: SystemTelemetryService | null = null;
  let alertService: SystemAlertService | null = null;
  let logger: OracleLogger | null = null;
  let shutdownCoordinator: ShutdownCoordinator | null = null;
  let quitRequestedBeforeReady = false;

  process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
    if (logger) {
      logger.error('process', 'Unhandled promise rejection', msg);
    } else {
      console.error('[ORACLE:process] Unhandled promise rejection:', msg);
    }
  });

  process.on('uncaughtException', (err) => {
    const msg = `${err.name}: ${err.message}`;
    if (logger) {
      logger.error('process', 'Uncaught exception', msg);
    } else {
      console.error('[ORACLE:process] Uncaught exception:', msg);
    }
  });

  app.on('second-instance', () => {
    mainController?.showAndFocus();
  });

  // Register before-quit immediately so a quit arriving before app.whenReady()
  // resolves cannot bypass shutdown coordination or initialize SQLite late.
  app.on('before-quit', (event) => {
    if (!shutdownCoordinator) {
      quitRequestedBeforeReady = true;
      mainController?.setQuitting(true);
      return;
    }
    void shutdownCoordinator.handleBeforeQuit(event);
  });

  app.whenReady().then(() => {
    if (quitRequestedBeforeReady) {
      return;
    }

    const userDataDir = app.getPath('userData');
    logger = new OracleLogger(userDataDir);
    logger.info('boot', `Starting ORACLE ${app.getVersion()} (isDev=${isDev})`);

    const schemaRoot = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar', 'database', 'schema')
      : path.join(app.getAppPath(), 'database', 'schema');

    dbHandle = initOracleDatabase(userDataDir, schemaRoot);
    const secretStore = new AISecretStore(userDataDir);

    applySecurityHeaders(session.defaultSession, isDev);

    const preloadPath = path.join(__dirname, '..', 'preload', 'index.cjs');
    const rendererDistPath = path.join(app.getAppPath(), 'dist');

    mainController = createMainWindow({
      isDev,
      preloadPath,
      rendererDistPath,
      getSettings: () => {
        if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canReadDatabase())) {
          return DEFAULT_SETTINGS;
        }
        return dbHandle.settings.get(DEFAULT_SETTINGS);
      },
    });

    const initialSettings = dbHandle.settings.get(DEFAULT_SETTINGS);
    let onAlertTriggeredHook: ((alert: SystemAlert) => void) | null = null;
    telemetryService = new SystemTelemetryService({
      logger,
      fastIntervalMs: initialSettings.application.monitoringIntervalMs,
    });
    alertService = new SystemAlertService({
      telemetryService,
      logger,
      initialThresholds: {
        enabled: initialSettings.notifications.enabled,
        cpuWarningThreshold: initialSettings.notifications.cpuWarningThreshold,
        memoryWarningThreshold: initialSettings.notifications.memoryWarningThreshold,
        storageWarningThreshold: initialSettings.notifications.storageWarningThreshold,
      },
      onAlertTriggered: (alert) => {
        onAlertTriggeredHook?.(alert);
      },
    });
    alertService.start();
    telemetryService.start();
    const processMonitorService = new ProcessMonitorService({
      logger,
      getOraclePids: () => {
        const pids = new Set<number>([process.pid]);
        try {
          for (const metric of app.getAppMetrics()) {
            if (typeof metric.pid === 'number' && Number.isInteger(metric.pid) && metric.pid > 0) {
              pids.add(metric.pid);
            }
          }
        } catch {
          // Fallback cleanly to current main PID
        }
        return pids;
      },
      auditLog: (entry) => {
        const actionLabel =
          entry.outcome === 'close_requested'
            ? `Process ${entry.mode} close request sent`
            : `Process ${entry.mode} termination ${entry.outcome}`;
        const summary = `${actionLabel} [${entry.code}] PID=${entry.pid} (${entry.processName ?? 'unknown'})`;
        if (entry.outcome === 'terminated' || entry.outcome === 'close_requested') {
          logger?.info('processes', summary, JSON.stringify(entry));
        } else {
          logger?.warn('processes', summary, JSON.stringify(entry));
        }

        if (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase()) {
          return;
        }

        const label = entry.processName ? `${entry.processName} (PID ${entry.pid})` : `PID ${entry.pid}`;
        dbHandle?.activity.append({
          category: 'action',
          title: `${actionLabel}: ${label}`,
          detail: `${entry.timestamp} | Identity: ${entry.verifiedIdentity ?? 'unverified'} | ${entry.code} — ${entry.reason}`.slice(
            0,
            400
          ),
        });
      },
    });

    const storageMonitorService = new StorageMonitorService({
      logger,
      getWarningThreshold: () => {
        if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canReadDatabase())) {
          return DEFAULT_SETTINGS.notifications.storageWarningThreshold;
        }
        try {
          return dbHandle.settings.get(DEFAULT_SETTINGS).notifications.storageWarningThreshold;
        } catch {
          return DEFAULT_SETTINGS.notifications.storageWarningThreshold;
        }
      },
      getApprovedDirectories: () => {
        const roots: Array<{
          id: 'documents' | 'downloads' | 'desktop' | 'temp';
          label: string;
          path: string;
          kind: 'user-directory' | 'temporary';
        }> = [];
        try {
          roots.push({
            id: 'documents',
            label: 'Documents',
            path: app.getPath('documents'),
            kind: 'user-directory',
          });
        } catch {
          // Skip unavailable Documents path
        }
        try {
          roots.push({
            id: 'downloads',
            label: 'Downloads',
            path: app.getPath('downloads'),
            kind: 'user-directory',
          });
        } catch {
          // Skip unavailable Downloads path
        }
        try {
          roots.push({
            id: 'desktop',
            label: 'Desktop',
            path: app.getPath('desktop'),
            kind: 'user-directory',
          });
        } catch {
          // Skip unavailable Desktop path
        }
        let appTempPath: string | null = null;
        try {
          appTempPath = app.getPath('temp');
          roots.push({
            id: 'temp',
            label: 'System Temp',
            path: appTempPath,
            kind: 'temporary',
          });
        } catch {
          // Fallback to os.tmpdir() below
        }
        const osTempPath = os.tmpdir();
        if (!appTempPath || path.resolve(osTempPath).toLowerCase() !== path.resolve(appTempPath).toLowerCase()) {
          roots.push({
            id: 'temp',
            label: appTempPath ? 'OS Temp' : 'Temporary Directory',
            path: osTempPath,
            kind: 'temporary',
          });
        }
        return roots;
      },
      pickDirectory: async () => {
        if (shutdownCoordinator?.isShuttingDown() || mainController?.isQuitting) {
          return null;
        }
        const parentWindow = mainController?.window;
        const canAttachParent = Boolean(parentWindow && !parentWindow.isDestroyed());
        const result =
          canAttachParent && parentWindow
            ? await dialog.showOpenDialog(parentWindow, {
                title: 'Approve folder for read-only Storage analysis',
                buttonLabel: 'Approve folder',
                properties: ['openDirectory', 'dontAddToRecent'],
              })
            : await dialog.showOpenDialog({
                title: 'Approve folder for read-only Storage analysis',
                buttonLabel: 'Approve folder',
                properties: ['openDirectory', 'dontAddToRecent'],
              });
        if (shutdownCoordinator?.isShuttingDown() || result.canceled || result.filePaths.length === 0) {
          return null;
        }
        return result.filePaths[0];
      },
      auditLog: (entry) => {
        logger?.info('storage', `${entry.action}: ${entry.detail}`);
        if (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase()) {
          return;
        }
        try {
          dbHandle?.activity.append({
            category: 'system',
            title: `Storage: ${entry.action}`,
            detail: entry.detail.slice(0, 400),
          });
        } catch {
          // Never fail a read-only storage operation because activity logging failed
        }
      },
    });

    const applicationsMonitorService = new ApplicationsMonitorService({
      logger,
      getProcessSnapshot: () => processMonitorService.getSnapshot(),
    });

    // Network polling is intentionally demand/visibility-driven from the Network module
    // so hidden background PowerShell adapter queries do not run when the view is closed.
    const networkMonitorService = new NetworkMonitorService({
      logger,
    });

    const networkDiagnosticsService = new NetworkDiagnosticsService({
      logger,
      getAdapters: async () => {
        const snap = await networkMonitorService.getSnapshot();
        return snap.adapters;
      },
      getLocalOnlyMode: () => {
        // Fail closed to local-only mode if database cannot be read
        if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canReadDatabase())) {
          return true;
        }
        try {
          return dbHandle.settings.get(DEFAULT_SETTINGS).privacy.localOnlyMode;
        } catch {
          return true;
        }
      },
      auditLog: (entry) => {
        // Never write raw MAC addresses, local IPs, hostnames, or DNS servers to activity_history
        if (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase()) {
          return;
        }
        try {
          dbHandle?.activity.append({
            category: 'system',
            title: `Network: ${entry.kind === 'dns' ? 'DNS' : 'Gateway'} check`,
            detail: `Result: ${entry.status} (${entry.code})`,
          });
        } catch {
          // Never fail a diagnostic because activity logging failed
        }
      },
    });

    const networkExportService = new NetworkExportService({
      getSnapshot: () => networkMonitorService.getSnapshot(),
      getHistory: (windowKey, adapterId) => networkMonitorService.getHistory(windowKey, adapterId),
      getLastDiagnosticResults: () => networkDiagnosticsService.getLastResults(),
      isShuttingDown: () => Boolean(shutdownCoordinator?.isShuttingDown() || mainController?.isQuitting),
      pickSavePath: async ({ defaultFilename, format }) => {
        if (shutdownCoordinator?.isShuttingDown() || mainController?.isQuitting) {
          return null;
        }
        const filters =
          format === 'json'
            ? [{ name: 'JSON summary', extensions: ['json'] }]
            : [{ name: 'Text summary', extensions: ['txt'] }];
        const parentWindow = mainController?.window;
        const canAttachParent = Boolean(parentWindow && !parentWindow.isDestroyed());
        const dialogOptions = {
          title: 'Export Network Diagnostic Summary',
          defaultPath: defaultFilename,
          buttonLabel: 'Export summary',
          filters,
        };
        const result =
          canAttachParent && parentWindow
            ? await dialog.showSaveDialog(parentWindow, dialogOptions)
            : await dialog.showSaveDialog(dialogOptions);
        if (shutdownCoordinator?.isShuttingDown() || result.canceled || !result.filePath) {
          return null;
        }
        return result.filePath;
      },
      auditLog: (entry) => {
        logger?.info(
          'network',
          `Exported ${entry.format} summary (redacted=${entry.redactIdentifiers}, bytes=${entry.bytesWritten})`
        );
        if (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase()) {
          return;
        }
        try {
          dbHandle?.activity.append({
            category: 'system',
            title: 'Network diagnostic summary exported',
            detail: `Format: ${entry.format.toUpperCase()} · Redacted: ${
              entry.redactIdentifiers ? 'yes' : 'no'
            } · ${entry.bytesWritten} bytes`,
          });
        } catch {
          // Never fail completed export because audit write failed
        }
      },
    });

    // Phase 3: PC Management Services
    const startupManagerService = new StartupManagerService({
      logger,
      backupStore: {
        list: () => (shutdownCoordinator && !shutdownCoordinator.canReadDatabase() ? [] : dbHandle?.startupBackups.list() ?? []),
        get: (entryId) => (shutdownCoordinator && !shutdownCoordinator.canReadDatabase() ? null : dbHandle?.startupBackups.get(entryId) ?? null),
        upsert: (input) => {
          if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) {
            return { ...input, updatedAt: new Date().toISOString() };
          }
          return dbHandle.startupBackups.upsert(input);
        },
        remove: (entryId) => {
          if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) return;
          dbHandle.startupBackups.remove(entryId);
        },
      },
    });

    const systemControlsService = new SystemControlsService();

    const quickActionsService = new QuickActionsService({
      store: {
        list: () => (shutdownCoordinator && !shutdownCoordinator.canReadDatabase() ? [] : dbHandle?.quickActions.list() ?? []),
        upsert: (input) => {
          if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) {
            return {
              actionId: input.actionId,
              isFavorite: Boolean(input.isFavorite),
              sortOrder: input.sortOrder ?? 0,
              enabled: input.enabled ?? true,
              lastUsedAt: null,
              useCount: 0,
              updatedAt: new Date().toISOString(),
            };
          }
          return dbHandle.quickActions.upsert(input);
        },
        reorder: (orderedIds) => {
          if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) return [];
          return dbHandle.quickActions.reorder(orderedIds);
        },
        recordUse: (actionId) => {
          if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) {
            return {
              actionId,
              isFavorite: false,
              sortOrder: 0,
              enabled: true,
              lastUsedAt: new Date().toISOString(),
              useCount: 1,
              updatedAt: new Date().toISOString(),
            };
          }
          return dbHandle.quickActions.recordUse(actionId);
        },
      },
    });

    const maintenanceService = new MaintenanceService({
      historyStore: {
        list: (limit) =>
          shutdownCoordinator && !shutdownCoordinator.canReadDatabase()
            ? []
            : dbHandle?.maintenanceHistory.list(limit) ?? [],
        append: (input) => {
          if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) {
            return {
              id: 'pending',
              actionType: input.actionType,
              summary: input.summary,
              itemsAffected: input.itemsAffected,
              bytesBefore: input.bytesBefore,
              bytesAfter: input.bytesAfter,
              bytesReclaimed: input.bytesReclaimed,
              status: input.status,
              details: input.details ?? {},
              createdAt: new Date().toISOString(),
            };
          }
          return dbHandle.maintenanceHistory.append(input);
        },
        clear: () => {
          if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) return;
          dbHandle.maintenanceHistory.clear();
        },
      },
    });

    const fileManagerService = new FileManagerService();

    const applicationActionsService = new ApplicationActionsService({
      metadataLookup: (appId) => applicationsMonitorService.getServerMetadata(appId),
      appLookup: (appId) => applicationsMonitorService.getApplicationInfo(appId),
    });

    // Phase 5: AI & Automation Services
    const readSafeSettings = () => {
      if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canReadDatabase())) {
        return DEFAULT_SETTINGS;
      }
      try {
        return dbHandle.settings.get(DEFAULT_SETTINGS);
      } catch {
        return DEFAULT_SETTINGS;
      }
    };

    const aiProviderService = new AIProviderService({
      secretStore,
      getSettings: () => {
        const s = readSafeSettings();
        return {
          provider: s.ai.provider,
          model: s.ai.model,
          localEndpoint: s.ai.localEndpoint,
          localOnlyMode: s.privacy.localOnlyMode,
        };
      },
      getConversationMessages: (conversationId) => {
        if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canReadDatabase())) return [];
        return dbHandle.conversations.getMessages(conversationId);
      },
      emitStreamEvent: (streamEvent) => {
        const win = mainController?.window;
        if (win && !win.isDestroyed()) {
          win.webContents.send('oracle:ai-stream', streamEvent);
        }
      },
    });

    const timeMachineService = new SystemTimeMachineService({
      store: dbHandle.timeMachine,
      canReadDb: () => Boolean(dbHandle && (!shutdownCoordinator || shutdownCoordinator.canReadDatabase())),
      canWriteDb: () => Boolean(dbHandle && (!shutdownCoordinator || shutdownCoordinator.canWriteToDatabase())),
      getTelemetryState: () => telemetryService!.getState(),
      getNetworkThroughput: () => {
        const snap = networkMonitorService.getCachedSnapshot();
        if (!snap || !snap.available) return null;
        return { rxBps: snap.totalRxBytesPerSec, txBps: snap.totalTxBytesPerSec };
      },
      getActiveAlertCount: () => alertService!.getState().activeCount,
      subscribeTelemetry: (cb) => telemetryService!.subscribe(cb),
    });

    const blackBoxService = new BlackBoxService({
      blackBoxStore: dbHandle.blackBox,
      timeMachineStore: dbHandle.timeMachine,
      timeMachineService,
      aiProviderService,
      getAiPolicySettings: () => {
        const s = readSafeSettings();
        return {
          provider: s.ai.provider,
          localOnlyMode: s.privacy.localOnlyMode,
        };
      },
      subscribeTelemetry: (cb) => telemetryService!.subscribe(cb),
      canReadDb: () => Boolean(dbHandle && (!shutdownCoordinator || shutdownCoordinator.canReadDatabase())),
      canWriteDb: () => Boolean(dbHandle && (!shutdownCoordinator || shutdownCoordinator.canAcceptNewDatabaseWrite())),
      canWriteInternal: () => Boolean(dbHandle && (!shutdownCoordinator || shutdownCoordinator.canWriteToDatabase())),
      logger,
    });

    const systemIntelligenceService = new SystemIntelligenceService({
      getTelemetryState: () => telemetryService!.getState(),
      getAlertsState: () => alertService!.getState(),
      getProcessSnapshot: () => processMonitorService.getSnapshot(),
      getStorageVolumes: () => storageMonitorService.getVolumesSnapshot(),
      getNetworkSnapshot: () => networkMonitorService.getSnapshot(),
      getStartupSnapshot: () => startupManagerService.getSnapshot(false),
      getTimeMachine24h: () => timeMachineService.query('24h', 'all'),
      compareTimeMachine24h: () => timeMachineService.comparePeriods('24h'),
      getAiConfig: () => {
        const s = readSafeSettings();
        const hasKey = s.ai.provider === 'gemini' ? secretStore.hasKey() : s.ai.provider === 'local';
        return {
          provider: s.ai.provider,
          localOnlyMode: s.privacy.localOnlyMode,
          hasConfiguredProvider: s.ai.provider !== 'none' && hasKey,
        };
      },
      synthesizeWithAi: async (prompt, systemInstruction) => {
        const res = await aiProviderService.generateText({
          prompt,
          systemInstruction,
          maxOutputTokens: 900,
          temperature: 0.2,
          stream: false,
        });
        return { ok: res.ok, text: res.text, message: res.message };
      },
    });

    const commandRuntime: CommandExecutionRuntime = {
      getSystemSnapshot: () => getSystemMetricSnapshot(),
      captureTimeMachineSnapshot: () => timeMachineService.captureNow(),
      runQuickAction: (actionId) => quickActionsService.execute(actionId),
      runSystemControl: (request) => systemControlsService.execute(request),
      inspectMaintenance: () => maintenanceService.inspect(),
      cleanupMaintenance: (request) => maintenanceService.cleanup(request),
      runGatewayDiagnostic: () => networkDiagnosticsService.runGatewayDiagnostic(),
      runDnsDiagnostic: (hostname) => networkDiagnosticsService.runDnsDiagnostic(hostname),
      getStartupSnapshot: (forceRefresh) => startupManagerService.getSnapshot(forceRefresh),
      toggleStartupEntry: (request) => startupManagerService.toggleEntry(request),
      createTask: (input) => {
        if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) {
          throw new Error('Database unavailable during shutdown');
        }
        return dbHandle.tasks.create(input);
      },
      createNote: (input) => {
        if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) {
          throw new Error('Database unavailable during shutdown');
        }
        return dbHandle.notes.create(input);
      },
    };

    const commandArchitectService = new CommandArchitectService({
      store: dbHandle.commandArchitect,
      runtime: commandRuntime,
      getAiConfig: () => {
        const s = readSafeSettings();
        const hasKey = s.ai.provider === 'gemini' ? secretStore.hasKey() : s.ai.provider === 'local';
        return {
          provider: s.ai.provider,
          localOnlyMode: s.privacy.localOnlyMode,
          hasConfiguredProvider: s.ai.provider !== 'none' && hasKey,
        };
      },
      proposeStepsWithAi: async (prompt, systemInstruction) => {
        const res = await aiProviderService.generateText({
          prompt,
          systemInstruction,
          maxOutputTokens: 1200,
          temperature: 0.15,
          stream: false,
        });
        return { ok: res.ok, text: res.text, message: res.message };
      },
      recordTimeMachineEvent: (evt) => {
        timeMachineService.recordEvent(evt);
      },
      recordActivity: (title, detail) => {
        if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) return;
        dbHandle.activity.append({ category: 'action', title, detail: detail.slice(0, 300) });
      },
    });

    const automationService = new ControlledAutomationService({
      store: dbHandle.automation,
      runtime: commandRuntime,
      canReadDb: () => Boolean(dbHandle && (!shutdownCoordinator || shutdownCoordinator.canReadDatabase())),
      canWriteDb: () => Boolean(dbHandle && (!shutdownCoordinator || shutdownCoordinator.canWriteToDatabase())),
      subscribeTelemetry: (cb) => telemetryService!.subscribe(cb),
      pushNotification: (level, title, message) => {
        if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) return;
        dbHandle.notifications.push({ level, title, message });
      },
      recordTimeMachineEvent: (evt) => {
        timeMachineService.recordEvent(evt);
      },
      recordActivity: (title, detail) => {
        if (!dbHandle || (shutdownCoordinator && !shutdownCoordinator.canWriteToDatabase())) return;
        dbHandle.activity.append({ category: 'action', title, detail: detail.slice(0, 300) });
      },
    });

    const simulationChamberService = new SimulationChamberService({
      simulationStore: dbHandle.simulationChamber,
      getHardwareProfile: () => getSystemHardwareProfile(),
      getTelemetryState: () => telemetryService!.getState(),
      getStartupSnapshot: (forceRefresh) => startupManagerService.getSnapshot(forceRefresh),
      getProcessSnapshot: () => processMonitorService.getSnapshot(),
      getStorageVolumes: () => storageMonitorService.getVolumesSnapshot(),
      getTimeMachine24h: async () => timeMachineService.query('24h', 'all'),
      getBlackBoxOverview: () => {
        const ov = blackBoxService.getOverview();
        return { totalEvents: ov.totalEvents, healthStatus: ov.healthStatus };
      },
      aiProviderService,
      getAiConfig: () => {
        const s = readSafeSettings();
        const hasKey = s.ai.provider === 'gemini' ? secretStore.hasKey() : s.ai.provider === 'local';
        return {
          provider: s.ai.provider,
          localOnlyMode: s.privacy.localOnlyMode,
          hasStoredApiKey: hasKey,
        };
      },
      canReadDb: () => Boolean(dbHandle && (!shutdownCoordinator || shutdownCoordinator.canReadDatabase())),
      canWriteDb: () => Boolean(dbHandle && (!shutdownCoordinator || shutdownCoordinator.canWriteToDatabase())),
      logger,
    });

    onAlertTriggeredHook = (alert) => {
      blackBoxService.observeAlertTriggered(alert);
      void automationService.emitOracleEvent('alert-triggered');
    };

    timeMachineService.start();
    blackBoxService.start();
    automationService.start();

    shutdownCoordinator = new ShutdownCoordinator({
      onBeforeDrain: () => {
        mainController?.setQuitting(true);
        aiProviderService.beginShutdown();
        blackBoxService.beginShutdown();
        timeMachineService.beginShutdown();
        automationService.beginShutdown();
        processMonitorService.beginShutdown();
        storageMonitorService.beginShutdown();
        applicationsMonitorService.beginShutdown();
        applicationActionsService.beginShutdown();
        networkDiagnosticsService.beginShutdown();
        networkMonitorService.beginShutdown();
        networkExportService.beginShutdown();
        startupManagerService.beginShutdown();
        systemControlsService.beginShutdown();
        quickActionsService.beginShutdown();
        maintenanceService.beginShutdown();
        fileManagerService.beginShutdown();
        alertService?.stop();
        telemetryService?.stop();
      },
      drainOperations: async () => {
        await Promise.allSettled([
          telemetryService?.drainPendingOperations() ?? Promise.resolve(),
          processMonitorService.drainPendingOperations(),
          storageMonitorService.drainPendingOperations(),
          applicationsMonitorService.drainPendingOperations(),
          networkDiagnosticsService.drainPendingOperations(),
          networkMonitorService.drainPendingOperations(),
          networkExportService.drainPendingOperations(),
          startupManagerService.drainPendingOperations(),
          systemControlsService.drainPendingOperations(),
          maintenanceService.drainPendingOperations(),
          fileManagerService.drainPendingOperations(),
        ]);
      },
      closeDatabase: () => {
        dbHandle?.close();
        dbHandle = null;
      },
      requestQuit: () => {
        app.quit();
      },
      onLogComplete: () => {
        logger?.info('boot', 'ORACLE exited cleanly');
      },
    });

    const pickFileManagerDirectory = async (): Promise<string | null> => {
      if (shutdownCoordinator?.isShuttingDown() || mainController?.isQuitting) {
        return null;
      }
      const parentWindow = mainController?.window;
      const canAttachParent = Boolean(parentWindow && !parentWindow.isDestroyed());
      const result =
        canAttachParent && parentWindow
          ? await dialog.showOpenDialog(parentWindow, {
              title: 'Approve folder for File Manager access',
              buttonLabel: 'Approve folder',
              properties: ['openDirectory', 'dontAddToRecent'],
            })
          : await dialog.showOpenDialog({
              title: 'Approve folder for File Manager access',
              buttonLabel: 'Approve folder',
              properties: ['openDirectory', 'dontAddToRecent'],
            });
      if (shutdownCoordinator?.isShuttingDown() || result.canceled || result.filePaths.length === 0) {
        return null;
      }
      return result.filePaths[0];
    };

    registerIpcHandlers({
      db: dbHandle,
      dbGuard: shutdownCoordinator.createDatabaseGuard(),
      windowController: mainController,
      secretStore,
      telemetryService,
      alertService,
      processMonitorService,
      storageMonitorService,
      applicationsMonitorService,
      applicationActionsService,
      networkMonitorService,
      networkDiagnosticsService,
      networkExportService,
      startupManagerService,
      systemControlsService,
      quickActionsService,
      maintenanceService,
      fileManagerService,
      aiProviderService,
      timeMachineService,
      blackBoxService,
      systemIntelligenceService,
      commandArchitectService,
      automationService,
      simulationChamberService,
      pickFileManagerDirectory,
      logger,
    });

    const iconPath = path.join(app.getAppPath(), 'public', 'assets', 'oracle-tray.png');
    const trayCpuSampler = createCpuSampler();
    createSystemTray({
      windowController: mainController,
      iconPath,
      getQuickStatus: () => {
        const snapshot = getSystemMetricSnapshot(trayCpuSampler);
        const mem = snapshot.memory.usagePercent !== null ? `${snapshot.memory.usagePercent}% RAM` : 'RAM unavailable';
        return `Status: ${mem}`;
      },
      onExit: () => {
        mainController?.setQuitting(true);
        app.quit();
      },
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && mainController?.isQuitting) {
      app.quit();
    }
  });
}
