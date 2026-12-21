import { contextBridge, ipcRenderer } from 'electron';
import type { AiStreamEvent, NavRouteId, OracleAPI, WindowState } from '../../src/types/oracle';

console.log('[ORACLE:preload] Preload script loaded');

const api: OracleAPI = {
  runtime: 'electron',
  window: {
    minimise: () => ipcRenderer.invoke('oracle:window-minimise'),
    toggleMaximise: () => ipcRenderer.invoke('oracle:window-toggle-maximise'),
    close: () => ipcRenderer.invoke('oracle:window-close'),
    getState: () => ipcRenderer.invoke('oracle:window-get-state'),
    onStateChange: (callback: (state: WindowState) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, state: WindowState) => callback(state);
      ipcRenderer.on('oracle:window-state', listener);
      return () => ipcRenderer.removeListener('oracle:window-state', listener);
    },
    onNavigate: (callback: (route: NavRouteId) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, route: NavRouteId) => callback(route);
      ipcRenderer.on('oracle:navigate', listener);
      return () => ipcRenderer.removeListener('oracle:navigate', listener);
    },
  },
  system: {
    getIdentity: () => ipcRenderer.invoke('oracle:system-identity'),
    getSnapshot: () => ipcRenderer.invoke('oracle:system-snapshot'),
    getHardwareProfile: () => ipcRenderer.invoke('oracle:system-hardware-profile'),
    getTelemetryLatest: () => ipcRenderer.invoke('oracle:system-telemetry-latest'),
    getTelemetryHistory: (window) => ipcRenderer.invoke('oracle:system-telemetry-history', window),
    getAlertsState: () => ipcRenderer.invoke('oracle:system-alerts-state'),
    acknowledgeAlert: (alertId) => ipcRenderer.invoke('oracle:system-alerts-acknowledge', alertId),
    dismissAlert: (alertId) => ipcRenderer.invoke('oracle:system-alerts-dismiss', alertId),
    updateAlertThresholds: (patch) => ipcRenderer.invoke('oracle:system-alerts-update-thresholds', patch),
    runQuickAction: (actionId) => ipcRenderer.invoke('oracle:system-quick-action', actionId),
    setStartWithWindows: (enabled) => ipcRenderer.invoke('oracle:system-set-startup', enabled),
    openExternalSafe: (url) => ipcRenderer.invoke('oracle:open-external-safe', url),
  },
  systemControls: {
    list: () => ipcRenderer.invoke('oracle:system-controls-list'),
    execute: (request) => ipcRenderer.invoke('oracle:system-controls-execute', request),
  },
  quickActions: {
    list: () => ipcRenderer.invoke('oracle:quick-actions-list'),
    updatePreference: (request) => ipcRenderer.invoke('oracle:quick-actions-update', request),
    reorder: (orderedIds) => ipcRenderer.invoke('oracle:quick-actions-reorder', orderedIds),
    execute: (actionId) => ipcRenderer.invoke('oracle:quick-actions-execute', actionId),
  },
  startup: {
    getSnapshot: (forceRefresh) => ipcRenderer.invoke('oracle:startup-snapshot', forceRefresh),
    toggle: (request) => ipcRenderer.invoke('oracle:startup-toggle', request),
  },
  maintenance: {
    inspect: () => ipcRenderer.invoke('oracle:maintenance-inspect'),
    cleanup: (request) => ipcRenderer.invoke('oracle:maintenance-cleanup', request),
    getHistory: (limit) => ipcRenderer.invoke('oracle:maintenance-history-list', limit),
    clearHistory: () => ipcRenderer.invoke('oracle:maintenance-history-clear'),
    cancel: () => ipcRenderer.invoke('oracle:maintenance-cancel'),
    openTool: (toolId) => ipcRenderer.invoke('oracle:maintenance-open-tool', toolId),
  },
  files: {
    getRoots: () => ipcRenderer.invoke('oracle:files-roots'),
    addCustomRoot: () => ipcRenderer.invoke('oracle:files-add-custom-root'),
    removeCustomRoot: (rootPath) => ipcRenderer.invoke('oracle:files-remove-custom-root', rootPath),
    browse: (request) => ipcRenderer.invoke('oracle:files-browse', request),
    search: (request) => ipcRenderer.invoke('oracle:files-search', request),
    getProperties: (targetPath) => ipcRenderer.invoke('oracle:files-properties', targetPath),
    mkdir: (request) => ipcRenderer.invoke('oracle:files-mkdir', request),
    rename: (request) => ipcRenderer.invoke('oracle:files-rename', request),
    copy: (request) => ipcRenderer.invoke('oracle:files-copy', request),
    move: (request) => ipcRenderer.invoke('oracle:files-move', request),
    deleteEntries: (request) => ipcRenderer.invoke('oracle:files-delete', request),
    cancel: () => ipcRenderer.invoke('oracle:files-cancel'),
  },
  processes: {
    getSnapshot: () => ipcRenderer.invoke('oracle:processes-snapshot'),
    getHistory: (pid, limit) => ipcRenderer.invoke('oracle:processes-history', pid, limit),
    terminateGraceful: (request) => ipcRenderer.invoke('oracle:processes-terminate-graceful', request),
    terminateForce: (request) => ipcRenderer.invoke('oracle:processes-terminate-force', request),
  },
  applications: {
    getSnapshot: (options) => ipcRenderer.invoke('oracle:applications-snapshot', options),
    performAction: (request) => ipcRenderer.invoke('oracle:applications-action', request),
  },
  storage: {
    getVolumes: () => ipcRenderer.invoke('oracle:storage-volumes'),
    getApprovedRoots: () => ipcRenderer.invoke('oracle:storage-approved-roots'),
    addCustomRoot: () => ipcRenderer.invoke('oracle:storage-add-custom-root'),
    removeCustomRoot: (rootPath) => ipcRenderer.invoke('oracle:storage-remove-custom-root', rootPath),
    scanTopConsumers: (request) => ipcRenderer.invoke('oracle:storage-scan-consumers', request),
    scanTempCandidates: () => ipcRenderer.invoke('oracle:storage-scan-temp'),
    cancelScan: (scanId) => ipcRenderer.invoke('oracle:storage-cancel-scan', scanId),
    cancelScanByKind: (kind) => ipcRenderer.invoke('oracle:storage-cancel-scan-kind', kind),
    getTempQueue: () => ipcRenderer.invoke('oracle:storage-temp-queue-get'),
    updateTempQueue: (request) => ipcRenderer.invoke('oracle:storage-temp-queue-update', request),
  },
  network: {
    getSnapshot: () => ipcRenderer.invoke('oracle:network-snapshot'),
    getHistory: (window, adapterId) =>
      ipcRenderer.invoke('oracle:network-history', window, adapterId),
    getDiagnosticsState: () => ipcRenderer.invoke('oracle:network-diagnostics-state'),
    runDnsDiagnostic: (request) => ipcRenderer.invoke('oracle:network-diagnostic-dns', request),
    runGatewayDiagnostic: () => ipcRenderer.invoke('oracle:network-diagnostic-gateway'),
    cancelDiagnostic: () => ipcRenderer.invoke('oracle:network-diagnostic-cancel'),
    previewExport: (options) => ipcRenderer.invoke('oracle:network-export-preview', options),
    exportSummary: (options) => ipcRenderer.invoke('oracle:network-export-summary', options),
  },
  settings: {
    get: () => ipcRenderer.invoke('oracle:settings-get'),
    update: (next) => ipcRenderer.invoke('oracle:settings-update', next),
    resetAllLocalData: () => ipcRenderer.invoke('oracle:settings-reset-all'),
  },
  notes: {
    list: () => ipcRenderer.invoke('oracle:notes-list'),
    create: (input) => ipcRenderer.invoke('oracle:notes-create', input),
    update: (input) => ipcRenderer.invoke('oracle:notes-update', input),
    remove: (id) => ipcRenderer.invoke('oracle:notes-remove', id),
  },
  tasks: {
    list: () => ipcRenderer.invoke('oracle:tasks-list'),
    create: (input) => ipcRenderer.invoke('oracle:tasks-create', input),
    update: (input) => ipcRenderer.invoke('oracle:tasks-update', input),
    remove: (id) => ipcRenderer.invoke('oracle:tasks-remove', id),
  },
  conversations: {
    list: () => ipcRenderer.invoke('oracle:conversations-list'),
    create: (title) => ipcRenderer.invoke('oracle:conversations-create', title),
    rename: (conversationId, title) => ipcRenderer.invoke('oracle:conversations-rename', conversationId, title),
    search: (query) => ipcRenderer.invoke('oracle:conversations-search', query),
    getMessages: (conversationId) => ipcRenderer.invoke('oracle:conversations-messages', conversationId),
    addMessage: (input) => ipcRenderer.invoke('oracle:conversations-add-message', input),
    clearMessages: (conversationId) => ipcRenderer.invoke('oracle:conversations-clear-messages', conversationId),
    remove: (conversationId) => ipcRenderer.invoke('oracle:conversations-remove', conversationId),
  },
  focusSessions: {
    list: (limit) => ipcRenderer.invoke('oracle:focus-sessions-list', limit),
    record: (input) => ipcRenderer.invoke('oracle:focus-sessions-record', input),
    remove: (id) => ipcRenderer.invoke('oracle:focus-sessions-remove', id),
  },
  workspacePresets: {
    list: () => ipcRenderer.invoke('oracle:workspace-presets-list'),
    create: (input) => ipcRenderer.invoke('oracle:workspace-presets-create', input),
    update: (input) => ipcRenderer.invoke('oracle:workspace-presets-update', input),
    remove: (id) => ipcRenderer.invoke('oracle:workspace-presets-remove', id),
    setDefault: (id) => ipcRenderer.invoke('oracle:workspace-presets-set-default', id),
    apply: (id) => ipcRenderer.invoke('oracle:workspace-presets-apply', id),
  },
  intelligence: {
    getSnapshot: () => ipcRenderer.invoke('oracle:focus-intelligence-get'),
  },
  activity: {
    list: (limit) => ipcRenderer.invoke('oracle:activity-list', limit),
    append: (input) => ipcRenderer.invoke('oracle:activity-append', input),
    clear: () => ipcRenderer.invoke('oracle:activity-clear'),
  },
  notifications: {
    list: () => ipcRenderer.invoke('oracle:notifications-list'),
    push: (input) => ipcRenderer.invoke('oracle:notifications-push', input),
    markAllRead: () => ipcRenderer.invoke('oracle:notifications-mark-all-read'),
    clear: () => ipcRenderer.invoke('oracle:notifications-clear'),
  },
  ai: {
    updateConfig: (input) => ipcRenderer.invoke('oracle:ai-update-config', input),
    sendMessage: (conversationId, prompt) => ipcRenderer.invoke('oracle:ai-send-message', conversationId, prompt),
    dispatchStream: (request) => ipcRenderer.invoke('oracle:ai-dispatch-stream', request),
    abortStream: (requestId) => ipcRenderer.invoke('oracle:ai-abort-stream', requestId),
    testConnection: (input) => ipcRenderer.invoke('oracle:ai-test-connection', input),
    listModels: (input) => ipcRenderer.invoke('oracle:ai-list-models', input),
    onStreamEvent: (callback: (event: AiStreamEvent) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, payload: AiStreamEvent) => callback(payload);
      ipcRenderer.on('oracle:ai-stream', listener);
      return () => ipcRenderer.removeListener('oracle:ai-stream', listener);
    },
  },
  timeMachine: {
    query: (range, category) => ipcRenderer.invoke('oracle:time-machine-query', range, category),
    captureNow: () => ipcRenderer.invoke('oracle:time-machine-capture-now'),
    compare: (window) => ipcRenderer.invoke('oracle:time-machine-compare', window),
    getConfig: () => ipcRenderer.invoke('oracle:time-machine-config-get'),
    updateConfig: (patch) => ipcRenderer.invoke('oracle:time-machine-config-update', patch),
    clearHistory: (confirmed) => ipcRenderer.invoke('oracle:time-machine-clear', confirmed),
  },
  systemIntelligence: {
    analyze: (options) => ipcRenderer.invoke('oracle:system-intelligence-analyze', options),
  },
  commandArchitect: {
    getRegistry: () => ipcRenderer.invoke('oracle:command-architect-registry'),
    generatePlan: (input) => ipcRenderer.invoke('oracle:command-architect-generate', input),
    listPlans: (limit) => ipcRenderer.invoke('oracle:command-architect-list-plans', limit),
    updatePlanSteps: (input) => ipcRenderer.invoke('oracle:command-architect-update-steps', input),
    executePlan: (input) => ipcRenderer.invoke('oracle:command-architect-execute', input),
    listExecutions: (limit) => ipcRenderer.invoke('oracle:command-architect-list-executions', limit),
    deletePlan: (planId) => ipcRenderer.invoke('oracle:command-architect-delete-plan', planId),
  },
  automation: {
    listWorkflows: () => ipcRenderer.invoke('oracle:automation-list-workflows'),
    createWorkflow: (input) => ipcRenderer.invoke('oracle:automation-create-workflow', input),
    updateWorkflow: (input) => ipcRenderer.invoke('oracle:automation-update-workflow', input),
    toggleWorkflow: (id, enabled) => ipcRenderer.invoke('oracle:automation-toggle-workflow', id, enabled),
    deleteWorkflow: (id) => ipcRenderer.invoke('oracle:automation-delete-workflow', id),
    runNow: (input) => ipcRenderer.invoke('oracle:automation-run-now', input),
    confirmPendingRun: (input) => ipcRenderer.invoke('oracle:automation-confirm-pending', input),
    listRuns: (limit) => ipcRenderer.invoke('oracle:automation-list-runs', limit),
  },
  blackBox: {
    getOverview: () => ipcRenderer.invoke('oracle:black-box-overview'),
    queryEvents: (request) => ipcRenderer.invoke('oracle:black-box-query', request),
    getEventDetail: (eventId, windowMinutes) =>
      ipcRenderer.invoke('oracle:black-box-event-detail', eventId, windowMinutes),
    listSessions: () => ipcRenderer.invoke('oracle:black-box-sessions-list'),
    createSession: (input) => ipcRenderer.invoke('oracle:black-box-sessions-create', input),
    updateSession: (input) => ipcRenderer.invoke('oracle:black-box-sessions-update', input),
    deleteSession: (sessionId) => ipcRenderer.invoke('oracle:black-box-sessions-delete', sessionId),
    investigateWithAi: (request) => ipcRenderer.invoke('oracle:black-box-investigate-ai', request),
    clearHistory: (request) => ipcRenderer.invoke('oracle:black-box-clear', request),
  },
  simulationChamber: {
    getBaseline: (forceRefresh) => ipcRenderer.invoke('oracle:simulation-get-baseline', forceRefresh),
    runSimulation: (inputs) => ipcRenderer.invoke('oracle:simulation-run', inputs),
    saveScenario: (input) => ipcRenderer.invoke('oracle:simulation-save-scenario', input),
    listScenarios: (limit) => ipcRenderer.invoke('oracle:simulation-list-scenarios', limit),
    getScenario: (id) => ipcRenderer.invoke('oracle:simulation-get-scenario', id),
    updateScenario: (input) => ipcRenderer.invoke('oracle:simulation-update-scenario', input),
    deleteScenario: (id) => ipcRenderer.invoke('oracle:simulation-delete-scenario', id),
    compareScenarios: (request) => ipcRenderer.invoke('oracle:simulation-compare', request),
    explainWithAi: (request) => ipcRenderer.invoke('oracle:simulation-explain-ai', request),
  },
};

contextBridge.exposeInMainWorld('oracleAPI', api);
