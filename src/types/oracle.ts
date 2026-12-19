export type NavRouteId =
  | 'overview'
  | 'applications'
  | 'storage'
  | 'processes'
  | 'network'
  | 'files'
  | 'startup'
  | 'system'
  | 'workspace'
  | 'oracle-ai'
  | 'settings';

export type ThemeMode = 'obsidian' | 'slate' | 'paper';
export type AccentPreset = 'gold' | 'bronze' | 'steel' | 'sage';
export type InterfaceDensity = 'comfortable' | 'compact';
export type CloseBehaviour = 'tray' | 'exit';
export type AIProviderId = 'none' | 'gemini' | 'local';
export type TaskPriority = 'low' | 'normal' | 'high';
export type ActivityCategory = 'system' | 'workspace' | 'ai' | 'settings' | 'action';

export type QuickActionId =
  | 'open-task-manager'
  | 'open-downloads'
  | 'open-windows-settings'
  | 'open-device-manager';

export interface QuickActionConfig {
  id: QuickActionId;
  label: string;
  description: string;
  enabled: boolean;
  windowsOnly: boolean;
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
  createdAt: string;
  updatedAt: string;
}

export interface TaskRecord {
  id: string;
  title: string;
  notes: string;
  completed: boolean;
  dueDate: string | null;
  priority: TaskPriority;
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
    runQuickAction: (actionId: QuickActionId) => Promise<ActionResult>;
    setStartWithWindows: (enabled: boolean) => Promise<ActionResult>;
    openExternalSafe: (url: string) => Promise<ActionResult>;
  };
  settings: {
    get: () => Promise<AppSettings>;
    update: (next: AppSettings) => Promise<AppSettings>;
    resetAllLocalData: () => Promise<ActionResult>;
  };
  notes: {
    list: () => Promise<NoteRecord[]>;
    create: (input: Pick<NoteRecord, 'title' | 'content'>) => Promise<NoteRecord>;
    update: (input: Pick<NoteRecord, 'id' | 'title' | 'content'>) => Promise<NoteRecord>;
    remove: (id: string) => Promise<void>;
  };
  tasks: {
    list: () => Promise<TaskRecord[]>;
    create: (input: Pick<TaskRecord, 'title' | 'notes' | 'dueDate' | 'priority'>) => Promise<TaskRecord>;
    update: (input: Partial<Omit<TaskRecord, 'createdAt' | 'updatedAt'>> & { id: string }) => Promise<TaskRecord>;
    remove: (id: string) => Promise<void>;
  };
  conversations: {
    list: () => Promise<ConversationRecord[]>;
    create: (title: string) => Promise<ConversationRecord>;
    getMessages: (conversationId: string) => Promise<ConversationMessage[]>;
    addMessage: (input: Pick<ConversationMessage, 'conversationId' | 'role' | 'content'>) => Promise<ConversationMessage>;
    clearMessages: (conversationId: string) => Promise<void>;
    remove: (conversationId: string) => Promise<void>;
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
  };
}

declare global {
  interface Window {
    oracleAPI?: OracleAPI;
  }
}
