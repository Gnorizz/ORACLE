import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AccentPreset,
  ActivityCategory,
  AIProviderId,
  ApplicationActionKind,
  ApplicationActionRequest,
  AppSettings,
  AiDispatchRequest,
  AutomationTriggerType,
  AutomationWorkflowInput,
  AutomationWorkflowUpdateInput,
  BlackBoxAiInvestigationRequest,
  BlackBoxEventCategory,
  BlackBoxEventQueryRequest,
  BlackBoxEventSeverity,
  BlackBoxSessionFilters,
  BlackBoxSessionInput,
  BlackBoxSessionUpdateInput,
  CloseBehaviour,
  CreateFocusSessionInput,
  FileBrowseRequest,
  FileConflictStrategy,
  FileDeleteRequest,
  FileMkdirRequest,
  FileRenameRequest,
  FileSearchRequest,
  FileSortDirection,
  FileSortField,
  FileTransferRequest,
  FocusSessionMode,
  FocusSessionStatus,
  InterfaceDensity,
  MaintenanceCategoryId,
  MaintenanceCleanupRequest,
  MaintenanceToolId,
  NavRouteId,
  ProcessTerminationRequest,
  QuickActionId,
  QuickActionPreferenceUpdateRequest,
  StartupToggleRequest,
  StorageConsumerScanRequest,
  StorageScanKind,
  StorageTempQueueUpdateRequest,
  StorageTempReviewAction,
  SystemAlertThresholds,
  SystemControlId,
  SystemControlRequest,
  TaskPriority,
  TaskStatus,
  TelemetryWindow,
  ThemeMode,
  TimeMachineConfig,
  TimeMachineEventCategory,
  TimeMachineRange,
  WorkspacePresetConfig,
  WorkspacePresetInput,
  WorkspaceTabId,
  SimulationScenarioInputs,
  SimulationScenarioType,
} from '../../src/types/oracle';

export const ALLOWED_QUICK_ACTIONS = new Set<QuickActionId>([
  'open-task-manager',
  'open-downloads',
  'open-windows-settings',
  'open-device-manager',
  'open-control-panel',
  'open-file-explorer',
  'open-network-connections',
  'open-disk-management',
  'open-installed-apps',
  'open-event-viewer',
  'open-services',
  'lock-workstation',
]);

export type PowerShellQueryId =
  | 'hardware-profile'
  | 'process-list'
  | 'storage-volumes'
  | 'network-adapters'
  | 'network-stats'
  | 'applications-list'
  | 'startup-list'
  | 'maintenance-inspect'
  | 'disk-health';

export const ALLOWED_POWERSHELL_QUERIES = new Set<PowerShellQueryId>([
  'hardware-profile',
  'process-list',
  'storage-volumes',
  'network-adapters',
  'network-stats',
  'applications-list',
  'startup-list',
  'maintenance-inspect',
  'disk-health',
]);

export const ALLOWED_SYSTEM_CONTROLS = new Set<SystemControlId>([
  'lock-workstation',
  'sleep',
  'display-off',
  'sign-out',
  'restart',
  'shutdown',
  'open-power-settings',
  'open-display-settings',
  'open-sound-settings',
  'open-bluetooth-settings',
  'open-windows-update',
]);

export const DISRUPTIVE_SYSTEM_CONTROLS = new Set<SystemControlId>([
  'sign-out',
  'restart',
  'shutdown',
]);

export const ALLOWED_MAINTENANCE_CATEGORIES = new Set<MaintenanceCategoryId>([
  'user-temp',
  'recycle-bin',
  'browser-cache-chrome',
  'browser-cache-edge',
  'browser-cache-firefox',
]);

export const ALLOWED_MAINTENANCE_TOOLS = new Set<MaintenanceToolId>([
  'open-disk-cleanup',
  'open-storage-sense',
  'open-defrag-optimize',
  'open-windows-security',
  'open-resource-monitor',
]);

export const ALLOWED_APPLICATION_ACTIONS = new Set<ApplicationActionKind>([
  'open',
  'uninstall',
  'modify',
  'open-location',
  'open-settings',
]);

export const ALLOWED_TELEMETRY_WINDOWS = new Set<TelemetryWindow>(['5m', '15m', '1h']);

export const ALLOWED_ROUTES = new Set<NavRouteId>([
  'overview',
  'applications',
  'storage',
  'processes',
  'network',
  'files',
  'startup',
  'maintenance',
  'quick-actions',
  'system',
  'workspace',
  'oracle-ai',
  'black-box',
  'simulation',
  'settings',
]);

const ALLOWED_PRIORITIES = new Set<TaskPriority>(['low', 'normal', 'high', 'urgent']);
const ALLOWED_TASK_STATUSES = new Set<TaskStatus>(['todo', 'in-progress', 'done']);
const ALLOWED_FOCUS_MODES = new Set<FocusSessionMode>(['focus', 'short-break', 'long-break']);
const ALLOWED_FOCUS_STATUSES = new Set<FocusSessionStatus>(['completed', 'interrupted']);
const ALLOWED_WORKSPACE_TABS = new Set<WorkspaceTabId>([
  'notes',
  'tasks',
  'conversations',
  'tools',
  'presets',
  'intelligence',
  'widgets',
]);
const ALLOWED_CATEGORIES = new Set<ActivityCategory>(['system', 'workspace', 'ai', 'settings', 'action']);
const ALLOWED_PROVIDERS = new Set<AIProviderId>(['none', 'gemini', 'local']);
const ALLOWED_THEMES = new Set<ThemeMode>(['obsidian', 'slate', 'paper']);
const ALLOWED_ACCENTS = new Set<AccentPreset>(['gold', 'bronze', 'steel', 'sage']);
const ALLOWED_DENSITIES = new Set<InterfaceDensity>(['comfortable', 'compact']);
const ALLOWED_CLOSE_BEHAVIOURS = new Set<CloseBehaviour>(['tray', 'exit']);

const SETTINGS_TOP_KEYS = new Set([
  'appearance',
  'application',
  'notifications',
  'ai',
  'privacy',
  'quickActions',
  'dashboardWidgets',
]);
const APPEARANCE_KEYS = new Set(['theme', 'accent', 'sidebarDefaultCollapsed', 'density']);
const APPLICATION_KEYS = new Set([
  'startWithWindows',
  'startMinimised',
  'minimiseToTray',
  'closeBehaviour',
  'defaultRoute',
  'monitoringIntervalMs',
]);
const NOTIFICATIONS_KEYS = new Set([
  'enabled',
  'cpuWarningThreshold',
  'memoryWarningThreshold',
  'storageWarningThreshold',
  'logWorkspaceEvents',
]);
const AI_KEYS = new Set([
  'provider',
  'model',
  'localEndpoint',
  'hasStoredApiKey',
  'requireApprovalForActions',
  'requireConfirmationForDestructive',
]);
const PRIVACY_KEYS = new Set(['localOnlyMode', 'telemetryEnabled', 'activityRetentionDays']);
const QUICK_ACTION_KEYS = new Set(['id', 'label', 'description', 'enabled', 'windowsOnly']);
const DASHBOARD_WIDGET_KEYS = new Set([
  'showSystemSummary',
  'showPerformanceCharts',
  'showQuickActions',
  'showRecentActivity',
]);

export function assertNonEmptyString(value: unknown, field: string, maxLength = 2000): string {
  if (typeof value !== 'string') throw new Error(`Invalid ${field}: expected string`);
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new Error(`Invalid ${field}: cannot be empty`);
  if (trimmed.length > maxLength) throw new Error(`Invalid ${field}: exceeds maximum length`);
  return trimmed;
}

export function assertBoundedString(value: unknown, field: string, maxLength = 20000): string {
  if (typeof value !== 'string') throw new Error(`Invalid ${field}: expected string`);
  if (value.length > maxLength) throw new Error(`Invalid ${field}: exceeds maximum length`);
  return value;
}

export function assertId(value: unknown, field = 'id'): string {
  const str = assertNonEmptyString(value, field, 128);
  if (!/^[a-zA-Z0-9_-]+$/.test(str)) {
    throw new Error(`Invalid ${field} format`);
  }
  return str;
}

export function assertQuickAction(value: unknown): QuickActionId {
  if (typeof value !== 'string' || !ALLOWED_QUICK_ACTIONS.has(value as QuickActionId)) {
    throw new Error('Quick action is not on the approved allowlist');
  }
  return value as QuickActionId;
}

export function assertPowerShellQuery(value: unknown): PowerShellQueryId {
  if (typeof value !== 'string' || !ALLOWED_POWERSHELL_QUERIES.has(value as PowerShellQueryId)) {
    throw new Error('PowerShell query is not on the approved read-only allowlist');
  }
  return value as PowerShellQueryId;
}

export function assertApplicationsSnapshotOptions(value: unknown): { forceRefresh?: boolean } {
  if (value === undefined || value === null) {
    return {};
  }
  const raw = assertPlainObject(value, 'applications snapshot options');
  assertNoUnexpectedKeys(raw, new Set(['forceRefresh']), 'applications snapshot options');
  if (raw.forceRefresh === undefined) {
    return {};
  }
  if (typeof raw.forceRefresh !== 'boolean') {
    throw new Error('Invalid forceRefresh: expected boolean');
  }
  return { forceRefresh: raw.forceRefresh };
}

export function assertTelemetryWindow(value: unknown): TelemetryWindow {
  if (value === undefined || value === null) {
    return '15m';
  }
  if (typeof value !== 'string' || !ALLOWED_TELEMETRY_WINDOWS.has(value as TelemetryWindow)) {
    throw new Error('Invalid telemetry window; expected 5m, 15m, or 1h');
  }
  return value as TelemetryWindow;
}

export const MAX_PROCESS_PID = 4_194_304;
export const MAX_PROCESS_HISTORY_LIMIT = 300;
export const MAX_EXECUTABLE_PATH_LENGTH = 32_768;

export function assertProcessPid(value: unknown): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value <= 0 ||
    value > MAX_PROCESS_PID
  ) {
    throw new Error(`Invalid process PID: expected integer between 1 and ${MAX_PROCESS_PID}`);
  }
  return value;
}

export function assertProcessHistoryLimit(value: unknown): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_PROCESS_HISTORY_LIMIT
  ) {
    throw new Error(
      `Invalid process history limit: expected integer between 1 and ${MAX_PROCESS_HISTORY_LIMIT}`
    );
  }
  return value;
}

export function assertProcessTerminationRequest(value: unknown): ProcessTerminationRequest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid process termination request payload');
  }
  const raw = value as Record<string, unknown>;
  const pid = assertProcessPid(raw.pid);
  if (pid === 4) {
    throw new Error('Invalid process PID: protected Windows kernel PID 4 cannot be targeted');
  }

  if (typeof raw.confirmed !== 'boolean') {
    throw new Error('Invalid termination confirmation flag');
  }

  let expectedStartTime: string | null | undefined;
  if (raw.expectedStartTime === null) {
    expectedStartTime = null;
  } else if (raw.expectedStartTime !== undefined) {
    expectedStartTime = assertBoundedString(raw.expectedStartTime, 'expectedStartTime', 128).trim() || null;
  }

  let expectedName: string | null | undefined;
  if (raw.expectedName === null) {
    expectedName = null;
  } else if (raw.expectedName !== undefined) {
    expectedName = assertBoundedString(raw.expectedName, 'expectedName', 260).trim() || null;
  }

  let expectedExecutablePath: string | null | undefined;
  if (raw.expectedExecutablePath === null) {
    expectedExecutablePath = null;
  } else if (raw.expectedExecutablePath !== undefined) {
    const rawPath = assertBoundedString(
      raw.expectedExecutablePath,
      'expectedExecutablePath',
      MAX_EXECUTABLE_PATH_LENGTH
    );
    if (rawPath.includes('\0')) {
      throw new Error('Invalid expectedExecutablePath: NUL characters are not permitted');
    }
    expectedExecutablePath = rawPath.trim() || null;
  }

  return {
    pid,
    confirmed: raw.confirmed,
    expectedStartTime,
    expectedName,
    expectedExecutablePath,
  };
}

function assertBoundedInt(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Invalid ${field}: expected finite number`);
  }
  const rounded = Math.round(value);
  if (rounded < min || rounded > max) {
    throw new Error(`Invalid ${field}: must be between ${min} and ${max}`);
  }
  return rounded;
}

export function assertAlertThresholdsPatch(value: unknown): Partial<SystemAlertThresholds> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid alert threshold configuration');
  }
  const raw = value as Record<string, unknown>;
  const patch: Partial<SystemAlertThresholds> = {};

  if (raw.enabled !== undefined) {
    if (typeof raw.enabled !== 'boolean') throw new Error('Invalid enabled flag');
    patch.enabled = raw.enabled;
  }
  if (raw.cpuWarningThreshold !== undefined) {
    patch.cpuWarningThreshold = assertBoundedInt(raw.cpuWarningThreshold, 'cpuWarningThreshold', 50, 98);
  }
  if (raw.memoryWarningThreshold !== undefined) {
    patch.memoryWarningThreshold = assertBoundedInt(raw.memoryWarningThreshold, 'memoryWarningThreshold', 50, 98);
  }
  if (raw.storageWarningThreshold !== undefined) {
    patch.storageWarningThreshold = assertBoundedInt(raw.storageWarningThreshold, 'storageWarningThreshold', 50, 98);
  }
  if (raw.cpuConsecutiveSamples !== undefined) {
    patch.cpuConsecutiveSamples = assertBoundedInt(raw.cpuConsecutiveSamples, 'cpuConsecutiveSamples', 1, 30);
  }
  if (raw.memoryConsecutiveSamples !== undefined) {
    patch.memoryConsecutiveSamples = assertBoundedInt(raw.memoryConsecutiveSamples, 'memoryConsecutiveSamples', 1, 30);
  }
  if (raw.cooldownMs !== undefined) {
    patch.cooldownMs = assertBoundedInt(raw.cooldownMs, 'cooldownMs', 5000, 3_600_000);
  }
  return patch;
}

export function assertTaskPriority(value: unknown): TaskPriority {
  if (typeof value !== 'string' || !ALLOWED_PRIORITIES.has(value as TaskPriority)) {
    throw new Error('Invalid task priority');
  }
  return value as TaskPriority;
}

export function assertActivityCategory(value: unknown): ActivityCategory {
  if (typeof value !== 'string' || !ALLOWED_CATEGORIES.has(value as ActivityCategory)) {
    throw new Error('Invalid activity category');
  }
  return value as ActivityCategory;
}

export function assertAIProvider(value: unknown): AIProviderId {
  if (typeof value !== 'string' || !ALLOWED_PROVIDERS.has(value as AIProviderId)) {
    throw new Error('Invalid AI provider');
  }
  return value as AIProviderId;
}

export function assertSafeExternalUrl(rawUrl: unknown): string {
  const value = assertNonEmptyString(rawUrl, 'url', 2048);
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Blocked unsafe URL protocol');
  }
  return parsed.toString();
}

export const STORAGE_SCAN_DEFAULT_LIMITS = {
  maxDepth: 5,
  maxEntries: 20_000,
  maxDurationMs: 10_000,
  maxResults: 15,
} as const;

export const STORAGE_SCAN_HARD_LIMITS = {
  maxDepth: 12,
  maxEntries: 50_000,
  maxDurationMs: 20_000,
  maxResults: 50,
} as const;

export const MAX_STORAGE_PATH_LENGTH = 32_768;

const ALLOWED_STORAGE_REVIEW_ACTIONS = new Set<StorageTempReviewAction>([
  'mark',
  'ignore',
  'reset',
  'clear',
]);

export function assertStoragePathString(value: unknown, field = 'path'): string {
  if (typeof value !== 'string') {
    throw new Error(`Invalid ${field}: expected string`);
  }
  if (value.includes('\0')) {
    throw new Error(`Invalid ${field}: NUL characters are not permitted`);
  }
  if (/[\x01-\x1f\x7f]/.test(value)) {
    throw new Error(`Invalid ${field}: control characters are not permitted`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`Invalid ${field}: cannot be empty`);
  }
  if (trimmed.length > MAX_STORAGE_PATH_LENGTH) {
    throw new Error(`Invalid ${field}: exceeds maximum length`);
  }
  return trimmed;
}

export function assertStorageScanId(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  return assertId(value, 'scan id');
}

const ALLOWED_STORAGE_SCAN_KINDS = new Set<StorageScanKind>(['consumers', 'temp']);

export function assertStorageScanKind(value: unknown): StorageScanKind {
  if (typeof value !== 'string' || !ALLOWED_STORAGE_SCAN_KINDS.has(value as StorageScanKind)) {
    throw new Error('Invalid storage scan kind: expected "consumers" or "temp"');
  }
  return value as StorageScanKind;
}

export function assertStorageScanRequest(value: unknown): StorageConsumerScanRequest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid storage scan request payload');
  }
  const raw = value as Record<string, unknown>;
  const rootPath = assertStoragePathString(raw.rootPath, 'rootPath');

  const request: StorageConsumerScanRequest = { rootPath };
  if (raw.maxDepth !== undefined) {
    request.maxDepth = assertBoundedInt(
      raw.maxDepth,
      'maxDepth',
      1,
      STORAGE_SCAN_HARD_LIMITS.maxDepth
    );
  }
  if (raw.maxEntries !== undefined) {
    request.maxEntries = assertBoundedInt(
      raw.maxEntries,
      'maxEntries',
      50,
      STORAGE_SCAN_HARD_LIMITS.maxEntries
    );
  }
  if (raw.maxDurationMs !== undefined) {
    request.maxDurationMs = assertBoundedInt(
      raw.maxDurationMs,
      'maxDurationMs',
      500,
      STORAGE_SCAN_HARD_LIMITS.maxDurationMs
    );
  }
  if (raw.maxResults !== undefined) {
    request.maxResults = assertBoundedInt(
      raw.maxResults,
      'maxResults',
      1,
      STORAGE_SCAN_HARD_LIMITS.maxResults
    );
  }
  return request;
}

export function assertStorageTempQueueUpdate(value: unknown): StorageTempQueueUpdateRequest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid storage review queue update payload');
  }
  const raw = value as Record<string, unknown>;
  if (
    typeof raw.action !== 'string' ||
    !ALLOWED_STORAGE_REVIEW_ACTIONS.has(raw.action as StorageTempReviewAction)
  ) {
    throw new Error('Invalid storage review action');
  }
  const action = raw.action as StorageTempReviewAction;
  if (action === 'clear') {
    return { action };
  }
  const candidateId = assertId(raw.candidateId, 'candidate id');
  return { action, candidateId };
}

export function normalizePathForComparison(
  targetPath: string,
  platform: NodeJS.Platform = process.platform
): string {
  if (platform === 'win32') {
    const winNormalized = path.win32.normalize(targetPath.replace(/\//g, '\\'));
    const trimmed =
      winNormalized.length > 3 && /^[a-zA-Z]:\\/.test(winNormalized)
        ? winNormalized.replace(/\\+$/, '')
        : winNormalized;
    return trimmed.toLowerCase();
  }
  const posixNormalized = path.posix.normalize(targetPath);
  return posixNormalized.length > 1 ? posixNormalized.replace(/\/+$/, '') : posixNormalized;
}

export function isPathWithinBase(
  candidatePath: string,
  baseDir: string,
  platform: NodeJS.Platform = process.platform
): boolean {
  const sep = platform === 'win32' ? '\\' : '/';
  const normBase = normalizePathForComparison(baseDir, platform);
  const normCandidate = normalizePathForComparison(candidatePath, platform);
  if (normCandidate === normBase) {
    return true;
  }
  const prefix = normBase.endsWith(sep) ? normBase : `${normBase}${sep}`;
  return normCandidate.startsWith(prefix);
}

export function isWindowsUncPath(targetPath: string): boolean {
  const trimmed = targetPath.trim();
  return /^\\\\[^\\]/.test(trimmed) || /^\/\/[^/]/.test(trimmed);
}

export function isFilesystemRootPath(
  targetPath: string,
  platform: NodeJS.Platform = process.platform
): boolean {
  const normalized = normalizePathForComparison(targetPath, platform);
  if (platform === 'win32') {
    return /^[a-z]:\\?$/.test(normalized);
  }
  return normalized === '/';
}

const WINDOWS_PROTECTED_SEGMENTS = new Set([
  'system volume information',
  '$recycle.bin',
  'config.msi',
  'recovery',
  'msocache',
]);

const WINDOWS_PROTECTED_FILENAMES = new Set([
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
  'dumpstack.log.tmp',
]);

const POSIX_PROTECTED_PREFIXES = ['/proc', '/sys', '/dev', '/run'];

export function isProtectedSystemPath(
  targetPath: string,
  platform: NodeJS.Platform = process.platform
): boolean {
  const norm = normalizePathForComparison(targetPath, platform);
  if (platform === 'win32') {
    const segments = norm.split('\\').filter(Boolean);
    const baseName = segments[segments.length - 1] ?? '';
    if (WINDOWS_PROTECTED_FILENAMES.has(baseName)) {
      return true;
    }
    for (const seg of segments) {
      if (WINDOWS_PROTECTED_SEGMENTS.has(seg)) {
        return true;
      }
    }
    if (/^[a-z]:\\windows\\winsxs(\\|$)/.test(norm)) {
      return true;
    }
    if (/^[a-z]:\\windows\\system32\\config(\\|$)/.test(norm)) {
      return true;
    }
    return false;
  }

  for (const prefix of POSIX_PROTECTED_PREFIXES) {
    if (norm === prefix || norm.startsWith(`${prefix}/`)) {
      return true;
    }
  }
  return false;
}

export function assertContainedPath(candidate: string, allowedBaseDir: string): string {
  const base = path.resolve(allowedBaseDir);
  const resolved = path.resolve(base, candidate);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error('Access outside approved directory boundary is denied');
  }
  return resolved;
}

export const NETWORK_AGGREGATE_ADAPTER_ID = 'aggregate-physical';
export const MAX_NETWORK_ADAPTER_ID_LENGTH = 160;

export function assertNetworkAdapterId(value: unknown): string {
  if (value === undefined || value === null || value === '') {
    return NETWORK_AGGREGATE_ADAPTER_ID;
  }
  if (typeof value !== 'string') {
    throw new Error('Invalid network adapter ID: expected string');
  }
  if (/[\x00-\x1f\x7f]/.test(value)) {
    throw new Error('Invalid network adapter ID: control characters are not permitted');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return NETWORK_AGGREGATE_ADAPTER_ID;
  }
  if (trimmed.length > MAX_NETWORK_ADAPTER_ID_LENGTH) {
    throw new Error('Invalid network adapter ID: exceeds maximum length');
  }
  return trimmed;
}

export const MAX_DNS_HOSTNAME_LENGTH = 253;

const IPV4_REGEX = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const DNS_LABEL_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;

export function assertNetworkDnsHostname(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('Invalid hostname: expected string');
  }
  if (/[\x00-\x1f\x7f\s]/.test(value)) {
    throw new Error('Invalid hostname: whitespace and control characters are not permitted');
  }
  const trimmed = value.trim().toLowerCase().replace(/\.$/, '');
  if (trimmed.length === 0) {
    throw new Error('Invalid hostname: enter a hostname to check');
  }
  if (trimmed.length > MAX_DNS_HOSTNAME_LENGTH) {
    throw new Error(`Invalid hostname: exceeds maximum length of ${MAX_DNS_HOSTNAME_LENGTH}`);
  }
  if (
    trimmed.includes('://') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('?') ||
    trimmed.includes('#') ||
    trimmed.includes('@') ||
    /[;&|`$<>'"(){}[\]]/.test(trimmed)
  ) {
    throw new Error('Invalid hostname: enter a plain hostname without URL scheme, path, or port');
  }

  // Reject IPv6, IPv4 with ports, and raw IP addresses
  if (trimmed.includes(':') || net.isIP(trimmed) !== 0) {
    throw new Error('Invalid hostname: raw IP addresses are not permitted for DNS lookup');
  }

  // Reject decimal DWORD integer IPv4 representation (e.g. 2130706433)
  if (/^\d+$/.test(trimmed)) {
    throw new Error('Invalid hostname: numeric IP representations are not permitted for DNS lookup');
  }

  // Reject hexadecimal representations (e.g. 0x7f000001, 0x7f.0.0.1)
  if (
    /^0x[0-9a-fA-F]+$/i.test(trimmed) ||
    trimmed.split('.').some((l) => /^0x[0-9a-fA-F]+$/i.test(l))
  ) {
    throw new Error('Invalid hostname: hexadecimal IP representations are not permitted for DNS lookup');
  }

  // Reject standard, octal, or leading-zero dotted-decimal numeric addresses (e.g. 0177.0.0.1)
  const rawLabels = trimmed.split('.');
  if (rawLabels.every((l) => /^\d+$/.test(l))) {
    throw new Error('Invalid hostname: raw IP addresses are not permitted for DNS lookup');
  }

  if (IPV4_REGEX.test(trimmed)) {
    throw new Error('Invalid hostname: raw IP addresses are not permitted for DNS lookup');
  }

  // Top-level domain cannot be all-numeric (RFC 1123 / RFC 3696)
  if (rawLabels.length > 1 && /^\d+$/.test(rawLabels[rawLabels.length - 1])) {
    throw new Error('Invalid hostname: top-level domain cannot be all-numeric');
  }

  if (
    rawLabels.some(
      (label) => label.length === 0 || label.length > 63 || !DNS_LABEL_REGEX.test(label)
    )
  ) {
    throw new Error('Invalid hostname format');
  }
  return trimmed;
}

/**
 * Returns true if the validated hostname is considered a local-only domain that will
 * not send a DNS query outside the local network/device.
 */
export function isLocalOnlyHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/\.$/, '');
  if (lower === 'localhost' || lower.endsWith('.localhost')) {
    return true;
  }
  if (
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.home.arpa')
  ) {
    return true;
  }
  // Single-label names (e.g., local router/workstation name) stay local/LAN-scoped
  if (!lower.includes('.')) {
    return true;
  }
  return false;
}

export function assertNetworkExportOptions(value: unknown): {
  format: 'json' | 'txt';
  redactIdentifiers: boolean;
  window: TelemetryWindow;
  adapterId: string;
} {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Invalid network export options payload');
  }
  const raw = value as Record<string, unknown>;
  if (raw.format !== 'json' && raw.format !== 'txt') {
    throw new Error('Invalid export format: expected "json" or "txt"');
  }
  // Fail safe to redaction enabled unless user explicitly passes false
  let redactIdentifiers = true;
  if (raw.redactIdentifiers !== undefined) {
    if (typeof raw.redactIdentifiers !== 'boolean') {
      throw new Error('Invalid redactIdentifiers flag: expected boolean');
    }
    redactIdentifiers = raw.redactIdentifiers;
  }
  const windowKey = assertTelemetryWindow(raw.window);
  const adapterId = assertNetworkAdapterId(raw.adapterId);
  return {
    format: raw.format,
    redactIdentifiers,
    window: windowKey,
    adapterId,
  };
}

export interface IpcSenderLike {
  id?: number;
  isDestroyed?: () => boolean;
}

export interface IpcSenderFrameLike {
  parent?: unknown | null;
  url?: string;
}

export interface IpcMainInvokeEventLike {
  sender?: IpcSenderLike;
  senderFrame?: IpcSenderFrameLike | null;
}

export interface TrustedWindowContextLike {
  window?: {
    isDestroyed: () => boolean;
    webContents?: IpcSenderLike;
  } | null;
  isDev?: boolean;
  rendererDistPath?: string;
}

export const DEV_ALLOWED_ORIGIN = 'http://localhost:3000';

function normalizeFileUrlPathForCompare(rawFilePath: string): string {
  let normalized = rawFilePath.replace(/\\/g, '/');
  // Strip leading slash before Windows drive letters (e.g. /C:/foo -> C:/foo)
  if (/^\/[a-zA-Z]:\//.test(normalized)) {
    normalized = normalized.slice(1);
  }
  const isWindowsStyle = /^[a-zA-Z]:\//.test(normalized);
  if (isWindowsStyle) {
    normalized = path.win32.normalize(normalized).replace(/\\/g, '/').toLowerCase();
  } else {
    normalized = path.posix.normalize(normalized);
  }
  return normalized;
}

function extractCanonicalFileUrlPath(parsed: URL): string | null {
  if (parsed.protocol !== 'file:') {
    return null;
  }
  // Reject non-empty hosts (e.g., file://evil.com/path/index.html or UNC shares)
  if (parsed.host && parsed.host.toLowerCase() !== 'localhost') {
    return null;
  }
  let rawPath: string;
  try {
    rawPath = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (!rawPath || rawPath.includes('\0')) {
    return null;
  }
  // On POSIX hosts where URL matches native format, fileURLToPath yields exact path;
  // for cross-platform unit tests (e.g. Windows file:///C:/... on Linux), fall back to rawPath.
  if (process.platform === 'win32' && /^\/[a-zA-Z]:\//.test(rawPath)) {
    try {
      return normalizeFileUrlPathForCompare(fileURLToPath(parsed));
    } catch {
      return normalizeFileUrlPathForCompare(rawPath);
    }
  }
  return normalizeFileUrlPathForCompare(rawPath);
}

function resolveExpectedRendererIndexPath(rendererDistPath: string | undefined): string | null {
  if (typeof rendererDistPath !== 'string' || rendererDistPath.trim().length === 0) {
    return null;
  }
  const trimmed = rendererDistPath.trim();
  if (trimmed.includes('\0')) {
    return null;
  }
  const isWindowsStyle = /^[a-zA-Z]:[\\/]/.test(trimmed);
  const joined = isWindowsStyle
    ? path.win32.join(trimmed, 'index.html')
    : path.posix.join(path.isAbsolute(trimmed) ? trimmed : path.resolve(trimmed), 'index.html');
  return normalizeFileUrlPathForCompare(joined);
}

export function isTrustedAppUrl(
  urlStr: unknown,
  options: { isDev?: boolean; rendererDistPath?: string }
): { ok: true } | { ok: false; reason: string } {
  if (typeof urlStr !== 'string' || urlStr.trim().length === 0) {
    return { ok: false, reason: 'missing frame URL' };
  }

  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { ok: false, reason: 'malformed frame URL' };
  }

  if (options.isDev) {
    if (
      parsed.protocol !== 'http:' ||
      parsed.origin !== DEV_ALLOWED_ORIGIN ||
      parsed.username !== '' ||
      parsed.password !== ''
    ) {
      return { ok: false, reason: 'untrusted origin in development mode' };
    }
    if (parsed.pathname !== '/' && parsed.pathname !== '/index.html') {
      return { ok: false, reason: 'untrusted path in development mode' };
    }
    return { ok: true };
  }

  if (parsed.protocol !== 'file:') {
    return { ok: false, reason: 'untrusted protocol in production mode' };
  }
  const expectedIndexPath = resolveExpectedRendererIndexPath(options.rendererDistPath);
  if (!expectedIndexPath) {
    return { ok: false, reason: 'expected production renderer path is not configured' };
  }
  const actualPath = extractCanonicalFileUrlPath(parsed);
  if (!actualPath || actualPath !== expectedIndexPath) {
    return { ok: false, reason: 'untrusted renderer file path' };
  }
  return { ok: true };
}

export function isTrustedNavigationUrl(
  targetUrl: unknown,
  options: { isDev?: boolean; rendererDistPath?: string }
): boolean {
  return isTrustedAppUrl(targetUrl, options).ok;
}

export function assertTrustedIpcSender(
  event: unknown,
  windowContext?: TrustedWindowContextLike | null
): void {
  if (!event || typeof event !== 'object') {
    throw new Error('Unauthorized IPC invocation: invalid event payload');
  }

  const evt = event as IpcMainInvokeEventLike;
  if (!windowContext || !windowContext.window || windowContext.window.isDestroyed()) {
    throw new Error('Unauthorized IPC invocation: main window unavailable or destroyed');
  }

  const trustedWebContents = windowContext.window.webContents;
  if (!trustedWebContents || (trustedWebContents.isDestroyed && trustedWebContents.isDestroyed())) {
    throw new Error('Unauthorized IPC invocation: main window webContents unavailable');
  }

  if (evt.sender !== trustedWebContents) {
    throw new Error('Unauthorized IPC invocation: untrusted sender WebContents');
  }

  if (!evt.senderFrame || typeof evt.senderFrame !== 'object') {
    throw new Error('Unauthorized IPC invocation: missing senderFrame');
  }

  if (evt.senderFrame.parent !== null && evt.senderFrame.parent !== undefined) {
    throw new Error('Unauthorized IPC invocation: subframe callers are not permitted');
  }

  const urlCheck = isTrustedAppUrl(evt.senderFrame.url, {
    isDev: windowContext.isDev,
    rendererDistPath: windowContext.rendererDistPath,
  });
  if (!urlCheck.ok) {
    throw new Error(`Unauthorized IPC invocation: ${urlCheck.reason}`);
  }
}

function assertPlainObject(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Invalid ${label}: expected object`);
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new Error(`Invalid ${label}: expected plain object`);
  }
  return value as Record<string, unknown>;
}

function assertNoUnexpectedKeys(
  obj: Record<string, unknown>,
  allowed: Set<string>,
  label: string
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new Error(`Invalid ${label}: unexpected field "${key}"`);
    }
  }
}

function assertBooleanField(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new Error(`Invalid ${field}: expected boolean`);
  }
  return value;
}

function assertEnumField<T extends string>(
  value: unknown,
  allowed: Set<T>,
  field: string
): T {
  if (typeof value !== 'string' || !allowed.has(value as T)) {
    throw new Error(`Invalid ${field}`);
  }
  return value as T;
}

function assertStrictIntInRange(value: unknown, field: string, min: number, max: number): number {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    throw new Error(`Invalid ${field}: expected integer between ${min} and ${max}`);
  }
  return value;
}

export function assertLocalEndpointUrl(value: unknown, field = 'ai.localEndpoint'): string {
  if (typeof value !== 'string') {
    throw new Error(`Invalid ${field}: expected string`);
  }
  if (/[\x00-\x1f\x7f]/.test(value)) {
    throw new Error(`Invalid ${field}: control characters are not permitted`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.length > 300) {
    throw new Error(`Invalid ${field}: exceeds maximum length`);
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid ${field}: malformed URL`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid ${field}: only http and https protocols are allowed`);
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error(`Invalid ${field}: embedded credentials are not permitted`);
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function assertAppSettingsUpdate(
  rawNext: unknown,
  current: AppSettings,
  hasStoredApiKey: boolean
): AppSettings {
  const root = assertPlainObject(rawNext, 'settings');
  assertNoUnexpectedKeys(root, SETTINGS_TOP_KEYS, 'settings');

  const appearanceRaw = assertPlainObject(root.appearance, 'settings.appearance');
  assertNoUnexpectedKeys(appearanceRaw, APPEARANCE_KEYS, 'settings.appearance');
  const appearance: AppSettings['appearance'] = {
    theme: assertEnumField(appearanceRaw.theme, ALLOWED_THEMES, 'settings.appearance.theme'),
    accent: assertEnumField(appearanceRaw.accent, ALLOWED_ACCENTS, 'settings.appearance.accent'),
    sidebarDefaultCollapsed: assertBooleanField(
      appearanceRaw.sidebarDefaultCollapsed,
      'settings.appearance.sidebarDefaultCollapsed'
    ),
    density: assertEnumField(appearanceRaw.density, ALLOWED_DENSITIES, 'settings.appearance.density'),
  };

  const applicationRaw = assertPlainObject(root.application, 'settings.application');
  assertNoUnexpectedKeys(applicationRaw, APPLICATION_KEYS, 'settings.application');
  const application: AppSettings['application'] = {
    startWithWindows: assertBooleanField(
      applicationRaw.startWithWindows,
      'settings.application.startWithWindows'
    ),
    startMinimised: assertBooleanField(
      applicationRaw.startMinimised,
      'settings.application.startMinimised'
    ),
    minimiseToTray: assertBooleanField(
      applicationRaw.minimiseToTray,
      'settings.application.minimiseToTray'
    ),
    closeBehaviour: assertEnumField(
      applicationRaw.closeBehaviour,
      ALLOWED_CLOSE_BEHAVIOURS,
      'settings.application.closeBehaviour'
    ),
    defaultRoute: assertEnumField(
      applicationRaw.defaultRoute,
      ALLOWED_ROUTES,
      'settings.application.defaultRoute'
    ),
    monitoringIntervalMs: assertStrictIntInRange(
      applicationRaw.monitoringIntervalMs,
      'settings.application.monitoringIntervalMs',
      1000,
      60_000
    ),
  };

  const notificationsRaw = assertPlainObject(root.notifications, 'settings.notifications');
  assertNoUnexpectedKeys(notificationsRaw, NOTIFICATIONS_KEYS, 'settings.notifications');
  const notifications: AppSettings['notifications'] = {
    enabled: assertBooleanField(notificationsRaw.enabled, 'settings.notifications.enabled'),
    cpuWarningThreshold: assertStrictIntInRange(
      notificationsRaw.cpuWarningThreshold,
      'settings.notifications.cpuWarningThreshold',
      50,
      98
    ),
    memoryWarningThreshold: assertStrictIntInRange(
      notificationsRaw.memoryWarningThreshold,
      'settings.notifications.memoryWarningThreshold',
      50,
      98
    ),
    storageWarningThreshold: assertStrictIntInRange(
      notificationsRaw.storageWarningThreshold,
      'settings.notifications.storageWarningThreshold',
      50,
      98
    ),
    logWorkspaceEvents: assertBooleanField(
      notificationsRaw.logWorkspaceEvents,
      'settings.notifications.logWorkspaceEvents'
    ),
  };

  const aiRaw = assertPlainObject(root.ai, 'settings.ai');
  assertNoUnexpectedKeys(aiRaw, AI_KEYS, 'settings.ai');
  if (aiRaw.hasStoredApiKey !== undefined && typeof aiRaw.hasStoredApiKey !== 'boolean') {
    throw new Error('Invalid settings.ai.hasStoredApiKey: expected boolean');
  }
  const modelStr = assertBoundedString(aiRaw.model, 'settings.ai.model', 120).trim();
  if (/[\x00-\x1f\x7f]/.test(modelStr)) {
    throw new Error('Invalid settings.ai.model: control characters are not permitted');
  }
  const ai: AppSettings['ai'] = {
    provider: assertEnumField(aiRaw.provider, ALLOWED_PROVIDERS, 'settings.ai.provider'),
    model: modelStr,
    localEndpoint: assertLocalEndpointUrl(aiRaw.localEndpoint, 'settings.ai.localEndpoint'),
    // Protected field: never trust renderer-supplied credential state
    hasStoredApiKey: Boolean(hasStoredApiKey),
    requireApprovalForActions: assertBooleanField(
      aiRaw.requireApprovalForActions,
      'settings.ai.requireApprovalForActions'
    ),
    requireConfirmationForDestructive: assertBooleanField(
      aiRaw.requireConfirmationForDestructive,
      'settings.ai.requireConfirmationForDestructive'
    ),
  };

  const privacyRaw = assertPlainObject(root.privacy, 'settings.privacy');
  assertNoUnexpectedKeys(privacyRaw, PRIVACY_KEYS, 'settings.privacy');
  const privacy: AppSettings['privacy'] = {
    localOnlyMode: assertBooleanField(privacyRaw.localOnlyMode, 'settings.privacy.localOnlyMode'),
    telemetryEnabled: assertBooleanField(
      privacyRaw.telemetryEnabled,
      'settings.privacy.telemetryEnabled'
    ),
    activityRetentionDays: assertStrictIntInRange(
      privacyRaw.activityRetentionDays,
      'settings.privacy.activityRetentionDays',
      1,
      365
    ),
  };

  if (!Array.isArray(root.quickActions) || root.quickActions.length > ALLOWED_QUICK_ACTIONS.size) {
    throw new Error('Invalid settings.quickActions: expected bounded array');
  }
  const canonicalQuickActions = new Map(current.quickActions.map((q) => [q.id, q]));
  const seenActionIds = new Set<QuickActionId>();
  const quickActions: AppSettings['quickActions'] = root.quickActions.map((item, idx) => {
    const entry = assertPlainObject(item, `settings.quickActions[${idx}]`);
    assertNoUnexpectedKeys(entry, QUICK_ACTION_KEYS, `settings.quickActions[${idx}]`);
    const id = assertQuickAction(entry.id);
    if (seenActionIds.has(id)) {
      throw new Error(`Invalid settings.quickActions: duplicate action id "${id}"`);
    }
    seenActionIds.add(id);
    const enabled = assertBooleanField(entry.enabled, `settings.quickActions[${idx}].enabled`);
    // Validate optional metadata types if provided, but preserve canonical labels/flags
    if (entry.label !== undefined) {
      assertNonEmptyString(entry.label, `settings.quickActions[${idx}].label`, 80);
    }
    if (entry.description !== undefined) {
      assertBoundedString(entry.description, `settings.quickActions[${idx}].description`, 240);
    }
    if (entry.windowsOnly !== undefined) {
      assertBooleanField(entry.windowsOnly, `settings.quickActions[${idx}].windowsOnly`);
    }
    const base = canonicalQuickActions.get(id);
    if (!base) {
      throw new Error(`Invalid settings.quickActions: unknown action id "${id}"`);
    }
    return {
      id: base.id,
      label: base.label,
      description: base.description,
      enabled,
      windowsOnly: base.windowsOnly,
    };
  });

  const widgetsRaw = assertPlainObject(root.dashboardWidgets, 'settings.dashboardWidgets');
  assertNoUnexpectedKeys(widgetsRaw, DASHBOARD_WIDGET_KEYS, 'settings.dashboardWidgets');
  const dashboardWidgets: AppSettings['dashboardWidgets'] = {
    showSystemSummary: assertBooleanField(
      widgetsRaw.showSystemSummary,
      'settings.dashboardWidgets.showSystemSummary'
    ),
    showPerformanceCharts: assertBooleanField(
      widgetsRaw.showPerformanceCharts,
      'settings.dashboardWidgets.showPerformanceCharts'
    ),
    showQuickActions: assertBooleanField(
      widgetsRaw.showQuickActions,
      'settings.dashboardWidgets.showQuickActions'
    ),
    showRecentActivity: assertBooleanField(
      widgetsRaw.showRecentActivity,
      'settings.dashboardWidgets.showRecentActivity'
    ),
  };

  return {
    appearance,
    application,
    notifications,
    ai,
    privacy,
    quickActions,
    dashboardWidgets,
  };
}

/* =====================================================================
 * PHASE 3: PC MANAGEMENT VALIDATORS
 * ===================================================================== */

const ALLOWED_FILE_SORT_FIELDS = new Set<FileSortField>(['name', 'size', 'modified', 'type']);
const ALLOWED_FILE_SORT_DIRS = new Set<FileSortDirection>(['asc', 'desc']);
const ALLOWED_FILE_FILTER_TYPES = new Set<'all' | 'files' | 'directories'>(['all', 'files', 'directories']);
const ALLOWED_FILE_CONFLICTS = new Set<FileConflictStrategy>(['skip', 'overwrite', 'rename']);
const WINDOWS_RESERVED_FILENAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function assertSafePathInput(value: unknown, field: string): string {
  if (typeof value !== 'string') throw new Error(`Invalid ${field}: expected string`);
  const trimmed = value.trim();
  if (!trimmed) throw new Error(`Invalid ${field}: cannot be empty`);
  if (trimmed.length > 1024) throw new Error(`Invalid ${field}: path exceeds maximum length`);
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error(`Invalid ${field}: control characters are not permitted`);
  }
  if (/^\\\\/.test(trimmed) || /^\/\//.test(trimmed)) {
    throw new Error(`Invalid ${field}: network/UNC paths are not permitted`);
  }
  return trimmed;
}

export function assertSafeEntryName(value: unknown, field = 'name'): string {
  const name = assertNonEmptyString(value, field, 200);
  if (/[\x00-\x1f\x7f<>:"/\\|?*]/.test(name)) {
    throw new Error(`Invalid ${field}: contains forbidden filename characters`);
  }
  if (name === '.' || name === '..' || name.endsWith('.') || name.endsWith(' ')) {
    throw new Error(`Invalid ${field}: invalid filename`);
  }
  if (WINDOWS_RESERVED_FILENAMES.test(name)) {
    throw new Error(`Invalid ${field}: reserved Windows device name is not permitted`);
  }
  return name;
}

export function assertStartupToggleRequest(value: unknown): StartupToggleRequest {
  const root = assertPlainObject(value, 'startupToggle');
  assertNoUnexpectedKeys(root, new Set(['entryId', 'enabled', 'confirmed']), 'startupToggle');
  const entryId = assertNonEmptyString(root.entryId, 'startupToggle.entryId', 128);
  if (!/^[a-zA-Z0-9._:-]+$/.test(entryId)) {
    throw new Error('Invalid startupToggle.entryId format');
  }
  const enabled = assertBooleanField(root.enabled, 'startupToggle.enabled');
  const confirmed = root.confirmed === undefined ? false : assertBooleanField(root.confirmed, 'startupToggle.confirmed');
  return { entryId, enabled, confirmed };
}

export function assertSystemControlRequest(value: unknown): SystemControlRequest {
  const root = assertPlainObject(value, 'systemControl');
  assertNoUnexpectedKeys(root, new Set(['controlId', 'confirmed']), 'systemControl');
  const controlId = assertEnumField(root.controlId, ALLOWED_SYSTEM_CONTROLS, 'systemControl.controlId');
  const confirmed = root.confirmed === undefined ? false : assertBooleanField(root.confirmed, 'systemControl.confirmed');
  return { controlId, confirmed };
}

export function assertQuickActionPreferenceUpdate(value: unknown): QuickActionPreferenceUpdateRequest {
  const root = assertPlainObject(value, 'quickActionPreference');
  assertNoUnexpectedKeys(root, new Set(['actionId', 'isFavorite', 'sortOrder', 'enabled']), 'quickActionPreference');
  const actionId = assertQuickAction(root.actionId);
  const result: QuickActionPreferenceUpdateRequest = { actionId };
  if (root.isFavorite !== undefined) {
    result.isFavorite = assertBooleanField(root.isFavorite, 'quickActionPreference.isFavorite');
  }
  if (root.enabled !== undefined) {
    result.enabled = assertBooleanField(root.enabled, 'quickActionPreference.enabled');
  }
  if (root.sortOrder !== undefined) {
    result.sortOrder = assertStrictIntInRange(root.sortOrder, 'quickActionPreference.sortOrder', 0, 100);
  }
  return result;
}

export function assertQuickActionReorderRequest(value: unknown): QuickActionId[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > ALLOWED_QUICK_ACTIONS.size) {
    throw new Error('Invalid quickActionReorder: expected bounded array of action ids');
  }
  const seen = new Set<QuickActionId>();
  const ordered: QuickActionId[] = [];
  for (const item of value) {
    const id = assertQuickAction(item);
    if (seen.has(id)) throw new Error(`Invalid quickActionReorder: duplicate action id "${id}"`);
    seen.add(id);
    ordered.push(id);
  }
  return ordered;
}

export function assertMaintenanceCleanupRequest(value: unknown): MaintenanceCleanupRequest {
  const root = assertPlainObject(value, 'maintenanceCleanup');
  assertNoUnexpectedKeys(root, new Set(['categoryIds', 'confirmed']), 'maintenanceCleanup');
  const confirmed = assertBooleanField(root.confirmed, 'maintenanceCleanup.confirmed');
  if (!Array.isArray(root.categoryIds) || root.categoryIds.length === 0 || root.categoryIds.length > ALLOWED_MAINTENANCE_CATEGORIES.size) {
    throw new Error('Invalid maintenanceCleanup.categoryIds: select at least one approved category');
  }
  const seen = new Set<MaintenanceCategoryId>();
  const categoryIds: MaintenanceCategoryId[] = [];
  for (let i = 0; i < root.categoryIds.length; i++) {
    const id = assertEnumField(
      root.categoryIds[i],
      ALLOWED_MAINTENANCE_CATEGORIES,
      `maintenanceCleanup.categoryIds[${i}]`
    );
    if (!seen.has(id)) {
      seen.add(id);
      categoryIds.push(id);
    }
  }
  return { categoryIds, confirmed };
}

export function assertMaintenanceToolId(value: unknown): MaintenanceToolId {
  return assertEnumField(value, ALLOWED_MAINTENANCE_TOOLS, 'maintenanceToolId');
}

export function assertFileBrowseRequest(value: unknown): FileBrowseRequest {
  const root = assertPlainObject(value, 'fileBrowse');
  assertNoUnexpectedKeys(
    root,
    new Set(['rootPath', 'directoryPath', 'sortBy', 'sortDir', 'showHidden', 'filterType']),
    'fileBrowse'
  );
  const rootPath = assertSafePathInput(root.rootPath, 'fileBrowse.rootPath');
  const directoryPath =
    root.directoryPath !== undefined ? assertSafePathInput(root.directoryPath, 'fileBrowse.directoryPath') : undefined;
  const sortBy =
    root.sortBy !== undefined ? assertEnumField(root.sortBy, ALLOWED_FILE_SORT_FIELDS, 'fileBrowse.sortBy') : undefined;
  const sortDir =
    root.sortDir !== undefined ? assertEnumField(root.sortDir, ALLOWED_FILE_SORT_DIRS, 'fileBrowse.sortDir') : undefined;
  const showHidden =
    root.showHidden !== undefined ? assertBooleanField(root.showHidden, 'fileBrowse.showHidden') : undefined;
  const filterType =
    root.filterType !== undefined
      ? assertEnumField(root.filterType, ALLOWED_FILE_FILTER_TYPES, 'fileBrowse.filterType')
      : undefined;
  return { rootPath, directoryPath, sortBy, sortDir, showHidden, filterType };
}

export function assertFileSearchRequest(value: unknown): FileSearchRequest {
  const root = assertPlainObject(value, 'fileSearch');
  assertNoUnexpectedKeys(
    root,
    new Set(['rootPath', 'directoryPath', 'query', 'maxResults', 'caseSensitive']),
    'fileSearch'
  );
  const rootPath = assertSafePathInput(root.rootPath, 'fileSearch.rootPath');
  const directoryPath =
    root.directoryPath !== undefined ? assertSafePathInput(root.directoryPath, 'fileSearch.directoryPath') : undefined;
  const query = assertNonEmptyString(root.query, 'fileSearch.query', 160);
  if (/[\x00-\x1f\x7f]/.test(query)) {
    throw new Error('Invalid fileSearch.query: control characters are not permitted');
  }
  const maxResults =
    root.maxResults !== undefined
      ? assertStrictIntInRange(root.maxResults, 'fileSearch.maxResults', 1, 500)
      : undefined;
  const caseSensitive =
    root.caseSensitive !== undefined ? assertBooleanField(root.caseSensitive, 'fileSearch.caseSensitive') : undefined;
  return { rootPath, directoryPath, query, maxResults, caseSensitive };
}

export function assertFilePathInput(value: unknown, field = 'targetPath'): string {
  return assertSafePathInput(value, field);
}

export function assertFileMkdirRequest(value: unknown): FileMkdirRequest {
  const root = assertPlainObject(value, 'fileMkdir');
  assertNoUnexpectedKeys(root, new Set(['parentPath', 'name']), 'fileMkdir');
  return {
    parentPath: assertSafePathInput(root.parentPath, 'fileMkdir.parentPath'),
    name: assertSafeEntryName(root.name, 'fileMkdir.name'),
  };
}

export function assertFileRenameRequest(value: unknown): FileRenameRequest {
  const root = assertPlainObject(value, 'fileRename');
  assertNoUnexpectedKeys(root, new Set(['targetPath', 'newName']), 'fileRename');
  return {
    targetPath: assertSafePathInput(root.targetPath, 'fileRename.targetPath'),
    newName: assertSafeEntryName(root.newName, 'fileRename.newName'),
  };
}

export function assertFileTransferRequest(
  value: unknown,
  operation: 'copy' | 'move'
): FileTransferRequest {
  const root = assertPlainObject(value, `fileTransfer.${operation}`);
  assertNoUnexpectedKeys(
    root,
    new Set(['sourcePaths', 'destinationDir', 'conflictStrategy']),
    `fileTransfer.${operation}`
  );
  if (!Array.isArray(root.sourcePaths) || root.sourcePaths.length === 0 || root.sourcePaths.length > 200) {
    throw new Error(`Invalid fileTransfer.${operation}.sourcePaths: expected 1–200 paths`);
  }
  const sourcePaths = root.sourcePaths.map((p, i) =>
    assertSafePathInput(p, `fileTransfer.${operation}.sourcePaths[${i}]`)
  );
  const destinationDir = assertSafePathInput(root.destinationDir, `fileTransfer.${operation}.destinationDir`);
  const conflictStrategy =
    root.conflictStrategy !== undefined
      ? assertEnumField(root.conflictStrategy, ALLOWED_FILE_CONFLICTS, `fileTransfer.${operation}.conflictStrategy`)
      : 'rename';
  return { operation, sourcePaths, destinationDir, conflictStrategy };
}

export function assertFileDeleteRequest(value: unknown): FileDeleteRequest {
  const root = assertPlainObject(value, 'fileDelete');
  assertNoUnexpectedKeys(root, new Set(['targetPaths', 'confirmed']), 'fileDelete');
  const confirmed = assertBooleanField(root.confirmed, 'fileDelete.confirmed');
  if (!Array.isArray(root.targetPaths) || root.targetPaths.length === 0 || root.targetPaths.length > 200) {
    throw new Error('Invalid fileDelete.targetPaths: expected 1–200 paths');
  }
  const targetPaths = root.targetPaths.map((p, i) => assertSafePathInput(p, `fileDelete.targetPaths[${i}]`));
  return { targetPaths, confirmed };
}

export function assertApplicationActionRequest(value: unknown): ApplicationActionRequest {
  const root = assertPlainObject(value, 'applicationAction');
  assertNoUnexpectedKeys(root, new Set(['appId', 'action', 'confirmed']), 'applicationAction');
  const appId = assertNonEmptyString(root.appId, 'applicationAction.appId', 160);
  if (!/^[a-zA-Z0-9._:-]+$/.test(appId)) {
    throw new Error('Invalid applicationAction.appId format');
  }
  const action = assertEnumField(root.action, ALLOWED_APPLICATION_ACTIONS, 'applicationAction.action');
  const confirmed =
    root.confirmed === undefined ? false : assertBooleanField(root.confirmed, 'applicationAction.confirmed');
  return { appId, action, confirmed };
}

/* =====================================================================
 * PHASE 4: WORKSPACE VALIDATORS
 * ===================================================================== */

export function assertTaskStatus(value: unknown): TaskStatus {
  if (typeof value !== 'string' || !ALLOWED_TASK_STATUSES.has(value as TaskStatus)) {
    throw new Error('Invalid task status');
  }
  return value as TaskStatus;
}

export function assertOptionalIsoDateKey(value: unknown, field = 'dueDate'): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') {
    throw new Error(`Invalid ${field}: expected YYYY-MM-DD string or null`);
  }
  const trimmed = value.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid ${field}: expected YYYY-MM-DD format`);
  }
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const check = new Date(y, m - 1, d);
  if (check.getFullYear() !== y || check.getMonth() !== m - 1 || check.getDate() !== d) {
    throw new Error(`Invalid ${field}: calendar date does not exist`);
  }
  return trimmed;
}

export function assertWorkspaceCategory(value: unknown, field = 'category'): string {
  if (value === undefined || value === null || value === '') return 'General';
  const cleaned = assertNonEmptyString(value, field, 48);
  if (/[\x00-\x1f\x7f]/.test(cleaned)) {
    throw new Error(`Invalid ${field}: control characters are not permitted`);
  }
  return cleaned;
}

export function assertConversationSearchQuery(value: unknown): string {
  if (value === undefined || value === null) return '';
  const text = assertBoundedString(value, 'conversationSearchQuery', 160).trim();
  if (/[\x00-\x1f\x7f]/.test(text)) {
    throw new Error('Invalid conversationSearchQuery: control characters are not permitted');
  }
  return text;
}

function assertIsoTimestamp(value: unknown, field: string): string {
  const str = assertNonEmptyString(value, field, 64);
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid ${field}: expected ISO timestamp`);
  }
  return parsed.toISOString();
}

export function assertFocusSessionInput(value: unknown): CreateFocusSessionInput {
  const root = assertPlainObject(value, 'focusSession');
  assertNoUnexpectedKeys(
    root,
    new Set(['mode', 'targetDurationSec', 'actualDurationSec', 'status', 'label', 'startedAt', 'completedAt']),
    'focusSession'
  );
  const mode = assertEnumField(root.mode, ALLOWED_FOCUS_MODES, 'focusSession.mode');
  const status = assertEnumField(root.status, ALLOWED_FOCUS_STATUSES, 'focusSession.status');
  const targetDurationSec = assertStrictIntInRange(root.targetDurationSec, 'focusSession.targetDurationSec', 60, 14_400);
  const actualDurationSec = assertStrictIntInRange(root.actualDurationSec, 'focusSession.actualDurationSec', 0, 14_400);
  const label = root.label === undefined ? '' : assertBoundedString(root.label, 'focusSession.label', 120).trim();
  if (/[\x00-\x1f\x7f]/.test(label)) {
    throw new Error('Invalid focusSession.label: control characters are not permitted');
  }
  const startedAt = assertIsoTimestamp(root.startedAt, 'focusSession.startedAt');
  const completedAt = assertIsoTimestamp(root.completedAt, 'focusSession.completedAt');
  if (new Date(completedAt).getTime() < new Date(startedAt).getTime()) {
    throw new Error('Invalid focusSession timestamps: completedAt precedes startedAt');
  }
  return { mode, status, targetDurationSec, actualDurationSec, label, startedAt, completedAt };
}

const PRESET_CONFIG_KEYS = new Set([
  'theme',
  'accent',
  'density',
  'sidebarCollapsed',
  'defaultRoute',
  'dashboardWidgets',
  'preferredWorkspaceTab',
]);

export function assertWorkspacePresetConfig(value: unknown): WorkspacePresetConfig {
  const root = assertPlainObject(value, 'workspacePreset.config');
  assertNoUnexpectedKeys(root, PRESET_CONFIG_KEYS, 'workspacePreset.config');
  const theme = assertEnumField(root.theme, ALLOWED_THEMES, 'workspacePreset.config.theme');
  const accent = assertEnumField(root.accent, ALLOWED_ACCENTS, 'workspacePreset.config.accent');
  const density = assertEnumField(root.density, ALLOWED_DENSITIES, 'workspacePreset.config.density');
  const sidebarCollapsed = assertBooleanField(root.sidebarCollapsed, 'workspacePreset.config.sidebarCollapsed');
  const defaultRoute = assertEnumField(root.defaultRoute, ALLOWED_ROUTES, 'workspacePreset.config.defaultRoute');
  const preferredWorkspaceTab = assertEnumField(
    root.preferredWorkspaceTab,
    ALLOWED_WORKSPACE_TABS,
    'workspacePreset.config.preferredWorkspaceTab'
  );
  const widgetsRaw = assertPlainObject(root.dashboardWidgets, 'workspacePreset.config.dashboardWidgets');
  assertNoUnexpectedKeys(widgetsRaw, DASHBOARD_WIDGET_KEYS, 'workspacePreset.config.dashboardWidgets');
  return {
    theme,
    accent,
    density,
    sidebarCollapsed,
    defaultRoute,
    preferredWorkspaceTab,
    dashboardWidgets: {
      showSystemSummary: assertBooleanField(widgetsRaw.showSystemSummary, 'dashboardWidgets.showSystemSummary'),
      showPerformanceCharts: assertBooleanField(
        widgetsRaw.showPerformanceCharts,
        'dashboardWidgets.showPerformanceCharts'
      ),
      showQuickActions: assertBooleanField(widgetsRaw.showQuickActions, 'dashboardWidgets.showQuickActions'),
      showRecentActivity: assertBooleanField(widgetsRaw.showRecentActivity, 'dashboardWidgets.showRecentActivity'),
    },
  };
}

export function assertWorkspacePresetInput(value: unknown): WorkspacePresetInput {
  const root = assertPlainObject(value, 'workspacePreset');
  assertNoUnexpectedKeys(root, new Set(['name', 'description', 'config', 'isDefault']), 'workspacePreset');
  const name = assertNonEmptyString(root.name, 'workspacePreset.name', 64);
  if (/[\x00-\x1f\x7f]/.test(name)) {
    throw new Error('Invalid workspacePreset.name: control characters are not permitted');
  }
  const description =
    root.description === undefined ? '' : assertBoundedString(root.description, 'workspacePreset.description', 240).trim();
  const config = assertWorkspacePresetConfig(root.config);
  const isDefault =
    root.isDefault === undefined ? undefined : assertBooleanField(root.isDefault, 'workspacePreset.isDefault');
  return { name, description, config, ...(isDefault !== undefined ? { isDefault } : {}) };
}

export function assertWorkspacePresetUpdateInput(value: unknown): WorkspacePresetInput & { id: string } {
  const root = assertPlainObject(value, 'workspacePresetUpdate');
  assertNoUnexpectedKeys(root, new Set(['id', 'name', 'description', 'config', 'isDefault']), 'workspacePresetUpdate');
  const id = assertId(root.id, 'workspacePresetUpdate.id');
  const name = assertNonEmptyString(root.name, 'workspacePresetUpdate.name', 64);
  if (/[\x00-\x1f\x7f]/.test(name)) {
    throw new Error('Invalid workspacePresetUpdate.name: control characters are not permitted');
  }
  const description =
    root.description === undefined
      ? ''
      : assertBoundedString(root.description, 'workspacePresetUpdate.description', 240).trim();
  const config = assertWorkspacePresetConfig(root.config);
  const isDefault =
    root.isDefault === undefined ? undefined : assertBooleanField(root.isDefault, 'workspacePresetUpdate.isDefault');
  return { id, name, description, config, ...(isDefault !== undefined ? { isDefault } : {}) };
}

/* =====================================================================
 * PHASE 5: AI & AUTOMATION VALIDATORS
 * ===================================================================== */

const ALLOWED_TIME_MACHINE_RANGES = new Set<TimeMachineRange>(['1h', '24h', '7d', '30d', 'all']);
const ALLOWED_TIME_MACHINE_CATEGORIES = new Set<TimeMachineEventCategory | 'all'>([
  'all',
  'system',
  'performance',
  'process',
  'applications',
  'storage',
  'network',
  'security',
  'alert',
  'maintenance',
  'startup',
  'command',
  'automation',
  'workspace',
  'oracle',
]);
const ALLOWED_AUTOMATION_TRIGGERS = new Set<AutomationTriggerType>([
  'manual',
  'in-app-interval',
  'system-condition',
  'oracle-event',
]);

export function assertAiDispatchRequest(value: unknown): AiDispatchRequest {
  const root = assertPlainObject(value, 'aiDispatch');
  assertNoUnexpectedKeys(
    root,
    new Set(['requestId', 'conversationId', 'prompt', 'stream', 'systemContext']),
    'aiDispatch'
  );
  const requestId = assertId(root.requestId, 'aiDispatch.requestId');
  const conversationId = assertId(root.conversationId, 'aiDispatch.conversationId');
  const prompt = assertNonEmptyString(root.prompt, 'aiDispatch.prompt', 12_000);
  const stream =
    root.stream === undefined ? true : assertBooleanField(root.stream, 'aiDispatch.stream');

  let systemContext: AiDispatchRequest['systemContext'] = null;
  if (root.systemContext !== undefined && root.systemContext !== null) {
    const ctx = assertPlainObject(root.systemContext, 'aiDispatch.systemContext');
    assertNoUnexpectedKeys(
      ctx,
      new Set(['moduleRoute', 'summaryText']),
      'aiDispatch.systemContext'
    );
    const moduleRoute = assertEnumField(
      ctx.moduleRoute,
      ALLOWED_ROUTES,
      'aiDispatch.systemContext.moduleRoute'
    );
    const summaryText = assertBoundedString(
      ctx.summaryText,
      'aiDispatch.systemContext.summaryText',
      6000
    ).trim();
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(summaryText)) {
      throw new Error('Invalid aiDispatch.systemContext.summaryText: control characters forbidden');
    }
    systemContext = { moduleRoute, summaryText };
  }

  return { requestId, conversationId, prompt, stream, systemContext };
}

export function assertAiProbeInput(value: unknown): {
  provider?: AIProviderId;
  model?: string;
  localEndpoint?: string;
  apiKey?: string;
} {
  if (value === undefined || value === null) return {};
  const root = assertPlainObject(value, 'aiProbe');
  assertNoUnexpectedKeys(
    root,
    new Set(['provider', 'model', 'localEndpoint', 'apiKey']),
    'aiProbe'
  );
  const out: {
    provider?: AIProviderId;
    model?: string;
    localEndpoint?: string;
    apiKey?: string;
  } = {};
  if (root.provider !== undefined) {
    out.provider = assertAIProvider(root.provider);
  }
  if (root.model !== undefined) {
    const model = assertBoundedString(root.model, 'aiProbe.model', 120).trim();
    if (/[\x00-\x1f\x7f]/.test(model)) {
      throw new Error('Invalid aiProbe.model: control characters forbidden');
    }
    out.model = model;
  }
  if (root.localEndpoint !== undefined) {
    out.localEndpoint = assertLocalEndpointUrl(root.localEndpoint, 'aiProbe.localEndpoint');
  }
  if (root.apiKey !== undefined) {
    out.apiKey = assertBoundedString(root.apiKey, 'aiProbe.apiKey', 512).trim();
  }
  return out;
}

export function assertTimeMachineRange(value: unknown): TimeMachineRange {
  if (value === undefined || value === null) return '24h';
  return assertEnumField(value, ALLOWED_TIME_MACHINE_RANGES, 'timeMachine.range');
}

export function assertTimeMachineEventCategory(value: unknown): TimeMachineEventCategory | 'all' {
  if (value === undefined || value === null) return 'all';
  return assertEnumField(value, ALLOWED_TIME_MACHINE_CATEGORIES, 'timeMachine.category');
}

export function assertTimeMachineComparisonWindow(value: unknown): '24h' | '7d' {
  if (value === undefined || value === null) return '24h';
  if (value !== '24h' && value !== '7d') {
    throw new Error('Invalid comparison window: expected "24h" or "7d"');
  }
  return value;
}

export function assertTimeMachineConfigPatch(value: unknown): Partial<TimeMachineConfig> {
  const root = assertPlainObject(value, 'timeMachineConfig');
  assertNoUnexpectedKeys(
    root,
    new Set(['enabled', 'sampleIntervalMs', 'maxSnapshots', 'maxAgeDays', 'maxEvents']),
    'timeMachineConfig'
  );
  const patch: Partial<TimeMachineConfig> = {};
  if (root.enabled !== undefined) {
    patch.enabled = assertBooleanField(root.enabled, 'timeMachineConfig.enabled');
  }
  if (root.sampleIntervalMs !== undefined) {
    patch.sampleIntervalMs = assertStrictIntInRange(
      root.sampleIntervalMs,
      'timeMachineConfig.sampleIntervalMs',
      15_000,
      900_000
    );
  }
  if (root.maxSnapshots !== undefined) {
    patch.maxSnapshots = assertStrictIntInRange(
      root.maxSnapshots,
      'timeMachineConfig.maxSnapshots',
      200,
      50_000
    );
  }
  if (root.maxAgeDays !== undefined) {
    patch.maxAgeDays = assertStrictIntInRange(
      root.maxAgeDays,
      'timeMachineConfig.maxAgeDays',
      1,
      365
    );
  }
  if (root.maxEvents !== undefined) {
    patch.maxEvents = assertStrictIntInRange(
      root.maxEvents,
      'timeMachineConfig.maxEvents',
      100,
      10_000
    );
  }
  return patch;
}

export function assertCommandPlanRequest(value: unknown): { intention: string; useAi: boolean } {
  const root = assertPlainObject(value, 'commandPlanRequest');
  assertNoUnexpectedKeys(root, new Set(['intention', 'useAi']), 'commandPlanRequest');
  const intention = assertNonEmptyString(root.intention, 'commandPlanRequest.intention', 2000);
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(intention)) {
    throw new Error('Invalid commandPlanRequest.intention: control characters forbidden');
  }
  const useAi =
    root.useAi === undefined ? false : assertBooleanField(root.useAi, 'commandPlanRequest.useAi');
  return { intention, useAi };
}

export function assertCommandPlanUpdateStepsRequest(value: unknown): {
  planId: string;
  skippedStepIds: string[];
} {
  const root = assertPlainObject(value, 'commandPlanUpdateSteps');
  assertNoUnexpectedKeys(root, new Set(['planId', 'skippedStepIds']), 'commandPlanUpdateSteps');
  const planId = assertId(root.planId, 'commandPlanUpdateSteps.planId');
  if (!Array.isArray(root.skippedStepIds) || root.skippedStepIds.length > 50) {
    throw new Error('Invalid commandPlanUpdateSteps.skippedStepIds');
  }
  const skippedStepIds = root.skippedStepIds.map((id, idx) =>
    assertId(id, `commandPlanUpdateSteps.skippedStepIds[${idx}]`)
  );
  return { planId, skippedStepIds };
}

export function assertCommandPlanExecuteRequest(value: unknown): {
  planId: string;
  confirmed: boolean;
  destructiveConfirmed: boolean;
} {
  const root = assertPlainObject(value, 'commandPlanExecute');
  assertNoUnexpectedKeys(
    root,
    new Set(['planId', 'confirmed', 'destructiveConfirmed']),
    'commandPlanExecute'
  );
  const planId = assertId(root.planId, 'commandPlanExecute.planId');
  const confirmed = assertBooleanField(root.confirmed, 'commandPlanExecute.confirmed');
  const destructiveConfirmed =
    root.destructiveConfirmed === undefined
      ? false
      : assertBooleanField(root.destructiveConfirmed, 'commandPlanExecute.destructiveConfirmed');
  return { planId, confirmed, destructiveConfirmed };
}

export function assertAutomationWorkflowInput(value: unknown): AutomationWorkflowInput {
  const root = assertPlainObject(value, 'automationWorkflow');
  assertNoUnexpectedKeys(
    root,
    new Set(['name', 'description', 'enabled', 'triggerType', 'triggerConfig', 'actions']),
    'automationWorkflow'
  );
  const name = assertNonEmptyString(root.name, 'automationWorkflow.name', 80);
  if (/[\x00-\x1f\x7f]/.test(name)) {
    throw new Error('Invalid automationWorkflow.name: control characters forbidden');
  }
  const description =
    root.description === undefined
      ? ''
      : assertBoundedString(root.description, 'automationWorkflow.description', 300).trim();
  const enabled =
    root.enabled === undefined ? true : assertBooleanField(root.enabled, 'automationWorkflow.enabled');
  const triggerType = assertEnumField(
    root.triggerType,
    ALLOWED_AUTOMATION_TRIGGERS,
    'automationWorkflow.triggerType'
  );
  const triggerConfigRaw = assertPlainObject(root.triggerConfig ?? {}, 'automationWorkflow.triggerConfig');
  assertNoUnexpectedKeys(
    triggerConfigRaw,
    new Set(['intervalMinutes', 'conditionMetric', 'thresholdPercent', 'cooldownMinutes', 'eventKind']),
    'automationWorkflow.triggerConfig'
  );
  const triggerConfig: AutomationWorkflowInput['triggerConfig'] = {};
  if (triggerConfigRaw.intervalMinutes !== undefined) {
    triggerConfig.intervalMinutes = assertStrictIntInRange(
      triggerConfigRaw.intervalMinutes,
      'triggerConfig.intervalMinutes',
      1,
      1440
    );
  }
  if (triggerConfigRaw.conditionMetric !== undefined) {
    if (
      triggerConfigRaw.conditionMetric !== 'cpu-high' &&
      triggerConfigRaw.conditionMetric !== 'memory-high' &&
      triggerConfigRaw.conditionMetric !== 'storage-high'
    ) {
      throw new Error('Invalid triggerConfig.conditionMetric');
    }
    triggerConfig.conditionMetric = triggerConfigRaw.conditionMetric;
  }
  if (triggerConfigRaw.thresholdPercent !== undefined) {
    triggerConfig.thresholdPercent = assertStrictIntInRange(
      triggerConfigRaw.thresholdPercent,
      'triggerConfig.thresholdPercent',
      50,
      98
    );
  }
  if (triggerConfigRaw.cooldownMinutes !== undefined) {
    triggerConfig.cooldownMinutes = assertStrictIntInRange(
      triggerConfigRaw.cooldownMinutes,
      'triggerConfig.cooldownMinutes',
      0,
      240
    );
  }
  if (triggerConfigRaw.eventKind !== undefined) {
    if (
      triggerConfigRaw.eventKind !== 'maintenance-completed' &&
      triggerConfigRaw.eventKind !== 'focus-session-completed' &&
      triggerConfigRaw.eventKind !== 'alert-triggered'
    ) {
      throw new Error('Invalid triggerConfig.eventKind');
    }
    triggerConfig.eventKind = triggerConfigRaw.eventKind;
  }

  if (!Array.isArray(root.actions) || root.actions.length === 0 || root.actions.length > 6) {
    throw new Error('Invalid automationWorkflow.actions: expected 1 to 6 action bindings');
  }
  const actions = root.actions.map((item, idx) => {
    const obj = assertPlainObject(item, `automationWorkflow.actions[${idx}]`);
    assertNoUnexpectedKeys(
      obj,
      new Set(['actionId', 'params']),
      `automationWorkflow.actions[${idx}]`
    );
    const actionId = assertNonEmptyString(
      obj.actionId,
      `automationWorkflow.actions[${idx}].actionId`,
      80
    );
    const params = assertPlainObject(
      obj.params ?? {},
      `automationWorkflow.actions[${idx}].params`
    );
    return { actionId, params };
  });

  return { name, description, enabled, triggerType, triggerConfig, actions };
}

export function assertAutomationWorkflowUpdateInput(value: unknown): AutomationWorkflowUpdateInput {
  const root = assertPlainObject(value, 'automationWorkflowUpdate');
  const id = assertId(root.id, 'automationWorkflowUpdate.id');
  const { id: _ignored, ...rest } = root;
  const base = assertAutomationWorkflowInput(rest);
  return { id, ...base };
}

export function assertAutomationRunNowRequest(value: unknown): {
  workflowId: string;
  confirmed: boolean;
  destructiveConfirmed: boolean;
} {
  const root = assertPlainObject(value, 'automationRunNow');
  assertNoUnexpectedKeys(
    root,
    new Set(['workflowId', 'confirmed', 'destructiveConfirmed']),
    'automationRunNow'
  );
  const workflowId = assertId(root.workflowId, 'automationRunNow.workflowId');
  const confirmed =
    root.confirmed === undefined ? false : assertBooleanField(root.confirmed, 'automationRunNow.confirmed');
  const destructiveConfirmed =
    root.destructiveConfirmed === undefined
      ? false
      : assertBooleanField(root.destructiveConfirmed, 'automationRunNow.destructiveConfirmed');
  return { workflowId, confirmed, destructiveConfirmed };
}

export function assertAutomationConfirmPendingRequest(value: unknown): {
  runId: string;
  confirmed: boolean;
  destructiveConfirmed: boolean;
} {
  const root = assertPlainObject(value, 'automationConfirmPending');
  assertNoUnexpectedKeys(
    root,
    new Set(['runId', 'confirmed', 'destructiveConfirmed']),
    'automationConfirmPending'
  );
  const runId = assertId(root.runId, 'automationConfirmPending.runId');
  const confirmed = assertBooleanField(root.confirmed, 'automationConfirmPending.confirmed');
  const destructiveConfirmed =
    root.destructiveConfirmed === undefined
      ? false
      : assertBooleanField(
          root.destructiveConfirmed,
          'automationConfirmPending.destructiveConfirmed'
        );
  return { runId, confirmed, destructiveConfirmed };
}

/* =====================================================================
 * PHASE 5 EXTENSION: BLACK BOX VALIDATORS
 * ===================================================================== */

export const ALLOWED_BLACK_BOX_CATEGORIES = new Set<BlackBoxEventCategory>([
  'system',
  'performance',
  'process',
  'applications',
  'storage',
  'network',
  'security',
  'alert',
  'maintenance',
  'startup',
  'command',
  'automation',
  'workspace',
  'oracle',
]);

export const ALLOWED_BLACK_BOX_SEVERITIES = new Set<BlackBoxEventSeverity>([
  'info',
  'warning',
  'error',
  'critical',
  'success',
]);

function assertBlackBoxSessionFilters(value: unknown, field: string): BlackBoxSessionFilters {
  if (value === undefined || value === null) return {};
  const root = assertPlainObject(value, field);
  assertNoUnexpectedKeys(root, new Set(['categories', 'severities', 'search', 'source']), field);
  const out: BlackBoxSessionFilters = {};
  if (root.categories !== undefined) {
    if (!Array.isArray(root.categories) || root.categories.length > 20) {
      throw new Error(`Invalid ${field}.categories`);
    }
    out.categories = root.categories.map((c, idx) =>
      assertEnumField(c, ALLOWED_BLACK_BOX_CATEGORIES, `${field}.categories[${idx}]`)
    );
  }
  if (root.severities !== undefined) {
    if (!Array.isArray(root.severities) || root.severities.length > 10) {
      throw new Error(`Invalid ${field}.severities`);
    }
    out.severities = root.severities.map((s, idx) =>
      assertEnumField(s, ALLOWED_BLACK_BOX_SEVERITIES, `${field}.severities[${idx}]`)
    );
  }
  if (root.search !== undefined && root.search !== null) {
    const text = assertBoundedString(root.search, `${field}.search`, 120).trim();
    if (/[\x00-\x1f\x7f]/.test(text)) {
      throw new Error(`Invalid ${field}.search: control characters forbidden`);
    }
    out.search = text;
  }
  if (root.source !== undefined && root.source !== null) {
    const src = assertBoundedString(root.source, `${field}.source`, 80).trim();
    if (/[\x00-\x1f\x7f]/.test(src)) {
      throw new Error(`Invalid ${field}.source: control characters forbidden`);
    }
    out.source = src;
  }
  return out;
}

export function assertBlackBoxQueryRequest(value: unknown): BlackBoxEventQueryRequest {
  if (value === undefined || value === null) return {};
  const root = assertPlainObject(value, 'blackBoxQuery');
  assertNoUnexpectedKeys(
    root,
    new Set([
      'startAt',
      'endAt',
      'categories',
      'severities',
      'source',
      'search',
      'correlationId',
      'limit',
      'offset',
      'includeSnapshots',
    ]),
    'blackBoxQuery'
  );

  const out: BlackBoxEventQueryRequest = {};
  if (root.startAt !== undefined && root.startAt !== null && root.startAt !== '') {
    out.startAt = assertIsoTimestamp(root.startAt, 'blackBoxQuery.startAt');
  } else if (root.startAt === null) {
    out.startAt = null;
  }

  if (root.endAt !== undefined && root.endAt !== null && root.endAt !== '') {
    out.endAt = assertIsoTimestamp(root.endAt, 'blackBoxQuery.endAt');
  } else if (root.endAt === null) {
    out.endAt = null;
  }

  if (out.startAt && out.endAt && Date.parse(out.startAt) > Date.parse(out.endAt)) {
    throw new Error('Invalid blackBoxQuery range: startAt exceeds endAt');
  }

  if (root.categories !== undefined) {
    if (!Array.isArray(root.categories) || root.categories.length > 20) {
      throw new Error('Invalid blackBoxQuery.categories');
    }
    out.categories = root.categories.map((c, idx) =>
      assertEnumField(c, ALLOWED_BLACK_BOX_CATEGORIES, `blackBoxQuery.categories[${idx}]`)
    );
  }

  if (root.severities !== undefined) {
    if (!Array.isArray(root.severities) || root.severities.length > 10) {
      throw new Error('Invalid blackBoxQuery.severities');
    }
    out.severities = root.severities.map((s, idx) =>
      assertEnumField(s, ALLOWED_BLACK_BOX_SEVERITIES, `blackBoxQuery.severities[${idx}]`)
    );
  }

  if (root.source !== undefined && root.source !== null) {
    const src = assertBoundedString(root.source, 'blackBoxQuery.source', 80).trim();
    if (/[\x00-\x1f\x7f]/.test(src)) {
      throw new Error('Invalid blackBoxQuery.source: control characters forbidden');
    }
    out.source = src || null;
  }

  if (root.search !== undefined && root.search !== null) {
    const search = assertBoundedString(root.search, 'blackBoxQuery.search', 120).trim();
    if (/[\x00-\x1f\x7f]/.test(search)) {
      throw new Error('Invalid blackBoxQuery.search: control characters forbidden');
    }
    out.search = search || null;
  }

  if (root.correlationId !== undefined && root.correlationId !== null && root.correlationId !== '') {
    out.correlationId = assertId(root.correlationId, 'blackBoxQuery.correlationId');
  }

  if (root.limit !== undefined) {
    out.limit = assertStrictIntInRange(root.limit, 'blackBoxQuery.limit', 1, 200);
  }

  if (root.offset !== undefined) {
    out.offset = assertStrictIntInRange(root.offset, 'blackBoxQuery.offset', 0, 50_000);
  }

  if (root.includeSnapshots !== undefined) {
    out.includeSnapshots = assertBooleanField(root.includeSnapshots, 'blackBoxQuery.includeSnapshots');
  }

  return out;
}

export function assertBlackBoxWindowMinutes(value: unknown): number {
  if (value === undefined || value === null) return 15;
  return assertStrictIntInRange(value, 'blackBoxWindowMinutes', 1, 180);
}

export function assertBlackBoxSessionInput(value: unknown): BlackBoxSessionInput {
  const root = assertPlainObject(value, 'blackBoxSession');
  assertNoUnexpectedKeys(
    root,
    new Set(['title', 'notes', 'startAt', 'endAt', 'eventIds', 'filters']),
    'blackBoxSession'
  );
  const title = assertNonEmptyString(root.title, 'blackBoxSession.title', 120);
  if (/[\x00-\x1f\x7f]/.test(title)) {
    throw new Error('Invalid blackBoxSession.title: control characters forbidden');
  }
  const notes =
    root.notes === undefined
      ? ''
      : assertBoundedString(root.notes, 'blackBoxSession.notes', 4000).trim();
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(notes)) {
    throw new Error('Invalid blackBoxSession.notes: control characters forbidden');
  }
  const startAt = assertIsoTimestamp(root.startAt, 'blackBoxSession.startAt');
  const endAt = assertIsoTimestamp(root.endAt, 'blackBoxSession.endAt');
  if (Date.parse(startAt) > Date.parse(endAt)) {
    throw new Error('Invalid blackBoxSession timestamps: startAt exceeds endAt');
  }
  if (!Array.isArray(root.eventIds) || root.eventIds.length > 100) {
    throw new Error('Invalid blackBoxSession.eventIds: expected up to 100 IDs');
  }
  const eventIds = root.eventIds.map((id, idx) =>
    assertId(id, `blackBoxSession.eventIds[${idx}]`)
  );
  const filters = assertBlackBoxSessionFilters(root.filters, 'blackBoxSession.filters');
  return { title, notes, startAt, endAt, eventIds, filters };
}

export function assertBlackBoxSessionUpdateInput(value: unknown): BlackBoxSessionUpdateInput {
  const root = assertPlainObject(value, 'blackBoxSessionUpdate');
  assertNoUnexpectedKeys(
    root,
    new Set(['id', 'title', 'notes', 'startAt', 'endAt', 'eventIds', 'filters']),
    'blackBoxSessionUpdate'
  );
  const id = assertId(root.id, 'blackBoxSessionUpdate.id');
  const out: BlackBoxSessionUpdateInput = { id };

  if (root.title !== undefined) {
    const title = assertNonEmptyString(root.title, 'blackBoxSessionUpdate.title', 120);
    if (/[\x00-\x1f\x7f]/.test(title)) {
      throw new Error('Invalid blackBoxSessionUpdate.title: control characters forbidden');
    }
    out.title = title;
  }
  if (root.notes !== undefined) {
    const notes = assertBoundedString(root.notes, 'blackBoxSessionUpdate.notes', 4000).trim();
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(notes)) {
      throw new Error('Invalid blackBoxSessionUpdate.notes: control characters forbidden');
    }
    out.notes = notes;
  }
  if (root.startAt !== undefined) {
    out.startAt = assertIsoTimestamp(root.startAt, 'blackBoxSessionUpdate.startAt');
  }
  if (root.endAt !== undefined) {
    out.endAt = assertIsoTimestamp(root.endAt, 'blackBoxSessionUpdate.endAt');
  }
  if (out.startAt && out.endAt && Date.parse(out.startAt) > Date.parse(out.endAt)) {
    throw new Error('Invalid blackBoxSessionUpdate timestamps: startAt exceeds endAt');
  }
  if (root.eventIds !== undefined) {
    if (!Array.isArray(root.eventIds) || root.eventIds.length > 100) {
      throw new Error('Invalid blackBoxSessionUpdate.eventIds: expected up to 100 IDs');
    }
    out.eventIds = root.eventIds.map((eid, idx) =>
      assertId(eid, `blackBoxSessionUpdate.eventIds[${idx}]`)
    );
  }
  if (root.filters !== undefined) {
    out.filters = assertBlackBoxSessionFilters(root.filters, 'blackBoxSessionUpdate.filters');
  }
  return out;
}

export function assertBlackBoxAiInvestigationRequest(value: unknown): BlackBoxAiInvestigationRequest {
  const root = assertPlainObject(value, 'blackBoxInvestigateAi');
  assertNoUnexpectedKeys(
    root,
    new Set(['question', 'startAt', 'endAt', 'selectedEventId', 'categories', 'useAi']),
    'blackBoxInvestigateAi'
  );
  const question = assertNonEmptyString(root.question, 'blackBoxInvestigateAi.question', 600);
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(question)) {
    throw new Error('Invalid blackBoxInvestigateAi.question: control characters forbidden');
  }
  const out: BlackBoxAiInvestigationRequest = { question };
  if (root.startAt !== undefined && root.startAt !== null && root.startAt !== '') {
    out.startAt = assertIsoTimestamp(root.startAt, 'blackBoxInvestigateAi.startAt');
  } else if (root.startAt === null) {
    out.startAt = null;
  }
  if (root.endAt !== undefined && root.endAt !== null && root.endAt !== '') {
    out.endAt = assertIsoTimestamp(root.endAt, 'blackBoxInvestigateAi.endAt');
  } else if (root.endAt === null) {
    out.endAt = null;
  }
  if (out.startAt && out.endAt && Date.parse(out.startAt) > Date.parse(out.endAt)) {
    throw new Error('Invalid blackBoxInvestigateAi timestamps: startAt exceeds endAt');
  }
  if (
    root.selectedEventId !== undefined &&
    root.selectedEventId !== null &&
    root.selectedEventId !== ''
  ) {
    out.selectedEventId = assertId(root.selectedEventId, 'blackBoxInvestigateAi.selectedEventId');
  } else if (root.selectedEventId === null) {
    out.selectedEventId = null;
  }
  if (root.categories !== undefined) {
    if (!Array.isArray(root.categories) || root.categories.length > 20) {
      throw new Error('Invalid blackBoxInvestigateAi.categories');
    }
    out.categories = root.categories.map((c, idx) =>
      assertEnumField(c, ALLOWED_BLACK_BOX_CATEGORIES, `blackBoxInvestigateAi.categories[${idx}]`)
    );
  }
  if (root.useAi !== undefined) {
    out.useAi = assertBooleanField(root.useAi, 'blackBoxInvestigateAi.useAi');
  }
  return out;
}

export function assertBlackBoxClearRequest(value: unknown): {
  confirmed: boolean;
  preserveSessions: boolean;
} {
  const root = assertPlainObject(value, 'blackBoxClear');
  assertNoUnexpectedKeys(root, new Set(['confirmed', 'preserveSessions']), 'blackBoxClear');
  const confirmed = assertBooleanField(root.confirmed, 'blackBoxClear.confirmed');
  const preserveSessions =
    root.preserveSessions === undefined
      ? true
      : assertBooleanField(root.preserveSessions, 'blackBoxClear.preserveSessions');
  return { confirmed, preserveSessions };
}

/* =====================================================================
 * PHASE 5 EXTENSION: SIMULATION CHAMBER VALIDATORS
 * ===================================================================== */

export const ALLOWED_SIMULATION_SCENARIO_TYPES = new Set<SimulationScenarioType>([
  'startup',
  'process',
  'storage',
  'hardware',
  'custom',
]);

export function assertSimulationScenarioType(value: unknown): SimulationScenarioType {
  return assertEnumField(value, ALLOWED_SIMULATION_SCENARIO_TYPES, 'simulationScenario.scenarioType');
}

export function assertSimulationScenarioInputs(value: unknown): SimulationScenarioInputs {
  const root = assertPlainObject(value, 'simulationScenarioInputs');
  assertNoUnexpectedKeys(
    root,
    new Set(['scenarioType', 'startup', 'process', 'storage', 'hardware', 'notes']),
    'simulationScenarioInputs'
  );
  const scenarioType = assertSimulationScenarioType(root.scenarioType);
  const out: SimulationScenarioInputs = { scenarioType };

  if (root.startup !== undefined && root.startup !== null) {
    const s = assertPlainObject(root.startup, 'simulationScenarioInputs.startup');
    assertNoUnexpectedKeys(s, new Set(['disableEntryIds']), 'simulationScenarioInputs.startup');
    if (!Array.isArray(s.disableEntryIds) || s.disableEntryIds.length > 100) {
      throw new Error(
        'Invalid simulationScenarioInputs.startup.disableEntryIds: expected up to 100 entries'
      );
    }
    out.startup = {
      disableEntryIds: s.disableEntryIds.map((id, idx) =>
        assertId(id, `simulationScenarioInputs.startup.disableEntryIds[${idx}]`)
      ),
    };
  }

  if (root.process !== undefined && root.process !== null) {
    const p = assertPlainObject(root.process, 'simulationScenarioInputs.process');
    assertNoUnexpectedKeys(p, new Set(['targetPids', 'targetNames']), 'simulationScenarioInputs.process');
    if (!Array.isArray(p.targetPids) || p.targetPids.length > 100) {
      throw new Error('Invalid simulationScenarioInputs.process.targetPids: expected up to 100 PIDs');
    }
    const targetPids = p.targetPids.map((pid) => assertProcessPid(pid));
    let targetNames: string[] | undefined;
    if (p.targetNames !== undefined) {
      if (!Array.isArray(p.targetNames) || p.targetNames.length > 100) {
        throw new Error('Invalid simulationScenarioInputs.process.targetNames');
      }
      targetNames = p.targetNames.map((name, idx) =>
        assertBoundedString(name, `simulationScenarioInputs.process.targetNames[${idx}]`, 120).trim()
      );
    }
    out.process = { targetPids, targetNames };
  }

  if (root.storage !== undefined && root.storage !== null) {
    const st = assertPlainObject(root.storage, 'simulationScenarioInputs.storage');
    assertNoUnexpectedKeys(
      st,
      new Set(['operation', 'targetVolume', 'freeBytes', 'destinationVolume', 'moveBytes']),
      'simulationScenarioInputs.storage'
    );
    if (st.operation !== 'free-space' && st.operation !== 'move-files') {
      throw new Error(
        'Invalid simulationScenarioInputs.storage.operation: expected "free-space" or "move-files"'
      );
    }
    const targetVolume = assertNonEmptyString(
      st.targetVolume,
      'simulationScenarioInputs.storage.targetVolume',
      32
    );
    if (!/^[a-zA-Z]:$/i.test(targetVolume) && !/^[a-zA-Z0-9_\-/\\]+$/i.test(targetVolume)) {
      throw new Error('Invalid simulationScenarioInputs.storage.targetVolume format');
    }
    const operation = st.operation;
    const item: SimulationScenarioInputs['storage'] = { operation, targetVolume };

    if (operation === 'free-space') {
      if (st.freeBytes !== undefined) {
        item.freeBytes = assertStrictIntInRange(
          st.freeBytes,
          'simulationScenarioInputs.storage.freeBytes',
          0,
          100 * 1024 ** 4
        );
      }
    } else {
      const destinationVolume = assertNonEmptyString(
        st.destinationVolume,
        'simulationScenarioInputs.storage.destinationVolume',
        32
      );
      item.destinationVolume = destinationVolume;
      if (st.moveBytes !== undefined) {
        item.moveBytes = assertStrictIntInRange(
          st.moveBytes,
          'simulationScenarioInputs.storage.moveBytes',
          0,
          100 * 1024 ** 4
        );
      }
    }
    out.storage = item;
  }

  if (root.hardware !== undefined && root.hardware !== null) {
    const hw = assertPlainObject(root.hardware, 'simulationScenarioInputs.hardware');
    assertNoUnexpectedKeys(
      hw,
      new Set(['targetMemoryBytes', 'targetPrimaryStorageBytes']),
      'simulationScenarioInputs.hardware'
    );
    const item: SimulationScenarioInputs['hardware'] = {};
    if (hw.targetMemoryBytes !== undefined) {
      item.targetMemoryBytes = assertStrictIntInRange(
        hw.targetMemoryBytes,
        'simulationScenarioInputs.hardware.targetMemoryBytes',
        1024 * 1024 * 1024,
        1024 * 1024 * 1024 * 1024
      );
    }
    if (hw.targetPrimaryStorageBytes !== undefined) {
      item.targetPrimaryStorageBytes = assertStrictIntInRange(
        hw.targetPrimaryStorageBytes,
        'simulationScenarioInputs.hardware.targetPrimaryStorageBytes',
        10 * 1024 ** 3,
        1000 * 1024 ** 4
      );
    }
    out.hardware = item;
  }

  if (root.notes !== undefined && root.notes !== null) {
    const notes = assertBoundedString(root.notes, 'simulationScenarioInputs.notes', 2000).trim();
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(notes)) {
      throw new Error('Invalid simulationScenarioInputs.notes: control characters forbidden');
    }
    out.notes = notes;
  }

  return out;
}

export function assertSimulationSaveScenarioInput(value: unknown): {
  title: string;
  description?: string;
  inputs: SimulationScenarioInputs;
} {
  const root = assertPlainObject(value, 'simulationSaveScenario');
  assertNoUnexpectedKeys(root, new Set(['title', 'description', 'inputs']), 'simulationSaveScenario');
  const title = assertNonEmptyString(root.title, 'simulationSaveScenario.title', 120).trim();
  if (/[\x00-\x1f\x7f]/.test(title)) {
    throw new Error('Invalid simulationSaveScenario.title: control characters forbidden');
  }
  let description: string | undefined;
  if (root.description !== undefined && root.description !== null) {
    description = assertBoundedString(root.description, 'simulationSaveScenario.description', 400).trim();
    if (/[\x00-\x1f\x7f]/.test(description)) {
      throw new Error('Invalid simulationSaveScenario.description: control characters forbidden');
    }
  }
  const inputs = assertSimulationScenarioInputs(root.inputs);
  return { title, description, inputs };
}

export function assertSimulationUpdateScenarioInput(value: unknown): {
  id: string;
  title?: string;
  description?: string;
} {
  const root = assertPlainObject(value, 'simulationUpdateScenario');
  assertNoUnexpectedKeys(root, new Set(['id', 'title', 'description']), 'simulationUpdateScenario');
  const id = assertId(root.id, 'simulationUpdateScenario.id');
  const out: { id: string; title?: string; description?: string } = { id };
  if (root.title !== undefined) {
    const title = assertNonEmptyString(root.title, 'simulationUpdateScenario.title', 120).trim();
    if (/[\x00-\x1f\x7f]/.test(title)) {
      throw new Error('Invalid simulationUpdateScenario.title: control characters forbidden');
    }
    out.title = title;
  }
  if (root.description !== undefined) {
    const desc = assertBoundedString(root.description, 'simulationUpdateScenario.description', 400).trim();
    if (/[\x00-\x1f\x7f]/.test(desc)) {
      throw new Error('Invalid simulationUpdateScenario.description: control characters forbidden');
    }
    out.description = desc;
  }
  return out;
}

export function assertSimulationCompareRequest(value: unknown): { scenarioIds: string[] } {
  const root = assertPlainObject(value, 'simulationCompareRequest');
  assertNoUnexpectedKeys(root, new Set(['scenarioIds']), 'simulationCompareRequest');
  if (
    !Array.isArray(root.scenarioIds) ||
    root.scenarioIds.length < 2 ||
    root.scenarioIds.length > 10
  ) {
    throw new Error(
      'Invalid simulationCompareRequest.scenarioIds: expected between 2 and 10 scenario IDs'
    );
  }
  const scenarioIds = root.scenarioIds.map((id, idx) =>
    assertId(id, `simulationCompareRequest.scenarioIds[${idx}]`)
  );
  return { scenarioIds };
}

export function assertSimulationExplainAiRequest(value: unknown): {
  scenarioId: string;
  userQuestion?: string;
} {
  const root = assertPlainObject(value, 'simulationExplainAiRequest');
  assertNoUnexpectedKeys(root, new Set(['scenarioId', 'userQuestion']), 'simulationExplainAiRequest');
  const scenarioId = assertId(root.scenarioId, 'simulationExplainAiRequest.scenarioId');
  let userQuestion: string | undefined;
  if (root.userQuestion !== undefined && root.userQuestion !== null) {
    userQuestion = assertBoundedString(
      root.userQuestion,
      'simulationExplainAiRequest.userQuestion',
      600
    ).trim();
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(userQuestion)) {
      throw new Error('Invalid simulationExplainAiRequest.userQuestion: control characters forbidden');
    }
  }
  return { scenarioId, userQuestion };
}
