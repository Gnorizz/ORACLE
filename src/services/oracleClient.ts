import type {
  ActionResult,
  ActivityEntry,
  AiConnectionTestResult,
  AIConfigUpdateInput,
  AiDispatchRequest,
  AiDispatchResult,
  AiModelCatalogResult,
  AIProviderId,
  AiStreamEvent,
  ApplicationActionRequest,
  ApplicationActionResult,
  AppSettings,
  ApplicationsDiscoverySnapshot,
  AutomationRunRecord,
  AutomationWorkflowInput,
  AutomationWorkflowRecord,
  AutomationWorkflowUpdateInput,
  BlackBoxAiInvestigationRequest,
  BlackBoxAiInvestigationResult,
  BlackBoxEventDetail,
  BlackBoxEventQueryRequest,
  BlackBoxEventQueryResult,
  BlackBoxOverview,
  BlackBoxSessionInput,
  BlackBoxSessionRecord,
  BlackBoxSessionUpdateInput,
  CommandActionDefinition,
  CommandExecutionRecord,
  CommandPlanRecord,
  ConversationMessage,
  ConversationRecord,
  ConversationSearchResult,
  CreateFocusSessionInput,
  FileBrowseRequest,
  FocusIntelligenceDailyBucket,
  FocusIntelligenceSnapshot,
  FocusSessionRecord,
  FileBrowseResult,
  FileDeleteRequest,
  FileMkdirRequest,
  FileOperationResult,
  FilePropertiesResult,
  FileRenameRequest,
  FileRootDescriptor,
  FileSearchRequest,
  FileSearchResult,
  FileTransferRequest,
  MaintenanceCleanupRequest,
  MaintenanceCleanupResult,
  MaintenanceHistoryEntry,
  MaintenanceInspectionSnapshot,
  MaintenanceToolId,
  NavRouteId,
  NetworkDiagnosticsState,
  NetworkDnsDiagnosticRequest,
  NetworkDnsDiagnosticResult,
  NetworkExportOptions,
  NetworkExportPreview,
  NetworkExportResult,
  NetworkGatewayDiagnosticResult,
  NetworkSnapshot,
  NetworkThroughputHistory,
  NoteRecord,
  NotificationEntry,
  ProcessDiscoverySnapshot,
  ProcessHistoryResult,
  ProcessTerminationRequest,
  ProcessTerminationResult,
  QuickActionDescriptor,
  QuickActionId,
  QuickActionPreferenceUpdateRequest,
  SimulationAiExplanationResult,
  SimulationBaselineSnapshot,
  SimulationComparisonResult,
  SimulationModelOutputs,
  SimulationScenarioInputs,
  SimulationScenarioRecord,
  StartupDiscoverySnapshot,
  StartupToggleRequest,
  StartupToggleResult,
  StorageApprovedRoot,
  StorageConsumerScanRequest,
  StorageConsumerScanResult,
  StorageCustomRootResult,
  StorageScanKind,
  StorageTempQueueState,
  StorageTempQueueUpdateRequest,
  StorageTempScanResult,
  StorageVolumesSnapshot,
  SystemAlertSummary,
  SystemAlertThresholds,
  SystemControlDescriptor,
  SystemControlRequest,
  SystemControlResult,
  SystemHardwareProfile,
  SystemIdentity,
  SystemIntelligenceReport,
  SystemMetricSnapshot,
  SystemTelemetryHistory,
  SystemTelemetryState,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  TelemetryWindow,
  TimeMachineConfig,
  TimeMachineEventCategory,
  TimeMachinePeriodComparison,
  TimeMachineQueryResult,
  TimeMachineRange,
  TimeMachineSnapshot,
  ValidatedAIActionDescriptor,
  WindowState,
  WorkspacePresetInput,
  WorkspacePresetRecord,
} from '../types/oracle';
import { getLocalDateKey, isValidIsoDateKey } from '../utils/productivity';

export const DEFAULT_APP_SETTINGS: AppSettings = {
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

export const VALIDATED_AI_ACTIONS: ValidatedAIActionDescriptor[] = [
  {
    id: 'system.explain_snapshot',
    label: 'Explain System Snapshot',
    description: 'Reads the current OS summary and explains CPU and memory headroom without modifying files.',
    tier: 'read-only',
    phase: 'phase-1',
  },
  {
    id: 'app.open_view',
    label: 'Navigate ORACLE View',
    description: 'Directs the interface to a specific ORACLE module such as Workspace or Settings.',
    tier: 'read-only',
    phase: 'phase-1',
  },
  {
    id: 'system.open_task_manager',
    label: 'Open Task Manager',
    description: 'Launches Windows Task Manager using the approved desktop quick action allowlist.',
    tier: 'approval-required',
    phase: 'phase-2',
  },
  {
    id: 'files.suggest_organisation',
    label: 'Organise Selected Folder',
    description: 'Proposes grouping rules inside user-approved directories before any file moves run.',
    tier: 'approval-required',
    phase: 'phase-3',
  },
  {
    id: 'storage.remove_temp_items',
    label: 'Remove Temporary Files',
    description: 'Deletes explicitly reviewed temporary files after secondary confirmation.',
    tier: 'destructive',
    phase: 'phase-3',
  },
];

const STORAGE_KEYS = {
  settings: 'oracle.settings.v1',
  notes: 'oracle.notes.v1',
  tasks: 'oracle.tasks.v1',
  conversations: 'oracle.conversations.v1',
  messages: 'oracle.messages.v1',
  focusSessions: 'oracle.focusSessions.v1',
  workspacePresets: 'oracle.workspacePresets.v1',
  activity: 'oracle.activity.v1',
  notifications: 'oracle.notifications.v1',
  scenarios: 'oracle.scenarios.v1',
} as const;

function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocal<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors in browser preview
  }
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function mergeSettings(stored: Partial<AppSettings>): AppSettings {
  return {
    ...DEFAULT_APP_SETTINGS,
    ...stored,
    appearance: { ...DEFAULT_APP_SETTINGS.appearance, ...stored.appearance },
    application: { ...DEFAULT_APP_SETTINGS.application, ...stored.application },
    notifications: { ...DEFAULT_APP_SETTINGS.notifications, ...stored.notifications },
    ai: { ...DEFAULT_APP_SETTINGS.ai, ...stored.ai },
    privacy: { ...DEFAULT_APP_SETTINGS.privacy, ...stored.privacy },
    dashboardWidgets: { ...DEFAULT_APP_SETTINGS.dashboardWidgets, ...stored.dashboardWidgets },
    quickActions: Array.isArray(stored.quickActions)
      ? stored.quickActions
      : DEFAULT_APP_SETTINGS.quickActions,
  };
}

export const isElectronRuntime = (): boolean => Boolean(window.oracleAPI);

export const oracleClient = {
  isElectron(): boolean {
    return Boolean(window.oracleAPI);
  },

  window: {
    async minimise(): Promise<ActionResult> {
      if (window.oracleAPI) {
        await window.oracleAPI.window.minimise();
        return { ok: true, message: 'Window minimised.' };
      }
      return { ok: false, message: 'Minimise requires the Windows desktop runtime.', code: 'BROWSER_PREVIEW' };
    },
    async toggleMaximise(): Promise<boolean> {
      if (window.oracleAPI) {
        return window.oracleAPI.window.toggleMaximise();
      }
      return false;
    },
    async close(): Promise<ActionResult> {
      if (window.oracleAPI) {
        await window.oracleAPI.window.close();
        return { ok: true, message: 'Window closed or minimised to tray.' };
      }
      return { ok: false, message: 'Window close and tray hide require the Windows desktop runtime.', code: 'BROWSER_PREVIEW' };
    },
    onStateChange(cb: (state: WindowState) => void): () => void {
      return window.oracleAPI ? window.oracleAPI.window.onStateChange(cb) : () => {};
    },
    onNavigate(cb: (route: NavRouteId) => void): () => void {
      return window.oracleAPI ? window.oracleAPI.window.onNavigate(cb) : () => {};
    },
  },

  system: {
    async getIdentity(): Promise<SystemIdentity> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.getIdentity();
      }
      return {
        runtime: 'browser',
        platform: navigator.platform || 'Browser Preview',
        osVersion: 'Windows desktop runtime not attached',
        hostname: 'Local Preview Session',
        arch: 'web',
        appVersion: '0.1.0-phase1',
        schemaVersion: 1,
      };
    },

    async getSnapshot(): Promise<SystemMetricSnapshot> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.getSnapshot();
      }
      return {
        available: false,
        reason: 'Live hardware metrics are unavailable in browser preview. Export and launch the Electron desktop build on Windows to connect native monitoring.',
        capturedAt: null,
        cpu: { usagePercent: null, cores: null, model: null },
        memory: { usedBytes: null, totalBytes: null, usagePercent: null },
        storage: { usedBytes: null, totalBytes: null, usagePercent: null, volume: null },
        gpu: { name: null, driverVersion: null, available: false },
      };
    },

    async getHardwareProfile(): Promise<SystemHardwareProfile> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.getHardwareProfile();
      }
      return {
        available: false,
        runtime: 'browser',
        collectedAt: null,
        reason:
          'Hardware profiling requires the Windows Electron desktop build and cannot run inside a browser preview.',
        powershellAvailable: false,
        warnings: [],
        os: {
          platform: navigator.platform || 'Browser Preview',
          caption: null,
          version: null,
          displayVersion: null,
          buildNumber: null,
          architecture: 'web',
          hostname: 'Local Preview Session',
          uptimeSeconds: null,
        },
        device: {
          manufacturer: null,
          model: null,
          systemType: null,
          biosVendor: null,
          biosVersion: null,
        },
        cpu: {
          model: null,
          manufacturer: null,
          physicalCores: null,
          logicalCores: null,
          maxClockMhz: null,
          architecture: null,
        },
        memory: {
          totalBytes: null,
          usableBytes: null,
          slotCount: null,
          speedMhz: null,
        },
        gpus: [],
        storageDevices: [],
        storageVolumes: [],
      };
    },

    async getTelemetryLatest(): Promise<SystemTelemetryState> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.getTelemetryLatest();
      }
      return {
        available: false,
        running: false,
        runtime: 'browser',
        reason:
          'Live system telemetry requires the Windows Electron desktop runtime and is unavailable in browser preview.',
        fastIntervalMs: 2000,
        slowIntervalMs: 30000,
        maxBufferSamples: 1800,
        bufferedSamples: 0,
        startedAt: null,
        lastFastSampleAt: null,
        lastSlowSampleAt: null,
        lastError: null,
        latest: null,
      };
    },

    async getTelemetryHistory(windowKey: TelemetryWindow = '15m'): Promise<SystemTelemetryHistory> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.getTelemetryHistory(windowKey);
      }
      const windowMs = windowKey === '5m' ? 300_000 : windowKey === '1h' ? 3_600_000 : 900_000;
      return {
        available: false,
        runtime: 'browser',
        reason:
          'Historical live telemetry requires the Windows Electron desktop runtime and is unavailable in browser preview.',
        window: windowKey,
        windowMs,
        retrievedAt: new Date().toISOString(),
        sampleCount: 0,
        samples: [],
      };
    },

    async getAlertsState(): Promise<SystemAlertSummary> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.getAlertsState();
      }
      const settings = await oracleClient.settings.get();
      return {
        available: false,
        running: false,
        runtime: 'browser',
        reason:
          'System alert evaluation requires the Windows Electron desktop runtime and is unavailable in browser preview.',
        thresholds: {
          enabled: settings.notifications.enabled,
          cpuWarningThreshold: settings.notifications.cpuWarningThreshold,
          memoryWarningThreshold: settings.notifications.memoryWarningThreshold,
          storageWarningThreshold: settings.notifications.storageWarningThreshold,
          cpuConsecutiveSamples: 3,
          memoryConsecutiveSamples: 2,
          cooldownMs: 300_000,
        },
        activeCount: 0,
        unacknowledgedCount: 0,
        historyCount: 0,
        maxHistoryCount: 100,
        lastEvaluatedAt: null,
        activeAlerts: [],
        history: [],
      };
    },

    async acknowledgeAlert(alertId: string): Promise<ActionResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.acknowledgeAlert(alertId);
      }
      return {
        ok: false,
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message: 'Alert acknowledgement requires the Windows Electron desktop runtime.',
      };
    },

    async dismissAlert(alertId: string): Promise<ActionResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.dismissAlert(alertId);
      }
      return {
        ok: false,
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message: 'Alert dismissal requires the Windows Electron desktop runtime.',
      };
    },

    async updateAlertThresholds(
      patch: Partial<SystemAlertThresholds>
    ): Promise<SystemAlertThresholds> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.updateAlertThresholds(patch);
      }
      const settings = await oracleClient.settings.get();
      return {
        enabled: patch.enabled ?? settings.notifications.enabled,
        cpuWarningThreshold: patch.cpuWarningThreshold ?? settings.notifications.cpuWarningThreshold,
        memoryWarningThreshold:
          patch.memoryWarningThreshold ?? settings.notifications.memoryWarningThreshold,
        storageWarningThreshold:
          patch.storageWarningThreshold ?? settings.notifications.storageWarningThreshold,
        cpuConsecutiveSamples: patch.cpuConsecutiveSamples ?? 3,
        memoryConsecutiveSamples: patch.memoryConsecutiveSamples ?? 2,
        cooldownMs: patch.cooldownMs ?? 300_000,
      };
    },

    async runQuickAction(actionId: QuickActionId): Promise<ActionResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.runQuickAction(actionId);
      }
      const action = DEFAULT_APP_SETTINGS.quickActions.find((a) => a.id === actionId);
      const label = action ? action.label : actionId;
      await oracleClient.activity.append({
        category: 'action',
        title: `Quick action preview: ${label}`,
        detail: 'Available only inside the Electron Windows desktop build.',
      });
      return {
        ok: false,
        code: 'DESKTOP_RUNTIME_REQUIRED',
        message: `${label} requires the Windows Electron desktop build and cannot be launched from browser preview.`,
      };
    },

    async setStartWithWindows(enabled: boolean): Promise<ActionResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.system.setStartWithWindows(enabled);
      }
      return {
        ok: true,
        message: enabled
          ? 'Preference saved locally. Windows login-item registration applies in the desktop build.'
          : 'Startup preference disabled.',
      };
    },
  },

  processes: {
    async getSnapshot(): Promise<ProcessDiscoverySnapshot> {
      if (window.oracleAPI) {
        return window.oracleAPI.processes.getSnapshot();
      }
      return {
        available: false,
        running: false,
        runtime: 'browser',
        collectedAt: null,
        reason:
          'Running-process discovery requires the Windows Electron desktop build and is unavailable in browser preview.',
        error: null,
        warnings: [],
        cpuBasis: 'normalized-logical-cores',
        logicalCores: null,
        totalMemoryBytes: null,
        processCount: 0,
        applicationCount: 0,
        baselineEstablished: false,
        historyTrackedProcesses: 0,
        maxHistorySamplesPerProcess: 60,
        processes: [],
        applications: [],
      };
    },

    async getHistory(pid: number, limit?: number): Promise<ProcessHistoryResult> {
      if (!Number.isInteger(pid) || pid <= 0 || pid > 4_194_304) {
        throw new Error('Invalid process PID: expected integer between 1 and 4194304');
      }
      if (
        limit !== undefined &&
        (!Number.isInteger(limit) || limit < 1 || limit > 300)
      ) {
        throw new Error('Invalid process history limit: expected integer between 1 and 300');
      }
      if (window.oracleAPI) {
        return window.oracleAPI.processes.getHistory(pid, limit);
      }
      return {
        available: false,
        runtime: 'browser',
        reason:
          'Per-process resource history requires the Windows Electron desktop build and is unavailable in browser preview.',
        pid,
        processName: null,
        executablePath: null,
        startTime: null,
        historyKey: null,
        active: false,
        sampleCount: 0,
        maxSamplesPerProcess: 60,
        samples: [],
      };
    },

    async terminateGraceful(request: ProcessTerminationRequest): Promise<ProcessTerminationResult> {
      if (!Number.isInteger(request.pid) || request.pid <= 0 || request.pid === 4 || request.pid > 4_194_304) {
        throw new Error('Invalid process PID: expected positive non-kernel integer between 1 and 4194304');
      }
      if (window.oracleAPI) {
        return window.oracleAPI.processes.terminateGraceful(request);
      }
      return {
        ok: false,
        pid: request.pid,
        mode: 'graceful',
        outcome: 'rejected',
        code: 'BROWSER_PREVIEW',
        message: 'Process termination requires the Windows Electron desktop build and cannot run in browser preview.',
        timestamp: new Date().toISOString(),
        processName: null,
        executablePath: null,
        startTime: null,
        verified: false,
      };
    },

    async terminateForce(request: ProcessTerminationRequest): Promise<ProcessTerminationResult> {
      if (!Number.isInteger(request.pid) || request.pid <= 0 || request.pid === 4 || request.pid > 4_194_304) {
        throw new Error('Invalid process PID: expected positive non-kernel integer between 1 and 4194304');
      }
      if (window.oracleAPI) {
        return window.oracleAPI.processes.terminateForce(request);
      }
      return {
        ok: false,
        pid: request.pid,
        mode: 'force',
        outcome: 'rejected',
        code: 'BROWSER_PREVIEW',
        message: 'Force process termination requires the Windows Electron desktop build and cannot run in browser preview.',
        timestamp: new Date().toISOString(),
        processName: null,
        executablePath: null,
        startTime: null,
        verified: false,
      };
    },
  },

  applications: {
    async getSnapshot(options?: { forceRefresh?: boolean }): Promise<ApplicationsDiscoverySnapshot> {
      if (window.oracleAPI) {
        return window.oracleAPI.applications.getSnapshot(options);
      }
      return {
        available: false,
        running: false,
        runtime: 'browser',
        collectedAt: null,
        reason: 'Installed application discovery requires the Windows Electron desktop build and is unavailable in browser preview.',
        warnings: [],
        totalCount: 0,
        truncated: false,
        applications: [],
      };
    },
  },

  storage: {
    async getVolumes(): Promise<StorageVolumesSnapshot> {
      if (window.oracleAPI) {
        return window.oracleAPI.storage.getVolumes();
      }
      const settings = await oracleClient.settings.get();
      const warningThreshold = settings.notifications.storageWarningThreshold;
      return {
        available: false,
        runtime: 'browser',
        collectedAt: null,
        reason:
          'Volume-level storage inspection requires the Windows Electron desktop runtime and is unavailable in browser preview.',
        powershellAvailable: false,
        warnings: [],
        primaryMount: null,
        warningThreshold,
        criticalThreshold: Math.max(97, Math.min(99, warningThreshold + 5)),
        devices: [],
        volumes: [],
      };
    },

    async getApprovedRoots(): Promise<StorageApprovedRoot[]> {
      if (window.oracleAPI) {
        return window.oracleAPI.storage.getApprovedRoots();
      }
      return [];
    },

    async addCustomRoot(): Promise<StorageCustomRootResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.storage.addCustomRoot();
      }
      return {
        ok: false,
        cancelled: false,
        root: null,
        code: 'BROWSER_PREVIEW',
        message: 'Native folder approval requires the Windows Electron desktop build.',
      };
    },

    async removeCustomRoot(rootPath: string): Promise<ActionResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.storage.removeCustomRoot(rootPath);
      }
      return {
        ok: false,
        code: 'BROWSER_PREVIEW',
        message: 'Custom folder management requires the Windows Electron desktop build.',
      };
    },

    async scanTopConsumers(
      request: StorageConsumerScanRequest
    ): Promise<StorageConsumerScanResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.storage.scanTopConsumers(request);
      }
      const now = new Date().toISOString();
      return {
        ok: false,
        available: false,
        runtime: 'browser',
        code: 'BROWSER_PREVIEW',
        scanId: null,
        rootPath: request.rootPath,
        rootLabel: request.rootPath,
        startedAt: now,
        completedAt: now,
        durationMs: 0,
        cancelled: false,
        truncated: false,
        truncationReasons: [],
        entriesVisited: 0,
        accessibleEntries: 0,
        skippedEntries: 0,
        skippedSymlinks: 0,
        skippedProtected: 0,
        totalMeasuredBytes: 0,
        topFolders: [],
        topFiles: [],
        warnings: [],
        reason:
          'Approved-directory scanning requires the Windows Electron desktop runtime and cannot run in browser preview.',
      };
    },

    async scanTempCandidates(): Promise<StorageTempScanResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.storage.scanTempCandidates();
      }
      const now = new Date().toISOString();
      return {
        ok: false,
        available: false,
        runtime: 'browser',
        code: 'BROWSER_PREVIEW',
        scanId: null,
        rootsScanned: [],
        startedAt: now,
        completedAt: now,
        durationMs: 0,
        cancelled: false,
        truncated: false,
        truncationReasons: [],
        entriesVisited: 0,
        skippedEntries: 0,
        skippedSymlinks: 0,
        skippedProtected: 0,
        candidateCount: 0,
        totalCandidateBytes: 0,
        maxQueueSize: 250,
        candidates: [],
        warnings: [],
        reason:
          'Temporary-file candidate discovery requires the Windows Electron desktop runtime and cannot run in browser preview.',
      };
    },

    async cancelScan(scanId?: string): Promise<ActionResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.storage.cancelScan(scanId);
      }
      return {
        ok: false,
        code: 'BROWSER_PREVIEW',
        message: 'Scan cancellation requires the Windows Electron desktop build.',
      };
    },

    async cancelScanByKind(kind: StorageScanKind): Promise<ActionResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.storage.cancelScanByKind(kind);
      }
      return {
        ok: false,
        code: 'BROWSER_PREVIEW',
        message: 'Scan cancellation requires the Windows Electron desktop build.',
      };
    },

    async getTempQueue(): Promise<StorageTempQueueState> {
      if (window.oracleAPI) {
        return window.oracleAPI.storage.getTempQueue();
      }
      return {
        updatedAt: null,
        maxQueueSize: 250,
        totalCount: 0,
        pendingCount: 0,
        markedCount: 0,
        ignoredCount: 0,
        totalCandidateBytes: 0,
        totalMarkedBytes: 0,
        candidates: [],
      };
    },

    async updateTempQueue(request: StorageTempQueueUpdateRequest): Promise<StorageTempQueueState> {
      if (window.oracleAPI) {
        return window.oracleAPI.storage.updateTempQueue(request);
      }
      return {
        updatedAt: null,
        maxQueueSize: 250,
        totalCount: 0,
        pendingCount: 0,
        markedCount: 0,
        ignoredCount: 0,
        totalCandidateBytes: 0,
        totalMarkedBytes: 0,
        candidates: [],
      };
    },
  },

  network: {
    async getSnapshot(): Promise<NetworkSnapshot> {
      if (window.oracleAPI) {
        return window.oracleAPI.network.getSnapshot();
      }
      return {
        available: false,
        running: false,
        runtime: 'browser',
        collectedAt: null,
        reason:
          'Network adapter inspection and throughput monitoring require the Windows Electron desktop build and are unavailable in browser preview.',
        powershellAvailable: false,
        source: 'none',
        pollIntervalMs: 5000,
        baselineEstablished: false,
        warnings: [],
        adapterCount: 0,
        activeAdapterCount: 0,
        activePhysicalCount: 0,
        totalRxBytesPerSec: null,
        totalTxBytesPerSec: null,
        adapters: [],
      };
    },

    async getHistory(
      windowKey: TelemetryWindow = '15m',
      adapterId = 'aggregate-physical'
    ): Promise<NetworkThroughputHistory> {
      if (window.oracleAPI) {
        return window.oracleAPI.network.getHistory(windowKey, adapterId);
      }
      const windowMs = windowKey === '5m' ? 300_000 : windowKey === '1h' ? 3_600_000 : 900_000;
      return {
        available: false,
        running: false,
        runtime: 'browser',
        reason:
          'Historical network throughput requires the Windows Electron desktop runtime and is unavailable in browser preview.',
        window: windowKey,
        windowMs,
        retrievedAt: new Date().toISOString(),
        pollIntervalMs: 5000,
        maxBufferSamples: 1800,
        adapterId,
        sampleCount: 0,
        samples: [],
        availableAdapters: [],
      };
    },

    async getDiagnosticsState(): Promise<NetworkDiagnosticsState> {
      if (window.oracleAPI) {
        return window.oracleAPI.network.getDiagnosticsState();
      }
      return {
        running: false,
        activeKind: null,
        lastDnsResult: null,
        lastGatewayResult: null,
      };
    },

    async runDnsDiagnostic(
      request: NetworkDnsDiagnosticRequest
    ): Promise<NetworkDnsDiagnosticResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.network.runDnsDiagnostic(request);
      }
      return {
        ok: false,
        available: false,
        runtime: 'browser',
        code: 'BROWSER_PREVIEW',
        status: 'unavailable',
        hostname: typeof request?.hostname === 'string' ? request.hostname.trim() : '',
        resolvedAddresses: [],
        latencyMs: null,
        testedAt: new Date().toISOString(),
        durationMs: 0,
        message:
          'Read-only DNS diagnostics require the Windows Electron desktop build and cannot run in browser preview.',
        disclosure:
          'Querying a DNS hostname uses your system DNS resolver and may send a lookup outside this device.',
      };
    },

    async runGatewayDiagnostic(): Promise<NetworkGatewayDiagnosticResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.network.runGatewayDiagnostic();
      }
      return {
        ok: false,
        available: false,
        runtime: 'browser',
        code: 'BROWSER_PREVIEW',
        status: 'unavailable',
        targets: [],
        testedAt: new Date().toISOString(),
        durationMs: 0,
        message:
          'Gateway ICMP reachability checks require the Windows Electron desktop build and cannot run in browser preview.',
        note:
          'Gateway checks use a single ICMP echo request derived from active adapter inventory. Routers and firewalls frequently block ICMP ping, so a timeout does not prove the network is offline.',
      };
    },

    async cancelDiagnostic(): Promise<ActionResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.network.cancelDiagnostic();
      }
      return {
        ok: false,
        code: 'BROWSER_PREVIEW',
        message: 'Diagnostic cancellation requires the Windows Electron desktop build.',
      };
    },

    async previewExport(options: NetworkExportOptions): Promise<NetworkExportPreview> {
      if (window.oracleAPI) {
        return window.oracleAPI.network.previewExport(options);
      }
      return {
        ok: false,
        format: options.format,
        redactIdentifiers: options.redactIdentifiers,
        content: 'Diagnostic summary export preview requires the Windows Electron desktop build.',
        byteLength: 0,
        maxBytes: 512 * 1024,
        truncated: false,
      };
    },

    async exportSummary(options: NetworkExportOptions): Promise<NetworkExportResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.network.exportSummary(options);
      }
      return {
        ok: false,
        cancelled: false,
        code: 'BROWSER_PREVIEW',
        format: options.format,
        redactIdentifiers: options.redactIdentifiers,
        message:
          'Exporting diagnostic summaries requires the Windows Electron desktop build.',
      };
    },
  },

  settings: {
    async get(): Promise<AppSettings> {
      if (window.oracleAPI) {
        return window.oracleAPI.settings.get();
      }
      return mergeSettings(readLocal<Partial<AppSettings>>(STORAGE_KEYS.settings, {}));
    },
    async update(next: AppSettings): Promise<AppSettings> {
      if (window.oracleAPI) {
        return window.oracleAPI.settings.update(next);
      }
      const merged = mergeSettings(next);
      writeLocal(STORAGE_KEYS.settings, merged);
      return merged;
    },
    async resetAllLocalData(): Promise<ActionResult> {
      if (window.oracleAPI) {
        return window.oracleAPI.settings.resetAllLocalData();
      }
      Object.values(STORAGE_KEYS).forEach((k) => window.localStorage.removeItem(k));
      return { ok: true, message: 'All local browser preview data has been cleared.' };
    },
  },

  notes: {
    async list(): Promise<NoteRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.notes.list();
      const notes = readLocal<Partial<NoteRecord>[]>(STORAGE_KEYS.notes, []).map((n) => ({
        id: n.id ?? makeId(),
        title: n.title ?? 'Untitled note',
        content: n.content ?? '',
        category: typeof n.category === 'string' && n.category.trim() ? n.category.trim() : 'General',
        pinned: Boolean(n.pinned),
        archived: Boolean(n.archived),
        createdAt: n.createdAt ?? new Date().toISOString(),
        updatedAt: n.updatedAt ?? new Date().toISOString(),
      }));
      return [...notes].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
    },
    async create(input: {
      title: string;
      content: string;
      category?: string;
      pinned?: boolean;
      archived?: boolean;
    }): Promise<NoteRecord> {
      if (window.oracleAPI) return window.oracleAPI.notes.create(input);
      const now = new Date().toISOString();
      const record: NoteRecord = {
        id: makeId(),
        title: input.title.trim() || 'Untitled note',
        content: input.content,
        category: input.category?.trim() || 'General',
        pinned: Boolean(input.pinned),
        archived: Boolean(input.archived),
        createdAt: now,
        updatedAt: now,
      };
      const all = await oracleClient.notes.list();
      writeLocal(STORAGE_KEYS.notes, [record, ...all]);
      await oracleClient.activity.append({ category: 'workspace', title: 'Note created', detail: record.title });
      return record;
    },
    async update(input: {
      id: string;
      title?: string;
      content?: string;
      category?: string;
      pinned?: boolean;
      archived?: boolean;
    }): Promise<NoteRecord> {
      if (window.oracleAPI) return window.oracleAPI.notes.update(input);
      const all = await oracleClient.notes.list();
      const idx = all.findIndex((n) => n.id === input.id);
      if (idx === -1) throw new Error('Note not found');
      const prev = all[idx];
      const updated: NoteRecord = {
        ...prev,
        title: input.title !== undefined ? input.title.trim() || 'Untitled note' : prev.title,
        content: input.content !== undefined ? input.content : prev.content,
        category: input.category !== undefined ? input.category.trim() || 'General' : prev.category,
        pinned: input.pinned !== undefined ? Boolean(input.pinned) : prev.pinned,
        archived: input.archived !== undefined ? Boolean(input.archived) : prev.archived,
        updatedAt: new Date().toISOString(),
      };
      all[idx] = updated;
      writeLocal(STORAGE_KEYS.notes, all);
      return updated;
    },
    async remove(id: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.notes.remove(id);
      const all = await oracleClient.notes.list();
      const target = all.find((n) => n.id === id);
      writeLocal(STORAGE_KEYS.notes, all.filter((n) => n.id !== id));
      await oracleClient.activity.append({ category: 'workspace', title: 'Note deleted', detail: target?.title ?? 'Removed note' });
    },
  },

  tasks: {
    async list(): Promise<TaskRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.tasks.list();
      const tasks = readLocal<Partial<TaskRecord>[]>(STORAGE_KEYS.tasks, []).map((t) => {
        const completed = Boolean(t.completed || t.status === 'done');
        const status: TaskStatus = completed
          ? 'done'
          : t.status === 'in-progress'
            ? 'in-progress'
            : 'todo';
        return {
          id: t.id ?? makeId(),
          title: t.title ?? 'Untitled task',
          notes: t.notes ?? '',
          completed,
          status,
          category: typeof t.category === 'string' && t.category.trim() ? t.category.trim() : 'General',
          dueDate: t.dueDate ?? null,
          priority: (t.priority ?? 'normal') as TaskPriority,
          completedAt: t.completedAt ?? (completed ? (t.updatedAt ?? null) : null),
          createdAt: t.createdAt ?? new Date().toISOString(),
          updatedAt: t.updatedAt ?? new Date().toISOString(),
        };
      });
      return [...tasks].sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const aDue = a.dueDate ?? '9999-12-31';
        const bDue = b.dueDate ?? '9999-12-31';
        if (aDue !== bDue) return aDue.localeCompare(bDue);
        return b.updatedAt.localeCompare(a.updatedAt);
      });
    },
    async create(input: {
      title: string;
      notes: string;
      dueDate: string | null;
      priority: TaskPriority;
      status?: TaskStatus;
      category?: string;
    }): Promise<TaskRecord> {
      if (window.oracleAPI) return window.oracleAPI.tasks.create(input);
      const now = new Date().toISOString();
      const status: TaskStatus = input.status ?? 'todo';
      const completed = status === 'done';
      const record: TaskRecord = {
        id: makeId(),
        title: input.title.trim(),
        notes: input.notes,
        completed,
        status,
        category: input.category?.trim() || 'General',
        dueDate: input.dueDate,
        priority: input.priority,
        completedAt: completed ? now : null,
        createdAt: now,
        updatedAt: now,
      };
      const all = await oracleClient.tasks.list();
      writeLocal(STORAGE_KEYS.tasks, [record, ...all]);
      await oracleClient.activity.append({ category: 'workspace', title: 'Task added', detail: record.title });
      return record;
    },
    async update(input: Partial<Omit<TaskRecord, 'createdAt' | 'updatedAt'>> & { id: string }): Promise<TaskRecord> {
      if (window.oracleAPI) return window.oracleAPI.tasks.update(input);
      const all = await oracleClient.tasks.list();
      const idx = all.findIndex((t) => t.id === input.id);
      if (idx === -1) throw new Error('Task not found');
      const prev = all[idx];
      const now = new Date().toISOString();
      let nextStatus: TaskStatus = input.status ?? prev.status;
      let nextCompleted = prev.completed;
      if (input.status !== undefined) {
        nextCompleted = input.status === 'done';
      } else if (input.completed !== undefined) {
        nextCompleted = input.completed;
        nextStatus = input.completed ? 'done' : prev.status === 'done' ? 'todo' : prev.status;
      }
      const nextCompletedAt =
        nextCompleted && !prev.completed
          ? now
          : !nextCompleted
            ? null
            : prev.completedAt ?? now;
      const updated: TaskRecord = {
        ...prev,
        ...input,
        title: input.title !== undefined ? input.title.trim() : prev.title,
        category: input.category !== undefined ? input.category.trim() || 'General' : prev.category,
        completed: nextCompleted,
        status: nextStatus,
        completedAt: nextCompletedAt,
        updatedAt: now,
      };
      all[idx] = updated;
      writeLocal(STORAGE_KEYS.tasks, all);
      if (updated.completed !== prev.completed) {
        await oracleClient.activity.append({
          category: 'workspace',
          title: updated.completed ? 'Task completed' : 'Task reopened',
          detail: updated.title,
        });
      }
      return updated;
    },
    async remove(id: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.tasks.remove(id);
      const all = await oracleClient.tasks.list();
      const target = all.find((t) => t.id === id);
      writeLocal(STORAGE_KEYS.tasks, all.filter((t) => t.id !== id));
      await oracleClient.activity.append({ category: 'workspace', title: 'Task deleted', detail: target?.title ?? 'Removed task' });
    },
  },

  conversations: {
    async list(): Promise<ConversationRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.conversations.list();
      return readLocal<ConversationRecord[]>(STORAGE_KEYS.conversations, []).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      );
    },
    async create(title: string): Promise<ConversationRecord> {
      if (window.oracleAPI) return window.oracleAPI.conversations.create(title);
      const settings = await oracleClient.settings.get();
      const now = new Date().toISOString();
      const record: ConversationRecord = {
        id: makeId(),
        title: title.trim() || 'New conversation',
        provider: settings.ai.provider,
        model: settings.ai.model,
        createdAt: now,
        updatedAt: now,
      };
      const all = readLocal<ConversationRecord[]>(STORAGE_KEYS.conversations, []);
      writeLocal(STORAGE_KEYS.conversations, [record, ...all]);
      return record;
    },
    async rename(conversationId: string, title: string): Promise<ConversationRecord> {
      if (window.oracleAPI) return window.oracleAPI.conversations.rename(conversationId, title);
      const convs = readLocal<ConversationRecord[]>(STORAGE_KEYS.conversations, []);
      const idx = convs.findIndex((c) => c.id === conversationId);
      if (idx === -1) throw new Error('Conversation not found');
      const updated: ConversationRecord = {
        ...convs[idx],
        title: title.trim() || 'Untitled conversation',
        updatedAt: new Date().toISOString(),
      };
      convs[idx] = updated;
      writeLocal(STORAGE_KEYS.conversations, convs);
      return updated;
    },
    async search(query: string): Promise<ConversationSearchResult[]> {
      if (window.oracleAPI) return window.oracleAPI.conversations.search(query);
      const q = query.trim().toLowerCase();
      const convs = await oracleClient.conversations.list();
      if (!q) {
        return convs.map((conversation) => ({ conversation, matchSource: 'title', snippet: null }));
      }
      const msgs = readLocal<ConversationMessage[]>(STORAGE_KEYS.messages, []);
      const results: ConversationSearchResult[] = [];
      for (const conversation of convs) {
        if (conversation.title.toLowerCase().includes(q)) {
          results.push({ conversation, matchSource: 'title', snippet: null });
          continue;
        }
        const matchMsg = msgs.find(
          (m) => m.conversationId === conversation.id && m.content.toLowerCase().includes(q)
        );
        if (matchMsg) {
          const idx = matchMsg.content.toLowerCase().indexOf(q);
          const start = Math.max(0, idx - 36);
          const end = Math.min(matchMsg.content.length, idx + q.length + 60);
          const snippet = `${start > 0 ? '…' : ''}${matchMsg.content.slice(start, end).replace(/\s+/g, ' ').trim()}${end < matchMsg.content.length ? '…' : ''}`;
          results.push({ conversation, matchSource: 'message', snippet });
        }
      }
      return results;
    },
    async getMessages(conversationId: string): Promise<ConversationMessage[]> {
      if (window.oracleAPI) return window.oracleAPI.conversations.getMessages(conversationId);
      const all = readLocal<ConversationMessage[]>(STORAGE_KEYS.messages, []);
      return all.filter((m) => m.conversationId === conversationId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    },
    async addMessage(input: Pick<ConversationMessage, 'conversationId' | 'role' | 'content'>): Promise<ConversationMessage> {
      if (window.oracleAPI) return window.oracleAPI.conversations.addMessage(input);
      const now = new Date().toISOString();
      const msg: ConversationMessage = { id: makeId(), ...input, createdAt: now };
      const all = readLocal<ConversationMessage[]>(STORAGE_KEYS.messages, []);
      writeLocal(STORAGE_KEYS.messages, [...all, msg]);
      const convs = readLocal<ConversationRecord[]>(STORAGE_KEYS.conversations, []);
      writeLocal(
        STORAGE_KEYS.conversations,
        convs.map((c) => (c.id === input.conversationId ? { ...c, updatedAt: now } : c))
      );
      return msg;
    },
    async clearMessages(conversationId: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.conversations.clearMessages(conversationId);
      const all = readLocal<ConversationMessage[]>(STORAGE_KEYS.messages, []);
      writeLocal(STORAGE_KEYS.messages, all.filter((m) => m.conversationId !== conversationId));
    },
    async remove(conversationId: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.conversations.remove(conversationId);
      const convs = readLocal<ConversationRecord[]>(STORAGE_KEYS.conversations, []);
      writeLocal(STORAGE_KEYS.conversations, convs.filter((c) => c.id !== conversationId));
      const msgs = readLocal<ConversationMessage[]>(STORAGE_KEYS.messages, []);
      writeLocal(STORAGE_KEYS.messages, msgs.filter((m) => m.conversationId !== conversationId));
    },
  },

  focusSessions: {
    async list(limit = 100): Promise<FocusSessionRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.focusSessions.list(limit);
      const all = readLocal<FocusSessionRecord[]>(STORAGE_KEYS.focusSessions, []);
      return [...all]
        .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
        .slice(0, Math.max(1, Math.min(500, limit)));
    },
    async record(input: CreateFocusSessionInput): Promise<FocusSessionRecord> {
      if (window.oracleAPI) return window.oracleAPI.focusSessions.record(input);
      const record: FocusSessionRecord = {
        id: makeId(),
        mode: input.mode,
        targetDurationSec: Math.max(1, Math.round(input.targetDurationSec)),
        actualDurationSec: Math.max(0, Math.round(input.actualDurationSec)),
        status: input.status,
        label: (input.label ?? '').trim(),
        startedAt: input.startedAt,
        completedAt: input.completedAt,
        createdAt: new Date().toISOString(),
      };
      const all = readLocal<FocusSessionRecord[]>(STORAGE_KEYS.focusSessions, []);
      writeLocal(STORAGE_KEYS.focusSessions, [record, ...all].slice(0, 500));
      if (record.mode === 'focus') {
        await oracleClient.activity.append({
          category: 'workspace',
          title: record.status === 'completed' ? 'Focus session completed' : 'Focus session stopped',
          detail: `${Math.max(1, Math.round(record.actualDurationSec / 60))} min${record.label ? ` · ${record.label}` : ''}`,
        });
      }
      return record;
    },
    async remove(id: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.focusSessions.remove(id);
      const all = readLocal<FocusSessionRecord[]>(STORAGE_KEYS.focusSessions, []);
      writeLocal(STORAGE_KEYS.focusSessions, all.filter((s) => s.id !== id));
    },
  },

  workspacePresets: {
    async list(): Promise<WorkspacePresetRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.workspacePresets.list();
      return readLocal<WorkspacePresetRecord[]>(STORAGE_KEYS.workspacePresets, []).sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
    },
    async create(input: WorkspacePresetInput): Promise<WorkspacePresetRecord> {
      if (window.oracleAPI) return window.oracleAPI.workspacePresets.create(input);
      const now = new Date().toISOString();
      const record: WorkspacePresetRecord = {
        id: makeId(),
        name: input.name.trim(),
        description: input.description.trim(),
        config: input.config,
        isDefault: Boolean(input.isDefault),
        createdAt: now,
        updatedAt: now,
      };
      const all = readLocal<WorkspacePresetRecord[]>(STORAGE_KEYS.workspacePresets, []);
      const next = record.isDefault ? all.map((p) => ({ ...p, isDefault: false })) : all;
      writeLocal(STORAGE_KEYS.workspacePresets, [record, ...next]);
      await oracleClient.activity.append({ category: 'workspace', title: 'Workspace preset created', detail: record.name });
      return record;
    },
    async update(input: WorkspacePresetInput & { id: string }): Promise<WorkspacePresetRecord> {
      if (window.oracleAPI) return window.oracleAPI.workspacePresets.update(input);
      const all = readLocal<WorkspacePresetRecord[]>(STORAGE_KEYS.workspacePresets, []);
      const idx = all.findIndex((p) => p.id === input.id);
      if (idx === -1) throw new Error('Workspace preset not found');
      const now = new Date().toISOString();
      const updated: WorkspacePresetRecord = {
        ...all[idx],
        name: input.name.trim(),
        description: input.description.trim(),
        config: input.config,
        isDefault: input.isDefault !== undefined ? Boolean(input.isDefault) : all[idx].isDefault,
        updatedAt: now,
      };
      const next = all.map((p) => {
        if (p.id === updated.id) return updated;
        return updated.isDefault ? { ...p, isDefault: false } : p;
      });
      writeLocal(STORAGE_KEYS.workspacePresets, next);
      return updated;
    },
    async remove(id: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.workspacePresets.remove(id);
      const all = readLocal<WorkspacePresetRecord[]>(STORAGE_KEYS.workspacePresets, []);
      writeLocal(STORAGE_KEYS.workspacePresets, all.filter((p) => p.id !== id));
    },
    async setDefault(id: string): Promise<WorkspacePresetRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.workspacePresets.setDefault(id);
      const all = readLocal<WorkspacePresetRecord[]>(STORAGE_KEYS.workspacePresets, []);
      const next = all
        .map((p) => ({ ...p, isDefault: p.id === id }))
        .sort((a, b) => {
          if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
          return b.updatedAt.localeCompare(a.updatedAt);
        });
      writeLocal(STORAGE_KEYS.workspacePresets, next);
      return next;
    },
    async apply(id: string): Promise<{ preset: WorkspacePresetRecord; settings: AppSettings }> {
      if (window.oracleAPI) return window.oracleAPI.workspacePresets.apply(id);
      const all = readLocal<WorkspacePresetRecord[]>(STORAGE_KEYS.workspacePresets, []);
      const preset = all.find((p) => p.id === id);
      if (!preset) throw new Error('Workspace preset not found');
      const current = await oracleClient.settings.get();
      const nextSettings: AppSettings = {
        ...current,
        appearance: {
          ...current.appearance,
          theme: preset.config.theme,
          accent: preset.config.accent,
          density: preset.config.density,
          sidebarDefaultCollapsed: preset.config.sidebarCollapsed,
        },
        application: {
          ...current.application,
          defaultRoute: preset.config.defaultRoute,
        },
        dashboardWidgets: { ...preset.config.dashboardWidgets },
      };
      const saved = await oracleClient.settings.update(nextSettings);
      await oracleClient.activity.append({ category: 'workspace', title: 'Workspace preset applied', detail: preset.name });
      return { preset, settings: saved };
    },
  },

  intelligence: {
    async getSnapshot(): Promise<FocusIntelligenceSnapshot> {
      if (window.oracleAPI) return window.oracleAPI.intelligence.getSnapshot();
      const [sessions, tasks] = await Promise.all([
        oracleClient.focusSessions.list(500),
        oracleClient.tasks.list(),
      ]);
      const now = new Date();
      const todayKey = getLocalDateKey(now);
      const buckets: FocusIntelligenceDailyBucket[] = [];
      const bucketMap = new Map<string, FocusIntelligenceDailyBucket>();
      const bucketSeconds = new Map<string, number>();

      for (let offset = 6; offset >= 0; offset -= 1) {
        const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
        const dateKey = getLocalDateKey(day);
        const bucket: FocusIntelligenceDailyBucket = {
          dateKey,
          label: day.toLocaleDateString(undefined, { weekday: 'short' }),
          focusMinutes: 0,
          completedSessions: 0,
          interruptedSessions: 0,
          tasksCompleted: 0,
        };
        buckets.push(bucket);
        bucketMap.set(dateKey, bucket);
        bucketSeconds.set(dateKey, 0);
      }

      let totalFocusSeconds = 0;
      let todayFocusSeconds = 0;
      let weekFocusSeconds = 0;
      let completedFocusSessions = 0;
      let interruptedFocusSessions = 0;
      let completedSum = 0;

      for (const s of sessions) {
        if (s.mode !== 'focus') continue;
        const secs = Math.max(0, Math.floor(s.actualDurationSec));
        totalFocusSeconds += secs;
        if (s.status === 'completed') {
          completedFocusSessions += 1;
          completedSum += secs;
        } else {
          interruptedFocusSessions += 1;
        }
        const dt = new Date(s.completedAt || s.startedAt);
        if (Number.isNaN(dt.getTime())) continue;
        const key = getLocalDateKey(dt);
        if (key === todayKey) todayFocusSeconds += secs;
        const bucket = bucketMap.get(key);
        if (bucket) {
          weekFocusSeconds += secs;
          bucketSeconds.set(key, (bucketSeconds.get(key) ?? 0) + secs);
          if (s.status === 'completed') bucket.completedSessions += 1;
          else bucket.interruptedSessions += 1;
        }
      }
      for (const b of buckets) {
        b.focusMinutes = Math.round(((bucketSeconds.get(b.dateKey) ?? 0) / 60) * 10) / 10;
      }

      let tasksCompleted = 0;
      let tasksPending = 0;
      let tasksOverdue = 0;
      let tasksCompletedToday = 0;
      let tasksCompletedThisWeek = 0;
      for (const t of tasks) {
        if (t.completed || t.status === 'done') {
          tasksCompleted += 1;
          const dt = new Date(t.completedAt || t.updatedAt);
          if (!Number.isNaN(dt.getTime())) {
            const key = getLocalDateKey(dt);
            if (key === todayKey) tasksCompletedToday += 1;
            const bucket = bucketMap.get(key);
            if (bucket) {
              tasksCompletedThisWeek += 1;
              bucket.tasksCompleted += 1;
            }
          }
        } else {
          tasksPending += 1;
          if (isValidIsoDateKey(t.dueDate) && t.dueDate < todayKey) tasksOverdue += 1;
        }
      }

      const observations: string[] = [];
      if (sessions.length === 0 && tasks.length === 0) {
        observations.push(
          'No recorded focus sessions or tasks yet. Complete a Focus Timer session or add tasks to generate local insights.'
        );
      } else {
        if (todayFocusSeconds > 0) {
          const mins = Math.round(todayFocusSeconds / 60);
          observations.push(`Recorded ${mins} minute${mins === 1 ? '' : 's'} of focus time today.`);
        } else if (weekFocusSeconds > 0) {
          observations.push('No focus time recorded today yet. Your 7-day total is active.');
        } else {
          observations.push('No focus sessions have been recorded in the past 7 days.');
        }
        if (tasksOverdue > 0) {
          observations.push(
            `${tasksOverdue} pending task${tasksOverdue === 1 ? ' is' : 's are'} past due based on your local calendar date.`
          );
        } else if (tasksPending > 0) {
          observations.push(`All ${tasksPending} pending task${tasksPending === 1 ? ' is' : 's are'} on schedule or undated.`);
        } else if (tasks.length > 0) {
          observations.push('Every recorded task is currently marked complete.');
        }
        if (completedFocusSessions > 0 && interruptedFocusSessions > 0) {
          const rate = Math.round((completedFocusSessions / (completedFocusSessions + interruptedFocusSessions)) * 100);
          observations.push(
            `Session completion rate is ${rate}% (${completedFocusSessions} completed, ${interruptedFocusSessions} interrupted).`
          );
        }
      }

      return {
        computedAt: now.toISOString(),
        totalFocusSeconds,
        todayFocusSeconds,
        weekFocusSeconds,
        completedFocusSessions,
        interruptedFocusSessions,
        averageFocusSessionSec:
          completedFocusSessions > 0 ? Math.round(completedSum / completedFocusSessions) : null,
        tasksTotal: tasks.length,
        tasksCompleted,
        tasksPending,
        tasksOverdue,
        tasksCompletedToday,
        tasksCompletedThisWeek,
        dailyBuckets: buckets,
        recentSessions: sessions.slice(0, 20),
        observations,
      };
    },
  },

  activity: {
    async list(limit = 50): Promise<ActivityEntry[]> {
      if (window.oracleAPI) return window.oracleAPI.activity.list(limit);
      return readLocal<ActivityEntry[]>(STORAGE_KEYS.activity, []).slice(0, limit);
    },
    async append(input: Pick<ActivityEntry, 'category' | 'title' | 'detail'>): Promise<ActivityEntry> {
      if (window.oracleAPI) return window.oracleAPI.activity.append(input);
      const entry: ActivityEntry = { id: makeId(), ...input, createdAt: new Date().toISOString() };
      const all = readLocal<ActivityEntry[]>(STORAGE_KEYS.activity, []);
      writeLocal(STORAGE_KEYS.activity, [entry, ...all].slice(0, 100));
      return entry;
    },
    async clear(): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.activity.clear();
      writeLocal(STORAGE_KEYS.activity, []);
    },
  },

  notifications: {
    async list(): Promise<NotificationEntry[]> {
      if (window.oracleAPI) return window.oracleAPI.notifications.list();
      return readLocal<NotificationEntry[]>(STORAGE_KEYS.notifications, []);
    },
    async push(input: Pick<NotificationEntry, 'level' | 'title' | 'message'>): Promise<NotificationEntry> {
      if (window.oracleAPI) return window.oracleAPI.notifications.push(input);
      const entry: NotificationEntry = { id: makeId(), ...input, read: false, createdAt: new Date().toISOString() };
      const all = readLocal<NotificationEntry[]>(STORAGE_KEYS.notifications, []);
      writeLocal(STORAGE_KEYS.notifications, [entry, ...all].slice(0, 100));
      return entry;
    },
    async markAllRead(): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.notifications.markAllRead();
      const all = readLocal<NotificationEntry[]>(STORAGE_KEYS.notifications, []);
      writeLocal(STORAGE_KEYS.notifications, all.map((n) => ({ ...n, read: true })));
    },
    async clear(): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.notifications.clear();
      writeLocal(STORAGE_KEYS.notifications, []);
    },
  },

  ai: {
    async updateConfig(input: AIConfigUpdateInput): Promise<AppSettings['ai']> {
      if (window.oracleAPI) return window.oracleAPI.ai.updateConfig(input);
      const settings = await oracleClient.settings.get();
      const next: AppSettings = {
        ...settings,
        ai: {
          ...settings.ai,
          provider: input.provider,
          model: input.model.trim(),
          localEndpoint: input.localEndpoint.trim(),
          // Browser preview never stores API keys in localStorage for security.
          hasStoredApiKey: false,
        },
      };
      await oracleClient.settings.update(next);
      await oracleClient.activity.append({
        category: 'settings',
        title: 'AI preferences updated',
        detail: `Provider set to ${input.provider}`,
      });
      return next.ai;
    },
    async sendMessage(conversationId: string, prompt: string): Promise<ActionResult> {
      if (window.oracleAPI) return window.oracleAPI.ai.sendMessage(conversationId, prompt);
      const settings = await oracleClient.settings.get();
      const message =
        settings.ai.provider === 'none'
          ? 'No AI provider is configured yet. Select a provider under Settings → AI. ORACLE will never send prompts or access system commands without explicit configuration.'
          : 'Browser preview does not dispatch live AI requests or store API keys in browser storage. Run ORACLE on Windows to store credentials securely in the OS vault.';
      await oracleClient.conversations.addMessage({ conversationId, role: 'system', content: message });
      return { ok: false, code: 'PROVIDER_NOT_ACTIVE', message };
    },
    async dispatchStream(request: AiDispatchRequest): Promise<AiDispatchResult> {
      if (window.oracleAPI) return window.oracleAPI.ai.dispatchStream(request);
      const message =
        'Live AI streaming and OS credential storage require the Windows Electron desktop app.';
      await oracleClient.conversations.addMessage({
        conversationId: request.conversationId,
        role: 'system',
        content: message,
      });
      return {
        ok: false,
        requestId: request.requestId,
        conversationId: request.conversationId,
        code: 'BROWSER_PREVIEW',
        message,
        responseText: null,
        provider: 'none',
        model: '',
      };
    },
    async abortStream(requestId: string): Promise<ActionResult> {
      if (window.oracleAPI) return window.oracleAPI.ai.abortStream(requestId);
      return {
        ok: false,
        code: 'BROWSER_PREVIEW',
        message: 'Stream cancellation runs inside the Electron desktop runtime.',
      };
    },
    async testConnection(input?: {
      provider?: AIProviderId;
      model?: string;
      localEndpoint?: string;
      apiKey?: string;
    }): Promise<AiConnectionTestResult> {
      if (window.oracleAPI) return window.oracleAPI.ai.testConnection(input);
      return {
        ok: false,
        provider: input?.provider ?? 'none',
        code: 'BROWSER_PREVIEW',
        message: 'Testing Gemini or local Ollama connections requires the Windows Electron desktop app.',
        availableModels: [],
        checkedAt: new Date().toISOString(),
        latencyMs: null,
      };
    },
    async listModels(input?: {
      provider?: AIProviderId;
      localEndpoint?: string;
      apiKey?: string;
    }): Promise<AiModelCatalogResult> {
      if (window.oracleAPI) return window.oracleAPI.ai.listModels(input);
      return {
        ok: false,
        provider: input?.provider ?? 'none',
        code: 'BROWSER_PREVIEW',
        models: [],
        message: 'Model discovery requires the Windows Electron desktop app.',
      };
    },
    onStreamEvent(callback: (event: AiStreamEvent) => void): () => void {
      if (window.oracleAPI) return window.oracleAPI.ai.onStreamEvent(callback);
      return () => {};
    },
  },

  timeMachine: {
    async query(
      range: TimeMachineRange = '24h',
      category: TimeMachineEventCategory | 'all' = 'all'
    ): Promise<TimeMachineQueryResult> {
      if (window.oracleAPI) return window.oracleAPI.timeMachine.query(range, category);
      return {
        config: {
          enabled: true,
          sampleIntervalMs: 60_000,
          maxSnapshots: 5_000,
          maxAgeDays: 30,
          maxEvents: 1_000,
        },
        totalStoredSnapshots: 0,
        totalStoredEvents: 0,
        snapshots: [],
        events: [],
        summary: {
          avgCpuPercent: null,
          maxCpuPercent: null,
          avgMemoryPercent: null,
          maxMemoryPercent: null,
          avgStoragePercent: null,
          avgNetworkRxBps: null,
          avgNetworkTxBps: null,
          sampleCount: 0,
        },
      };
    },
    async captureNow(): Promise<TimeMachineSnapshot | null> {
      if (window.oracleAPI) return window.oracleAPI.timeMachine.captureNow();
      return null;
    },
    async compare(windowKey: '24h' | '7d' = '24h'): Promise<TimeMachinePeriodComparison> {
      if (window.oracleAPI) return window.oracleAPI.timeMachine.compare(windowKey);
      const now = new Date().toISOString();
      const emptyStats = {
        avgCpuPercent: null,
        maxCpuPercent: null,
        avgMemoryPercent: null,
        maxMemoryPercent: null,
        avgStoragePercent: null,
        avgNetworkRxBps: null,
        avgNetworkTxBps: null,
        sampleCount: 0,
      };
      return {
        windowLabel: windowKey === '7d' ? 'Last 7 days vs previous 7 days' : 'Last 24h vs previous 24h',
        currentRange: { start: now, end: now, stats: emptyStats },
        previousRange: { start: now, end: now, stats: emptyStats },
        deltas: {
          cpuPercentDelta: null,
          memoryPercentDelta: null,
          storagePercentDelta: null,
          networkRxBpsDelta: null,
        },
        sufficientData: false,
        note: 'System Time Machine history requires the Windows Electron desktop app.',
      };
    },
    async getConfig(): Promise<TimeMachineConfig> {
      if (window.oracleAPI) return window.oracleAPI.timeMachine.getConfig();
      return {
        enabled: true,
        sampleIntervalMs: 60_000,
        maxSnapshots: 5_000,
        maxAgeDays: 30,
        maxEvents: 1_000,
      };
    },
    async updateConfig(patch: Partial<TimeMachineConfig>): Promise<TimeMachineConfig> {
      if (window.oracleAPI) return window.oracleAPI.timeMachine.updateConfig(patch);
      return {
        enabled: patch.enabled ?? true,
        sampleIntervalMs: patch.sampleIntervalMs ?? 60_000,
        maxSnapshots: patch.maxSnapshots ?? 5_000,
        maxAgeDays: patch.maxAgeDays ?? 30,
        maxEvents: patch.maxEvents ?? 1_000,
      };
    },
    async clearHistory(confirmed: boolean): Promise<ActionResult> {
      if (window.oracleAPI) return window.oracleAPI.timeMachine.clearHistory(confirmed);
      return {
        ok: false,
        code: 'BROWSER_PREVIEW',
        message: 'Time Machine SQLite storage requires the Windows Electron desktop app.',
      };
    },
  },

  blackBox: {
    async getOverview(): Promise<BlackBoxOverview> {
      if (window.oracleAPI) return window.oracleAPI.blackBox.getOverview();
      return {
        runtime: 'browser',
        recordingActive: false,
        timeMachineEnabled: false,
        sampleIntervalMs: 60_000,
        retentionDays: 30,
        maxEvents: 1_000,
        maxSnapshots: 5_000,
        totalEvents: 0,
        totalSnapshots: 0,
        totalSessions: 0,
        earliestEventAt: null,
        latestEventAt: null,
        earliestSnapshotAt: null,
        latestSnapshotAt: null,
        storageBytes: 0,
        categoryBreakdown: [],
        lastSampleGapDetectedAt: null,
        healthStatus: 'unavailable',
        healthNote: 'Black Box historical event recording requires the Windows Electron desktop build.',
        limitations: [
          'Browser preview cannot inspect live Windows telemetry or read the local SQLite Black Box store.',
        ],
      };
    },
    async queryEvents(request?: BlackBoxEventQueryRequest): Promise<BlackBoxEventQueryResult> {
      if (window.oracleAPI) return window.oracleAPI.blackBox.queryEvents(request);
      return {
        events: [],
        totalMatchingEvents: 0,
        limit: request?.limit ?? 80,
        offset: request?.offset ?? 0,
        hasMore: false,
        snapshots: [],
        windowStartAt: request?.startAt ?? null,
        windowEndAt: request?.endAt ?? null,
        limitations: [
          'Historical Black Box timeline queries require the Windows Electron desktop app.',
        ],
      };
    },
    async getEventDetail(
      eventId: string,
      windowMinutes?: number
    ): Promise<BlackBoxEventDetail | null> {
      if (window.oracleAPI) return window.oracleAPI.blackBox.getEventDetail(eventId, windowMinutes);
      return null;
    },
    async listSessions(): Promise<BlackBoxSessionRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.blackBox.listSessions();
      return [];
    },
    async createSession(input: BlackBoxSessionInput): Promise<BlackBoxSessionRecord> {
      if (window.oracleAPI) return window.oracleAPI.blackBox.createSession(input);
      throw new Error('Saving Black Box investigation sessions requires the Windows Electron desktop app.');
    },
    async updateSession(input: BlackBoxSessionUpdateInput): Promise<BlackBoxSessionRecord> {
      if (window.oracleAPI) return window.oracleAPI.blackBox.updateSession(input);
      throw new Error('Updating Black Box investigation sessions requires the Windows Electron desktop app.');
    },
    async deleteSession(sessionId: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.blackBox.deleteSession(sessionId);
    },
    async investigateWithAi(
      request: BlackBoxAiInvestigationRequest
    ): Promise<BlackBoxAiInvestigationResult> {
      if (window.oracleAPI) return window.oracleAPI.blackBox.investigateWithAi(request);
      const now = new Date().toISOString();
      return {
        generatedAt: now,
        runtime: 'browser',
        question: request.question,
        windowStartAt: request.startAt ?? now,
        windowEndAt: request.endAt ?? now,
        analyzedEventCount: 0,
        analyzedSnapshotCount: 0,
        observedFacts: ['Browser preview does not have access to Windows Black Box SQLite records.'],
        correlations: [],
        hypotheses: [],
        missingEvidence: [
          'Launch ORACLE as the Windows Electron desktop app to collect real events and telemetry.',
        ],
        aiUsed: false,
        provider: 'none',
        code: 'BROWSER_PREVIEW',
        note: 'Forensic Black Box analysis requires the Windows Electron desktop app.',
      };
    },
    async clearHistory(request: {
      confirmed: boolean;
      preserveSessions?: boolean;
    }): Promise<ActionResult> {
      if (window.oracleAPI) return window.oracleAPI.blackBox.clearHistory(request);
      return {
        ok: false,
        code: 'BROWSER_PREVIEW',
        message: 'Clearing Black Box SQLite history requires the Windows Electron desktop app.',
      };
    },
  },

  systemIntelligence: {
    async analyze(options?: { includeAiSynthesis?: boolean }): Promise<SystemIntelligenceReport> {
      if (window.oracleAPI) return window.oracleAPI.systemIntelligence.analyze(options);
      return {
        generatedAt: new Date().toISOString(),
        runtime: 'browser',
        healthStatus: 'insufficient-data',
        headline: 'Live Windows diagnostics require the Electron desktop app.',
        overviewFacts: [
          'Browser preview has no access to Windows OS telemetry, running processes, or SQLite Time Machine history.',
        ],
        findings: [],
        aiSynthesis: {
          used: false,
          provider: 'none',
          text: null,
          note: 'Connect the Windows Electron build to inspect real hardware, alerts, startup items, and trends.',
        },
      };
    },
  },

  commandArchitect: {
    async getRegistry(): Promise<CommandActionDefinition[]> {
      if (window.oracleAPI) return window.oracleAPI.commandArchitect.getRegistry();
      return [
        {
          id: 'system.get_summary',
          label: 'Read Live System Summary',
          description: 'Reads current CPU, RAM, and primary disk metrics without modifying system state.',
          category: 'system',
          riskTier: 'read-only',
          requiresConfirmation: false,
          reversibility: 'reversible',
          windowsOnly: false,
          parameterHint: 'No parameters required',
        },
        {
          id: 'maintenance.inspect_categories',
          label: 'Inspect Cleanable Cache Categories',
          description: 'Scans user temp files, Recycle Bin, and browser caches without deleting anything.',
          category: 'maintenance',
          riskTier: 'read-only',
          requiresConfirmation: false,
          reversibility: 'reversible',
          windowsOnly: true,
          parameterHint: 'No parameters required',
        },
        {
          id: 'maintenance.cleanup_categories',
          label: 'Run Maintenance Cleanup Categories',
          description: 'Deletes selected cache/temp categories (requires secondary destructive confirmation).',
          category: 'maintenance',
          riskTier: 'destructive',
          requiresConfirmation: true,
          reversibility: 'irreversible',
          windowsOnly: true,
          parameterHint: 'categoryIds: array of user-temp | recycle-bin | browser-cache-*',
        },
        {
          id: 'network.diagnostic_gateway',
          label: 'Check Default Gateway Reachability',
          description: 'Runs a read-only ICMP check against active adapter gateways.',
          category: 'network',
          riskTier: 'read-only',
          requiresConfirmation: false,
          reversibility: 'reversible',
          windowsOnly: false,
          parameterHint: 'No parameters required',
        },
        {
          id: 'app.navigate',
          label: 'Open ORACLE Module',
          description: 'Suggests or directs the interface to an approved ORACLE route.',
          category: 'navigation',
          riskTier: 'read-only',
          requiresConfirmation: false,
          reversibility: 'reversible',
          windowsOnly: false,
          parameterHint: 'route: NavRouteId',
        },
      ];
    },
    async generatePlan(input: { intention: string; useAi?: boolean }): Promise<CommandPlanRecord> {
      if (window.oracleAPI) return window.oracleAPI.commandArchitect.generatePlan(input);
      const now = new Date().toISOString();
      return {
        id: makeId(),
        title: input.intention.trim().slice(0, 60) || 'Preview Plan',
        intention: input.intention,
        summary: 'Preview-only plan (execution requires the Windows Electron desktop app).',
        sourceMode: 'deterministic',
        status: 'draft',
        steps: [
          {
            stepId: makeId(),
            order: 1,
            actionId: 'system.get_summary',
            actionLabel: 'Read Live System Summary',
            category: 'system',
            params: {},
            rationale: 'Inspect live system telemetry.',
            expectedOutcome: 'Read current CPU, memory, and primary volume telemetry',
            riskTier: 'read-only',
            reversibility: 'reversible',
            requiresConfirmation: false,
            canSkip: true,
            skipped: false,
          },
        ],
        warnings: ['Browser preview cannot execute plans against Windows hardware or SQLite.'],
        createdAt: now,
        updatedAt: now,
        executedAt: null,
      };
    },
    async listPlans(limit = 30): Promise<CommandPlanRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.commandArchitect.listPlans(limit);
      return [];
    },
    async updatePlanSteps(input: { planId: string; skippedStepIds: string[] }): Promise<CommandPlanRecord> {
      if (window.oracleAPI) return window.oracleAPI.commandArchitect.updatePlanSteps(input);
      throw new Error('Plan updates require the Windows Electron desktop app.');
    },
    async executePlan(input: {
      planId: string;
      confirmed: boolean;
      destructiveConfirmed?: boolean;
    }): Promise<CommandExecutionRecord> {
      if (window.oracleAPI) return window.oracleAPI.commandArchitect.executePlan(input);
      const now = new Date().toISOString();
      return {
        id: makeId(),
        planId: input.planId,
        status: 'failed',
        startedAt: now,
        completedAt: now,
        stepsTotal: 0,
        stepsSucceeded: 0,
        stepsSkipped: 0,
        stepsFailed: 0,
        stepResults: [
          {
            stepId: 'preview',
            actionId: 'none',
            status: 'failed',
            code: 'BROWSER_PREVIEW',
            message: 'Plan execution requires the Windows Electron desktop app.',
          },
        ],
      };
    },
    async listExecutions(limit = 40): Promise<CommandExecutionRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.commandArchitect.listExecutions(limit);
      return [];
    },
    async deletePlan(planId: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.commandArchitect.deletePlan(planId);
    },
  },

  automation: {
    async listWorkflows(): Promise<AutomationWorkflowRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.automation.listWorkflows();
      return [];
    },
    async createWorkflow(input: AutomationWorkflowInput): Promise<AutomationWorkflowRecord> {
      if (window.oracleAPI) return window.oracleAPI.automation.createWorkflow(input);
      throw new Error('Creating persistent automation workflows requires the Windows Electron desktop app.');
    },
    async updateWorkflow(input: AutomationWorkflowUpdateInput): Promise<AutomationWorkflowRecord> {
      if (window.oracleAPI) return window.oracleAPI.automation.updateWorkflow(input);
      throw new Error('Updating automation workflows requires the Windows Electron desktop app.');
    },
    async toggleWorkflow(id: string, enabled: boolean): Promise<AutomationWorkflowRecord> {
      if (window.oracleAPI) return window.oracleAPI.automation.toggleWorkflow(id, enabled);
      throw new Error('Automation workflows require the Windows Electron desktop app.');
    },
    async deleteWorkflow(id: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.automation.deleteWorkflow(id);
    },
    async runNow(input: {
      workflowId: string;
      confirmed?: boolean;
      destructiveConfirmed?: boolean;
    }): Promise<AutomationRunRecord> {
      if (window.oracleAPI) return window.oracleAPI.automation.runNow(input);
      const now = new Date().toISOString();
      return {
        id: makeId(),
        workflowId: input.workflowId,
        workflowName: 'Preview Workflow',
        triggerSource: 'manual',
        status: 'failed',
        startedAt: now,
        completedAt: now,
        summary: 'Automation execution requires the Windows Electron desktop app.',
        stepResults: [],
      };
    },
    async confirmPendingRun(input: {
      runId: string;
      confirmed: boolean;
      destructiveConfirmed?: boolean;
    }): Promise<AutomationRunRecord> {
      if (window.oracleAPI) return window.oracleAPI.automation.confirmPendingRun(input);
      throw new Error('Automation approvals require the Windows Electron desktop app.');
    },
    async listRuns(limit = 60): Promise<AutomationRunRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.automation.listRuns(limit);
      return [];
    },
  },

  systemControls: {
    async list(): Promise<SystemControlDescriptor[]> {
      if (window.oracleAPI) return window.oracleAPI.systemControls.list();
      return [
        { id: 'lock-workstation', label: 'Lock Workstation', description: 'Immediately lock the active Windows session without closing open apps.', kind: 'reversible', requiresConfirmation: false, windowsOnly: true },
        { id: 'sleep', label: 'Sleep', description: 'Put the PC into a low-power sleep state while preserving open work.', kind: 'reversible', requiresConfirmation: true, windowsOnly: true, confirmationWarning: 'Your session will suspend immediately.' },
        { id: 'display-off', label: 'Turn Off Display', description: 'Power down connected monitors without locking or interrupting tasks.', kind: 'reversible', requiresConfirmation: false, windowsOnly: true },
        { id: 'sign-out', label: 'Sign Out', description: 'Close your active Windows session and return to the sign-in screen.', kind: 'disruptive', requiresConfirmation: true, windowsOnly: true, confirmationWarning: 'Signing out closes all open applications.' },
        { id: 'restart', label: 'Restart', description: 'Reboot Windows cleanly.', kind: 'disruptive', requiresConfirmation: true, windowsOnly: true, confirmationWarning: 'Restarting closes all open apps. Save your work first.' },
        { id: 'shutdown', label: 'Shut Down', description: 'Power off Windows safely.', kind: 'disruptive', requiresConfirmation: true, windowsOnly: true, confirmationWarning: 'Shutting down powers off this PC completely.' },
        { id: 'open-power-settings', label: 'Power & Battery Settings', description: 'Open Windows Power & Sleep settings.', kind: 'settings', requiresConfirmation: false, windowsOnly: true },
        { id: 'open-display-settings', label: 'Display Settings', description: 'Adjust brightness, resolution, scaling, and monitors.', kind: 'settings', requiresConfirmation: false, windowsOnly: true },
        { id: 'open-sound-settings', label: 'Sound Settings', description: 'Configure audio output, input devices, and volume levels.', kind: 'settings', requiresConfirmation: false, windowsOnly: true },
        { id: 'open-bluetooth-settings', label: 'Bluetooth & Devices', description: 'Manage paired Bluetooth peripherals and hardware.', kind: 'settings', requiresConfirmation: false, windowsOnly: true },
        { id: 'open-windows-update', label: 'Windows Update', description: 'Review pending operating system updates.', kind: 'settings', requiresConfirmation: false, windowsOnly: true },
      ];
    },
    async execute(request: SystemControlRequest): Promise<SystemControlResult> {
      if (window.oracleAPI) return window.oracleAPI.systemControls.execute(request);
      return {
        ok: false,
        controlId: request.controlId,
        code: 'BROWSER_PREVIEW',
        message: 'System power and session controls require the Windows Electron desktop app.',
      };
    },
  },

  quickActions: {
    async list(): Promise<QuickActionDescriptor[]> {
      if (window.oracleAPI) return window.oracleAPI.quickActions.list();
      return readLocal<QuickActionDescriptor[]>('oracle:quick-actions-preview', [
        { id: 'open-task-manager', label: 'Task Manager', description: 'Inspect running Windows applications and services.', category: 'System Tools', windowsOnly: true, isFavorite: true, sortOrder: 0, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'open-downloads', label: 'Downloads Folder', description: 'Open your user Downloads directory.', category: 'Storage & Files', windowsOnly: false, isFavorite: true, sortOrder: 1, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'open-windows-settings', label: 'Windows Settings', description: 'Launch the native Windows Settings app.', category: 'Settings', windowsOnly: true, isFavorite: true, sortOrder: 2, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'open-device-manager', label: 'Device Manager', description: 'Review hardware drivers and attached devices.', category: 'Hardware & Network', windowsOnly: true, isFavorite: true, sortOrder: 3, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'open-control-panel', label: 'Control Panel', description: 'Open the classic Windows Control Panel.', category: 'Settings', windowsOnly: true, isFavorite: false, sortOrder: 4, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'open-file-explorer', label: 'File Explorer', description: 'Open Windows File Explorer.', category: 'Storage & Files', windowsOnly: true, isFavorite: false, sortOrder: 5, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'open-network-connections', label: 'Network Connections', description: 'Open Windows network adapter settings.', category: 'Hardware & Network', windowsOnly: true, isFavorite: false, sortOrder: 6, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'open-disk-management', label: 'Disk Management', description: 'Inspect partitions and attached storage volumes.', category: 'Storage & Files', windowsOnly: true, isFavorite: false, sortOrder: 7, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'open-installed-apps', label: 'Installed Apps Settings', description: 'Open Windows Apps & Features.', category: 'Settings', windowsOnly: true, isFavorite: false, sortOrder: 8, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'open-event-viewer', label: 'Event Viewer', description: 'Inspect Windows system and application event logs.', category: 'System Tools', windowsOnly: true, isFavorite: false, sortOrder: 9, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'open-services', label: 'Services Console', description: 'View configured Windows background services.', category: 'System Tools', windowsOnly: true, isFavorite: false, sortOrder: 10, enabled: true, lastUsedAt: null, useCount: 0 },
        { id: 'lock-workstation', label: 'Lock Screen', description: 'Lock your Windows workstation immediately.', category: 'Security', windowsOnly: true, isFavorite: false, sortOrder: 11, enabled: true, lastUsedAt: null, useCount: 0 },
      ]);
    },
    async updatePreference(request: QuickActionPreferenceUpdateRequest): Promise<QuickActionDescriptor[]> {
      if (window.oracleAPI) return window.oracleAPI.quickActions.updatePreference(request);
      const current = await oracleClient.quickActions.list();
      const next = current
        .map((item) =>
          item.id === request.actionId
            ? {
                ...item,
                isFavorite: request.isFavorite ?? item.isFavorite,
                sortOrder: request.sortOrder ?? item.sortOrder,
                enabled: request.enabled ?? item.enabled,
              }
            : item
        )
        .sort((a, b) => (a.isFavorite !== b.isFavorite ? (a.isFavorite ? -1 : 1) : a.sortOrder - b.sortOrder));
      writeLocal('oracle:quick-actions-preview', next);
      return next;
    },
    async reorder(orderedIds: QuickActionId[]): Promise<QuickActionDescriptor[]> {
      if (window.oracleAPI) return window.oracleAPI.quickActions.reorder(orderedIds);
      const current = await oracleClient.quickActions.list();
      const orderMap = new Map(orderedIds.map((id, i) => [id, i]));
      const next = current
        .map((item) => ({ ...item, sortOrder: orderMap.get(item.id) ?? item.sortOrder }))
        .sort((a, b) => (a.isFavorite !== b.isFavorite ? (a.isFavorite ? -1 : 1) : a.sortOrder - b.sortOrder));
      writeLocal('oracle:quick-actions-preview', next);
      return next;
    },
    async execute(actionId: QuickActionId): Promise<ActionResult> {
      if (window.oracleAPI) return window.oracleAPI.quickActions.execute(actionId);
      return {
        ok: false,
        code: 'BROWSER_PREVIEW',
        message: 'Quick actions launch native Windows tools and require the Electron desktop app.',
      };
    },
  },

  startup: {
    async getSnapshot(forceRefresh?: boolean): Promise<StartupDiscoverySnapshot> {
      if (window.oracleAPI) return window.oracleAPI.startup.getSnapshot(forceRefresh);
      return {
        available: false,
        runtime: 'browser',
        collectedAt: null,
        reason: 'Windows Startup Manager requires the Windows Electron desktop app.',
        warnings: [],
        totalCount: 0,
        enabledCount: 0,
        disabledCount: 0,
        missingTargetCount: 0,
        entries: [],
      };
    },
    async toggle(request: StartupToggleRequest): Promise<StartupToggleResult> {
      if (window.oracleAPI) return window.oracleAPI.startup.toggle(request);
      return {
        ok: false,
        entryId: request.entryId,
        enabled: request.enabled,
        code: 'BROWSER_PREVIEW',
        message: 'Modifying startup entries requires the Windows Electron desktop app.',
      };
    },
  },

  maintenance: {
    async inspect(): Promise<MaintenanceInspectionSnapshot> {
      if (window.oracleAPI) return window.oracleAPI.maintenance.inspect();
      return {
        available: false,
        runtime: 'browser',
        collectedAt: null,
        reason: 'PC Maintenance inspection requires the Windows Electron desktop app.',
        warnings: [],
        totalEstimatedBytes: 0,
        categories: [],
        diskHealth: [],
        recommendations: [],
      };
    },
    async cleanup(request: MaintenanceCleanupRequest): Promise<MaintenanceCleanupResult> {
      if (window.oracleAPI) return window.oracleAPI.maintenance.cleanup(request);
      return {
        ok: false,
        status: 'cancelled',
        code: 'BROWSER_PREVIEW',
        message: 'Cleanup actions require the Windows Electron desktop app.',
        bytesBefore: 0,
        bytesAfter: 0,
        bytesReclaimed: 0,
        itemsRemoved: 0,
        itemsSkipped: 0,
        categories: [],
        historyEntry: null,
      };
    },
    async getHistory(limit = 50): Promise<MaintenanceHistoryEntry[]> {
      if (window.oracleAPI) return window.oracleAPI.maintenance.getHistory(limit);
      return [];
    },
    async clearHistory(): Promise<ActionResult> {
      if (window.oracleAPI) return window.oracleAPI.maintenance.clearHistory();
      return { ok: true, message: 'No history stored in browser preview.' };
    },
    async cancel(): Promise<ActionResult> {
      if (window.oracleAPI) return window.oracleAPI.maintenance.cancel();
      return { ok: true, message: 'Nothing to cancel in browser preview.' };
    },
    async openTool(toolId: MaintenanceToolId): Promise<ActionResult> {
      if (window.oracleAPI) return window.oracleAPI.maintenance.openTool(toolId);
      return {
        ok: false,
        code: 'BROWSER_PREVIEW',
        message: 'Windows maintenance tools require the Electron desktop app.',
      };
    },
  },

  files: {
    async getRoots(): Promise<FileRootDescriptor[]> {
      if (window.oracleAPI) return window.oracleAPI.files.getRoots();
      return [];
    },
    async addCustomRoot(): Promise<StorageCustomRootResult> {
      if (window.oracleAPI) return window.oracleAPI.files.addCustomRoot();
      return {
        ok: false,
        cancelled: false,
        root: null,
        code: 'BROWSER_PREVIEW',
        message: 'File Manager requires the Electron desktop app.',
      };
    },
    async removeCustomRoot(rootPath: string): Promise<ActionResult> {
      if (window.oracleAPI) return window.oracleAPI.files.removeCustomRoot(rootPath);
      return { ok: false, message: 'File Manager requires the Electron desktop app.' };
    },
    async browse(request: FileBrowseRequest): Promise<FileBrowseResult> {
      if (window.oracleAPI) return window.oracleAPI.files.browse(request);
      return {
        ok: false,
        runtime: 'browser',
        rootPath: request.rootPath,
        currentPath: request.directoryPath ?? request.rootPath,
        parentPath: null,
        breadcrumbs: [],
        entries: [],
        truncated: false,
        warnings: [],
        code: 'BROWSER_PREVIEW',
        message: 'File browsing requires the Electron desktop app.',
      };
    },
    async search(request: FileSearchRequest): Promise<FileSearchResult> {
      if (window.oracleAPI) return window.oracleAPI.files.search(request);
      return {
        ok: false,
        query: request.query,
        rootPath: request.rootPath,
        entries: [],
        scannedCount: 0,
        truncated: false,
        cancelled: false,
        warnings: [],
        code: 'BROWSER_PREVIEW',
        message: 'File search requires the Electron desktop app.',
      };
    },
    async getProperties(targetPath: string): Promise<FilePropertiesResult> {
      if (window.oracleAPI) return window.oracleAPI.files.getProperties(targetPath);
      return { ok: false, entry: null, containsCount: null, containsBytes: null, isSymlink: false, code: 'BROWSER_PREVIEW', message: 'File properties require the Electron desktop app.' };
    },
    async mkdir(request: FileMkdirRequest): Promise<FileOperationResult> {
      if (window.oracleAPI) return window.oracleAPI.files.mkdir(request);
      return { ok: false, operation: 'mkdir', succeededCount: 0, skippedCount: 0, failedCount: 1, errors: [], code: 'BROWSER_PREVIEW', message: 'File operations require the Electron desktop app.' };
    },
    async rename(request: FileRenameRequest): Promise<FileOperationResult> {
      if (window.oracleAPI) return window.oracleAPI.files.rename(request);
      return { ok: false, operation: 'rename', succeededCount: 0, skippedCount: 0, failedCount: 1, errors: [], code: 'BROWSER_PREVIEW', message: 'File operations require the Electron desktop app.' };
    },
    async copy(request: Omit<FileTransferRequest, 'operation'>): Promise<FileOperationResult> {
      if (window.oracleAPI) return window.oracleAPI.files.copy(request);
      return { ok: false, operation: 'copy', succeededCount: 0, skippedCount: 0, failedCount: 1, errors: [], code: 'BROWSER_PREVIEW', message: 'File operations require the Electron desktop app.' };
    },
    async move(request: Omit<FileTransferRequest, 'operation'>): Promise<FileOperationResult> {
      if (window.oracleAPI) return window.oracleAPI.files.move(request);
      return { ok: false, operation: 'move', succeededCount: 0, skippedCount: 0, failedCount: 1, errors: [], code: 'BROWSER_PREVIEW', message: 'File operations require the Electron desktop app.' };
    },
    async deleteEntries(request: FileDeleteRequest): Promise<FileOperationResult> {
      if (window.oracleAPI) return window.oracleAPI.files.deleteEntries(request);
      return { ok: false, operation: 'delete', succeededCount: 0, skippedCount: 0, failedCount: 1, errors: [], code: 'BROWSER_PREVIEW', message: 'File operations require the Electron desktop app.' };
    },
    async cancel(): Promise<ActionResult> {
      if (window.oracleAPI) return window.oracleAPI.files.cancel();
      return { ok: true, message: 'Nothing to cancel in browser preview.' };
    },
  },

  applicationActions: {
    async perform(request: ApplicationActionRequest): Promise<ApplicationActionResult> {
      if (window.oracleAPI) return window.oracleAPI.applications.performAction(request);
      return {
        ok: false,
        appId: request.appId,
        action: request.action,
        code: 'BROWSER_PREVIEW',
        message: 'Application launch, modify, and uninstall actions require the Windows Electron desktop app.',
      };
    },
  },

  simulationChamber: {
    async getBaseline(forceRefresh?: boolean): Promise<SimulationBaselineSnapshot> {
      if (window.oracleAPI) return window.oracleAPI.simulationChamber.getBaseline(forceRefresh);
      return {
        capturedAt: new Date().toISOString(),
        isStale: true,
        system: {
          cpuModel: null,
          physicalCores: null,
          logicalCores: null,
          currentCpuPercent: null,
          totalMemoryBytes: null,
          usedMemoryBytes: null,
          memoryUsagePercent: null,
          uptimeSeconds: null,
        },
        storage: {
          volumes: [],
        },
        startup: {
          totalCount: 0,
          enabledCount: 0,
          disabledCount: 0,
          entries: [],
        },
        processes: {
          totalProcesses: 0,
          topProcesses: [],
        },
        historicalContext: {
          hasTimeMachineData: false,
          hasBlackBoxData: false,
          avgCpu24h: null,
          peakCpu24h: null,
          avgMemory24h: null,
          peakMemory24h: null,
          recentAlertCount24h: 0,
          storageGrowthNote: null,
          blackBoxEventCount: null,
          blackBoxHealthStatus: 'unavailable',
        },
      };
    },
    async runSimulation(inputs: SimulationScenarioInputs): Promise<SimulationModelOutputs> {
      if (window.oracleAPI) return window.oracleAPI.simulationChamber.runSimulation(inputs);
      const baseline = await this.getBaseline();
      const missingEvidence = [
        'Live Windows telemetry is unavailable in browser preview.',
        'Total physical memory capacity is unavailable in browser preview.',
        'Running process list is unavailable in browser preview.',
        'Storage volume metrics are unavailable in browser preview.',
      ];
      const proposedTotalMem = inputs.hardware?.targetMemoryBytes ?? null;
      const handoffActionIds: string[] = [];
      const suggestedIntentions: string[] = [];
      if (inputs.startup?.disableEntryIds?.length) {
        handoffActionIds.push('startup.toggle');
        suggestedIntentions.push(
          `Disable ${inputs.startup.disableEntryIds.length} startup application(s) modeled in simulation.`
        );
      }
      if (inputs.storage?.operation === 'free-space') {
        handoffActionIds.push('maintenance.cleanup');
        suggestedIntentions.push(
          `Inspect and clean temporary and cache files on ${inputs.storage.targetVolume}.`
        );
      }
      return {
        metrics: {
          memory: {
            currentUsedBytes: null,
            currentTotalBytes: null,
            currentUsagePercent: null,
            proposedUsedBytes: null,
            proposedTotalBytes: proposedTotalMem,
            proposedUsagePercent: null,
            estimatedReclaimableBytesMin: 0,
            estimatedReclaimableBytesMax: 0,
            reclaimableUncertaintyNote:
              'Memory reclamation estimates require live Windows process telemetry inside the Electron desktop app.',
          },
          cpu: {
            currentUsagePercent: null,
            theoreticalReductionPercent: null,
            note: 'CPU telemetry is unavailable in browser preview.',
          },
          storage: {
            affectedVolumes: [],
          },
          startup: {
            currentEnabledCount: baseline.startup.enabledCount,
            proposedEnabledCount: Math.max(
              0,
              baseline.startup.enabledCount - (inputs.startup?.disableEntryIds?.length ?? 0)
            ),
            disabledCount: inputs.startup?.disableEntryIds?.length ?? 0,
            highImpactItemsRemoved: 0,
            estimatedColdBootImpact: 'unmeasured',
            bootTimeNotice:
              'Boot-time estimates and startup discovery require the Windows Electron desktop app.',
          },
        },
        deltas: [],
        risks: [],
        assumptions: [
          'Simulation is strictly non-executing and models hypothetical what-if state.',
          'Running in browser preview without access to Windows telemetry.',
        ],
        limitations: [
          'No live Windows CPU, memory, disk, process, or startup data is available in browser preview.',
        ],
        confidence: {
          overall: inputs.scenarioType === 'hardware' ? 'theoretical' : 'cautious',
          scorePercent: 15,
          summary:
            'Browser preview lacks live Windows telemetry; open ORACLE on Windows for measured simulations.',
          missingEvidence,
        },
        commandArchitectHandoff: {
          available: handoffActionIds.length > 0,
          suggestedIntentions,
          actionIds: handoffActionIds,
          unsupportedSimulationsNote:
            inputs.hardware?.targetMemoryBytes || inputs.hardware?.targetPrimaryStorageBytes
              ? 'Hardware capacity expansions require physical installation and cannot be executed via software commands.'
              : undefined,
        },
      };
    },
    async saveScenario(input: {
      title: string;
      description?: string;
      inputs: SimulationScenarioInputs;
    }): Promise<SimulationScenarioRecord> {
      if (window.oracleAPI) return window.oracleAPI.simulationChamber.saveScenario(input);
      const baseline = await this.getBaseline();
      const results = await this.runSimulation(input.inputs);
      const list = readLocal<SimulationScenarioRecord[]>(STORAGE_KEYS.scenarios, []);
      const now = new Date().toISOString();
      const record: SimulationScenarioRecord = {
        id: `sim-${makeId()}`,
        title: input.title.trim().slice(0, 120),
        description: (input.description ?? '').trim().slice(0, 400),
        scenarioType: input.inputs.scenarioType,
        modelVersion: '1.0',
        inputs: input.inputs,
        baseline,
        results,
        isSaved: true,
        createdAt: now,
        updatedAt: now,
      };
      list.unshift(record);
      writeLocal(STORAGE_KEYS.scenarios, list);
      return record;
    },
    async listScenarios(limit = 50): Promise<SimulationScenarioRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.simulationChamber.listScenarios(limit);
      const list = readLocal<SimulationScenarioRecord[]>(STORAGE_KEYS.scenarios, []);
      return list.slice(0, limit);
    },
    async getScenario(scenarioId: string): Promise<SimulationScenarioRecord | null> {
      if (window.oracleAPI) return window.oracleAPI.simulationChamber.getScenario(scenarioId);
      const list = readLocal<SimulationScenarioRecord[]>(STORAGE_KEYS.scenarios, []);
      return list.find((s) => s.id === scenarioId) ?? null;
    },
    async updateScenario(input: {
      id: string;
      title?: string;
      description?: string;
    }): Promise<SimulationScenarioRecord> {
      if (window.oracleAPI) return window.oracleAPI.simulationChamber.updateScenario(input);
      const list = readLocal<SimulationScenarioRecord[]>(STORAGE_KEYS.scenarios, []);
      const idx = list.findIndex((s) => s.id === input.id);
      if (idx === -1) throw new Error('Scenario not found');
      const cur = list[idx];
      const updated: SimulationScenarioRecord = {
        ...cur,
        title: input.title !== undefined ? input.title.trim().slice(0, 120) : cur.title,
        description:
          input.description !== undefined ? input.description.trim().slice(0, 400) : cur.description,
        updatedAt: new Date().toISOString(),
      };
      list[idx] = updated;
      writeLocal(STORAGE_KEYS.scenarios, list);
      return updated;
    },
    async deleteScenario(scenarioId: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.simulationChamber.deleteScenario(scenarioId);
      const list = readLocal<SimulationScenarioRecord[]>(STORAGE_KEYS.scenarios, []);
      writeLocal(STORAGE_KEYS.scenarios, list.filter((s) => s.id !== scenarioId));
    },
    async compareScenarios(request: { scenarioIds: string[] }): Promise<SimulationComparisonResult> {
      if (window.oracleAPI) return window.oracleAPI.simulationChamber.compareScenarios(request);
      const list = readLocal<SimulationScenarioRecord[]>(STORAGE_KEYS.scenarios, []);
      const scenarios = list.filter((s) => request.scenarioIds.includes(s.id));
      const baseline = scenarios[0]?.baseline ?? (await this.getBaseline());
      return {
        comparedAt: new Date().toISOString(),
        scenarios,
        baseline,
        comparisonSummary: `Compared ${scenarios.length} saved browser-preview scenario(s). Live Windows telemetry is unavailable in browser preview.`,
        metricComparisons: [
          {
            metricName: 'Projected RAM Utilisation',
            unit: '%',
            baselineValue:
              baseline.system.memoryUsagePercent !== null
                ? `${baseline.system.memoryUsagePercent.toFixed(1)}%`
                : 'Unavailable',
            valuesByScenarioId: Object.fromEntries(
              scenarios.map((s) => [
                s.id,
                s.results.metrics.memory.proposedUsagePercent !== null
                  ? `${s.results.metrics.memory.proposedUsagePercent.toFixed(1)}%`
                  : 'Unavailable',
              ])
            ),
            confidenceByScenarioId: Object.fromEntries(
              scenarios.map((s) => [s.id, s.results.confidence.overall])
            ),
          },
          {
            metricName: 'Enabled Startup Apps',
            unit: 'count',
            baselineValue: `${baseline.startup.enabledCount} apps`,
            valuesByScenarioId: Object.fromEntries(
              scenarios.map((s) => [s.id, `${s.results.metrics.startup.proposedEnabledCount} apps`])
            ),
            confidenceByScenarioId: Object.fromEntries(
              scenarios.map((s) => [s.id, s.results.confidence.overall])
            ),
          },
        ],
        tradeOffMatrix: scenarios.map((s) => ({
          scenarioId: s.id,
          title: s.title,
          primaryBenefit: 'Requires Windows desktop telemetry for measured estimates',
          primaryRisk: s.results.risks[0]?.title ?? 'Unmeasured baseline in browser preview',
          confidence: s.results.confidence.overall,
          architectHandoffReady: s.results.commandArchitectHandoff.available,
        })),
      };
    },
    async explainWithAi(input: {
      scenarioId: string;
      userQuestion?: string;
    }): Promise<SimulationAiExplanationResult> {
      if (window.oracleAPI) return window.oracleAPI.simulationChamber.explainWithAi(input);
      const scenario = await this.getScenario(input.scenarioId);
      if (!scenario) {
        throw new Error(`Simulation scenario not found: ${input.scenarioId}`);
      }
      return {
        generatedAt: new Date().toISOString(),
        scenarioId: scenario.id,
        provider: 'none',
        aiUsed: false,
        keyDrivers: [],
        sensitivityAnalysis: [],
        tradeOffAnalysis: [],
        supportingEvidence: [
          'Live Windows telemetry and AI provider calls are unavailable in browser preview.',
        ],
        recommendations: [
          'Run this scenario in the Windows Electron desktop app to evaluate measured system impact.',
        ],
        explanationText: `Simulation "${scenario.title}" cannot query live telemetry or AI providers in browser preview.`,
        note: 'Deterministic browser-preview notice — no AI provider was called.',
      };
    },
  },
};
