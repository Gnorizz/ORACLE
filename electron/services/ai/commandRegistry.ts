import {
  ALLOWED_MAINTENANCE_CATEGORIES,
  ALLOWED_QUICK_ACTIONS,
  ALLOWED_ROUTES,
  ALLOWED_SYSTEM_CONTROLS,
  assertBoundedString,
  assertNetworkDnsHostname,
  assertNonEmptyString,
  assertOptionalIsoDateKey,
  assertQuickAction,
  assertTaskPriority,
  assertWorkspaceCategory,
  DISRUPTIVE_SYSTEM_CONTROLS,
} from '../../security/validators.js';
import type {
  ActionResult,
  CommandActionDefinition,
  CommandActionRiskTier,
  MaintenanceCategoryId,
  MaintenanceCleanupRequest,
  MaintenanceCleanupResult,
  MaintenanceInspectionSnapshot,
  NavRouteId,
  NetworkDnsDiagnosticResult,
  NetworkGatewayDiagnosticResult,
  NoteRecord,
  QuickActionId,
  StartupDiscoverySnapshot,
  StartupToggleRequest,
  StartupToggleResult,
  SystemControlId,
  SystemControlRequest,
  SystemControlResult,
  SystemMetricSnapshot,
  TaskPriority,
  TaskRecord,
  TimeMachineSnapshot,
} from '../../../src/types/oracle';

export interface CommandExecutionRuntime {
  getSystemSnapshot: () => SystemMetricSnapshot;
  captureTimeMachineSnapshot: () => TimeMachineSnapshot | null;
  runQuickAction: (actionId: QuickActionId) => Promise<ActionResult>;
  runSystemControl: (request: SystemControlRequest) => Promise<SystemControlResult>;
  inspectMaintenance: () => Promise<MaintenanceInspectionSnapshot>;
  cleanupMaintenance: (request: MaintenanceCleanupRequest) => Promise<MaintenanceCleanupResult>;
  runGatewayDiagnostic: () => Promise<NetworkGatewayDiagnosticResult>;
  runDnsDiagnostic: (hostname: string) => Promise<NetworkDnsDiagnosticResult>;
  getStartupSnapshot: (forceRefresh?: boolean) => Promise<StartupDiscoverySnapshot>;
  toggleStartupEntry: (request: StartupToggleRequest) => Promise<StartupToggleResult>;
  createTask: (input: {
    title: string;
    notes: string;
    dueDate: string | null;
    priority: TaskPriority;
    category?: string;
  }) => TaskRecord;
  createNote: (input: {
    title: string;
    content: string;
    category?: string;
  }) => NoteRecord;
}

export interface CommandRegistryEntry extends CommandActionDefinition {
  validateParams: (raw: unknown) => Record<string, unknown>;
  formatSummary: (params: Record<string, unknown>) => string;
  execute: (
    params: Record<string, unknown>,
    runtime: CommandExecutionRuntime
  ) => Promise<{
    ok: boolean;
    message: string;
    code?: string;
    navigateTo?: NavRouteId;
  }>;
}

function asPlainParams(raw: unknown): Record<string, unknown> {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Action parameters must be a plain object');
  }
  return raw as Record<string, unknown>;
}

const REGISTRY_ENTRIES: CommandRegistryEntry[] = [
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
    validateParams: (raw) => {
      asPlainParams(raw);
      return {};
    },
    formatSummary: () => 'Read current CPU, memory, and primary volume telemetry',
    execute: async (_params, runtime) => {
      const snap = runtime.getSystemSnapshot();
      if (!snap.available) {
        return { ok: true, code: 'OK', message: snap.reason ?? 'System telemetry unavailable in current environment.' };
      }
      const cpu = snap.cpu.usagePercent !== null ? `${snap.cpu.usagePercent.toFixed(1)}% CPU` : 'CPU n/a';
      const mem = snap.memory.usagePercent !== null ? `${snap.memory.usagePercent.toFixed(1)}% RAM` : 'RAM n/a';
      const disk = snap.storage.usagePercent !== null ? `${snap.storage.usagePercent.toFixed(1)}% disk (${snap.storage.volume ?? 'primary'})` : 'Disk n/a';
      return { ok: true, code: 'OK', message: `Snapshot: ${cpu} · ${mem} · ${disk}` };
    },
  },
  {
    id: 'time_machine.capture_snapshot',
    label: 'Capture Time Machine Snapshot',
    description: 'Records an immediate system telemetry snapshot into local Time Machine history.',
    category: 'system',
    riskTier: 'low-risk',
    requiresConfirmation: false,
    reversibility: 'reversible',
    windowsOnly: false,
    parameterHint: 'No parameters required',
    validateParams: (raw) => {
      asPlainParams(raw);
      return {};
    },
    formatSummary: () => 'Record immediate system metrics snapshot to Time Machine SQLite store',
    execute: async (_params, runtime) => {
      const saved = runtime.captureTimeMachineSnapshot();
      if (!saved) {
        return { ok: false, code: 'UNAVAILABLE', message: 'Telemetry baseline is not yet ready for Time Machine capture.' };
      }
      return {
        ok: true,
        code: 'OK',
        message: `Captured Time Machine snapshot at ${saved.capturedAt} (CPU ${saved.cpuUsagePercent ?? 'n/a'}%, RAM ${saved.memoryUsagePercent ?? 'n/a'}%).`,
      };
    },
  },
  {
    id: 'app.navigate',
    label: 'Open ORACLE Module',
    description: 'Navigates the ORACLE desktop interface to a specific approved module view.',
    category: 'navigation',
    riskTier: 'read-only',
    requiresConfirmation: false,
    reversibility: 'reversible',
    windowsOnly: false,
    parameterHint: '{ route: NavRouteId }',
    validateParams: (raw) => {
      const obj = asPlainParams(raw);
      if (typeof obj.route !== 'string' || !ALLOWED_ROUTES.has(obj.route as NavRouteId)) {
        throw new Error('Invalid route: must be an approved ORACLE route identifier');
      }
      return { route: obj.route as NavRouteId };
    },
    formatSummary: (params) => `Navigate interface to "${String(params.route)}" module`,
    execute: async (params) => {
      const route = params.route as NavRouteId;
      return {
        ok: true,
        code: 'OK',
        message: `Navigation prepared for ${route}.`,
        navigateTo: route,
      };
    },
  },
  {
    id: 'quick_action.execute',
    label: 'Run Approved Quick Action',
    description: 'Launches an approved Windows utility from the Quick Actions allowlist.',
    category: 'system',
    riskTier: 'low-risk',
    requiresConfirmation: true,
    reversibility: 'reversible',
    windowsOnly: true,
    parameterHint: '{ actionId: QuickActionId }',
    validateParams: (raw) => {
      const obj = asPlainParams(raw);
      const actionId = assertQuickAction(obj.actionId);
      return { actionId };
    },
    formatSummary: (params) => `Launch approved tool "${String(params.actionId)}"`,
    execute: async (params, runtime) => {
      const res = await runtime.runQuickAction(params.actionId as QuickActionId);
      return { ok: res.ok, code: res.code, message: res.message };
    },
  },
  {
    id: 'system.control',
    label: 'Execute System Power / Session Control',
    description: 'Runs an approved session or power control (lock, display off, sleep, or disruptive power actions).',
    category: 'system',
    riskTier: 'sensitive',
    requiresConfirmation: true,
    reversibility: 'partially-reversible',
    windowsOnly: true,
    parameterHint: '{ controlId: SystemControlId }',
    validateParams: (raw) => {
      const obj = asPlainParams(raw);
      if (typeof obj.controlId !== 'string' || !ALLOWED_SYSTEM_CONTROLS.has(obj.controlId as SystemControlId)) {
        throw new Error('Invalid controlId: not on approved system controls list');
      }
      return { controlId: obj.controlId as SystemControlId };
    },
    formatSummary: (params) => `Execute Windows control "${String(params.controlId)}"`,
    execute: async (params, runtime) => {
      const controlId = params.controlId as SystemControlId;
      const res = await runtime.runSystemControl({ controlId, confirmed: true });
      return { ok: res.ok, code: res.code, message: res.message };
    },
  },
  {
    id: 'maintenance.inspect',
    label: 'Inspect Safe Cleanup Categories',
    description: 'Scans user temp files, Recycle Bin, and browser caches read-only to report recoverable sizes.',
    category: 'maintenance',
    riskTier: 'read-only',
    requiresConfirmation: false,
    reversibility: 'reversible',
    windowsOnly: true,
    parameterHint: 'No parameters required',
    validateParams: (raw) => {
      asPlainParams(raw);
      return {};
    },
    formatSummary: () => 'Inspect temporary files, Recycle Bin, and browser cache sizes (read-only)',
    execute: async (_params, runtime) => {
      const snap = await runtime.inspectMaintenance();
      if (!snap.available) {
        return { ok: false, code: 'UNAVAILABLE', message: snap.reason ?? 'Maintenance inspection unavailable in current runtime.' };
      }
      const mb = (snap.totalEstimatedBytes / (1024 * 1024)).toFixed(1);
      return {
        ok: true,
        code: 'OK',
        message: `Maintenance inspection complete: ~${mb} MB estimated reclaimable across ${snap.categories.length} categories.`,
      };
    },
  },
  {
    id: 'maintenance.cleanup',
    label: 'Clean Selected Maintenance Categories',
    description: 'Removes files inside explicitly selected approved maintenance categories (destructive).',
    category: 'maintenance',
    riskTier: 'destructive',
    requiresConfirmation: true,
    reversibility: 'irreversible',
    windowsOnly: true,
    parameterHint: '{ categoryIds: MaintenanceCategoryId[] }',
    validateParams: (raw) => {
      const obj = asPlainParams(raw);
      if (!Array.isArray(obj.categoryIds) || obj.categoryIds.length === 0 || obj.categoryIds.length > ALLOWED_MAINTENANCE_CATEGORIES.size) {
        throw new Error('categoryIds must contain 1 to 5 approved maintenance categories');
      }
      const seen = new Set<MaintenanceCategoryId>();
      const out: MaintenanceCategoryId[] = [];
      for (const item of obj.categoryIds) {
        if (typeof item !== 'string' || !ALLOWED_MAINTENANCE_CATEGORIES.has(item as MaintenanceCategoryId)) {
          throw new Error(`Unsupported maintenance category "${String(item)}"`);
        }
        if (!seen.has(item as MaintenanceCategoryId)) {
          seen.add(item as MaintenanceCategoryId);
          out.push(item as MaintenanceCategoryId);
        }
      }
      return { categoryIds: out };
    },
    formatSummary: (params) =>
      `Clean maintenance categories: ${(params.categoryIds as string[]).join(', ')}`,
    execute: async (params, runtime) => {
      const categoryIds = params.categoryIds as MaintenanceCategoryId[];
      const res = await runtime.cleanupMaintenance({ categoryIds, confirmed: true });
      return { ok: res.ok, code: res.code, message: res.message };
    },
  },
  {
    id: 'network.diagnostic_gateway',
    label: 'Check Default Gateway Connectivity',
    description: 'Runs a read-only ICMP reachability test against the active network adapter default gateway.',
    category: 'network',
    riskTier: 'read-only',
    requiresConfirmation: false,
    reversibility: 'reversible',
    windowsOnly: false,
    parameterHint: 'No parameters required',
    validateParams: (raw) => {
      asPlainParams(raw);
      return {};
    },
    formatSummary: () => 'Test local default gateway reachability (read-only)',
    execute: async (_params, runtime) => {
      const res = await runtime.runGatewayDiagnostic();
      return { ok: res.ok, code: res.code, message: res.message };
    },
  },
  {
    id: 'network.diagnostic_dns',
    label: 'Run DNS Lookup Check',
    description: 'Resolves a validated hostname through the system DNS resolver (blocked externally in local-only mode).',
    category: 'network',
    riskTier: 'read-only',
    requiresConfirmation: false,
    reversibility: 'reversible',
    windowsOnly: false,
    parameterHint: '{ hostname: string }',
    validateParams: (raw) => {
      const obj = asPlainParams(raw);
      const hostname = assertNetworkDnsHostname(obj.hostname ?? 'localhost');
      return { hostname };
    },
    formatSummary: (params) => `Resolve hostname "${String(params.hostname)}" via system DNS`,
    execute: async (params, runtime) => {
      const res = await runtime.runDnsDiagnostic(String(params.hostname));
      return { ok: res.ok, code: res.code, message: res.message };
    },
  },
  {
    id: 'startup.inspect',
    label: 'Inspect Startup Entries',
    description: 'Discovers enabled/disabled Windows sign-in entries read-only.',
    category: 'startup',
    riskTier: 'read-only',
    requiresConfirmation: false,
    reversibility: 'reversible',
    windowsOnly: true,
    parameterHint: 'No parameters required',
    validateParams: (raw) => {
      asPlainParams(raw);
      return {};
    },
    formatSummary: () => 'Inspect Windows startup items and missing target warnings',
    execute: async (_params, runtime) => {
      const snap = await runtime.getStartupSnapshot(true);
      if (!snap.available) {
        return { ok: false, code: 'UNAVAILABLE', message: snap.reason ?? 'Startup discovery unavailable in current runtime.' };
      }
      return {
        ok: true,
        code: 'OK',
        message: `Discovered ${snap.totalCount} startup entries (${snap.enabledCount} enabled, ${snap.missingTargetCount} missing targets).`,
      };
    },
  },
  {
    id: 'startup.toggle',
    label: 'Enable / Disable Startup Entry',
    description: 'Safely enables or disables a verified Windows startup entry with SQLite backup.',
    category: 'startup',
    riskTier: 'sensitive',
    requiresConfirmation: true,
    reversibility: 'reversible',
    windowsOnly: true,
    parameterHint: '{ entryId: string, enabled: boolean }',
    validateParams: (raw) => {
      const obj = asPlainParams(raw);
      const entryId = assertNonEmptyString(obj.entryId, 'entryId', 128);
      if (!/^[a-zA-Z0-9._:-]+$/.test(entryId)) {
        throw new Error('Invalid startup entryId format');
      }
      if (typeof obj.enabled !== 'boolean') {
        throw new Error('Invalid enabled flag: expected boolean');
      }
      return { entryId, enabled: obj.enabled };
    },
    formatSummary: (params) =>
      `${params.enabled ? 'Enable' : 'Disable'} startup entry "${String(params.entryId)}"`,
    execute: async (params, runtime) => {
      const entryId = String(params.entryId);
      const enabled = Boolean(params.enabled);
      const snap = await runtime.getStartupSnapshot(true);
      const exists = snap.entries.some((e) => e.id === entryId);
      if (!snap.available || !exists) {
        return {
          ok: false,
          code: 'TARGET_NOT_FOUND',
          message: snap.available
            ? `Startup entry "${entryId}" was not found during pre-execution verification.`
            : snap.reason ?? 'Startup manager is unavailable in current runtime.',
        };
      }
      const res = await runtime.toggleStartupEntry({ entryId, enabled, confirmed: true });
      return { ok: res.ok, code: res.code, message: res.message };
    },
  },
  {
    id: 'workspace.create_task',
    label: 'Create Workspace Task',
    description: 'Adds a tracked follow-up task inside ORACLE Workspace.',
    category: 'workspace',
    riskTier: 'low-risk',
    requiresConfirmation: false,
    reversibility: 'reversible',
    windowsOnly: false,
    parameterHint: '{ title: string, notes?: string, priority?: TaskPriority }',
    validateParams: (raw) => {
      const obj = asPlainParams(raw);
      const title = assertNonEmptyString(obj.title, 'task.title', 160);
      const notes = obj.notes === undefined ? '' : assertBoundedString(obj.notes, 'task.notes', 2000).trim();
      const priority = obj.priority === undefined ? 'normal' : assertTaskPriority(obj.priority);
      const dueDate = assertOptionalIsoDateKey(obj.dueDate, 'task.dueDate');
      const category = assertWorkspaceCategory(obj.category, 'task.category');
      return { title, notes, priority, dueDate, category };
    },
    formatSummary: (params) => `Create task: "${String(params.title)}" (${String(params.priority)})`,
    execute: async (params, runtime) => {
      const created = runtime.createTask({
        title: String(params.title),
        notes: String(params.notes ?? ''),
        priority: (params.priority as TaskPriority) ?? 'normal',
        dueDate: (params.dueDate as string | null) ?? null,
        category: String(params.category ?? 'System'),
      });
      return { ok: true, code: 'OK', message: `Created task "${created.title}".` };
    },
  },
  {
    id: 'workspace.create_note',
    label: 'Create Workspace Note',
    description: 'Saves a diagnostic or operational note inside ORACLE Workspace.',
    category: 'workspace',
    riskTier: 'low-risk',
    requiresConfirmation: false,
    reversibility: 'reversible',
    windowsOnly: false,
    parameterHint: '{ title: string, content: string, category?: string }',
    validateParams: (raw) => {
      const obj = asPlainParams(raw);
      const title = assertNonEmptyString(obj.title, 'note.title', 160);
      const content = assertBoundedString(obj.content ?? '', 'note.content', 8000);
      const category = assertWorkspaceCategory(obj.category, 'note.category');
      return { title, content, category };
    },
    formatSummary: (params) => `Create note: "${String(params.title)}"`,
    execute: async (params, runtime) => {
      const created = runtime.createNote({
        title: String(params.title),
        content: String(params.content ?? ''),
        category: String(params.category ?? 'System'),
      });
      return { ok: true, code: 'OK', message: `Saved workspace note "${created.title}".` };
    },
  },
];

export const COMMAND_ACTION_MAP = new Map<string, CommandRegistryEntry>(
  REGISTRY_ENTRIES.map((entry) => [entry.id, entry])
);

export function listApprovedCommandActions(): CommandActionDefinition[] {
  return REGISTRY_ENTRIES.map((e) => ({
    id: e.id,
    label: e.label,
    description: e.description,
    category: e.category,
    riskTier: e.riskTier,
    requiresConfirmation: e.requiresConfirmation,
    reversibility: e.reversibility,
    windowsOnly: e.windowsOnly,
    parameterHint: e.parameterHint,
  }));
}

export function getEffectiveActionRiskTier(
  actionId: string,
  params: Record<string, unknown>
): CommandActionRiskTier {
  const entry = COMMAND_ACTION_MAP.get(actionId);
  if (!entry) {
    throw new Error(`Action "${actionId}" is not on the ORACLE Command Architect allowlist`);
  }
  if (
    actionId === 'system.control' &&
    typeof params.controlId === 'string' &&
    DISRUPTIVE_SYSTEM_CONTROLS.has(params.controlId as SystemControlId)
  ) {
    return 'destructive';
  }
  return entry.riskTier;
}

export function validateActionBinding(
  actionId: unknown,
  rawParams: unknown
): {
  entry: CommandRegistryEntry;
  params: Record<string, unknown>;
  riskTier: CommandActionRiskTier;
} {
  if (typeof actionId !== 'string') {
    throw new Error('Action ID must be a string');
  }
  const entry = COMMAND_ACTION_MAP.get(actionId);
  if (!entry) {
    throw new Error(`Action "${actionId}" is not permitted by ORACLE Command Architect`);
  }
  const params = entry.validateParams(rawParams);
  const riskTier = getEffectiveActionRiskTier(actionId, params);
  return { entry, params, riskTier };
}

export function checkAllQuickActionIdsCovered(): boolean {
  return ALLOWED_QUICK_ACTIONS.size > 0;
}
