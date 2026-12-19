import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_APP_SETTINGS, oracleClient } from '../../services/oracleClient';
import type {
  ActionResult,
  ActivityEntry,
  AppSettings,
  NavRouteId,
  NotificationEntry,
  SystemIdentity,
  SystemMetricSnapshot,
} from '../../types/oracle';

export interface ToastNotice {
  id: string;
  level: 'info' | 'success' | 'warning' | 'error';
  message: string;
}

interface OracleContextValue {
  ready: boolean;
  isElectron: boolean;
  activeRoute: NavRouteId;
  navigate: (route: NavRouteId) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (next: boolean) => void;
  assistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  notificationsOpen: boolean;
  setNotificationsOpen: (open: boolean) => void;
  settings: AppSettings;
  updateSettings: (updater: AppSettings | ((prev: AppSettings) => AppSettings)) => Promise<void>;
  resetAllLocalData: () => Promise<ActionResult>;
  identity: SystemIdentity;
  snapshot: SystemMetricSnapshot;
  refreshSnapshot: () => Promise<void>;
  activity: ActivityEntry[];
  refreshActivity: () => Promise<void>;
  clearActivity: () => Promise<void>;
  notifications: NotificationEntry[];
  unreadCount: number;
  pushNotification: (input: Pick<NotificationEntry, 'level' | 'title' | 'message'>) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  clearNotifications: () => Promise<void>;
  toast: ToastNotice | null;
  showToast: (message: string, level?: ToastNotice['level']) => void;
  dismissToast: () => void;
}

const FALLBACK_IDENTITY: SystemIdentity = {
  runtime: 'browser',
  platform: 'Browser Preview',
  osVersion: 'Windows desktop runtime not attached',
  hostname: 'Local Preview Session',
  arch: 'web',
  appVersion: '0.1.0-phase1',
  schemaVersion: 1,
};

const FALLBACK_SNAPSHOT: SystemMetricSnapshot = {
  available: false,
  capturedAt: null,
  cpu: { usagePercent: null, cores: null, model: null },
  memory: { usedBytes: null, totalBytes: null, usagePercent: null },
  storage: { usedBytes: null, totalBytes: null, usagePercent: null, volume: null },
  gpu: { name: null, driverVersion: null, available: false },
};

const OracleContext = createContext<OracleContextValue | null>(null);

export function OracleProvider({ children }: { children: ReactNode }) {
  const isElectron = oracleClient.isElectron();
  const [ready, setReady] = useState(false);
  const [activeRoute, setActiveRoute] = useState<NavRouteId>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);
  const [identity, setIdentity] = useState<SystemIdentity>(FALLBACK_IDENTITY);
  const [snapshot, setSnapshot] = useState<SystemMetricSnapshot>(FALLBACK_SNAPSHOT);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const showToast = useCallback((message: string, level: ToastNotice['level'] = 'info') => {
    setToast({ id: `${Date.now()}`, level, message });
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refreshActivity = useCallback(async () => {
    const rows = await oracleClient.activity.list(50);
    setActivity(rows);
  }, []);

  const refreshSnapshot = useCallback(async () => {
    const snap = await oracleClient.system.getSnapshot();
    setSnapshot(snap);
  }, []);

  useEffect(() => {
    let mounted = true;
    async function boot() {
      const [loadedSettings, loadedIdentity, loadedSnapshot, loadedActivity, loadedNotifications] =
        await Promise.all([
          oracleClient.settings.get(),
          oracleClient.system.getIdentity(),
          oracleClient.system.getSnapshot(),
          oracleClient.activity.list(50),
          oracleClient.notifications.list(),
        ]);
      if (!mounted) return;
      setSettings(loadedSettings);
      setSidebarCollapsed(loadedSettings.appearance.sidebarDefaultCollapsed);
      setActiveRoute(loadedSettings.application.defaultRoute || 'overview');
      setIdentity(loadedIdentity);
      setSnapshot(loadedSnapshot);
      setActivity(loadedActivity);
      setNotifications(loadedNotifications);
      setReady(true);
    }
    void boot();
    return () => {
      mounted = false;
    };
  }, []);

  // Apply theme, light/dark class, and accent CSS variables on <html>
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = settings.appearance.theme;
    root.dataset.accent = settings.appearance.accent;
    if (settings.appearance.theme === 'paper') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, [settings.appearance.theme, settings.appearance.accent]);

  // Listen to Electron tray navigation events
  useEffect(() => {
    return oracleClient.window.onNavigate((route) => {
      setActiveRoute(route);
    });
  }, []);

  // Optional native polling when running inside Electron
  useEffect(() => {
    if (!isElectron || !ready) return;
    const interval = Math.max(2000, settings.application.monitoringIntervalMs || 3000);
    const id = window.setInterval(() => {
      void refreshSnapshot();
    }, interval);
    return () => window.clearInterval(id);
  }, [isElectron, ready, settings.application.monitoringIntervalMs, refreshSnapshot]);

  // Keyboard shortcuts (Ctrl+K command bar, Ctrl+J contextual AI drawer)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        setAssistantOpen((prev) => !prev);
      } else if (event.key === 'Escape') {
        setCommandOpen(false);
        setNotificationsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const navigate = useCallback((route: NavRouteId) => {
    setActiveRoute(route);
    setNotificationsOpen(false);
    setCommandOpen(false);
  }, []);

  const updateSettings = useCallback(
    async (updater: AppSettings | ((prev: AppSettings) => AppSettings)) => {
      const next = typeof updater === 'function' ? updater(settings) : updater;
      const saved = await oracleClient.settings.update(next);
      setSettings(saved);
    },
    [settings]
  );

  const resetAllLocalData = useCallback(async () => {
    const result = await oracleClient.settings.resetAllLocalData();
    const freshSettings = await oracleClient.settings.get();
    setSettings(freshSettings);
    setSidebarCollapsed(freshSettings.appearance.sidebarDefaultCollapsed);
    setActivity([]);
    setNotifications([]);
    setActiveRoute('overview');
    showToast(result.message, 'success');
    return result;
  }, [showToast]);

  const clearActivity = useCallback(async () => {
    await oracleClient.activity.clear();
    setActivity([]);
    showToast('Activity history cleared.', 'info');
  }, [showToast]);

  const pushNotification = useCallback(
    async (input: Pick<NotificationEntry, 'level' | 'title' | 'message'>) => {
      const entry = await oracleClient.notifications.push(input);
      setNotifications((prev) => [entry, ...prev]);
    },
    []
  );

  const markAllNotificationsRead = useCallback(async () => {
    await oracleClient.notifications.markAllRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const clearNotifications = useCallback(async () => {
    await oracleClient.notifications.clear();
    setNotifications([]);
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const value = useMemo<OracleContextValue>(
    () => ({
      ready,
      isElectron,
      activeRoute,
      navigate,
      sidebarCollapsed,
      setSidebarCollapsed,
      assistantOpen,
      setAssistantOpen,
      commandOpen,
      setCommandOpen,
      notificationsOpen,
      setNotificationsOpen,
      settings,
      updateSettings,
      resetAllLocalData,
      identity,
      snapshot,
      refreshSnapshot,
      activity,
      refreshActivity,
      clearActivity,
      notifications,
      unreadCount,
      pushNotification,
      markAllNotificationsRead,
      clearNotifications,
      toast,
      showToast,
      dismissToast,
    }),
    [
      ready,
      isElectron,
      activeRoute,
      navigate,
      sidebarCollapsed,
      assistantOpen,
      commandOpen,
      notificationsOpen,
      settings,
      updateSettings,
      resetAllLocalData,
      identity,
      snapshot,
      refreshSnapshot,
      activity,
      refreshActivity,
      clearActivity,
      notifications,
      unreadCount,
      pushNotification,
      markAllNotificationsRead,
      clearNotifications,
      toast,
      showToast,
      dismissToast,
    ]
  );

  return <OracleContext.Provider value={value}>{children}</OracleContext.Provider>;
}

export function useOracle(): OracleContextValue {
  const ctx = useContext(OracleContext);
  if (!ctx) throw new Error('useOracle must be used inside OracleProvider');
  return ctx;
}
