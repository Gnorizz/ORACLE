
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
  assertBoundedString,
  assertId,
  assertNonEmptyString,
  assertQuickAction,
  assertSafeExternalUrl,
  assertTaskPriority,
} from '../../security/validators.js';
import { AISecretStore, dispatchProviderMessage } from '../../services/ai/provider.js';
import { showNativeNotification } from '../../services/notifications/index.js';
import {
  executeAllowlistedQuickAction,
  getSystemIdentity,
  getSystemMetricSnapshot,
} from '../../services/system/index.js';
import type { OracleLogger } from '../logger';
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
  windowController: WindowController;
  secretStore: AISecretStore;
  logger: OracleLogger;
}): void {
  const { db, windowController, secretStore, logger } = deps;

  const getMergedSettings = (): AppSettings => {
    const stored = db.settings.get(DEFAULT_SETTINGS);
    return {
      ...stored,
      ai: {
        ...stored.ai,
        hasStoredApiKey: secretStore.hasKey(),
      },
    };
  };

  // Window controls
  ipcMain.handle('oracle:window-minimise', () => {
    windowController.window.minimize();
  });

  ipcMain.handle('oracle:window-toggle-maximise', () => {
    if (windowController.window.isMaximized()) {
      windowController.window.unmaximize();
      return false;
    }
    windowController.window.maximize();
    return true;
  });

  ipcMain.handle('oracle:window-close', () => {
    windowController.window.close();
  });

  ipcMain.handle('oracle:window-get-state', () => ({
    isMaximised: windowController.window.isMaximized(),
    isMinimised: windowController.window.isMinimized(),
  }));

  // System information & allowlisted actions
  ipcMain.handle('oracle:system-identity', () =>
    getSystemIdentity(app.getVersion(), db.schemaVersion)
  );

  ipcMain.handle('oracle:system-snapshot', () => getSystemMetricSnapshot());

  ipcMain.handle('oracle:system-quick-action', async (_event, rawActionId: unknown) => {
    const actionId = assertQuickAction(rawActionId);
    const result = await executeAllowlistedQuickAction(actionId);
    logger.info('system', `Quick action ${actionId}: ${result.ok ? 'ok' : result.code}`);
    db.activity.append({
      category: 'action',
      title: `Quick action: ${actionId}`,
      detail: result.message,
    });
    return result;
  });

  ipcMain.handle('oracle:system-set-startup', (_event, enabled: unknown) => {
    if (typeof enabled !== 'boolean') {
      throw new Error('Expected boolean for startup toggle');
    }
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

  ipcMain.handle('oracle:open-external-safe', async (_event, rawUrl: unknown) => {
    const safeUrl = assertSafeExternalUrl(rawUrl);
    await shell.openExternal(safeUrl);
    return { ok: true, message: 'Opened link in default browser.' };
  });

  // Settings
  ipcMain.handle('oracle:settings-get', () => getMergedSettings());

  ipcMain.handle('oracle:settings-update', (_event, next: AppSettings) => {
    const current = getMergedSettings();
    const merged: AppSettings = {
      ...current,
      ...next,
      ai: {
        ...current.ai,
        ...next.ai,
        hasStoredApiKey: secretStore.hasKey(),
      },
    };
    return db.settings.set(merged);
  });

  ipcMain.handle('oracle:settings-reset-all', () => {
    db.settings.resetAll();
    secretStore.clearKey();
    applyStartWithWindows(false);
    logger.warn('privacy', 'All local ORACLE data was reset by user request');
    return { ok: true, message: 'All local data has been reset.' };
  });

  // Notes
  ipcMain.handle('oracle:notes-list', () => db.notes.list());
  ipcMain.handle('oracle:notes-create', (_event, raw: { title: unknown; content: unknown }) => {
    const title = assertNonEmptyString(raw.title, 'note title', 200);
    const content = assertBoundedString(raw.content, 'note content', 50000);
    const created = db.notes.create({ title, content });
    db.activity.append({ category: 'workspace', title: 'Note created', detail: created.title });
    return created;
  });
  ipcMain.handle('oracle:notes-update', (_event, raw: { id: unknown; title: unknown; content: unknown }) => {
    const id = assertId(raw.id, 'note id');
    const title = assertNonEmptyString(raw.title, 'note title', 200);
    const content = assertBoundedString(raw.content, 'note content', 50000);
    return db.notes.update({ id, title, content });
  });
  ipcMain.handle('oracle:notes-remove', (_event, rawId: unknown) => {
    const id = assertId(rawId, 'note id');
    db.notes.remove(id);
    db.activity.append({ category: 'workspace', title: 'Note deleted', detail: `Removed note ${id.slice(0, 8)}` });
  });

  // Tasks
  ipcMain.handle('oracle:tasks-list', () => db.tasks.list());
  ipcMain.handle(
    'oracle:tasks-create',
    (_event, raw: { title: unknown; notes: unknown; dueDate: unknown; priority: unknown }) => {
      const title = assertNonEmptyString(raw.title, 'task title', 240);
      const notes = assertBoundedString(raw.notes ?? '', 'task notes', 10000);
      const dueDate = raw.dueDate === null || raw.dueDate === '' ? null : assertNonEmptyString(raw.dueDate, 'due date', 40);
      const priority = assertTaskPriority(raw.priority ?? 'normal');
      const created = db.tasks.create({ title, notes, dueDate, priority });
      db.activity.append({ category: 'workspace', title: 'Task added', detail: created.title });
      return created;
    }
  );
  ipcMain.handle('oracle:tasks-update', (_event, raw: Partial<TaskRecord> & { id: unknown }) => {
    const id = assertId(raw.id, 'task id');
    const patch: Partial<Omit<TaskRecord, 'createdAt' | 'updatedAt'>> & { id: string } = { id };
    if (raw.title !== undefined) patch.title = assertNonEmptyString(raw.title, 'task title', 240);
    if (raw.notes !== undefined) patch.notes = assertBoundedString(raw.notes, 'task notes', 10000);
    if (raw.completed !== undefined) {
      if (typeof raw.completed !== 'boolean') throw new Error('Invalid completed flag');
      patch.completed = raw.completed;
    }
    if (raw.dueDate !== undefined) {
      patch.dueDate = raw.dueDate === null || raw.dueDate === '' ? null : assertNonEmptyString(raw.dueDate, 'due date', 40);
    }
    if (raw.priority !== undefined) patch.priority = assertTaskPriority(raw.priority);
    return db.tasks.update(patch);
  });
  ipcMain.handle('oracle:tasks-remove', (_event, rawId: unknown) => {
    const id = assertId(rawId, 'task id');
    db.tasks.remove(id);
    db.activity.append({ category: 'workspace', title: 'Task deleted', detail: `Removed task ${id.slice(0, 8)}` });
  });

  // Conversations
  ipcMain.handle('oracle:conversations-list', () => db.conversations.list());
  ipcMain.handle('oracle:conversations-create', (_event, rawTitle: unknown) => {
    const title = assertNonEmptyString(rawTitle, 'conversation title', 160);
    const settings = getMergedSettings();
    return db.conversations.create(title, settings.ai.provider, settings.ai.model);
  });
  ipcMain.handle('oracle:conversations-messages', (_event, rawId: unknown) =>
    db.conversations.getMessages(assertId(rawId, 'conversation id'))
  );
  ipcMain.handle(
    'oracle:conversations-add-message',
    (_event, raw: { conversationId: unknown; role: unknown; content: unknown }) => {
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
    }
  );
  ipcMain.handle('oracle:conversations-clear-messages', (_event, rawId: unknown) => {
    db.conversations.clearMessages(assertId(rawId, 'conversation id'));
  });
  ipcMain.handle('oracle:conversations-remove', (_event, rawId: unknown) => {
    db.conversations.remove(assertId(rawId, 'conversation id'));
  });

  // Activity & Notifications
  ipcMain.handle('oracle:activity-list', (_event, limit?: unknown) =>
    db.activity.list(typeof limit === 'number' ? limit : 50)
  );
  ipcMain.handle(
    'oracle:activity-append',
    (_event, raw: { category: unknown; title: unknown; detail: unknown }) =>
      db.activity.append({
        category: assertActivityCategory(raw.category),
        title: assertNonEmptyString(raw.title, 'activity title', 160),
        detail: assertBoundedString(raw.detail ?? '', 'activity detail', 400),
      })
  );
  ipcMain.handle('oracle:activity-clear', () => db.activity.clear());

  ipcMain.handle('oracle:notifications-list', () => db.notifications.list());
  ipcMain.handle(
    'oracle:notifications-push',
    (_event, raw: { level: unknown; title: unknown; message: unknown }) => {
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
    }
  );
  ipcMain.handle('oracle:notifications-mark-all-read', () => db.notifications.markAllRead());
  ipcMain.handle('oracle:notifications-clear', () => db.notifications.clear());

  // AI Configuration & Guarded Dispatch
  ipcMain.handle('oracle:ai-update-config', (_event, raw: AIConfigUpdateInput) => {
    const provider = assertAIProvider(raw.provider);
    const model = assertBoundedString(raw.model, 'model', 120).trim();
    const localEndpoint = assertBoundedString(raw.localEndpoint, 'local endpoint', 300).trim();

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
    return updated.ai;
  });

  ipcMain.handle('oracle:ai-send-message', async (_event, rawId: unknown, rawPrompt: unknown) => {
    const conversationId = assertId(rawId, 'conversation id');
    const prompt = assertNonEmptyString(rawPrompt, 'prompt', 8000);
    const settings = getMergedSettings();

    const result = await dispatchProviderMessage({
      provider: settings.ai.provider,
      model: settings.ai.model,
      localEndpoint: settings.ai.localEndpoint,
      prompt,
      secretStore,
    });

    if (!result.ok) {
      db.conversations.addMessage({
        conversationId,
        role: 'system',
        content: result.message,
      });
    }
    return result;
  });
}
