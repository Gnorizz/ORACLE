
import { app, ipcMain, shell } from 'electron';
import type { OracleDatabaseHandle } from '../../../database/migrations';
import type {
  AIConfigUpdateInput,
  AppSettings,
  ConversationMessage,
  TaskRecord,
} from '../../../src/types/oracle';
import {
  assertActivityCategory,
  assertAIProvider,
  assertAiDispatchRequest,
  assertAiProbeInput,
  assertAlertThresholdsPatch,
  assertApplicationActionRequest,
  assertApplicationsSnapshotOptions,
  assertAppSettingsUpdate,
  assertAutomationConfirmPendingRequest,
  assertAutomationRunNowRequest,
  assertAutomationWorkflowInput,
  assertAutomationWorkflowUpdateInput,
  assertBlackBoxAiInvestigationRequest,
  assertBlackBoxClearRequest,
  assertBlackBoxQueryRequest,
  assertBlackBoxSessionInput,
  assertBlackBoxSessionUpdateInput,
  assertBlackBoxWindowMinutes,
  assertBoundedString,
  assertCommandPlanExecuteRequest,
  assertCommandPlanRequest,
  assertCommandPlanUpdateStepsRequest,
  assertConversationSearchQuery,
  assertFileBrowseRequest,
  assertFileDeleteRequest,
  assertFileMkdirRequest,
  assertFilePathInput,
  assertFileRenameRequest,
  assertFileSearchRequest,
  assertFileTransferRequest,
  assertFocusSessionInput,
  assertId,
  assertLocalEndpointUrl,
  assertMaintenanceCleanupRequest,
  assertMaintenanceToolId,
  assertNetworkAdapterId,
  assertNonEmptyString,
  assertOptionalIsoDateKey,
  assertProcessHistoryLimit,
  assertProcessPid,
  assertProcessTerminationRequest,
  assertQuickAction,
  assertQuickActionPreferenceUpdate,
  assertQuickActionReorderRequest,
  assertSafeExternalUrl,
  assertSimulationCompareRequest,
  assertSimulationExplainAiRequest,
  assertSimulationSaveScenarioInput,
  assertSimulationScenarioInputs,
  assertSimulationScenarioType,
  assertSimulationUpdateScenarioInput,
  assertStartupToggleRequest,
  assertStoragePathString,
  assertStorageScanId,
  assertStorageScanKind,
  assertStorageScanRequest,
  assertStorageTempQueueUpdate,
  assertSystemControlRequest,
  assertTaskPriority,
  assertTaskStatus,
  assertTelemetryWindow,
  assertTimeMachineComparisonWindow,
  assertTimeMachineConfigPatch,
  assertTimeMachineEventCategory,
  assertTimeMachineRange,
  assertTrustedIpcSender,
  assertWorkspaceCategory,
  assertWorkspacePresetConfig,
  assertWorkspacePresetInput,
  assertWorkspacePresetUpdateInput,
} from '../../security/validators.js';
import { computeFocusIntelligence } from '../../services/workspace/intelligence.js';
import {
  AIProviderService,
  AISecretStore,
} from '../../services/ai/provider.js';
import type { ControlledAutomationService } from '../../services/ai/automation.js';
import type { CommandArchitectService } from '../../services/ai/commandArchitect.js';
import type { SystemIntelligenceService } from '../../services/ai/intelligence.js';
import type { SystemTimeMachineService } from '../../services/ai/timeMachine.js';
import type { BlackBoxService } from '../../services/ai/blackBox.js';
import type { SimulationChamberService } from '../../services/ai/simulationChamber.js';
import { showNativeNotification } from '../../services/notifications/index.js';
import {
  executeAllowlistedQuickAction,
  getSystemHardwareProfile,
  getSystemIdentity,
  getSystemMetricSnapshot,
} from '../../services/system/index.js';
import type { ApplicationActionsService } from '../../services/applications/actions.js';
import type { ApplicationsMonitorService } from '../../services/applications/index.js';
import type { FileManagerService } from '../../services/files/index.js';
import type { MaintenanceService } from '../../services/maintenance/index.js';
import type { NetworkDiagnosticsService } from '../../services/network/diagnostics';
import type { NetworkExportService } from '../../services/network/export';
import type { NetworkMonitorService } from '../../services/network/index';
import type { ProcessMonitorService } from '../../services/processes/index';
import type { StartupManagerService } from '../../services/startup/index.js';
import type { StorageMonitorService } from '../../services/storage/index';
import type { SystemAlertService } from '../../services/system/alerts';
import type { SystemControlsService } from '../../services/system/controls.js';
import type { QuickActionsService } from '../../services/system/quickActions.js';
import type { SystemTelemetryService } from '../../services/system/telemetry';
import type { OracleLogger } from '../logger';
import type { DatabaseLifecycleGuard } from '../shutdown';
import { applyStartWithWindows } from '../startup.js';
import type { WindowController } from '../window';

export const DEFAULT_SETTINGS: AppSettings = {
  appearance: {
    theme: 'obsidian',
    accent: 'gold',
    sidebarDefaultCollapsed: false,
    density: 'comfortable',
  },
  application: {
    startWithWindows: false,
    startMinimised: false,
    minimiseToTray: true,
    closeBehaviour: 'tray',
    defaultRoute: 'overview',
    monitoringIntervalMs: 3000,
  },
  notifications: {
    enabled: true,
    cpuWarningThreshold: 85,
    memoryWarningThreshold: 85,
    storageWarningThreshold: 90,
    logWorkspaceEvents: true,
  },
  ai: {
    provider: 'none',
    model: 'gemini-2.5-flash',
    localEndpoint: 'http://127.0.0.1:11434',
    hasStoredApiKey: false,
    requireApprovalForActions: true,
    requireConfirmationForDestructive: true,
  },
  privacy: {
    localOnlyMode: true,
    telemetryEnabled: false,
    activityRetentionDays: 30,
  },
  quickActions: [
    {
      id: 'open-task-manager',
      label: 'Task Manager',
      description: 'Inspect running Windows applications and services',
      enabled: true,
      windowsOnly: true,
    },
    {
      id: 'open-downloads',
      label: 'Downloads',
      description: 'Open your Windows user Downloads directory',
      enabled: true,
      windowsOnly: false,
    },
    {
      id: 'open-windows-settings',
      label: 'Windows Settings',
      description: 'Launch native system settings',
      enabled: true,
      windowsOnly: true,
    },
    {
      id: 'open-device-manager',
      label: 'Device Manager',
      description: 'Review hardware drivers and attached devices',
      enabled: true,
      windowsOnly: true,
    },
  ],
  dashboardWidgets: {
    showSystemSummary: true,
    showPerformanceCharts: true,
    showQuickActions: true,
    showRecentActivity: true,
  },
};

export function registerIpcHandlers(deps: {
  db: OracleDatabaseHandle;
  dbGuard?: DatabaseLifecycleGuard;
  windowController: WindowController;
  secretStore: AISecretStore;
  telemetryService: SystemTelemetryService;
  alertService: SystemAlertService;
  processMonitorService: ProcessMonitorService;
  storageMonitorService: StorageMonitorService;
  applicationsMonitorService: ApplicationsMonitorService;
  applicationActionsService: ApplicationActionsService;
  networkMonitorService: NetworkMonitorService;
  networkDiagnosticsService: NetworkDiagnosticsService;
  networkExportService: NetworkExportService;
  startupManagerService: StartupManagerService;
  systemControlsService: SystemControlsService;
  quickActionsService: QuickActionsService;
  maintenanceService: MaintenanceService;
  fileManagerService: FileManagerService;
  aiProviderService: AIProviderService;
  timeMachineService: SystemTimeMachineService;
  blackBoxService: BlackBoxService;
  systemIntelligenceService: SystemIntelligenceService;
  commandArchitectService: CommandArchitectService;
  automationService: ControlledAutomationService;
  simulationChamberService: SimulationChamberService;
  pickFileManagerDirectory: () => Promise<string | null>;
  logger: OracleLogger;
}): void {
  const {
    db,
    windowController,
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
  } = deps;

  const dbGuard: DatabaseLifecycleGuard = deps.dbGuard ?? {
    canRead: () => true,
    canWriteFromIpc: () => true,
    canWriteInternal: () => true,
    runRead: (op) => op(),
    runWrite: (op) => op(),
    runWriteAction: (op) => op(),
  };

  const getMergedSettings = (): AppSettings =>
    dbGuard.runRead(() => {
      const stored = db.settings.get(DEFAULT_SETTINGS);
      return {
        ...stored,
        ai: {
          ...stored.ai,
          hasStoredApiKey: secretStore.hasKey(),
        },
      };
    });

  const handleTrusted = <Args extends unknown[], Result>(
    channel: string,
    handler: (event: Electron.IpcMainInvokeEvent, ...args: Args) => Result
  ): void => {
    ipcMain.handle(channel, (event, ...args) => {
      assertTrustedIpcSender(event, windowController);
      return handler(event, ...(args as Args));
    });
  };

  const requireObjectPayload = (raw: unknown, label: string): Record<string, unknown> => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new Error(`Invalid ${label} payload: expected object`);
    }
    return raw as Record<string, unknown>;
  };

  // Window controls
  handleTrusted('oracle:window-minimise', () => {
    windowController.window.minimize();
  });

  handleTrusted('oracle:window-toggle-maximise', () => {
    if (windowController.window.isMaximized()) {
      windowController.window.unmaximize();
      return false;
    }
    windowController.window.maximize();
    return true;
  });

  handleTrusted('oracle:window-close', () => {
    windowController.window.close();
  });

  handleTrusted('oracle:window-get-state', () => ({
    isMaximised: windowController.window.isMaximized(),
    isMinimised: windowController.window.isMinimized(),
  }));

  // System information & allowlisted actions
  handleTrusted('oracle:system-identity', () =>
    getSystemIdentity(app.getVersion(), db.schemaVersion)
  );

  handleTrusted('oracle:system-snapshot', () => getSystemMetricSnapshot());

  handleTrusted('oracle:system-hardware-profile', () => getSystemHardwareProfile(logger));

  handleTrusted('oracle:system-telemetry-latest', () => telemetryService.getState());

  handleTrusted('oracle:system-telemetry-history', (_event, rawWindow?: unknown) =>
    telemetryService.getHistory(assertTelemetryWindow(rawWindow))
  );

  handleTrusted('oracle:system-alerts-state', () => alertService.getState());

  handleTrusted('oracle:system-alerts-acknowledge', (_event, rawId: unknown) =>
    alertService.acknowledgeAlert(assertId(rawId, 'alert id'))
  );

  handleTrusted('oracle:system-alerts-dismiss', (_event, rawId: unknown) =>
    alertService.dismissAlert(assertId(rawId, 'alert id'))
  );

  handleTrusted('oracle:system-alerts-update-thresholds', (_event, rawPatch: unknown) =>
    dbGuard.runWrite(() => {
      const validatedPatch = assertAlertThresholdsPatch(rawPatch);
      const updated = alertService.updateThresholds(validatedPatch);
      // Persist shared notification fields directly to SQLite to avoid split-brain state
      const current = getMergedSettings();
      db.settings.set({
        ...current,
        notifications: {
          ...current.notifications,
          enabled: updated.enabled,
          cpuWarningThreshold: updated.cpuWarningThreshold,
          memoryWarningThreshold: updated.memoryWarningThreshold,
          storageWarningThreshold: updated.storageWarningThreshold,
        },
      });
      return updated;
    })
  );

  // Processes (demand-driven read-only discovery, bounded history, & guarded termination)
  handleTrusted('oracle:processes-snapshot', async () => {
    const snap = await processMonitorService.getSnapshot();
    blackBoxService.observeProcessSnapshot(snap);
    return snap;
  });
  handleTrusted(
    'oracle:processes-history',
    (_event, rawPid: unknown, rawLimit?: unknown) =>
      processMonitorService.getHistory(
        assertProcessPid(rawPid),
        assertProcessHistoryLimit(rawLimit)
      )
  );
  handleTrusted('oracle:processes-terminate-graceful', async (_event, rawRequest: unknown) => {
    const request = assertProcessTerminationRequest(rawRequest);
    const result = await processMonitorService.terminateGraceful(request);
    if (result.ok && dbGuard.canWriteFromIpc()) {
      const label = request.expectedName ?? `PID ${request.pid}`;
      blackBoxService.recordEvent({
        category: 'process',
        eventType: 'process.terminate_graceful',
        source: 'Processes',
        title: `Graceful close requested: ${label} (PID ${request.pid})`,
        detail: result.message,
        severity: 'info',
        metadata: { pid: request.pid, processName: label, mode: 'graceful' },
      });
    }
    return result;
  });
  handleTrusted('oracle:processes-terminate-force', async (_event, rawRequest: unknown) => {
    const request = assertProcessTerminationRequest(rawRequest);
    const result = await processMonitorService.terminateForce(request);
    if (result.ok && dbGuard.canWriteFromIpc()) {
      const label = request.expectedName ?? `PID ${request.pid}`;
      blackBoxService.recordEvent({
        category: 'process',
        eventType: 'process.terminate_force',
        source: 'Processes',
        title: `Force terminated process: ${label} (PID ${request.pid})`,
        detail: result.message,
        severity: 'warning',
        metadata: { pid: request.pid, processName: label, mode: 'force' },
      });
    }
    return result;
  });

  // Applications (installed desktop software inventory with process correlation)
  handleTrusted('oracle:applications-snapshot', async (_event, rawOptions?: unknown) => {
    const snap = await applicationsMonitorService.getSnapshot(assertApplicationsSnapshotOptions(rawOptions));
    blackBoxService.observeApplicationsSnapshot(snap);
    return snap;
  });

  // Storage (Phase 2: read-only multi-volume analysis, bounded scans, and manual-review queue)
  handleTrusted('oracle:storage-volumes', async () => {
    const snap = await storageMonitorService.getVolumesSnapshot();
    blackBoxService.observeStorageVolumesSnapshot(snap);
    return snap;
  });
  handleTrusted('oracle:storage-approved-roots', () => storageMonitorService.getApprovedRoots());
  handleTrusted('oracle:storage-add-custom-root', () => storageMonitorService.addCustomRoot());
  handleTrusted('oracle:storage-remove-custom-root', (_event, rawRootPath: unknown) =>
    storageMonitorService.removeCustomRoot(assertStoragePathString(rawRootPath, 'rootPath'))
  );
  handleTrusted('oracle:storage-scan-consumers', (_event, rawRequest: unknown) =>
    storageMonitorService.scanTopConsumers(assertStorageScanRequest(rawRequest))
  );
  handleTrusted('oracle:storage-scan-temp', () => storageMonitorService.scanTempCandidates());
  handleTrusted('oracle:storage-cancel-scan', (_event, rawScanId?: unknown) =>
    storageMonitorService.cancelScan(assertStorageScanId(rawScanId))
  );
  handleTrusted('oracle:storage-cancel-scan-kind', (_event, rawKind: unknown) =>
    storageMonitorService.cancelScanByKind(assertStorageScanKind(rawKind))
  );
  handleTrusted('oracle:storage-temp-queue-get', () => storageMonitorService.getTempQueueState());
  handleTrusted('oracle:storage-temp-queue-update', (_event, rawRequest: unknown) =>
    storageMonitorService.updateTempQueue(assertStorageTempQueueUpdate(rawRequest))
  );

  // Network (Phase 2: read-only adapter inventory, throughput, diagnostics, and export)
  handleTrusted('oracle:network-snapshot', async () => {
    const snap = await networkMonitorService.getSnapshot();
    blackBoxService.observeNetworkSnapshot(snap);
    return snap;
  });
  handleTrusted(
    'oracle:network-history',
    (_event, rawWindow?: unknown, rawAdapterId?: unknown) =>
      networkMonitorService.getHistory(
        assertTelemetryWindow(rawWindow),
        assertNetworkAdapterId(rawAdapterId)
      )
  );
  handleTrusted('oracle:network-diagnostics-state', () => networkDiagnosticsService.getState());
  handleTrusted('oracle:network-diagnostic-dns', (_event, rawRequest: unknown) => {
    const rawHostname =
      typeof rawRequest === 'object' && rawRequest !== null && !Array.isArray(rawRequest)
        ? (rawRequest as Record<string, unknown>).hostname
        : undefined;
    return networkDiagnosticsService.runDnsDiagnostic(rawHostname);
  });
  handleTrusted('oracle:network-diagnostic-gateway', () =>
    networkDiagnosticsService.runGatewayDiagnostic()
  );
  handleTrusted('oracle:network-diagnostic-cancel', () =>
    networkDiagnosticsService.cancelActive()
  );
  handleTrusted('oracle:network-export-preview', (_event, rawOptions: unknown) =>
    networkExportService.preview(rawOptions)
  );
  handleTrusted('oracle:network-export-summary', (_event, rawOptions: unknown) =>
    networkExportService.exportSummary(rawOptions)
  );

  handleTrusted('oracle:system-quick-action', async (_event, rawActionId: unknown) => {
    const actionId = assertQuickAction(rawActionId);
    const result = await executeAllowlistedQuickAction(actionId);
    logger.info('system', `Quick action ${actionId}: ${result.ok ? 'ok' : result.code}`);
    if (dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: `Quick action: ${actionId}`,
          detail: result.message,
        });
        return { ok: true, message: 'Logged.' };
      });
    }
    return result;
  });

  handleTrusted('oracle:system-set-startup', (_event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') {
      throw new Error('Expected boolean for startup toggle');
    }
    return dbGuard.runWriteAction(() => {
      const result = applyStartWithWindows(enabled);
      if (result.ok) {
        const current = getMergedSettings();
        db.settings.set({
          ...current,
          application: { ...current.application, startWithWindows: enabled },
        });
      }
      return result;
    });
  });

  handleTrusted('oracle:open-external-safe', async (_event, rawUrl: unknown) => {
    const safeUrl = assertSafeExternalUrl(rawUrl);
    await shell.openExternal(safeUrl);
    return { ok: true, message: 'Opened link in default browser.' };
  });

  // Settings
  handleTrusted('oracle:settings-get', () => getMergedSettings());

  handleTrusted('oracle:settings-update', (_event, rawNext: unknown) =>
    dbGuard.runWrite(() => {
      const current = getMergedSettings();
      const validated = assertAppSettingsUpdate(rawNext, current, secretStore.hasKey());
      const saved = db.settings.set(validated);
      telemetryService.updateIntervals(saved.application.monitoringIntervalMs);
      alertService.updateThresholds({
        enabled: saved.notifications.enabled,
        cpuWarningThreshold: saved.notifications.cpuWarningThreshold,
        memoryWarningThreshold: saved.notifications.memoryWarningThreshold,
        storageWarningThreshold: saved.notifications.storageWarningThreshold,
      });
      if (current.privacy.localOnlyMode !== saved.privacy.localOnlyMode) {
        blackBoxService.recordEvent({
          category: 'security',
          eventType: 'privacy.local_only_changed',
          source: 'Settings',
          title: saved.privacy.localOnlyMode
            ? 'Local-only privacy isolation enabled'
            : 'Local-only privacy isolation disabled',
          detail: saved.privacy.localOnlyMode
            ? 'Cloud AI and external DNS lookups are blocked by local-only policy.'
            : 'Local-only isolation restriction was relaxed by user setting.',
          severity: saved.privacy.localOnlyMode ? 'info' : 'warning',
          metadata: { localOnlyMode: saved.privacy.localOnlyMode },
        });
      }
      return saved;
    })
  );

  handleTrusted('oracle:settings-reset-all', () =>
    dbGuard.runWriteAction(() => {
      db.settings.resetAll();
      secretStore.clearKey();
      applyStartWithWindows(false);
      telemetryService.updateIntervals(DEFAULT_SETTINGS.application.monitoringIntervalMs);
      alertService.updateThresholds({
        enabled: DEFAULT_SETTINGS.notifications.enabled,
        cpuWarningThreshold: DEFAULT_SETTINGS.notifications.cpuWarningThreshold,
        memoryWarningThreshold: DEFAULT_SETTINGS.notifications.memoryWarningThreshold,
        storageWarningThreshold: DEFAULT_SETTINGS.notifications.storageWarningThreshold,
      });
      logger.warn('privacy', 'All local ORACLE data was reset by user request');
      return { ok: true, message: 'All local data has been reset.' };
    })
  );

  // Notes
  handleTrusted('oracle:notes-list', () => dbGuard.runRead(() => db.notes.list()));
  handleTrusted('oracle:notes-create', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const raw = requireObjectPayload(rawInput, 'note');
      const title = assertNonEmptyString(raw.title, 'note title', 200);
      const content = assertBoundedString(raw.content, 'note content', 50000);
      const category = assertWorkspaceCategory(raw.category, 'note category');
      if (raw.pinned !== undefined && typeof raw.pinned !== 'boolean') throw new Error('Invalid pinned flag');
      if (raw.archived !== undefined && typeof raw.archived !== 'boolean') throw new Error('Invalid archived flag');
      const created = db.notes.create({
        title,
        content,
        category,
        pinned: raw.pinned === true,
        archived: raw.archived === true,
      });
      db.activity.append({ category: 'workspace', title: 'Note created', detail: created.title });
      return created;
    })
  );
  handleTrusted('oracle:notes-update', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const raw = requireObjectPayload(rawInput, 'note');
      const id = assertId(raw.id, 'note id');
      const patch: {
        id: string;
        title?: string;
        content?: string;
        category?: string;
        pinned?: boolean;
        archived?: boolean;
      } = { id };
      if (raw.title !== undefined) patch.title = assertNonEmptyString(raw.title, 'note title', 200);
      if (raw.content !== undefined) patch.content = assertBoundedString(raw.content, 'note content', 50000);
      if (raw.category !== undefined) patch.category = assertWorkspaceCategory(raw.category, 'note category');
      if (raw.pinned !== undefined) {
        if (typeof raw.pinned !== 'boolean') throw new Error('Invalid pinned flag');
        patch.pinned = raw.pinned;
      }
      if (raw.archived !== undefined) {
        if (typeof raw.archived !== 'boolean') throw new Error('Invalid archived flag');
        patch.archived = raw.archived;
      }
      return db.notes.update(patch);
    })
  );
  handleTrusted('oracle:notes-remove', (_event, rawId: unknown) =>
    dbGuard.runWrite(() => {
      const id = assertId(rawId, 'note id');
      db.notes.remove(id);
      db.activity.append({ category: 'workspace', title: 'Note deleted', detail: `Removed note ${id.slice(0, 8)}` });
    })
  );

  // Tasks
  handleTrusted('oracle:tasks-list', () => dbGuard.runRead(() => db.tasks.list()));
  handleTrusted('oracle:tasks-create', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const raw = requireObjectPayload(rawInput, 'task');
      const title = assertNonEmptyString(raw.title, 'task title', 240);
      const notes = assertBoundedString(raw.notes ?? '', 'task notes', 10000);
      const dueDate = assertOptionalIsoDateKey(raw.dueDate, 'due date');
      const priority = assertTaskPriority(raw.priority ?? 'normal');
      const status = raw.status !== undefined ? assertTaskStatus(raw.status) : 'todo';
      const category = assertWorkspaceCategory(raw.category, 'task category');
      const created = db.tasks.create({ title, notes, dueDate, priority, status, category });
      db.activity.append({ category: 'workspace', title: 'Task added', detail: created.title });
      return created;
    })
  );
  handleTrusted('oracle:tasks-update', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const raw = requireObjectPayload(rawInput, 'task');
      const id = assertId(raw.id, 'task id');
      const patch: Partial<Omit<TaskRecord, 'createdAt' | 'updatedAt'>> & { id: string } = { id };
      if (raw.title !== undefined) patch.title = assertNonEmptyString(raw.title, 'task title', 240);
      if (raw.notes !== undefined) patch.notes = assertBoundedString(raw.notes, 'task notes', 10000);
      if (raw.completed !== undefined) {
        if (typeof raw.completed !== 'boolean') throw new Error('Invalid completed flag');
        patch.completed = raw.completed;
      }
      if (raw.status !== undefined) patch.status = assertTaskStatus(raw.status);
      if (raw.category !== undefined) patch.category = assertWorkspaceCategory(raw.category, 'task category');
      if (raw.dueDate !== undefined) {
        patch.dueDate = assertOptionalIsoDateKey(raw.dueDate, 'due date');
      }
      if (raw.priority !== undefined) patch.priority = assertTaskPriority(raw.priority);
      const updated = db.tasks.update(patch);
      if (raw.completed !== undefined || raw.status !== undefined) {
        db.activity.append({
          category: 'workspace',
          title: updated.completed ? 'Task completed' : 'Task updated',
          detail: updated.title,
        });
      }
      return updated;
    })
  );
  handleTrusted('oracle:tasks-remove', (_event, rawId: unknown) =>
    dbGuard.runWrite(() => {
      const id = assertId(rawId, 'task id');
      db.tasks.remove(id);
      db.activity.append({ category: 'workspace', title: 'Task deleted', detail: `Removed task ${id.slice(0, 8)}` });
    })
  );

  // Conversations (shared SQLite source of truth for both Workspace & ORACLE AI)
  handleTrusted('oracle:conversations-list', () => dbGuard.runRead(() => db.conversations.list()));
  handleTrusted('oracle:conversations-create', (_event, rawTitle: unknown) =>
    dbGuard.runWrite(() => {
      const title = assertNonEmptyString(rawTitle, 'conversation title', 160);
      const settings = getMergedSettings();
      return db.conversations.create(title, settings.ai.provider, settings.ai.model);
    })
  );
  handleTrusted('oracle:conversations-rename', (_event, rawId: unknown, rawTitle: unknown) =>
    dbGuard.runWrite(() => {
      const id = assertId(rawId, 'conversation id');
      const title = assertNonEmptyString(rawTitle, 'conversation title', 160);
      return db.conversations.rename(id, title);
    })
  );
  handleTrusted('oracle:conversations-search', (_event, rawQuery: unknown) =>
    dbGuard.runRead(() => db.conversations.search(assertConversationSearchQuery(rawQuery)))
  );
  handleTrusted('oracle:conversations-messages', (_event, rawId: unknown) =>
    dbGuard.runRead(() => db.conversations.getMessages(assertId(rawId, 'conversation id')))
  );
  handleTrusted('oracle:conversations-add-message', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const raw = requireObjectPayload(rawInput, 'conversation message');
      const conversationId = assertId(raw.conversationId, 'conversation id');
      if (raw.role !== 'user' && raw.role !== 'assistant' && raw.role !== 'system') {
        throw new Error('Invalid message role');
      }
      const content = assertBoundedString(raw.content, 'message content', 20000);
      return db.conversations.addMessage({
        conversationId,
        role: raw.role as ConversationMessage['role'],
        content,
      });
    })
  );
  handleTrusted('oracle:conversations-clear-messages', (_event, rawId: unknown) =>
    dbGuard.runWrite(() => {
      db.conversations.clearMessages(assertId(rawId, 'conversation id'));
    })
  );
  handleTrusted('oracle:conversations-remove', (_event, rawId: unknown) =>
    dbGuard.runWrite(() => {
      db.conversations.remove(assertId(rawId, 'conversation id'));
    })
  );

  // Phase 4: Focus Sessions
  handleTrusted('oracle:focus-sessions-list', (_event, rawLimit?: unknown) => {
    const safeLimit =
      typeof rawLimit === 'number' && Number.isFinite(rawLimit)
        ? Math.max(1, Math.min(500, Math.floor(rawLimit)))
        : 200;
    return dbGuard.runRead(() => db.focusSessions.list(safeLimit));
  });
  handleTrusted('oracle:focus-sessions-record', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const input = assertFocusSessionInput(rawInput);
      const saved = db.focusSessions.record(input);
      db.activity.append({
        category: 'workspace',
        title: input.status === 'completed' ? 'Focus session completed' : 'Focus session stopped',
        detail: `${input.mode} · ${Math.round(input.actualDurationSec / 60)}m`,
      });
      if (input.status === 'completed' && input.mode === 'focus') {
        timeMachineService.recordEvent({
          category: 'workspace',
          source: 'FocusTimer',
          title: 'Focus session completed',
          detail: `${Math.round(input.actualDurationSec / 60)} min${input.label ? ` · ${input.label}` : ''}`,
          severity: 'success',
        });
        void automationService.emitOracleEvent('focus-session-completed');
      }
      return saved;
    })
  );
  handleTrusted('oracle:focus-sessions-remove', (_event, rawId: unknown) =>
    dbGuard.runWrite(() => {
      db.focusSessions.remove(assertId(rawId, 'focus session id'));
    })
  );

  // Phase 4: Workspace Presets (strictly limited to safe UI preferences — never secrets/AI/privacy)
  handleTrusted('oracle:workspace-presets-list', () => dbGuard.runRead(() => db.workspacePresets.list()));
  handleTrusted('oracle:workspace-presets-create', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const input = assertWorkspacePresetInput(rawInput);
      const created = db.workspacePresets.create(input);
      db.activity.append({ category: 'workspace', title: 'Workspace preset saved', detail: created.name });
      return created;
    })
  );
  handleTrusted('oracle:workspace-presets-update', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const input = assertWorkspacePresetUpdateInput(rawInput);
      return db.workspacePresets.update(input);
    })
  );
  handleTrusted('oracle:workspace-presets-remove', (_event, rawId: unknown) =>
    dbGuard.runWrite(() => {
      const id = assertId(rawId, 'preset id');
      db.workspacePresets.remove(id);
      db.activity.append({ category: 'workspace', title: 'Workspace preset deleted', detail: id.slice(0, 8) });
    })
  );
  handleTrusted('oracle:workspace-presets-set-default', (_event, rawId: unknown) =>
    dbGuard.runWrite(() => db.workspacePresets.setDefault(assertId(rawId, 'preset id')))
  );
  handleTrusted('oracle:workspace-presets-apply', (_event, rawId: unknown) =>
    dbGuard.runWrite(() => {
      const id = assertId(rawId, 'preset id');
      const preset = db.workspacePresets.get(id);
      if (!preset) throw new Error('Workspace preset not found');
      const safeConfig = assertWorkspacePresetConfig(preset.config);
      const current = getMergedSettings();
      // Only update safe UI settings; never touch ai, privacy, notifications, or quickActions
      const nextSettings: AppSettings = {
        ...current,
        appearance: {
          ...current.appearance,
          theme: safeConfig.theme,
          accent: safeConfig.accent,
          density: safeConfig.density,
          sidebarDefaultCollapsed: safeConfig.sidebarCollapsed,
        },
        application: {
          ...current.application,
          defaultRoute: safeConfig.defaultRoute,
        },
        dashboardWidgets: {
          ...safeConfig.dashboardWidgets,
        },
      };
      const savedSettings = db.settings.set(nextSettings);
      db.activity.append({ category: 'workspace', title: 'Workspace preset applied', detail: preset.name });
      return { preset: { ...preset, config: safeConfig }, settings: savedSettings };
    })
  );

  // Phase 4: Focus Intelligence (strictly computed from real local SQLite records)
  handleTrusted('oracle:focus-intelligence-get', () =>
    dbGuard.runRead(() => {
      const sessions = db.focusSessions.list(500);
      const tasks = db.tasks.list();
      return computeFocusIntelligence(sessions, tasks);
    })
  );

  // Activity & Notifications
  handleTrusted('oracle:activity-list', (_event, limit?: unknown) => {
    const safeLimit =
      typeof limit === 'number' && Number.isFinite(limit)
        ? Math.max(1, Math.min(500, Math.floor(limit)))
        : 50;
    return dbGuard.runRead(() => db.activity.list(safeLimit));
  });
  handleTrusted('oracle:activity-append', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const raw = requireObjectPayload(rawInput, 'activity');
      return db.activity.append({
        category: assertActivityCategory(raw.category),
        title: assertNonEmptyString(raw.title, 'activity title', 160),
        detail: assertBoundedString(raw.detail ?? '', 'activity detail', 400),
      });
    })
  );
  handleTrusted('oracle:activity-clear', () => dbGuard.runWrite(() => db.activity.clear()));

  handleTrusted('oracle:notifications-list', () => dbGuard.runRead(() => db.notifications.list()));
  handleTrusted('oracle:notifications-push', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const raw = requireObjectPayload(rawInput, 'notification');
      if (raw.level !== 'info' && raw.level !== 'warning' && raw.level !== 'error' && raw.level !== 'success') {
        throw new Error('Invalid notification level');
      }
      const title = assertNonEmptyString(raw.title, 'notification title', 120);
      const message = assertNonEmptyString(raw.message, 'notification message', 400);
      const entry = db.notifications.push({ level: raw.level, title, message });
      const settings = getMergedSettings();
      if (settings.notifications.enabled) {
        showNativeNotification(title, message);
      }
      return entry;
    })
  );
  handleTrusted('oracle:notifications-mark-all-read', () =>
    dbGuard.runWrite(() => db.notifications.markAllRead())
  );
  handleTrusted('oracle:notifications-clear', () =>
    dbGuard.runWrite(() => db.notifications.clear())
  );

  // AI Configuration & Guarded Dispatch
  handleTrusted('oracle:ai-update-config', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => {
      const raw = requireObjectPayload(rawInput, 'AI config') as unknown as AIConfigUpdateInput & Record<string, unknown>;
      const provider = assertAIProvider(raw.provider);
      const model = assertBoundedString(raw.model, 'model', 120).trim();
      if (/[\x00-\x1f\x7f]/.test(model)) {
        throw new Error('Invalid model: control characters are not permitted');
      }
      const localEndpoint = assertLocalEndpointUrl(raw.localEndpoint, 'local endpoint');
      if (raw.clearApiKey !== undefined && typeof raw.clearApiKey !== 'boolean') {
        throw new Error('Invalid clearApiKey flag: expected boolean');
      }
      if (raw.apiKey !== undefined && typeof raw.apiKey !== 'string') {
        throw new Error('Invalid apiKey: expected string');
      }

      if (raw.clearApiKey) {
        secretStore.clearKey();
      } else if (typeof raw.apiKey === 'string' && raw.apiKey.trim().length > 0) {
        secretStore.saveKey(raw.apiKey.trim());
      }

      const current = getMergedSettings();
      const updated = db.settings.set({
        ...current,
        ai: {
          ...current.ai,
          provider,
          model,
          localEndpoint,
          hasStoredApiKey: secretStore.hasKey(),
        },
      });
      db.activity.append({ category: 'settings', title: 'AI configuration updated', detail: `Provider: ${provider}` });
      blackBoxService.recordEvent({
        category: 'oracle',
        eventType: 'ai.config_updated',
        source: 'AISettings',
        title: `AI provider configured: ${provider}`,
        detail: `Model set to ${model || 'default'}${raw.clearApiKey ? ' (stored key cleared)' : ''}.`,
        severity: 'info',
        metadata: { provider, model: model || 'default', hasStoredApiKey: secretStore.hasKey() },
      });
      return updated.ai;
    })
  );

  handleTrusted('oracle:ai-send-message', async (_event, rawId: unknown, rawPrompt: unknown) => {
    const conversationId = assertId(rawId, 'conversation id');
    const prompt = assertNonEmptyString(rawPrompt, 'prompt', 12_000);
    if (!dbGuard.canRead()) {
      return {
        ok: false,
        code: 'DATABASE_CLOSED',
        message: 'Cannot read ORACLE settings because shutdown has closed SQLite.',
      };
    }

    const res = await aiProviderService.dispatchConversationMessage({
      requestId: `legacy-${Date.now()}`,
      conversationId,
      prompt,
      stream: false,
    });

    if (dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        if (res.ok && res.responseText !== null) {
          db.conversations.addMessage({
            conversationId,
            role: 'assistant',
            content: res.responseText,
          });
        } else if (!res.aborted) {
          db.conversations.addMessage({
            conversationId,
            role: 'system',
            content: res.message,
          });
        }
        return { ok: true, message: 'Recorded AI response.' };
      });
    }
    return {
      ok: res.ok,
      code: res.code,
      message: res.ok ? res.responseText ?? res.message : res.message,
    };
  });

  // Phase 5 AI Infrastructure (Streaming, Abort, Test Connection, Model Catalog)
  handleTrusted('oracle:ai-dispatch-stream', async (_event, rawRequest: unknown) => {
    const request = assertAiDispatchRequest(rawRequest);
    if (!dbGuard.canRead()) {
      return {
        ok: false,
        requestId: request.requestId,
        conversationId: request.conversationId,
        code: 'SHUTDOWN_IN_PROGRESS' as const,
        message: 'Cannot dispatch AI request while closing.',
        responseText: null,
        provider: 'none' as const,
        model: '',
      };
    }
    const res = await aiProviderService.dispatchConversationMessage(request);
    if (dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        if (res.ok && res.responseText !== null) {
          db.conversations.addMessage({
            conversationId: request.conversationId,
            role: 'assistant',
            content: res.responseText,
          });
        } else if (!res.aborted) {
          db.conversations.addMessage({
            conversationId: request.conversationId,
            role: 'system',
            content: res.message,
          });
        }
        return { ok: true, message: 'Persisted AI turn.' };
      });
    }
    return res;
  });

  handleTrusted('oracle:ai-abort-stream', (_event, rawRequestId: unknown) => {
    const requestId = assertId(rawRequestId, 'requestId');
    return aiProviderService.abortRequest(requestId);
  });

  handleTrusted('oracle:ai-test-connection', (_event, rawInput?: unknown) => {
    const probe = assertAiProbeInput(rawInput);
    return aiProviderService.testConnection(probe);
  });

  handleTrusted('oracle:ai-list-models', (_event, rawInput?: unknown) => {
    const probe = assertAiProbeInput(rawInput);
    return aiProviderService.listModels(probe);
  });

  // =========================================================================
  // PHASE 3: PC MANAGEMENT IPC HANDLERS (ALL VALIDATED & TRUSTED-SENDER ONLY)
  // =========================================================================

  // 1. Startup Manager
  handleTrusted('oracle:startup-snapshot', (_event, forceRefresh?: unknown) =>
    startupManagerService.getSnapshot(forceRefresh === true)
  );
  handleTrusted('oracle:startup-toggle', async (_event, rawRequest: unknown) => {
    const request = assertStartupToggleRequest(rawRequest);
    const result = await startupManagerService.toggleEntry(request);
    if (result.ok && dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: request.enabled ? 'Startup entry enabled' : 'Startup entry disabled',
          detail: result.message.slice(0, 300),
        });
        timeMachineService.recordEvent({
          category: 'startup',
          source: 'StartupManager',
          title: request.enabled ? 'Startup entry enabled' : 'Startup entry disabled',
          detail: result.message.slice(0, 300),
          severity: 'info',
        });
        return { ok: true, message: 'Recorded activity.' };
      });
    }
    return result;
  });

  // 2. System Controls
  handleTrusted('oracle:system-controls-list', () => systemControlsService.listControls());
  handleTrusted('oracle:system-controls-execute', async (_event, rawRequest: unknown) => {
    const request = assertSystemControlRequest(rawRequest);
    const result = await systemControlsService.execute(request);
    if (result.ok && dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: `System control: ${request.controlId}`,
          detail: result.message.slice(0, 300),
        });
        timeMachineService.recordEvent({
          category: 'system',
          source: 'SystemControls',
          title: `System control: ${request.controlId}`,
          detail: result.message.slice(0, 300),
          severity: 'info',
        });
        return { ok: true, message: 'Recorded activity.' };
      });
    }
    return result;
  });

  // 3. Quick Actions
  handleTrusted('oracle:quick-actions-list', () => quickActionsService.list());
  handleTrusted('oracle:quick-actions-update', (_event, rawRequest: unknown) => {
    const request = assertQuickActionPreferenceUpdate(rawRequest);
    return dbGuard.runWrite(() => quickActionsService.updatePreference(request));
  });
  handleTrusted('oracle:quick-actions-reorder', (_event, rawIds: unknown) => {
    const orderedIds = assertQuickActionReorderRequest(rawIds);
    return dbGuard.runWrite(() => quickActionsService.reorder(orderedIds));
  });
  handleTrusted('oracle:quick-actions-execute', async (_event, rawActionId: unknown) => {
    const actionId = assertQuickAction(rawActionId);
    const result = await quickActionsService.execute(actionId);
    if (result.ok && dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: `Quick action: ${actionId}`,
          detail: result.message.slice(0, 300),
        });
        return { ok: true, message: 'Recorded activity.' };
      });
    }
    return result;
  });

  // 4. PC Maintenance
  handleTrusted('oracle:maintenance-inspect', () => maintenanceService.inspect());
  handleTrusted('oracle:maintenance-cleanup', async (_event, rawRequest: unknown) => {
    const request = assertMaintenanceCleanupRequest(rawRequest);
    const result = await maintenanceService.cleanup(request);
    if (dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: 'PC Maintenance cleanup',
          detail: result.message.slice(0, 300),
        });
        timeMachineService.recordEvent({
          category: 'maintenance',
          source: 'Maintenance',
          title: 'PC Maintenance cleanup',
          detail: result.message.slice(0, 300),
          severity: result.ok ? 'success' : 'warning',
        });
        if (result.ok) {
          void automationService.emitOracleEvent('maintenance-completed');
        }
        return { ok: true, message: 'Recorded activity.' };
      });
    }
    return result;
  });
  handleTrusted('oracle:maintenance-history-list', (_event, rawLimit?: unknown) => {
    const limit =
      typeof rawLimit === 'number' && Number.isInteger(rawLimit)
        ? Math.max(1, Math.min(200, rawLimit))
        : 50;
    return dbGuard.runRead(() => maintenanceService.getHistory(limit));
  });
  handleTrusted('oracle:maintenance-history-clear', () =>
    dbGuard.runWrite(() => maintenanceService.clearHistory())
  );
  handleTrusted('oracle:maintenance-cancel', () => maintenanceService.cancelActive());
  handleTrusted('oracle:maintenance-open-tool', (_event, rawToolId: unknown) => {
    const toolId = assertMaintenanceToolId(rawToolId);
    return maintenanceService.openTool(toolId);
  });

  // 5. Advanced File Management
  handleTrusted('oracle:files-roots', () => fileManagerService.getRoots());
  handleTrusted('oracle:files-add-custom-root', async () => {
    const selected = await pickFileManagerDirectory();
    if (!selected) {
      return {
        ok: false,
        cancelled: true,
        root: null,
        code: 'CANCELLED',
        message: 'Folder selection was cancelled.',
      };
    }
    return fileManagerService.addCustomRootPath(selected);
  });
  handleTrusted('oracle:files-remove-custom-root', (_event, rawPath: unknown) => {
    const rootPath = assertFilePathInput(rawPath, 'rootPath');
    return fileManagerService.removeCustomRoot(rootPath);
  });
  handleTrusted('oracle:files-browse', (_event, rawRequest: unknown) => {
    const request = assertFileBrowseRequest(rawRequest);
    return fileManagerService.browse(request);
  });
  handleTrusted('oracle:files-search', (_event, rawRequest: unknown) => {
    const request = assertFileSearchRequest(rawRequest);
    return fileManagerService.search(request);
  });
  handleTrusted('oracle:files-properties', (_event, rawPath: unknown) => {
    const targetPath = assertFilePathInput(rawPath, 'targetPath');
    return fileManagerService.getProperties(targetPath);
  });
  handleTrusted('oracle:files-mkdir', async (_event, rawRequest: unknown) => {
    const request = assertFileMkdirRequest(rawRequest);
    const result = await fileManagerService.createDirectory(request);
    if (result.ok && dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: 'File Manager: folder created',
          detail: result.message.slice(0, 300),
        });
        return { ok: true, message: 'Recorded activity.' };
      });
    }
    return result;
  });
  handleTrusted('oracle:files-rename', async (_event, rawRequest: unknown) => {
    const request = assertFileRenameRequest(rawRequest);
    const result = await fileManagerService.renameEntry(request);
    if (result.ok && dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: 'File Manager: item renamed',
          detail: result.message.slice(0, 300),
        });
        return { ok: true, message: 'Recorded activity.' };
      });
    }
    return result;
  });
  handleTrusted('oracle:files-copy', async (_event, rawRequest: unknown) => {
    const request = assertFileTransferRequest(rawRequest, 'copy');
    const result = await fileManagerService.transferEntries(request);
    if (result.succeededCount > 0 && dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: 'File Manager: copy completed',
          detail: result.message.slice(0, 300),
        });
        return { ok: true, message: 'Recorded activity.' };
      });
    }
    return result;
  });
  handleTrusted('oracle:files-move', async (_event, rawRequest: unknown) => {
    const request = assertFileTransferRequest(rawRequest, 'move');
    const result = await fileManagerService.transferEntries(request);
    if (result.succeededCount > 0 && dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: 'File Manager: move completed',
          detail: result.message.slice(0, 300),
        });
        return { ok: true, message: 'Recorded activity.' };
      });
    }
    return result;
  });
  handleTrusted('oracle:files-delete', async (_event, rawRequest: unknown) => {
    const request = assertFileDeleteRequest(rawRequest);
    const result = await fileManagerService.deleteEntries(request);
    if (result.succeededCount > 0 && dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: 'File Manager: items deleted',
          detail: result.message.slice(0, 300),
        });
        return { ok: true, message: 'Recorded activity.' };
      });
    }
    return result;
  });
  handleTrusted('oracle:files-cancel', () => fileManagerService.cancelActive());

  // 6. Application Management Actions
  handleTrusted('oracle:applications-action', async (_event, rawRequest: unknown) => {
    const request = assertApplicationActionRequest(rawRequest);
    const result = await applicationActionsService.performAction(request);
    if (dbGuard.canWriteFromIpc()) {
      dbGuard.runWriteAction(() => {
        db.activity.append({
          category: 'action',
          title: `Application ${request.action}`,
          detail: result.message.slice(0, 300),
        });
        if (result.ok) {
          timeMachineService.recordEvent({
            category: 'applications',
            source: 'Applications',
            title: `Application ${request.action}`,
            detail: result.message.slice(0, 300),
            severity: 'info',
          });
        }
        return { ok: true, message: 'Recorded activity.' };
      });
    }
    return result;
  });

  // =========================================================================
  // PHASE 5: AI & AUTOMATION IPC HANDLERS (ALL VALIDATED & TRUSTED-SENDER ONLY)
  // =========================================================================

  // System Time Machine
  handleTrusted('oracle:time-machine-query', (_event, rawRange?: unknown, rawCategory?: unknown) =>
    dbGuard.runRead(() =>
      timeMachineService.query(
        assertTimeMachineRange(rawRange),
        assertTimeMachineEventCategory(rawCategory)
      )
    )
  );
  handleTrusted('oracle:time-machine-capture-now', () =>
    dbGuard.runWrite(() => timeMachineService.captureNow())
  );
  handleTrusted('oracle:time-machine-compare', (_event, rawWindow?: unknown) =>
    dbGuard.runRead(() =>
      timeMachineService.comparePeriods(assertTimeMachineComparisonWindow(rawWindow))
    )
  );
  handleTrusted('oracle:time-machine-config-get', () =>
    dbGuard.runRead(() => timeMachineService.getConfig())
  );
  handleTrusted('oracle:time-machine-config-update', (_event, rawPatch: unknown) =>
    dbGuard.runWrite(() => timeMachineService.updateConfig(assertTimeMachineConfigPatch(rawPatch)))
  );
  handleTrusted('oracle:time-machine-clear', (_event, rawConfirmed: unknown) => {
    if (typeof rawConfirmed !== 'boolean') {
      throw new Error('Invalid confirmation flag: expected boolean');
    }
    return dbGuard.runWrite(() => timeMachineService.clearHistory(rawConfirmed));
  });

  // ORACLE System Intelligence
  handleTrusted('oracle:system-intelligence-analyze', (_event, rawOptions?: unknown) => {
    let includeAiSynthesis = false;
    if (rawOptions !== undefined && rawOptions !== null) {
      const obj = requireObjectPayload(rawOptions, 'systemIntelligenceOptions');
      if (obj.includeAiSynthesis !== undefined) {
        if (typeof obj.includeAiSynthesis !== 'boolean') {
          throw new Error('Invalid includeAiSynthesis: expected boolean');
        }
        includeAiSynthesis = obj.includeAiSynthesis;
      }
    }
    return systemIntelligenceService.analyze({ includeAiSynthesis });
  });

  // Command Architect
  handleTrusted('oracle:command-architect-registry', () =>
    commandArchitectService.getRegistry()
  );
  handleTrusted('oracle:command-architect-generate', (_event, rawInput: unknown) => {
    const req = assertCommandPlanRequest(rawInput);
    return commandArchitectService.generatePlan(req);
  });
  handleTrusted('oracle:command-architect-list-plans', (_event, rawLimit?: unknown) => {
    const limit =
      typeof rawLimit === 'number' && Number.isInteger(rawLimit)
        ? Math.max(1, Math.min(100, rawLimit))
        : 30;
    return dbGuard.runRead(() => commandArchitectService.listPlans(limit));
  });
  handleTrusted('oracle:command-architect-update-steps', (_event, rawInput: unknown) => {
    const req = assertCommandPlanUpdateStepsRequest(rawInput);
    return dbGuard.runWrite(() => commandArchitectService.updatePlanSteps(req));
  });
  handleTrusted('oracle:command-architect-execute', (_event, rawInput: unknown) => {
    const req = assertCommandPlanExecuteRequest(rawInput);
    return commandArchitectService.executePlan(req);
  });
  handleTrusted('oracle:command-architect-list-executions', (_event, rawLimit?: unknown) => {
    const limit =
      typeof rawLimit === 'number' && Number.isInteger(rawLimit)
        ? Math.max(1, Math.min(200, rawLimit))
        : 40;
    return dbGuard.runRead(() => commandArchitectService.listExecutions(limit));
  });
  handleTrusted('oracle:command-architect-delete-plan', (_event, rawPlanId: unknown) =>
    dbGuard.runWrite(() => commandArchitectService.deletePlan(assertId(rawPlanId, 'planId')))
  );

  // Controlled Automation
  handleTrusted('oracle:automation-list-workflows', () =>
    dbGuard.runRead(() => automationService.listWorkflows())
  );
  handleTrusted('oracle:automation-create-workflow', (_event, rawInput: unknown) => {
    const input = assertAutomationWorkflowInput(rawInput);
    return dbGuard.runWrite(() => automationService.createWorkflow(input));
  });
  handleTrusted('oracle:automation-update-workflow', (_event, rawInput: unknown) => {
    const input = assertAutomationWorkflowUpdateInput(rawInput);
    return dbGuard.runWrite(() => automationService.updateWorkflow(input));
  });
  handleTrusted(
    'oracle:automation-toggle-workflow',
    (_event, rawId: unknown, rawEnabled: unknown) => {
      const id = assertId(rawId, 'workflowId');
      if (typeof rawEnabled !== 'boolean') {
        throw new Error('Invalid enabled flag: expected boolean');
      }
      return dbGuard.runWrite(() => automationService.toggleWorkflow(id, rawEnabled));
    }
  );
  handleTrusted('oracle:automation-delete-workflow', (_event, rawId: unknown) =>
    dbGuard.runWrite(() => automationService.deleteWorkflow(assertId(rawId, 'workflowId')))
  );
  handleTrusted('oracle:automation-run-now', (_event, rawInput: unknown) =>
    automationService.runNow(assertAutomationRunNowRequest(rawInput))
  );
  handleTrusted('oracle:automation-confirm-pending', (_event, rawInput: unknown) =>
    automationService.confirmPendingRun(assertAutomationConfirmPendingRequest(rawInput))
  );
  handleTrusted('oracle:automation-list-runs', (_event, rawLimit?: unknown) => {
    const limit =
      typeof rawLimit === 'number' && Number.isInteger(rawLimit)
        ? Math.max(1, Math.min(200, rawLimit))
        : 60;
    return dbGuard.runRead(() => automationService.listRuns(limit));
  });

  // =========================================================================
  // PHASE 5 EXTENSION: ORACLE BLACK BOX (TRUSTED-SENDER ONLY)
  // =========================================================================

  handleTrusted('oracle:black-box-overview', () =>
    dbGuard.runRead(() => blackBoxService.getOverview())
  );
  handleTrusted('oracle:black-box-query', (_event, rawRequest?: unknown) =>
    dbGuard.runRead(() => blackBoxService.queryEvents(assertBlackBoxQueryRequest(rawRequest)))
  );
  handleTrusted(
    'oracle:black-box-event-detail',
    (_event, rawEventId: unknown, rawWindowMinutes?: unknown) =>
      dbGuard.runRead(() =>
        blackBoxService.getEventDetail(
          assertId(rawEventId, 'eventId'),
          assertBlackBoxWindowMinutes(rawWindowMinutes)
        )
      )
  );
  handleTrusted('oracle:black-box-sessions-list', () =>
    dbGuard.runRead(() => blackBoxService.listSessions())
  );
  handleTrusted('oracle:black-box-sessions-create', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => blackBoxService.createSession(assertBlackBoxSessionInput(rawInput)))
  );
  handleTrusted('oracle:black-box-sessions-update', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() => blackBoxService.updateSession(assertBlackBoxSessionUpdateInput(rawInput)))
  );
  handleTrusted('oracle:black-box-sessions-delete', (_event, rawSessionId: unknown) =>
    dbGuard.runWrite(() => blackBoxService.deleteSession(assertId(rawSessionId, 'sessionId')))
  );
  handleTrusted('oracle:black-box-investigate-ai', async (_event, rawRequest: unknown) => {
    const req = assertBlackBoxAiInvestigationRequest(rawRequest);
    if (!dbGuard.canRead()) {
      throw new Error('Cannot investigate Black Box history while database is closed.');
    }
    return blackBoxService.investigateWithAi(req);
  });
  handleTrusted('oracle:black-box-clear', (_event, rawRequest: unknown) => {
    const req = assertBlackBoxClearRequest(rawRequest);
    return dbGuard.runWriteAction(() =>
      blackBoxService.clearHistory(req.confirmed, req.preserveSessions)
    );
  });

  // =========================================================================
  // PHASE 5 EXTENSION: ORACLE SIMULATION CHAMBER (TRUSTED-SENDER ONLY)
  // =========================================================================

  handleTrusted('oracle:simulation-get-baseline', (_event, rawForceRefresh?: unknown) => {
    const force = typeof rawForceRefresh === 'boolean' ? rawForceRefresh : false;
    return simulationChamberService.getBaseline(force);
  });
  handleTrusted('oracle:simulation-run', (_event, rawInputs: unknown) => {
    const inputs = assertSimulationScenarioInputs(rawInputs);
    return simulationChamberService.runSimulation(inputs);
  });
  handleTrusted('oracle:simulation-save-scenario', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() =>
      simulationChamberService.saveScenario(assertSimulationSaveScenarioInput(rawInput))
    )
  );
  handleTrusted('oracle:simulation-list-scenarios', (_event, rawLimit?: unknown) => {
    const limit =
      typeof rawLimit === 'number' && Number.isInteger(rawLimit)
        ? Math.max(1, Math.min(200, rawLimit))
        : 50;
    return dbGuard.runRead(() => simulationChamberService.listScenarios(limit));
  });
  handleTrusted('oracle:simulation-get-scenario', (_event, rawId: unknown) =>
    dbGuard.runRead(() => simulationChamberService.getScenario(assertId(rawId, 'scenarioId')))
  );
  handleTrusted('oracle:simulation-update-scenario', (_event, rawInput: unknown) =>
    dbGuard.runWrite(() =>
      simulationChamberService.updateScenario(assertSimulationUpdateScenarioInput(rawInput))
    )
  );
  handleTrusted('oracle:simulation-delete-scenario', (_event, rawId: unknown) =>
    dbGuard.runWrite(() => simulationChamberService.deleteScenario(assertId(rawId, 'scenarioId')))
  );
  handleTrusted('oracle:simulation-compare', (_event, rawInput: unknown) =>
    dbGuard.runRead(() =>
      simulationChamberService.compareScenarios(assertSimulationCompareRequest(rawInput).scenarioIds)
    )
  );
  handleTrusted('oracle:simulation-explain-ai', async (_event, rawInput: unknown) => {
    const req = assertSimulationExplainAiRequest(rawInput);
    if (!dbGuard.canRead()) {
      throw new Error('Cannot request AI explanation while database is closed.');
    }
    return simulationChamberService.explainWithAi(req);
  });
}
