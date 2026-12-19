import { contextBridge, ipcRenderer } from 'electron';
import type { NavRouteId, OracleAPI, WindowState } from '../../src/types/oracle';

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
    runQuickAction: (actionId) => ipcRenderer.invoke('oracle:system-quick-action', actionId),
    setStartWithWindows: (enabled) => ipcRenderer.invoke('oracle:system-set-startup', enabled),
    openExternalSafe: (url) => ipcRenderer.invoke('oracle:open-external-safe', url),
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
    getMessages: (conversationId) => ipcRenderer.invoke('oracle:conversations-messages', conversationId),
    addMessage: (input) => ipcRenderer.invoke('oracle:conversations-add-message', input),
    clearMessages: (conversationId) => ipcRenderer.invoke('oracle:conversations-clear-messages', conversationId),
    remove: (conversationId) => ipcRenderer.invoke('oracle:conversations-remove', conversationId),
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
  },
};

contextBridge.exposeInMainWorld('oracleAPI', api);
