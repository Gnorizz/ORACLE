export type NavRouteId =
  | 'overview'
  | 'applications'
  | 'storage'
  | 'processes'
  | 'network'
  | 'files'
  | 'startup'
  | 'maintenance'
  | 'quick-actions'
  | 'system'
  | 'workspace'
  | 'oracle-ai'
  | 'black-box'
  | 'simulation'
  | 'settings';

export type ThemeMode = 'obsidian' | 'slate' | 'paper';
export type AccentPreset = 'gold' | 'bronze' | 'steel' | 'sage';
export type InterfaceDensity = 'comfortable' | 'compact';
export type CloseBehaviour = 'tray' | 'exit';
export type AIProviderId = 'none' | 'gemini' | 'local';
export type TaskPriority = 'low' | 'normal' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in-progress' | 'done';
export type ActivityCategory = 'system' | 'workspace' | 'ai' | 'settings' | 'action';

export type QuickActionId =
  | 'open-task-manager'
  | 'open-downloads'
  | 'open-windows-settings'
  | 'open-device-manager'
  | 'open-control-panel'
  | 'open-file-explorer'
  | 'open-network-connections'
  | 'open-disk-management'
  | 'open-installed-apps'
  | 'open-event-viewer'
  | 'open-services'
  | 'lock-workstation';

export type QuickActionCategory =
  | 'System Tools'
  | 'Settings'
  | 'Storage & Files'
  | 'Hardware & Network'
  | 'Security';

export interface QuickActionConfig {
  id: QuickActionId;
  label: string;
  description: string;
  enabled: boolean;
  windowsOnly: boolean;
}

export interface QuickActionDescriptor {
  id: QuickActionId;
  label: string;
  description: string;
  category: QuickActionCategory;
  windowsOnly: boolean;
  isFavorite: boolean;
  sortOrder: number;
  enabled: boolean;
  lastUsedAt: string | null;
  useCount: number;
}

export interface QuickActionPreference {
  actionId: QuickActionId;
  isFavorite: boolean;
  sortOrder: number;
  enabled: boolean;
  lastUsedAt: string | null;
  useCount: number;
  updatedAt: string;
}

export interface QuickActionPreferenceUpdateRequest {
  actionId: QuickActionId;
  isFavorite?: boolean;
  sortOrder?: number;
  enabled?: boolean;
}

export interface DashboardWidgetConfig {
  showSystemSummary: boolean;
  showPerformanceCharts: boolean;
  showQuickActions: boolean;
  showRecentActivity: boolean;
}

export interface AppSettings {
  appearance: {
    theme: ThemeMode;
    accent: AccentPreset;
    sidebarDefaultCollapsed: boolean;
    density: InterfaceDensity;
  };
  application: {
    startWithWindows: boolean;
    startMinimised: boolean;
    minimiseToTray: boolean;
    closeBehaviour: CloseBehaviour;
    defaultRoute: NavRouteId;
    monitoringIntervalMs: number;
  };
  notifications: {
    enabled: boolean;
    cpuWarningThreshold: number;
    memoryWarningThreshold: number;
    storageWarningThreshold: number;
    logWorkspaceEvents: boolean;
  };
  ai: {
    provider: AIProviderId;
    model: string;
    localEndpoint: string;
    hasStoredApiKey: boolean;
    requireApprovalForActions: boolean;
    requireConfirmationForDestructive: boolean;
  };
  privacy: {
    localOnlyMode: boolean;
    telemetryEnabled: boolean;
    activityRetentionDays: number;
  };
  quickActions: QuickActionConfig[];
  dashboardWidgets: DashboardWidgetConfig;
}

export interface NoteRecord {
  id: string;
  title: string;
  content: string;
  category: string;
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TaskRecord {
  id: string;
  title: string;
  notes: string;
  completed: boolean;
  status: TaskStatus;
  category: string;
  dueDate: string | null;
  priority: TaskPriority;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationRecord {
  id: string;
  title: string;
  provider: AIProviderId;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
}

export interface ActivityEntry {
  id: string;
  category: ActivityCategory;
  title: string;
  detail: string;
  createdAt: string;
}

export interface NotificationEntry {
  id: string;
  level: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface SystemIdentity {
  runtime: 'electron' | 'browser';
  platform: string;
  osVersion: string;
  hostname: string;
  arch: string;
  appVersion: string;
  schemaVersion: number;
}

export interface SystemMetricSnapshot {
  available: boolean;
  reason?: string;
  capturedAt: string | null;
  cpu: {
    usagePercent: number | null;
    cores: number | null;
    model: string | null;
  };
  memory: {
    usedBytes: number | null;
    totalBytes: number | null;
    usagePercent: number | null;
  };
  storage: {
    usedBytes: number | null;
    totalBytes: number | null;
    usagePercent: number | null;
    volume: string | null;
  };
  gpu: {
    name: string | null;
    driverVersion: string | null;
    available: boolean;
  };
}

export interface GpuDeviceProfile {
  name: string;
  vendor: string | null;
  driverVersion: string | null;
  vramBytes: number | null;
  status: string | null;
}

export interface StorageDeviceProfile {
  name: string;
  model: string | null;
  interfaceType: string | null;
  mediaType: string | null;
  sizeBytes: number | null;
}

export interface StorageVolumeProfile {
  mount: string;
  label: string | null;
  fileSystem: string | null;
  totalBytes: number | null;
  freeBytes: number | null;
  usedBytes: number | null;
}

export interface SystemHardwareProfile {
  available: boolean;
  runtime: 'electron' | 'browser';
  collectedAt: string | null;
  reason?: string;
  powershellAvailable: boolean;
  warnings: string[];
  os: {
    platform: string;
    caption: string | null;
    version: string | null;
    displayVersion: string | null;
    buildNumber: string | null;
    architecture: string;
    hostname: string;
    uptimeSeconds: number | null;
  };
  device: {
    manufacturer: string | null;
    model: string | null;
    systemType: string | null;
    biosVendor: string | null;
    biosVersion: string | null;
  };
  cpu: {
    model: string | null;
    manufacturer: string | null;
    physicalCores: number | null;
    logicalCores: number | null;
    maxClockMhz: number | null;
    architecture: string | null;
  };
  memory: {
    totalBytes: number | null;
    usableBytes: number | null;
    slotCount: number | null;
    speedMhz: number | null;
  };
  gpus: GpuDeviceProfile[];
  storageDevices: StorageDeviceProfile[];
  storageVolumes: StorageVolumeProfile[];
}

export type TelemetryWindow = '5m' | '15m' | '1h';

export interface TelemetrySample {
  timestamp: string;
  timestampMs: number;
  cpuUsagePercent: number | null;
  memoryUsedBytes: number | null;
  memoryTotalBytes: number | null;
  memoryFreeBytes: number | null;
  memoryUsagePercent: number | null;
  storageVolume: string | null;
  storageUsedBytes: number | null;
  storageTotalBytes: number | null;
  storageFreeBytes: number | null;
  storageUsagePercent: number | null;
  uptimeSeconds: number | null;
  loadAverage1m: number | null;
}

export interface SystemTelemetryState {
  available: boolean;
  running: boolean;
  runtime: 'electron' | 'browser';
  reason?: string;
  fastIntervalMs: number;
  slowIntervalMs: number;
  maxBufferSamples: number;
  bufferedSamples: number;
  startedAt: string | null;
  lastFastSampleAt: string | null;
  lastSlowSampleAt: string | null;
  lastError: string | null;
  latest: TelemetrySample | null;
}

export interface SystemTelemetryHistory {
  available: boolean;
  runtime: 'electron' | 'browser';
  reason?: string;
  window: TelemetryWindow;
  windowMs: number;
  retrievedAt: string;
  sampleCount: number;
  samples: TelemetrySample[];
}

export type SystemAlertCondition =
  | 'cpu-high'
  | 'memory-high'
  | 'storage-high'
  | 'telemetry-degraded';

export type SystemAlertSeverity = 'info' | 'warning' | 'critical';
export type SystemAlertStatus = 'active' | 'acknowledged' | 'resolved';

export interface SystemAlertThresholds {
  enabled: boolean;
  cpuWarningThreshold: number;
  memoryWarningThreshold: number;
  storageWarningThreshold: number;
  cpuConsecutiveSamples: number;
  memoryConsecutiveSamples: number;
  cooldownMs: number;
}

export interface SystemAlert {
  id: string;
  condition: SystemAlertCondition;
  severity: SystemAlertSeverity;
  status: SystemAlertStatus;
  title: string;
  description: string;
  metricName: string;
  currentValue: number | null;
  thresholdValue: number | null;
  unit: string | null;
  volume?: string | null;
  triggeredAt: string;
  lastObservedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  dismissed: boolean;
}

export interface SystemAlertSummary {
  available: boolean;
  running: boolean;
  runtime: 'electron' | 'browser';
  reason?: string;
  thresholds: SystemAlertThresholds;
  activeCount: number;
  unacknowledgedCount: number;
  historyCount: number;
  maxHistoryCount: number;
  lastEvaluatedAt: string | null;
  activeAlerts: SystemAlert[];
  history: SystemAlert[];
}

export interface ProcessInfo {
  pid: number;
  parentPid: number | null;
  name: string;
  executablePath: string | null;
  workingSetBytes: number | null;
  privateBytes: number | null;
  memoryPercent: number | null;
  cpuTimeMs: number | null;
  /**
   * Normalized system-wide CPU percentage in [0, 100]:
   * deltaCpuMs / (elapsedWallMs * logicalCores) * 100.
   * Null on initial baseline sample, PID reuse, or when OS access is restricted.
   */
  cpuUsagePercent: number | null;
  threadCount: number | null;
  sessionId: number | null;
  startTime: string | null;
  windowTitle: string | null;
  isProtected: boolean;
  protectionReason: string | null;
  isOracleProcess: boolean;
}

export interface ApplicationGroup {
  groupKey: string;
  name: string;
  executablePath: string | null;
  groupedBy: 'executable-path' | 'process-name';
  processCount: number;
  primaryPid: number;
  pids: number[];
  childPids: number[];
  cpuUsagePercent: number | null;
  workingSetBytes: number | null;
  privateBytes: number | null;
  memoryPercent: number | null;
  threadCount: number | null;
  isProtected: boolean;
  protectionReason: string | null;
  isOracleProcess: boolean;
  windowTitle: string | null;
  processes: ProcessInfo[];
}

export interface ProcessResourceHistorySample {
  timestamp: string;
  timestampMs: number;
  cpuUsagePercent: number | null;
  workingSetBytes: number | null;
  privateBytes: number | null;
  memoryPercent: number | null;
  threadCount: number | null;
}

export interface ProcessHistoryResult {
  available: boolean;
  runtime: 'electron' | 'browser';
  reason?: string;
  pid: number;
  processName: string | null;
  executablePath: string | null;
  startTime: string | null;
  historyKey: string | null;
  active: boolean;
  sampleCount: number;
  maxSamplesPerProcess: number;
  samples: ProcessResourceHistorySample[];
}

export interface ProcessDiscoverySnapshot {
  available: boolean;
  running: boolean;
  runtime: 'electron' | 'browser';
  collectedAt: string | null;
  reason?: string;
  error?: string | null;
  warnings: string[];
  cpuBasis: 'normalized-logical-cores';
  logicalCores: number | null;
  totalMemoryBytes: number | null;
  processCount: number;
  applicationCount: number;
  baselineEstablished: boolean;
  historyTrackedProcesses: number;
  maxHistorySamplesPerProcess: number;
  processes: ProcessInfo[];
  applications: ApplicationGroup[];
}

export type ApplicationCategory =
  | 'Desktop Applications'
  | 'System Utilities'
  | 'Development Tools'
  | 'Games'
  | 'Other';

export type ApplicationScope = 'system' | 'user';

export interface InstalledApplicationInfo {
  id: string;
  name: string;
  publisher: string | null;
  version: string | null;
  installLocation: string | null;
  scope: ApplicationScope;
  category: ApplicationCategory;
  installDate: string | null;
  estimatedSizeBytes: number | null;
  source: 'registry' | 'msix';
  running: boolean;
  activePids: number[];
  cpuUsagePercent: number | null;
  memoryUsageBytes: number | null;
  uninstallAvailable?: boolean;
  modifyAvailable?: boolean;
  canLaunch?: boolean;
  uninstallKind?: 'win32' | 'msix' | 'settings-only' | 'none';
  registryKey?: string | null;
  packageFamilyName?: string | null;
}

export type ApplicationActionKind = 'open' | 'uninstall' | 'modify' | 'open-location' | 'open-settings';

export interface ApplicationActionRequest {
  appId: string;
  action: ApplicationActionKind;
  confirmed?: boolean;
}

export interface ApplicationActionResult {
  ok: boolean;
  appId: string;
  action: ApplicationActionKind;
  message: string;
  code?:
    | 'OK'
    | 'CONFIRMATION_REQUIRED'
    | 'NOT_FOUND'
    | 'UNSUPPORTED'
    | 'WINDOWS_ONLY'
    | 'BROWSER_PREVIEW'
    | 'ACCESS_DENIED'
    | 'OPENED_SETTINGS_FALLBACK'
    | 'BUSY'
    | 'SHUTDOWN_IN_PROGRESS'
    | 'EXEC_FAILED';
  usedSettingsFallback?: boolean;
}

export interface ApplicationsSnapshotOptions {
  forceRefresh?: boolean;
}

export interface ApplicationsDiscoverySnapshot {
  available: boolean;
  running: boolean;
  runtime: 'electron' | 'browser';
  collectedAt: string | null;
  reason?: string;
  warnings: string[];
  totalCount: number;
  truncated?: boolean;
  applications: InstalledApplicationInfo[];
}

export type ProcessTerminationMode = 'graceful' | 'force';

export type ProcessTerminationOutcome =
  | 'terminated'
  | 'close_requested'
  | 'rejected'
  | 'failed';

export type ProcessTerminationCode =
  | 'TERMINATED'
  | 'CLOSE_REQUEST_SENT'
  | 'CONCURRENT_OPERATION'
  | 'CONFIRMATION_REQUIRED'
  | 'WINDOWS_ONLY'
  | 'REINSPECTION_FAILED'
  | 'PROCESS_NOT_FOUND'
  | 'IDENTITY_MISMATCH'
  | 'PROTECTED_PROCESS'
  | 'ORACLE_PROCESS'
  | 'ACCESS_DENIED'
  | 'TIMEOUT'
  | 'EXEC_FAILED'
  | 'BROWSER_PREVIEW';

export interface ProcessTerminationRequest {
  pid: number;
  confirmed: boolean;
  expectedStartTime?: string | null;
  expectedName?: string | null;
  expectedExecutablePath?: string | null;
}

export interface ProcessTerminationResult {
  ok: boolean;
  pid: number;
  mode: ProcessTerminationMode;
  outcome: ProcessTerminationOutcome;
  code: ProcessTerminationCode;
  message: string;
  timestamp: string;
  processName: string | null;
  executablePath: string | null;
  startTime: string | null;
  verified: boolean;
}

export interface ProcessesNavigationContext {
  source: 'system-alert' | 'overview-alert' | 'overview-summary';
  alertId?: string;
  alertTitle?: string;
  condition?: SystemAlertCondition | 'cpu-summary' | 'memory-summary';
  sortField: 'cpu' | 'memory';
  viewMode: 'processes' | 'applications';
  targetPid?: number | null;
  expectedStartTime?: string | null;
  expectedName?: string | null;
  requestedAt: string;
}

export type StorageVolumeDriveType = 'fixed' | 'removable' | 'unknown';

export type StorageVolumeStatus = 'ok' | 'warning' | 'critical' | 'unavailable';

export interface StorageVolumeInfo {
  mount: string;
  label: string | null;
  fileSystem: string | null;
  driveType: StorageVolumeDriveType;
  totalBytes: number | null;
  freeBytes: number | null;
  usedBytes: number | null;
  usagePercent: number | null;
  isPrimary: boolean;
  status: StorageVolumeStatus;
  error?: string | null;
}

export interface StorageVolumesSnapshot {
  available: boolean;
  runtime: 'electron' | 'browser';
  collectedAt: string | null;
  reason?: string;
  powershellAvailable: boolean;
  warnings: string[];
  primaryMount: string | null;
  warningThreshold: number;
  criticalThreshold: number;
  devices: StorageDeviceProfile[];
  volumes: StorageVolumeInfo[];
}

export type StorageApprovedRootId = 'documents' | 'downloads' | 'desktop' | 'temp' | 'custom';

export interface StorageApprovedRoot {
  id: StorageApprovedRootId;
  label: string;
  path: string;
  kind: 'user-directory' | 'temporary' | 'custom';
  available: boolean;
  reason?: string | null;
}

export type StorageScanKind = 'consumers' | 'temp';

export type StorageOperationCode =
  | 'OK'
  | 'BUSY'
  | 'CANCELLED'
  | 'WINDOWS_ONLY'
  | 'BROWSER_PREVIEW'
  | 'INVALID_ROOT'
  | 'PATH_ESCAPE'
  | 'SYMLINK_BLOCKED'
  | 'PROTECTED_PATH'
  | 'ACCESS_DENIED'
  | 'SHUTDOWN_IN_PROGRESS'
  | 'SCAN_FAILED';

export interface StorageConsumerScanRequest {
  rootPath: string;
  maxDepth?: number;
  maxEntries?: number;
  maxDurationMs?: number;
  maxResults?: number;
}

export interface StorageConsumerItem {
  name: string;
  relativePath: string;
  fullPath: string;
  rootPath: string;
  type: 'directory' | 'file';
  sizeBytes: number;
  itemCount: number | null;
  modifiedAt: string | null;
  shareOfRootPercent: number | null;
}

export interface StorageConsumerScanResult {
  ok: boolean;
  available: boolean;
  runtime: 'electron' | 'browser';
  code: StorageOperationCode;
  scanId: string | null;
  rootPath: string;
  rootLabel: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  cancelled: boolean;
  truncated: boolean;
  truncationReasons: string[];
  entriesVisited: number;
  accessibleEntries: number;
  skippedEntries: number;
  skippedSymlinks: number;
  skippedProtected: number;
  totalMeasuredBytes: number;
  topFolders: StorageConsumerItem[];
  topFiles: StorageConsumerItem[];
  warnings: string[];
  reason?: string;
}

export type StorageTempClassification =
  | 'stale-temp-file'
  | 'old-installer'
  | 'log-artifact'
  | 'crash-dump'
  | 'cache-artifact'
  | 'large-temp-file';

export type StorageReviewStatus = 'pending' | 'marked' | 'ignored';

export interface StorageTempCandidate {
  id: string;
  name: string;
  relativePath: string;
  fullPath: string;
  rootPath: string;
  sizeBytes: number;
  modifiedAt: string | null;
  ageDays: number | null;
  classification: StorageTempClassification;
  reason: string;
  reviewStatus: StorageReviewStatus;
  /** Phase 2 discovery only: deletion safety is never verified here. */
  safeToDeleteVerified: false;
}

export interface StorageTempScanResult {
  ok: boolean;
  available: boolean;
  runtime: 'electron' | 'browser';
  code: StorageOperationCode;
  scanId: string | null;
  rootsScanned: string[];
  startedAt: string;
  completedAt: string;
  durationMs: number;
  cancelled: boolean;
  truncated: boolean;
  truncationReasons: string[];
  entriesVisited: number;
  skippedEntries: number;
  skippedSymlinks: number;
  skippedProtected: number;
  candidateCount: number;
  totalCandidateBytes: number;
  maxQueueSize: number;
  candidates: StorageTempCandidate[];
  warnings: string[];
  reason?: string;
}

export type StorageTempReviewAction = 'mark' | 'ignore' | 'reset' | 'clear';

export interface StorageTempQueueUpdateRequest {
  action: StorageTempReviewAction;
  candidateId?: string;
}

export interface StorageTempQueueState {
  updatedAt: string | null;
  maxQueueSize: number;
  totalCount: number;
  pendingCount: number;
  markedCount: number;
  ignoredCount: number;
  totalCandidateBytes: number;
  totalMarkedBytes: number;
  candidates: StorageTempCandidate[];
}

export interface StorageCustomRootResult {
  ok: boolean;
  cancelled: boolean;
  root: StorageApprovedRoot | null;
  message: string;
  code: StorageOperationCode;
}

export interface StorageNavigationContext {
  source: 'system-alert' | 'overview-alert' | 'overview-summary' | 'system-summary';
  alertId?: string;
  alertTitle?: string;
  condition?: SystemAlertCondition | 'storage-summary';
  targetMount?: string | null;
  requestedAt: string;
}

export type NetworkInterfaceKind = 'ethernet' | 'wifi' | 'virtual' | 'loopback' | 'other';

export type NetworkOperationalStatus = 'up' | 'down' | 'dormant' | 'unknown';

export interface NetworkIpAddress {
  address: string;
  family: 'IPv4' | 'IPv6';
  netmask: string | null;
  cidr: string | null;
  internal: boolean;
}

export interface NetworkAdapterInfo {
  id: string;
  name: string;
  description: string | null;
  interfaceIndex: number | null;
  kind: NetworkInterfaceKind;
  status: NetworkOperationalStatus;
  /** True for virtual adapters, false for physical, null when source cannot determine. */
  isVirtual: boolean | null;
  /** True when adapter is operational ('up'), non-virtual, and non-loopback. */
  isPhysicalActive: boolean;
  macAddress: string | null;
  linkSpeedBps: number | null;
  mediaType?: string | null;
  ipv4Addresses: NetworkIpAddress[];
  ipv6Addresses: NetworkIpAddress[];
  gateways: string[];
  dnsServers: string[];
  receivedBytes: number | null;
  sentBytes: number | null;
  rxBytesPerSec: number | null;
  txBytesPerSec: number | null;
}

export interface NetworkThroughputSample {
  timestamp: string;
  timestampMs: number;
  rxBytesPerSec: number | null;
  txBytesPerSec: number | null;
  adapterCount: number;
}

export interface NetworkAdapterOption {
  id: string;
  name: string;
  kind: NetworkInterfaceKind;
  isPhysicalActive: boolean;
}

export interface NetworkThroughputHistory {
  available: boolean;
  running: boolean;
  runtime: 'electron' | 'browser';
  reason?: string;
  window: TelemetryWindow;
  windowMs: number;
  retrievedAt: string;
  pollIntervalMs: number;
  maxBufferSamples: number;
  adapterId: string;
  sampleCount: number;
  samples: NetworkThroughputSample[];
  availableAdapters: NetworkAdapterOption[];
}

export interface NetworkSnapshot {
  available: boolean;
  running: boolean;
  runtime: 'electron' | 'browser';
  collectedAt: string | null;
  reason?: string;
  powershellAvailable: boolean;
  source: 'powershell' | 'os-fallback' | 'none';
  pollIntervalMs: number;
  baselineEstablished: boolean;
  warnings: string[];
  adapterCount: number;
  activeAdapterCount: number;
  activePhysicalCount: number;
  totalRxBytesPerSec: number | null;
  totalTxBytesPerSec: number | null;
  adapters: NetworkAdapterInfo[];
}

export type NetworkDiagnosticKind = 'dns' | 'gateway';

export type NetworkDiagnosticStatus =
  | 'ok'
  | 'timeout'
  | 'unreachable'
  | 'blocked'
  | 'error'
  | 'cancelled'
  | 'busy'
  | 'unavailable';

export type NetworkDiagnosticCode =
  | 'OK'
  | 'BUSY'
  | 'COOLDOWN'
  | 'CANCELLED'
  | 'TIMEOUT'
  | 'INVALID_INPUT'
  | 'LOCAL_ONLY_BLOCKED'
  | 'NO_GATEWAY'
  | 'WINDOWS_ONLY'
  | 'BROWSER_PREVIEW'
  | 'SHUTDOWN_IN_PROGRESS'
  | 'EXEC_FAILED'
  | 'DNS_FAILED';

export interface NetworkDnsDiagnosticRequest {
  hostname: string;
}

export interface NetworkDnsDiagnosticResult {
  ok: boolean;
  available: boolean;
  runtime: 'electron' | 'browser';
  code: NetworkDiagnosticCode;
  status: NetworkDiagnosticStatus;
  hostname: string;
  resolvedAddresses: string[];
  latencyMs: number | null;
  testedAt: string;
  durationMs: number;
  message: string;
  disclosure: string;
  localOnlyBlocked?: boolean;
}

export interface NetworkGatewayTargetResult {
  gatewayIp: string;
  family: 'IPv4' | 'IPv6';
  adapterName: string;
  status: NetworkDiagnosticStatus;
  latencyMs: number | null;
  message: string;
}

export interface NetworkGatewayDiagnosticResult {
  ok: boolean;
  available: boolean;
  runtime: 'electron' | 'browser';
  code: NetworkDiagnosticCode;
  status: NetworkDiagnosticStatus;
  targets: NetworkGatewayTargetResult[];
  testedAt: string;
  durationMs: number;
  message: string;
  note: string;
}

export interface NetworkDiagnosticsState {
  running: boolean;
  activeKind: NetworkDiagnosticKind | null;
  lastDnsResult: NetworkDnsDiagnosticResult | null;
  lastGatewayResult: NetworkGatewayDiagnosticResult | null;
}

export type NetworkExportFormat = 'json' | 'txt';

export interface NetworkExportOptions {
  format: NetworkExportFormat;
  redactIdentifiers: boolean;
  window?: TelemetryWindow;
  adapterId?: string;
}

export interface NetworkExportPreview {
  ok: boolean;
  format: NetworkExportFormat;
  redactIdentifiers: boolean;
  content: string;
  byteLength: number;
  maxBytes: number;
  truncated: boolean;
}

export type NetworkExportCode =
  | 'OK'
  | 'BUSY'
  | 'CANCELLED'
  | 'INVALID_INPUT'
  | 'SIZE_LIMIT'
  | 'WRITE_FAILED'
  | 'EXEC_FAILED'
  | 'BROWSER_PREVIEW'
  | 'SHUTDOWN_IN_PROGRESS';

export interface NetworkExportResult {
  ok: boolean;
  cancelled: boolean;
  code: NetworkExportCode;
  message: string;
  format: NetworkExportFormat;
  redactIdentifiers: boolean;
  bytesWritten?: number;
}

export interface ActionResult {
  ok: boolean;
  message: string;
  code?: string;
}

export interface AIConfigUpdateInput {
  provider: AIProviderId;
  model: string;
  localEndpoint: string;
  apiKey?: string;
  clearApiKey?: boolean;
}

export interface ValidatedAIActionDescriptor {
  id: string;
  label: string;
  description: string;
  tier: 'read-only' | 'approval-required' | 'destructive';
  phase: 'phase-1' | 'phase-2' | 'phase-3';
}

export interface WindowState {
  isMaximised: boolean;
  isMinimised: boolean;
}

/* =====================================================================
 * PHASE 3: PC MANAGEMENT TYPES
 * ===================================================================== */

export type StartupScope = 'user' | 'system';
export type StartupSourceKind = 'registry-run' | 'registry-run32' | 'startup-folder';
export type StartupCategory =
  | 'Productivity'
  | 'Communication'
  | 'Development'
  | 'Hardware & Drivers'
  | 'Security'
  | 'System Utilities'
  | 'Media & Gaming'
  | 'Other';

export interface StartupEntryInfo {
  id: string;
  name: string;
  command: string;
  executablePath: string | null;
  publisher: string | null;
  location: string;
  scope: StartupScope;
  sourceKind: StartupSourceKind;
  category: StartupCategory;
  enabled: boolean;
  executableExists: boolean | null;
  warning: string | null;
  hasBackup: boolean;
  requiresElevation: boolean;
  impactNote: string;
}

export interface StartupDiscoverySnapshot {
  available: boolean;
  runtime: 'electron' | 'browser';
  collectedAt: string | null;
  reason?: string;
  warnings: string[];
  totalCount: number;
  enabledCount: number;
  disabledCount: number;
  missingTargetCount: number;
  entries: StartupEntryInfo[];
}

export interface StartupToggleRequest {
  entryId: string;
  enabled: boolean;
  confirmed?: boolean;
}

export interface StartupToggleResult {
  ok: boolean;
  entryId: string;
  enabled: boolean;
  message: string;
  code?:
    | 'OK'
    | 'NOT_FOUND'
    | 'CONFIRMATION_REQUIRED'
    | 'ACCESS_DENIED'
    | 'WINDOWS_ONLY'
    | 'BROWSER_PREVIEW'
    | 'BUSY'
    | 'SHUTDOWN_IN_PROGRESS'
    | 'EXEC_FAILED';
}

export interface StartupBackupRecord {
  entryId: string;
  originalName: string;
  originalLocation: string;
  originalValue: string;
  scope: StartupScope;
  sourceKind: StartupSourceKind;
  disabledAt: string;
  updatedAt: string;
}

export type SystemControlId =
  | 'lock-workstation'
  | 'sleep'
  | 'display-off'
  | 'sign-out'
  | 'restart'
  | 'shutdown'
  | 'open-power-settings'
  | 'open-display-settings'
  | 'open-sound-settings'
  | 'open-bluetooth-settings'
  | 'open-windows-update';

export type SystemControlKind = 'reversible' | 'disruptive' | 'settings';

export interface SystemControlDescriptor {
  id: SystemControlId;
  label: string;
  description: string;
  kind: SystemControlKind;
  requiresConfirmation: boolean;
  windowsOnly: boolean;
  confirmationWarning?: string;
}

export interface SystemControlRequest {
  controlId: SystemControlId;
  confirmed?: boolean;
}

export interface SystemControlResult {
  ok: boolean;
  controlId: SystemControlId;
  message: string;
  code?:
    | 'OK'
    | 'CONFIRMATION_REQUIRED'
    | 'BUSY'
    | 'WINDOWS_ONLY'
    | 'BROWSER_PREVIEW'
    | 'SHUTDOWN_IN_PROGRESS'
    | 'EXEC_FAILED';
}

export type MaintenanceCategoryId =
  | 'user-temp'
  | 'recycle-bin'
  | 'browser-cache-chrome'
  | 'browser-cache-edge'
  | 'browser-cache-firefox';

export type MaintenanceHistoryStatus = 'completed' | 'partial' | 'failed' | 'cancelled';

export interface MaintenanceCategoryInspection {
  id: MaintenanceCategoryId;
  label: string;
  description: string;
  available: boolean;
  cleanable: boolean;
  itemCount: number;
  estimatedBytes: number;
  lockedOrSkippedCount: number;
  safeNote: string;
  reason?: string | null;
}

export interface MaintenanceDiskHealthItem {
  deviceId: string | null;
  friendlyName: string;
  mediaType: string | null;
  busType: string | null;
  healthStatus: string | null;
  operationalStatus: string | null;
  sizeBytes: number | null;
  temperatureC: number | null;
  wearPercent: number | null;
}

export interface MaintenanceRecommendation {
  id: string;
  title: string;
  detail: string;
  estimatedReclaimBytes: number | null;
  severity: 'info' | 'warning';
  actionCategoryId?: MaintenanceCategoryId;
}

export interface MaintenanceInspectionSnapshot {
  available: boolean;
  runtime: 'electron' | 'browser';
  collectedAt: string | null;
  reason?: string;
  warnings: string[];
  totalEstimatedBytes: number;
  categories: MaintenanceCategoryInspection[];
  diskHealth: MaintenanceDiskHealthItem[];
  recommendations: MaintenanceRecommendation[];
}

export interface MaintenanceCleanupRequest {
  categoryIds: MaintenanceCategoryId[];
  confirmed: boolean;
}

export interface MaintenanceCleanupCategoryResult {
  id: MaintenanceCategoryId;
  label: string;
  status: MaintenanceHistoryStatus;
  itemsRemoved: number;
  itemsSkipped: number;
  bytesBefore: number;
  bytesAfter: number;
  bytesReclaimed: number;
  message: string;
}

export interface MaintenanceCleanupResult {
  ok: boolean;
  status: MaintenanceHistoryStatus;
  message: string;
  code?:
    | 'OK'
    | 'CONFIRMATION_REQUIRED'
    | 'INVALID_INPUT'
    | 'BUSY'
    | 'CANCELLED'
    | 'WINDOWS_ONLY'
    | 'BROWSER_PREVIEW'
    | 'SHUTDOWN_IN_PROGRESS'
    | 'EXEC_FAILED';
  bytesBefore: number;
  bytesAfter: number;
  bytesReclaimed: number;
  itemsRemoved: number;
  itemsSkipped: number;
  categories: MaintenanceCleanupCategoryResult[];
  historyEntry: MaintenanceHistoryEntry | null;
}

export interface MaintenanceHistoryEntry {
  id: string;
  actionType: string;
  summary: string;
  itemsAffected: number;
  bytesBefore: number;
  bytesAfter: number;
  bytesReclaimed: number;
  status: MaintenanceHistoryStatus;
  details: Record<string, unknown>;
  createdAt: string;
}

export type MaintenanceToolId =
  | 'open-disk-cleanup'
  | 'open-storage-sense'
  | 'open-defrag-optimize'
  | 'open-windows-security'
  | 'open-resource-monitor';

export interface FileRootDescriptor {
  id: string;
  label: string;
  path: string;
  kind: 'user-directory' | 'custom' | 'drive';
  available: boolean;
  reason?: string | null;
}

export interface FileEntryInfo {
  name: string;
  path: string;
  relativePath: string;
  parentPath: string;
  type: 'file' | 'directory' | 'symlink';
  extension: string | null;
  sizeBytes: number;
  modifiedAt: string | null;
  createdAt: string | null;
  isHidden: boolean;
  isReadOnly: boolean;
}

export type FileSortField = 'name' | 'size' | 'modified' | 'type';
export type FileSortDirection = 'asc' | 'desc';

export interface FileBrowseRequest {
  rootPath: string;
  directoryPath?: string;
  sortBy?: FileSortField;
  sortDir?: FileSortDirection;
  showHidden?: boolean;
  filterType?: 'all' | 'files' | 'directories';
}

export interface FileBrowseResult {
  ok: boolean;
  runtime: 'electron' | 'browser';
  rootPath: string;
  currentPath: string;
  parentPath: string | null;
  breadcrumbs: Array<{ label: string; path: string }>;
  entries: FileEntryInfo[];
  truncated: boolean;
  warnings: string[];
  code?: string;
  message?: string;
}

export interface FileSearchRequest {
  rootPath: string;
  directoryPath?: string;
  query: string;
  maxResults?: number;
  caseSensitive?: boolean;
}

export interface FileSearchResult {
  ok: boolean;
  query: string;
  rootPath: string;
  entries: FileEntryInfo[];
  scannedCount: number;
  truncated: boolean;
  cancelled: boolean;
  warnings: string[];
  code?: string;
  message?: string;
}

export interface FilePropertiesResult {
  ok: boolean;
  entry: FileEntryInfo | null;
  containsCount: number | null;
  containsBytes: number | null;
  isSymlink: boolean;
  message?: string;
  code?: string;
}

export type FileConflictStrategy = 'skip' | 'overwrite' | 'rename';

export interface FileTransferRequest {
  operation: 'copy' | 'move';
  sourcePaths: string[];
  destinationDir: string;
  conflictStrategy?: FileConflictStrategy;
}

export interface FileOperationItemError {
  path: string;
  code: string;
  message: string;
}

export interface FileOperationResult {
  ok: boolean;
  operation: 'copy' | 'move' | 'rename' | 'mkdir' | 'delete';
  succeededCount: number;
  skippedCount: number;
  failedCount: number;
  errors: FileOperationItemError[];
  message: string;
  code?: string;
}

export interface FileRenameRequest {
  targetPath: string;
  newName: string;
}

export interface FileMkdirRequest {
  parentPath: string;
  name: string;
}

export interface FileDeleteRequest {
  targetPaths: string[];
  confirmed: boolean;
}

export interface OracleAPI {
  runtime: 'electron';
  window: {
    minimise: () => Promise<void>;
    toggleMaximise: () => Promise<boolean>;
    close: () => Promise<void>;
    getState: () => Promise<WindowState>;
    onStateChange: (callback: (state: WindowState) => void) => () => void;
    onNavigate: (callback: (route: NavRouteId) => void) => () => void;
  };
  system: {
    getIdentity: () => Promise<SystemIdentity>;
    getSnapshot: () => Promise<SystemMetricSnapshot>;
    getHardwareProfile: () => Promise<SystemHardwareProfile>;
    getTelemetryLatest: () => Promise<SystemTelemetryState>;
    getTelemetryHistory: (window?: TelemetryWindow) => Promise<SystemTelemetryHistory>;
    getAlertsState: () => Promise<SystemAlertSummary>;
    acknowledgeAlert: (alertId: string) => Promise<ActionResult>;
    dismissAlert: (alertId: string) => Promise<ActionResult>;
    updateAlertThresholds: (patch: Partial<SystemAlertThresholds>) => Promise<SystemAlertThresholds>;
    runQuickAction: (actionId: QuickActionId) => Promise<ActionResult>;
    setStartWithWindows: (enabled: boolean) => Promise<ActionResult>;
    openExternalSafe: (url: string) => Promise<ActionResult>;
  };
  systemControls: {
    list: () => Promise<SystemControlDescriptor[]>;
    execute: (request: SystemControlRequest) => Promise<SystemControlResult>;
  };
  quickActions: {
    list: () => Promise<QuickActionDescriptor[]>;
    updatePreference: (request: QuickActionPreferenceUpdateRequest) => Promise<QuickActionDescriptor[]>;
    reorder: (orderedIds: QuickActionId[]) => Promise<QuickActionDescriptor[]>;
    execute: (actionId: QuickActionId) => Promise<ActionResult>;
  };
  startup: {
    getSnapshot: (forceRefresh?: boolean) => Promise<StartupDiscoverySnapshot>;
    toggle: (request: StartupToggleRequest) => Promise<StartupToggleResult>;
  };
  maintenance: {
    inspect: () => Promise<MaintenanceInspectionSnapshot>;
    cleanup: (request: MaintenanceCleanupRequest) => Promise<MaintenanceCleanupResult>;
    getHistory: (limit?: number) => Promise<MaintenanceHistoryEntry[]>;
    clearHistory: () => Promise<ActionResult>;
    cancel: () => Promise<ActionResult>;
    openTool: (toolId: MaintenanceToolId) => Promise<ActionResult>;
  };
  files: {
    getRoots: () => Promise<FileRootDescriptor[]>;
    addCustomRoot: () => Promise<StorageCustomRootResult>;
    removeCustomRoot: (rootPath: string) => Promise<ActionResult>;
    browse: (request: FileBrowseRequest) => Promise<FileBrowseResult>;
    search: (request: FileSearchRequest) => Promise<FileSearchResult>;
    getProperties: (targetPath: string) => Promise<FilePropertiesResult>;
    mkdir: (request: FileMkdirRequest) => Promise<FileOperationResult>;
    rename: (request: FileRenameRequest) => Promise<FileOperationResult>;
    copy: (request: Omit<FileTransferRequest, 'operation'>) => Promise<FileOperationResult>;
    move: (request: Omit<FileTransferRequest, 'operation'>) => Promise<FileOperationResult>;
    deleteEntries: (request: FileDeleteRequest) => Promise<FileOperationResult>;
    cancel: () => Promise<ActionResult>;
  };
  processes: {
    getSnapshot: () => Promise<ProcessDiscoverySnapshot>;
    getHistory: (pid: number, limit?: number) => Promise<ProcessHistoryResult>;
    terminateGraceful: (request: ProcessTerminationRequest) => Promise<ProcessTerminationResult>;
    terminateForce: (request: ProcessTerminationRequest) => Promise<ProcessTerminationResult>;
  };
  applications: {
    getSnapshot: (options?: ApplicationsSnapshotOptions) => Promise<ApplicationsDiscoverySnapshot>;
    performAction: (request: ApplicationActionRequest) => Promise<ApplicationActionResult>;
  };
  storage: {
    getVolumes: () => Promise<StorageVolumesSnapshot>;
    getApprovedRoots: () => Promise<StorageApprovedRoot[]>;
    addCustomRoot: () => Promise<StorageCustomRootResult>;
    removeCustomRoot: (rootPath: string) => Promise<ActionResult>;
    scanTopConsumers: (request: StorageConsumerScanRequest) => Promise<StorageConsumerScanResult>;
    scanTempCandidates: () => Promise<StorageTempScanResult>;
    cancelScan: (scanId?: string) => Promise<ActionResult>;
    cancelScanByKind: (kind: StorageScanKind) => Promise<ActionResult>;
    getTempQueue: () => Promise<StorageTempQueueState>;
    updateTempQueue: (request: StorageTempQueueUpdateRequest) => Promise<StorageTempQueueState>;
  };
  network: {
    getSnapshot: () => Promise<NetworkSnapshot>;
    getHistory: (window?: TelemetryWindow, adapterId?: string) => Promise<NetworkThroughputHistory>;
    getDiagnosticsState: () => Promise<NetworkDiagnosticsState>;
    runDnsDiagnostic: (request: NetworkDnsDiagnosticRequest) => Promise<NetworkDnsDiagnosticResult>;
    runGatewayDiagnostic: () => Promise<NetworkGatewayDiagnosticResult>;
    cancelDiagnostic: () => Promise<ActionResult>;
    previewExport: (options: NetworkExportOptions) => Promise<NetworkExportPreview>;
    exportSummary: (options: NetworkExportOptions) => Promise<NetworkExportResult>;
  };
  settings: {
    get: () => Promise<AppSettings>;
    update: (next: AppSettings) => Promise<AppSettings>;
    resetAllLocalData: () => Promise<ActionResult>;
  };
  notes: {
    list: () => Promise<NoteRecord[]>;
    create: (input: {
      title: string;
      content: string;
      category?: string;
      pinned?: boolean;
      archived?: boolean;
    }) => Promise<NoteRecord>;
    update: (input: {
      id: string;
      title?: string;
      content?: string;
      category?: string;
      pinned?: boolean;
      archived?: boolean;
    }) => Promise<NoteRecord>;
    remove: (id: string) => Promise<void>;
  };
  tasks: {
    list: () => Promise<TaskRecord[]>;
    create: (input: {
      title: string;
      notes: string;
      dueDate: string | null;
      priority: TaskPriority;
      status?: TaskStatus;
      category?: string;
    }) => Promise<TaskRecord>;
    update: (input: Partial<Omit<TaskRecord, 'createdAt' | 'updatedAt'>> & { id: string }) => Promise<TaskRecord>;
    remove: (id: string) => Promise<void>;
  };
  conversations: {
    list: () => Promise<ConversationRecord[]>;
    create: (title: string) => Promise<ConversationRecord>;
    rename: (conversationId: string, title: string) => Promise<ConversationRecord>;
    search: (query: string) => Promise<ConversationSearchResult[]>;
    getMessages: (conversationId: string) => Promise<ConversationMessage[]>;
    addMessage: (input: Pick<ConversationMessage, 'conversationId' | 'role' | 'content'>) => Promise<ConversationMessage>;
    clearMessages: (conversationId: string) => Promise<void>;
    remove: (conversationId: string) => Promise<void>;
  };
  focusSessions: {
    list: (limit?: number) => Promise<FocusSessionRecord[]>;
    record: (input: CreateFocusSessionInput) => Promise<FocusSessionRecord>;
    remove: (id: string) => Promise<void>;
  };
  workspacePresets: {
    list: () => Promise<WorkspacePresetRecord[]>;
    create: (input: WorkspacePresetInput) => Promise<WorkspacePresetRecord>;
    update: (input: WorkspacePresetInput & { id: string }) => Promise<WorkspacePresetRecord>;
    remove: (id: string) => Promise<void>;
    setDefault: (id: string) => Promise<WorkspacePresetRecord[]>;
    apply: (id: string) => Promise<{ preset: WorkspacePresetRecord; settings: AppSettings }>;
  };
  intelligence: {
    getSnapshot: () => Promise<FocusIntelligenceSnapshot>;
  };
  activity: {
    list: (limit?: number) => Promise<ActivityEntry[]>;
    append: (input: Pick<ActivityEntry, 'category' | 'title' | 'detail'>) => Promise<ActivityEntry>;
    clear: () => Promise<void>;
  };
  notifications: {
    list: () => Promise<NotificationEntry[]>;
    push: (input: Pick<NotificationEntry, 'level' | 'title' | 'message'>) => Promise<NotificationEntry>;
    markAllRead: () => Promise<void>;
    clear: () => Promise<void>;
  };
  ai: {
    updateConfig: (input: AIConfigUpdateInput) => Promise<AppSettings['ai']>;
    sendMessage: (conversationId: string, prompt: string) => Promise<ActionResult>;
    dispatchStream: (request: AiDispatchRequest) => Promise<AiDispatchResult>;
    abortStream: (requestId: string) => Promise<ActionResult>;
    testConnection: (input?: {
      provider?: AIProviderId;
      model?: string;
      localEndpoint?: string;
      apiKey?: string;
    }) => Promise<AiConnectionTestResult>;
    listModels: (input?: {
      provider?: AIProviderId;
      localEndpoint?: string;
      apiKey?: string;
    }) => Promise<AiModelCatalogResult>;
    onStreamEvent: (callback: (event: AiStreamEvent) => void) => () => void;
  };
  timeMachine: {
    query: (range?: TimeMachineRange, category?: TimeMachineEventCategory | 'all') => Promise<TimeMachineQueryResult>;
    captureNow: () => Promise<TimeMachineSnapshot | null>;
    compare: (window?: '24h' | '7d') => Promise<TimeMachinePeriodComparison>;
    getConfig: () => Promise<TimeMachineConfig>;
    updateConfig: (patch: Partial<TimeMachineConfig>) => Promise<TimeMachineConfig>;
    clearHistory: (confirmed: boolean) => Promise<ActionResult>;
  };
  systemIntelligence: {
    analyze: (options?: { includeAiSynthesis?: boolean }) => Promise<SystemIntelligenceReport>;
  };
  commandArchitect: {
    getRegistry: () => Promise<CommandActionDefinition[]>;
    generatePlan: (input: { intention: string; useAi?: boolean }) => Promise<CommandPlanRecord>;
    listPlans: (limit?: number) => Promise<CommandPlanRecord[]>;
    updatePlanSteps: (input: { planId: string; skippedStepIds: string[] }) => Promise<CommandPlanRecord>;
    executePlan: (input: { planId: string; confirmed: boolean; destructiveConfirmed?: boolean }) => Promise<CommandExecutionRecord>;
    listExecutions: (limit?: number) => Promise<CommandExecutionRecord[]>;
    deletePlan: (planId: string) => Promise<void>;
  };
  automation: {
    listWorkflows: () => Promise<AutomationWorkflowRecord[]>;
    createWorkflow: (input: AutomationWorkflowInput) => Promise<AutomationWorkflowRecord>;
    updateWorkflow: (input: AutomationWorkflowUpdateInput) => Promise<AutomationWorkflowRecord>;
    toggleWorkflow: (id: string, enabled: boolean) => Promise<AutomationWorkflowRecord>;
    deleteWorkflow: (id: string) => Promise<void>;
    runNow: (input: { workflowId: string; confirmed?: boolean; destructiveConfirmed?: boolean }) => Promise<AutomationRunRecord>;
    confirmPendingRun: (input: { runId: string; confirmed: boolean; destructiveConfirmed?: boolean }) => Promise<AutomationRunRecord>;
    listRuns: (limit?: number) => Promise<AutomationRunRecord[]>;
  };
  blackBox: {
    getOverview: () => Promise<BlackBoxOverview>;
    queryEvents: (request?: BlackBoxEventQueryRequest) => Promise<BlackBoxEventQueryResult>;
    getEventDetail: (eventId: string, windowMinutes?: number) => Promise<BlackBoxEventDetail | null>;
    listSessions: () => Promise<BlackBoxSessionRecord[]>;
    createSession: (input: BlackBoxSessionInput) => Promise<BlackBoxSessionRecord>;
    updateSession: (input: BlackBoxSessionUpdateInput) => Promise<BlackBoxSessionRecord>;
    deleteSession: (sessionId: string) => Promise<void>;
    investigateWithAi: (request: BlackBoxAiInvestigationRequest) => Promise<BlackBoxAiInvestigationResult>;
    clearHistory: (request: { confirmed: boolean; preserveSessions?: boolean }) => Promise<ActionResult>;
  };
  simulationChamber: {
    getBaseline: (forceRefresh?: boolean) => Promise<SimulationBaselineSnapshot>;
    runSimulation: (inputs: SimulationScenarioInputs) => Promise<SimulationModelOutputs>;
    saveScenario: (input: {
      title: string;
      description?: string;
      inputs: SimulationScenarioInputs;
    }) => Promise<SimulationScenarioRecord>;
    listScenarios: (limit?: number) => Promise<SimulationScenarioRecord[]>;
    getScenario: (scenarioId: string) => Promise<SimulationScenarioRecord | null>;
    updateScenario: (input: {
      id: string;
      title?: string;
      description?: string;
    }) => Promise<SimulationScenarioRecord>;
    deleteScenario: (scenarioId: string) => Promise<void>;
    compareScenarios: (request: { scenarioIds: string[] }) => Promise<SimulationComparisonResult>;
    explainWithAi: (input: {
      scenarioId: string;
      userQuestion?: string;
    }) => Promise<SimulationAiExplanationResult>;
  };
}

/* =====================================================================
 * PHASE 4: WORKSPACE TYPES
 * ===================================================================== */

export type WorkspaceTabId =
  | 'notes'
  | 'tasks'
  | 'conversations'
  | 'tools'
  | 'presets'
  | 'intelligence'
  | 'widgets';

export interface ConversationSearchResult {
  conversation: ConversationRecord;
  matchSource: 'title' | 'message';
  snippet: string | null;
}

export type FocusSessionMode = 'focus' | 'short-break' | 'long-break';
export type FocusSessionStatus = 'completed' | 'interrupted';

export interface FocusSessionRecord {
  id: string;
  mode: FocusSessionMode;
  targetDurationSec: number;
  actualDurationSec: number;
  status: FocusSessionStatus;
  label: string;
  startedAt: string;
  completedAt: string;
  createdAt: string;
}

export interface CreateFocusSessionInput {
  mode: FocusSessionMode;
  targetDurationSec: number;
  actualDurationSec: number;
  status: FocusSessionStatus;
  label?: string;
  startedAt: string;
  completedAt: string;
}

export interface WorkspacePresetConfig {
  theme: ThemeMode;
  accent: AccentPreset;
  density: InterfaceDensity;
  sidebarCollapsed: boolean;
  defaultRoute: NavRouteId;
  dashboardWidgets: DashboardWidgetConfig;
  preferredWorkspaceTab: WorkspaceTabId;
}

export interface WorkspacePresetRecord {
  id: string;
  name: string;
  description: string;
  config: WorkspacePresetConfig;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspacePresetInput {
  name: string;
  description: string;
  config: WorkspacePresetConfig;
  isDefault?: boolean;
}

export interface FocusIntelligenceDailyBucket {
  dateKey: string;
  label: string;
  focusMinutes: number;
  completedSessions: number;
  interruptedSessions: number;
  tasksCompleted: number;
}

export interface FocusIntelligenceSnapshot {
  computedAt: string;
  totalFocusSeconds: number;
  todayFocusSeconds: number;
  weekFocusSeconds: number;
  completedFocusSessions: number;
  interruptedFocusSessions: number;
  averageFocusSessionSec: number | null;
  tasksTotal: number;
  tasksCompleted: number;
  tasksPending: number;
  tasksOverdue: number;
  tasksCompletedToday: number;
  tasksCompletedThisWeek: number;
  dailyBuckets: FocusIntelligenceDailyBucket[];
  recentSessions: FocusSessionRecord[];
  observations: string[];
}

/* =====================================================================
 * PHASE 5: AI & AUTOMATION TYPES
 * ===================================================================== */

export type OracleAiSubTab =
  | 'assistant'
  | 'time-machine'
  | 'intelligence'
  | 'architect'
  | 'automation';

export type AiRequestErrorCode =
  | 'OK'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'MISSING_API_KEY'
  | 'LOCAL_ONLY_BLOCKED'
  | 'INVALID_INPUT'
  | 'AUTH_ERROR'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'MODEL_UNAVAILABLE'
  | 'ABORTED'
  | 'SHUTDOWN_IN_PROGRESS'
  | 'BROWSER_PREVIEW';

export interface AiStreamEvent {
  requestId: string;
  conversationId: string;
  status: 'started' | 'delta' | 'completed' | 'error' | 'aborted';
  delta?: string;
  fullText?: string;
  errorCode?: AiRequestErrorCode;
  message?: string;
}

export interface AiDispatchRequest {
  requestId: string;
  conversationId: string;
  prompt: string;
  stream?: boolean;
  systemContext?: {
    moduleRoute: NavRouteId;
    summaryText: string;
  } | null;
}

export interface AiDispatchResult {
  ok: boolean;
  requestId: string;
  conversationId: string;
  code: AiRequestErrorCode;
  message: string;
  responseText: string | null;
  provider: AIProviderId;
  model: string;
  aborted?: boolean;
}

export interface AiConnectionTestResult {
  ok: boolean;
  provider: AIProviderId;
  code: AiRequestErrorCode;
  message: string;
  availableModels: string[];
  checkedAt: string;
  latencyMs: number | null;
}

export interface AiModelCatalogResult {
  ok: boolean;
  provider: AIProviderId;
  code: AiRequestErrorCode;
  models: string[];
  message: string;
}

export type TimeMachineRange = '1h' | '24h' | '7d' | '30d' | 'all';

export interface TimeMachineConfig {
  enabled: boolean;
  sampleIntervalMs: number;
  maxSnapshots: number;
  maxAgeDays: number;
  maxEvents: number;
}

export interface TimeMachineSnapshot {
  id: string;
  capturedAt: string;
  cpuUsagePercent: number | null;
  memoryUsedBytes: number | null;
  memoryTotalBytes: number | null;
  memoryUsagePercent: number | null;
  storageVolume: string | null;
  storageUsedBytes: number | null;
  storageTotalBytes: number | null;
  storageUsagePercent: number | null;
  networkRxBps: number | null;
  networkTxBps: number | null;
  uptimeSeconds: number | null;
  alertCount: number;
  metadata: Record<string, unknown>;
}

export type TimeMachineEventCategory =
  | 'system'
  | 'performance'
  | 'process'
  | 'applications'
  | 'storage'
  | 'network'
  | 'security'
  | 'alert'
  | 'maintenance'
  | 'startup'
  | 'command'
  | 'automation'
  | 'workspace'
  | 'oracle';

export type TimeMachineEventSeverity = 'info' | 'warning' | 'error' | 'critical' | 'success';

export type BlackBoxDataAvailability = 'observed' | 'partial' | 'degraded';

export interface TimeMachineEvent {
  id: string;
  occurredAt: string;
  recordedAt?: string;
  category: TimeMachineEventCategory;
  eventType?: string;
  source: string;
  title: string;
  detail: string;
  severity: TimeMachineEventSeverity;
  correlationId?: string | null;
  dedupeKey?: string | null;
  dataAvailability?: BlackBoxDataAvailability;
  metadata: Record<string, unknown>;
}

export interface TimeMachineSummaryStats {
  avgCpuPercent: number | null;
  maxCpuPercent: number | null;
  avgMemoryPercent: number | null;
  maxMemoryPercent: number | null;
  avgStoragePercent: number | null;
  avgNetworkRxBps: number | null;
  avgNetworkTxBps: number | null;
  sampleCount: number;
}

export interface TimeMachinePeriodComparison {
  windowLabel: string;
  currentRange: { start: string; end: string; stats: TimeMachineSummaryStats };
  previousRange: { start: string; end: string; stats: TimeMachineSummaryStats };
  deltas: {
    cpuPercentDelta: number | null;
    memoryPercentDelta: number | null;
    storagePercentDelta: number | null;
    networkRxBpsDelta: number | null;
  };
  sufficientData: boolean;
  note: string;
}

export interface TimeMachineQueryResult {
  config: TimeMachineConfig;
  totalStoredSnapshots: number;
  totalStoredEvents: number;
  snapshots: TimeMachineSnapshot[];
  events: TimeMachineEvent[];
  summary: TimeMachineSummaryStats;
}

export type SystemIntelligenceFindingCategory =
  | 'cpu'
  | 'memory'
  | 'storage'
  | 'network'
  | 'startup'
  | 'applications'
  | 'alerts'
  | 'stability';

export interface SystemIntelligenceFinding {
  id: string;
  category: SystemIntelligenceFindingCategory;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  observedFacts: string[];
  hypotheses: string[];
  recommendation: string;
  targetRoute: NavRouteId;
  suggestedCommandPrompt?: string | null;
}

export interface SystemIntelligenceReport {
  generatedAt: string;
  runtime: 'electron' | 'browser';
  healthStatus: 'nominal' | 'attention' | 'constrained' | 'insufficient-data';
  headline: string;
  overviewFacts: string[];
  findings: SystemIntelligenceFinding[];
  aiSynthesis: {
    used: boolean;
    provider: AIProviderId;
    text: string | null;
    note: string;
  };
}

export type CommandActionRiskTier = 'read-only' | 'low-risk' | 'sensitive' | 'destructive';

export type CommandActionCategory =
  | 'system'
  | 'maintenance'
  | 'startup'
  | 'network'
  | 'applications'
  | 'workspace'
  | 'navigation';

export interface CommandActionDefinition {
  id: string;
  label: string;
  description: string;
  category: CommandActionCategory;
  riskTier: CommandActionRiskTier;
  requiresConfirmation: boolean;
  reversibility: 'reversible' | 'partially-reversible' | 'irreversible';
  windowsOnly: boolean;
  parameterHint: string;
}

export interface CommandPlanStep {
  stepId: string;
  order: number;
  actionId: string;
  actionLabel: string;
  category: CommandActionCategory;
  params: Record<string, unknown>;
  rationale: string;
  expectedOutcome: string;
  riskTier: CommandActionRiskTier;
  reversibility: 'reversible' | 'partially-reversible' | 'irreversible';
  requiresConfirmation: boolean;
  canSkip: boolean;
  skipped: boolean;
}

export interface CommandPlanRecord {
  id: string;
  title: string;
  intention: string;
  summary: string;
  sourceMode: 'deterministic' | 'ai-assisted';
  status: 'draft' | 'ready' | 'executed' | 'partial' | 'failed';
  steps: CommandPlanStep[];
  warnings: string[];
  createdAt: string;
  updatedAt: string;
  executedAt: string | null;
}

export interface CommandStepExecutionResult {
  stepId: string;
  actionId: string;
  status: 'succeeded' | 'skipped' | 'failed' | 'aborted';
  message: string;
  code?: string;
  navigateTo?: NavRouteId;
}

export interface CommandExecutionRecord {
  id: string;
  planId: string;
  status: 'completed' | 'partial' | 'failed' | 'cancelled';
  startedAt: string;
  completedAt: string;
  stepsTotal: number;
  stepsSucceeded: number;
  stepsSkipped: number;
  stepsFailed: number;
  stepResults: CommandStepExecutionResult[];
}

export interface ContextualAssistanceSnapshot {
  moduleRoute: NavRouteId;
  moduleLabel: string;
  capturedAt: string;
  summaryLines: string[];
  redactionsNote: string;
}

export type AutomationTriggerType =
  | 'manual'
  | 'in-app-interval'
  | 'system-condition'
  | 'oracle-event';

export type AutomationConditionMetric = 'cpu-high' | 'memory-high' | 'storage-high';
export type AutomationOracleEventKind =
  | 'maintenance-completed'
  | 'focus-session-completed'
  | 'alert-triggered';

export interface AutomationTriggerConfig {
  intervalMinutes?: number;
  conditionMetric?: AutomationConditionMetric;
  thresholdPercent?: number;
  cooldownMinutes?: number;
  eventKind?: AutomationOracleEventKind;
}

export interface AutomationActionBinding {
  id: string;
  actionId: string;
  label: string;
  params: Record<string, unknown>;
  riskTier: CommandActionRiskTier;
}

export interface AutomationWorkflowInput {
  name: string;
  description: string;
  enabled?: boolean;
  triggerType: AutomationTriggerType;
  triggerConfig: AutomationTriggerConfig;
  actions: Array<{
    actionId: string;
    params: Record<string, unknown>;
  }>;
}

export interface AutomationWorkflowUpdateInput extends AutomationWorkflowInput {
  id: string;
}

export interface AutomationWorkflowRecord {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  triggerType: AutomationTriggerType;
  triggerConfig: AutomationTriggerConfig;
  actions: AutomationActionBinding[];
  requiresManualApproval: boolean;
  lastRunAt: string | null;
  lastStatus: 'never' | 'completed' | 'partial' | 'failed' | 'pending-approval' | 'skipped';
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRunRecord {
  id: string;
  workflowId: string;
  workflowName: string;
  triggerSource: 'manual' | 'schedule' | 'condition' | 'event' | 'approval-confirmed';
  status: 'completed' | 'partial' | 'failed' | 'pending-approval' | 'skipped';
  startedAt: string;
  completedAt: string;
  summary: string;
  stepResults: CommandStepExecutionResult[];
}

export interface OracleAiNavigationContext {
  tab: OracleAiSubTab;
  prefillPrompt?: string;
  sourceRoute?: NavRouteId;
  requestedAt: string;
}

/* =====================================================================
 * PHASE 5 EXTENSION: ORACLE BLACK BOX TYPES
 * ===================================================================== */

export type BlackBoxEventCategory = TimeMachineEventCategory;
export type BlackBoxEventSeverity = TimeMachineEventSeverity;
export type BlackBoxEventRecord = TimeMachineEvent & {
  recordedAt: string;
  eventType: string;
  correlationId: string | null;
  dedupeKey: string | null;
  dataAvailability: BlackBoxDataAvailability;
};

export interface BlackBoxCategoryBreakdownItem {
  category: BlackBoxEventCategory;
  count: number;
}

export interface BlackBoxOverview {
  runtime: 'electron' | 'browser';
  recordingActive: boolean;
  timeMachineEnabled: boolean;
  sampleIntervalMs: number;
  retentionDays: number;
  maxEvents: number;
  maxSnapshots: number;
  totalEvents: number;
  totalSnapshots: number;
  totalSessions: number;
  earliestEventAt: string | null;
  latestEventAt: string | null;
  earliestSnapshotAt: string | null;
  latestSnapshotAt: string | null;
  storageBytes: number | null;
  categoryBreakdown: BlackBoxCategoryBreakdownItem[];
  lastSampleGapDetectedAt: string | null;
  healthStatus: 'recording' | 'paused' | 'degraded' | 'unavailable';
  healthNote: string;
  limitations: string[];
}

export interface BlackBoxEventQueryRequest {
  startAt?: string | null;
  endAt?: string | null;
  categories?: BlackBoxEventCategory[];
  severities?: BlackBoxEventSeverity[];
  source?: string | null;
  search?: string | null;
  correlationId?: string | null;
  limit?: number;
  offset?: number;
  includeSnapshots?: boolean;
}

export interface BlackBoxEventQueryResult {
  events: BlackBoxEventRecord[];
  totalMatchingEvents: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  snapshots: TimeMachineSnapshot[];
  windowStartAt: string | null;
  windowEndAt: string | null;
  limitations: string[];
}

export interface BlackBoxTelemetryDelta {
  cpuPercentDelta: number | null;
  memoryPercentDelta: number | null;
  storagePercentDelta: number | null;
  networkRxBpsDelta: number | null;
  networkTxBpsDelta: number | null;
  elapsedSeconds: number | null;
}

export interface BlackBoxEventDetail {
  event: BlackBoxEventRecord;
  windowMinutes: number;
  windowStartAt: string;
  windowEndAt: string;
  closestBefore: TimeMachineSnapshot | null;
  closestDuring: TimeMachineSnapshot | null;
  closestAfter: TimeMachineSnapshot | null;
  deltas: BlackBoxTelemetryDelta;
  surroundingSnapshots: TimeMachineSnapshot[];
  relatedEvents: BlackBoxEventRecord[];
  gaps: string[];
  limitations: string[];
}

export interface BlackBoxSessionFilters {
  categories?: BlackBoxEventCategory[];
  severities?: BlackBoxEventSeverity[];
  search?: string;
  source?: string;
}

export interface BlackBoxSessionRecord {
  id: string;
  title: string;
  notes: string;
  startAt: string;
  endAt: string;
  eventIds: string[];
  filters: BlackBoxSessionFilters;
  createdAt: string;
  updatedAt: string;
}

export interface BlackBoxSessionInput {
  title: string;
  notes: string;
  startAt: string;
  endAt: string;
  eventIds: string[];
  filters?: BlackBoxSessionFilters;
}

export interface BlackBoxSessionUpdateInput {
  id: string;
  title?: string;
  notes?: string;
  startAt?: string;
  endAt?: string;
  eventIds?: string[];
  filters?: BlackBoxSessionFilters;
}

export interface BlackBoxAiInvestigationRequest {
  question: string;
  startAt?: string | null;
  endAt?: string | null;
  selectedEventId?: string | null;
  categories?: BlackBoxEventCategory[];
  useAi?: boolean;
}

export interface BlackBoxAiInvestigationResult {
  generatedAt: string;
  runtime: 'electron' | 'browser';
  question: string;
  windowStartAt: string;
  windowEndAt: string;
  analyzedEventCount: number;
  analyzedSnapshotCount: number;
  observedFacts: string[];
  correlations: string[];
  hypotheses: string[];
  missingEvidence: string[];
  aiUsed: boolean;
  provider: AIProviderId;
  code: AiRequestErrorCode;
  note: string;
}

export interface BlackBoxNavigationContext {
  selectedEventId?: string;
  startAt?: string;
  endAt?: string;
  categories?: BlackBoxEventCategory[];
  search?: string;
  sourceRoute?: NavRouteId;
  requestedAt: string;
}

/* =====================================================================
 * PHASE 5 EXTENSION: ORACLE SIMULATION CHAMBER TYPES
 * ===================================================================== */

export type SimulationScenarioType =
  | 'startup'
  | 'process'
  | 'storage'
  | 'hardware'
  | 'custom';

export type SimulationConfidenceLevel = 'high' | 'moderate' | 'cautious' | 'theoretical';

export interface SimulationBaselineSnapshot {
  capturedAt: string;
  isStale?: boolean;
  system: {
    cpuModel: string | null;
    physicalCores: number | null;
    logicalCores: number | null;
    currentCpuPercent: number | null;
    totalMemoryBytes: number | null;
    usedMemoryBytes: number | null;
    memoryUsagePercent: number | null;
    uptimeSeconds: number | null;
  };
  storage: {
    volumes: Array<{
      mount: string;
      label: string;
      fileSystem?: string | null;
      totalBytes: number;
      usedBytes: number;
      freeBytes: number;
      usagePercent: number;
      isSystem: boolean;
    }>;
  };
  startup: {
    totalCount: number;
    enabledCount: number;
    disabledCount: number;
    entries: Array<{
      id: string;
      name: string;
      publisher: string | null;
      impactNote: string;
      enabled: boolean;
      scope: string;
      executablePath: string | null;
      currentRunningPid: number | null;
      currentMemoryBytes: number | null;
    }>;
  };
  processes: {
    totalProcesses: number;
    topProcesses: Array<{
      pid: number;
      name: string;
      cpuUsagePercent: number | null;
      workingSetBytes: number | null;
      isCritical: boolean;
    }>;
  };
  historicalContext: {
    hasTimeMachineData: boolean;
    hasBlackBoxData: boolean;
    avgCpu24h: number | null;
    peakCpu24h: number | null;
    avgMemory24h: number | null;
    peakMemory24h: number | null;
    recentAlertCount24h: number;
    storageGrowthNote: string | null;
    blackBoxEventCount?: number | null;
    blackBoxHealthStatus?: string | null;
  };
}

export interface SimulationStartupAssumption {
  disableEntryIds: string[];
}

export interface SimulationProcessAssumption {
  targetPids: number[];
  targetNames?: string[];
}

export interface SimulationStorageAssumption {
  operation: 'free-space' | 'move-files';
  targetVolume: string;
  freeBytes?: number;
  destinationVolume?: string;
  moveBytes?: number;
}

export interface SimulationHardwareAssumption {
  targetMemoryBytes?: number;
  targetPrimaryStorageBytes?: number;
}

export interface SimulationScenarioInputs {
  scenarioType: SimulationScenarioType;
  startup?: SimulationStartupAssumption;
  process?: SimulationProcessAssumption;
  storage?: SimulationStorageAssumption;
  hardware?: SimulationHardwareAssumption;
  notes?: string;
}

export interface SimulationMetricDelta {
  metric: string;
  unit: string;
  currentValue: number | null;
  proposedValue: number | null;
  deltaValue: number | null;
  percentChange: number | null;
  rangeMin?: number | null;
  rangeMax?: number | null;
  qualitativeAssessment?: string;
  confidence: SimulationConfidenceLevel;
  uncertaintyReason?: string;
}

export interface SimulationRiskFactor {
  id: string;
  severity: 'low' | 'moderate' | 'high' | 'critical';
  title: string;
  detail: string;
  mitigation: string;
}

export interface SimulationModelOutputs {
  metrics: {
    memory: {
      currentUsedBytes: number | null;
      currentTotalBytes: number | null;
      currentUsagePercent: number | null;
      proposedUsedBytes: number | null;
      proposedTotalBytes: number | null;
      proposedUsagePercent: number | null;
      estimatedReclaimableBytesMin: number;
      estimatedReclaimableBytesMax: number;
      reclaimableUncertaintyNote: string;
    };
    cpu: {
      currentUsagePercent: number | null;
      theoreticalReductionPercent: number | null;
      note: string;
    };
    storage: {
      affectedVolumes: Array<{
        mount: string;
        currentUsedBytes: number;
        currentTotalBytes: number;
        currentUsagePercent: number;
        proposedUsedBytes: number;
        proposedTotalBytes: number;
        proposedUsagePercent: number;
        netChangeBytes: number;
        warningThresholdBreached: boolean;
      }>;
    };
    startup: {
      currentEnabledCount: number;
      proposedEnabledCount: number;
      disabledCount: number;
      highImpactItemsRemoved: number;
      estimatedColdBootImpact: 'negligible' | 'low' | 'moderate' | 'significant' | 'unmeasured';
      bootTimeNotice: string;
    };
  };
  deltas: SimulationMetricDelta[];
  risks: SimulationRiskFactor[];
  assumptions: string[];
  limitations: string[];
  confidence: {
    overall: SimulationConfidenceLevel;
    scorePercent: number;
    summary: string;
    missingEvidence: string[];
  };
  commandArchitectHandoff: {
    available: boolean;
    suggestedIntentions: string[];
    actionIds: string[];
    unsupportedSimulationsNote?: string;
  };
}

export interface SimulationScenarioRecord {
  id: string;
  title: string;
  description: string;
  scenarioType: SimulationScenarioType;
  modelVersion: string;
  inputs: SimulationScenarioInputs;
  baseline: SimulationBaselineSnapshot;
  results: SimulationModelOutputs;
  isSaved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SimulationComparisonResult {
  comparedAt: string;
  scenarios: SimulationScenarioRecord[];
  baseline: SimulationBaselineSnapshot;
  comparisonSummary: string;
  metricComparisons: Array<{
    metricName: string;
    unit: string;
    baselineValue: string;
    valuesByScenarioId: Record<string, string>;
    confidenceByScenarioId: Record<string, SimulationConfidenceLevel>;
  }>;
  tradeOffMatrix: Array<{
    scenarioId: string;
    title: string;
    primaryBenefit: string;
    primaryRisk: string;
    confidence: SimulationConfidenceLevel;
    architectHandoffReady: boolean;
  }>;
}

export interface SimulationAiExplanationResult {
  generatedAt: string;
  scenarioId: string;
  provider: AIProviderId;
  aiUsed: boolean;
  keyDrivers: string[];
  sensitivityAnalysis: string[];
  tradeOffAnalysis: string[];
  supportingEvidence: string[];
  recommendations: string[];
  explanationText: string;
  note: string;
}

export interface SimulationNavigationContext {
  scenarioId?: string;
  scenarioType?: SimulationScenarioType;
  startup?: SimulationStartupAssumption;
  process?: SimulationProcessAssumption;
  storage?: SimulationStorageAssumption;
  hardware?: SimulationHardwareAssumption;
  presetScenarioName?: string;
  sourceRoute?: NavRouteId;
  requestedAt: string;
}

declare global {
  interface Window {
    oracleAPI?: OracleAPI;
  }
}
