import type {
  ActionResult,
  ActivityEntry,
  AIConfigUpdateInput,
  AppSettings,
  ConversationMessage,
  ConversationRecord,
  NavRouteId,
  NoteRecord,
  NotificationEntry,
  QuickActionId,
  SystemIdentity,
  SystemMetricSnapshot,
  TaskRecord,
  ValidatedAIActionDescriptor,
  WindowState,
} from '../types/oracle';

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
  activity: 'oracle.activity.v1',
  notifications: 'oracle.notifications.v1',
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
      const notes = readLocal<NoteRecord[]>(STORAGE_KEYS.notes, []);
      return [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },
    async create(input: Pick<NoteRecord, 'title' | 'content'>): Promise<NoteRecord> {
      if (window.oracleAPI) return window.oracleAPI.notes.create(input);
      const now = new Date().toISOString();
      const record: NoteRecord = { id: makeId(), title: input.title.trim(), content: input.content, createdAt: now, updatedAt: now };
      const all = readLocal<NoteRecord[]>(STORAGE_KEYS.notes, []);
      writeLocal(STORAGE_KEYS.notes, [record, ...all]);
      await oracleClient.activity.append({ category: 'workspace', title: 'Note created', detail: record.title });
      return record;
    },
    async update(input: Pick<NoteRecord, 'id' | 'title' | 'content'>): Promise<NoteRecord> {
      if (window.oracleAPI) return window.oracleAPI.notes.update(input);
      const all = readLocal<NoteRecord[]>(STORAGE_KEYS.notes, []);
      const idx = all.findIndex((n) => n.id === input.id);
      if (idx === -1) throw new Error('Note not found');
      const updated: NoteRecord = { ...all[idx], title: input.title.trim(), content: input.content, updatedAt: new Date().toISOString() };
      all[idx] = updated;
      writeLocal(STORAGE_KEYS.notes, all);
      return updated;
    },
    async remove(id: string): Promise<void> {
      if (window.oracleAPI) return window.oracleAPI.notes.remove(id);
      const all = readLocal<NoteRecord[]>(STORAGE_KEYS.notes, []);
      const target = all.find((n) => n.id === id);
      writeLocal(STORAGE_KEYS.notes, all.filter((n) => n.id !== id));
      await oracleClient.activity.append({ category: 'workspace', title: 'Note deleted', detail: target?.title ?? 'Removed note' });
    },
  },

  tasks: {
    async list(): Promise<TaskRecord[]> {
      if (window.oracleAPI) return window.oracleAPI.tasks.list();
      const tasks = readLocal<TaskRecord[]>(STORAGE_KEYS.tasks, []);
      return [...tasks].sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const aDue = a.dueDate ?? '9999-12-31';
        const bDue = b.dueDate ?? '9999-12-31';
        if (aDue !== bDue) return aDue.localeCompare(bDue);
        return b.updatedAt.localeCompare(a.updatedAt);
      });
    },
    async create(input: Pick<TaskRecord, 'title' | 'notes' | 'dueDate' | 'priority'>): Promise<TaskRecord> {
      if (window.oracleAPI) return window.oracleAPI.tasks.create(input);
      const now = new Date().toISOString();
      const record: TaskRecord = {
        id: makeId(),
        title: input.title.trim(),
        notes: input.notes,
        completed: false,
        dueDate: input.dueDate,
        priority: input.priority,
        createdAt: now,
        updatedAt: now,
      };
      const all = readLocal<TaskRecord[]>(STORAGE_KEYS.tasks, []);
      writeLocal(STORAGE_KEYS.tasks, [record, ...all]);
      await oracleClient.activity.append({ category: 'workspace', title: 'Task added', detail: record.title });
      return record;
    },
    async update(input: Partial<Omit<TaskRecord, 'createdAt' | 'updatedAt'>> & { id: string }): Promise<TaskRecord> {
      if (window.oracleAPI) return window.oracleAPI.tasks.update(input);
      const all = readLocal<TaskRecord[]>(STORAGE_KEYS.tasks, []);
      const idx = all.findIndex((t) => t.id === input.id);
      if (idx === -1) throw new Error('Task not found');
      const prev = all[idx];
      const updated: TaskRecord = {
        ...prev,
        ...input,
        updatedAt: new Date().toISOString(),
      };
      all[idx] = updated;
      writeLocal(STORAGE_KEYS.tasks, all);
      if (input.completed !== undefined && input.completed !== prev.completed) {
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
      const all = readLocal<TaskRecord[]>(STORAGE_KEYS.tasks, []);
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
  },
};
