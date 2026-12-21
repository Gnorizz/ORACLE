import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_APP_SETTINGS, oracleClient } from '../../services/oracleClient';
import { NetworkRequestCoordinator } from './networkPolling';
import type {
  ActionResult,
  ActivityEntry,
  AppSettings,
  BlackBoxNavigationContext,
  ContextualAssistanceSnapshot,
  NavRouteId,
  NetworkSnapshot,
  NetworkThroughputHistory,
  NotificationEntry,
  OracleAiNavigationContext,
  ProcessesNavigationContext,
  SimulationNavigationContext,
  StorageNavigationContext,
  SystemAlertSummary,
  SystemAlertThresholds,
  SystemHardwareProfile,
  SystemIdentity,
  SystemMetricSnapshot,
  SystemTelemetryHistory,
  SystemTelemetryState,
  TelemetryWindow,
} from '../../types/oracle';
import { getNavItem } from '../router';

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
  processesNavContext: ProcessesNavigationContext | null;
  openProcessesWithContext: (
    context: Omit<ProcessesNavigationContext, 'requestedAt'>
  ) => void;
  clearProcessesNavContext: () => void;
  storageNavContext: StorageNavigationContext | null;
  openStorageWithContext: (
    context: Omit<StorageNavigationContext, 'requestedAt'>
  ) => void;
  clearStorageNavContext: () => void;
  oracleAiNavContext: OracleAiNavigationContext | null;
  openOracleAiWithContext: (
    context: Omit<OracleAiNavigationContext, 'requestedAt'>
  ) => void;
  clearOracleAiNavContext: () => void;
  blackBoxNavContext: BlackBoxNavigationContext | null;
  openBlackBoxWithContext: (
    context: Omit<BlackBoxNavigationContext, 'requestedAt'>
  ) => void;
  clearBlackBoxNavContext: () => void;
  simulationNavContext: SimulationNavigationContext | null;
  openSimulationWithContext: (
    context: Omit<SimulationNavigationContext, 'requestedAt'>
  ) => void;
  clearSimulationNavContext: () => void;
  buildModuleContextSnapshot: () => ContextualAssistanceSnapshot;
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
  hardwareProfile: SystemHardwareProfile | null;
  hardwareLoading: boolean;
  hardwareError: string | null;
  refreshHardwareProfile: () => Promise<void>;
  telemetryWindow: TelemetryWindow;
  setTelemetryWindow: (window: TelemetryWindow) => Promise<void>;
  telemetryState: SystemTelemetryState | null;
  telemetryHistory: SystemTelemetryHistory | null;
  telemetryLoading: boolean;
  telemetryError: string | null;
  alertsState: SystemAlertSummary | null;
  alertsLoading: boolean;
  alertsError: string | null;
  refreshSystemLive: (windowOverride?: TelemetryWindow) => Promise<void>;
  networkSnapshot: NetworkSnapshot | null;
  networkHistory: NetworkThroughputHistory | null;
  networkWindow: TelemetryWindow;
  networkAdapterId: string;
  networkLoading: boolean;
  networkError: string | null;
  setNetworkWindow: (window: TelemetryWindow) => Promise<void>;
  setNetworkAdapterId: (adapterId: string) => Promise<void>;
  refreshNetworkLive: (opts?: {
    windowOverride?: TelemetryWindow;
    adapterIdOverride?: string;
    includeHistory?: boolean;
    force?: boolean;
  }) => Promise<void>;
  acknowledgeSystemAlert: (alertId: string) => Promise<ActionResult>;
  dismissSystemAlert: (alertId: string) => Promise<ActionResult>;
  updateSystemAlertThresholds: (
    patch: Partial<SystemAlertThresholds>
  ) => Promise<SystemAlertThresholds>;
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
  const [baseSnapshot, setBaseSnapshot] = useState<SystemMetricSnapshot>(FALLBACK_SNAPSHOT);
  const [hardwareProfile, setHardwareProfile] = useState<SystemHardwareProfile | null>(null);
  const [hardwareLoading, setHardwareLoading] = useState<boolean>(true);
  const [hardwareError, setHardwareError] = useState<string | null>(null);
  const [telemetryWindow, setTelemetryWindowState] = useState<TelemetryWindow>('15m');
  const [telemetryState, setTelemetryState] = useState<SystemTelemetryState | null>(null);
  const [telemetryHistory, setTelemetryHistory] = useState<SystemTelemetryHistory | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState<boolean>(true);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [alertsState, setAlertsState] = useState<SystemAlertSummary | null>(null);
  const [alertsLoading, setAlertsLoading] = useState<boolean>(true);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [networkSnapshot, setNetworkSnapshot] = useState<NetworkSnapshot | null>(null);
  const [networkHistory, setNetworkHistory] = useState<NetworkThroughputHistory | null>(null);
  const [networkWindow, setNetworkWindowState] = useState<TelemetryWindow>('15m');
  const [networkAdapterId, setNetworkAdapterIdState] = useState<string>('aggregate-physical');
  const [networkLoading, setNetworkLoading] = useState<boolean>(true);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [pageVisible, setPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [processesNavContext, setProcessesNavContext] =
    useState<ProcessesNavigationContext | null>(null);
  const [storageNavContext, setStorageNavContext] =
    useState<StorageNavigationContext | null>(null);
  const [oracleAiNavContext, setOracleAiNavContext] =
    useState<OracleAiNavigationContext | null>(null);
  const [blackBoxNavContext, setBlackBoxNavContext] =
    useState<BlackBoxNavigationContext | null>(null);
  const [simulationNavContext, setSimulationNavContext] =
    useState<SimulationNavigationContext | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const mountedRef = useRef(true);
  const liveInFlightRef = useRef(false);
  const networkCoordinatorRef = useRef(new NetworkRequestCoordinator());
  const hardwareInFlightRef = useRef(false);
  const activeRouteRef = useRef<NavRouteId>(activeRoute);
  const telemetryWindowRef = useRef<TelemetryWindow>(telemetryWindow);
  const networkWindowRef = useRef<TelemetryWindow>(networkWindow);
  const networkAdapterIdRef = useRef<string>(networkAdapterId);
  activeRouteRef.current = activeRoute;
  telemetryWindowRef.current = telemetryWindow;
  networkWindowRef.current = networkWindow;
  networkAdapterIdRef.current = networkAdapterId;

  useEffect(() => {
    mountedRef.current = true;
    const handleVisibility = () => {
      if (mountedRef.current) {
        setPageVisible(document.visibilityState === 'visible');
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    return () => {
      mountedRef.current = false;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, []);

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
    if (mountedRef.current) setActivity(rows);
  }, []);

  const refreshSnapshot = useCallback(async () => {
    const snap = await oracleClient.system.getSnapshot();
    if (mountedRef.current) setBaseSnapshot(snap);
  }, []);

  const refreshHardwareProfile = useCallback(async () => {
    if (hardwareInFlightRef.current) return;
    hardwareInFlightRef.current = true;
    if (mountedRef.current) {
      setHardwareLoading(true);
      setHardwareError(null);
    }

    try {
      const profile = await oracleClient.system.getHardwareProfile();
      if (mountedRef.current) {
        setHardwareProfile(profile);
      }
    } catch (error) {
      if (mountedRef.current) {
        setHardwareError(
          error instanceof Error ? error.message : 'Unable to retrieve system hardware profile.'
        );
      }
    } finally {
      hardwareInFlightRef.current = false;
      if (mountedRef.current) {
        setHardwareLoading(false);
      }
    }
  }, []);

  const refreshSystemLive = useCallback(
    async (windowOverride?: TelemetryWindow, includeHistory?: boolean) => {
      if (liveInFlightRef.current) return;
      liveInFlightRef.current = true;

      const requestedWindow = windowOverride ?? telemetryWindowRef.current;
      const shouldFetchHistory =
        includeHistory ??
        (activeRouteRef.current === 'overview' ||
          activeRouteRef.current === 'system' ||
          activeRouteRef.current === 'storage');

      try {
        const [latestRes, alertsRes, historyRes] = await Promise.allSettled([
          oracleClient.system.getTelemetryLatest(),
          oracleClient.system.getAlertsState(),
          shouldFetchHistory
            ? oracleClient.system.getTelemetryHistory(requestedWindow)
            : Promise.resolve(null),
        ]);

        if (!mountedRef.current) return;

        if (latestRes.status === 'fulfilled') {
          const nextLatest = latestRes.value;
          setTelemetryState((prev) => {
            if (
              prev &&
              prev.lastFastSampleAt === nextLatest.lastFastSampleAt &&
              prev.lastSlowSampleAt === nextLatest.lastSlowSampleAt &&
              prev.bufferedSamples === nextLatest.bufferedSamples &&
              prev.running === nextLatest.running &&
              prev.lastError === nextLatest.lastError
            ) {
              return prev;
            }
            return nextLatest;
          });
          setTelemetryError(null);
        } else {
          setTelemetryError(
            latestRes.reason instanceof Error
              ? latestRes.reason.message
              : 'Telemetry state request failed.'
          );
        }

        if (alertsRes.status === 'fulfilled') {
          const nextAlerts = alertsRes.value;
          setAlertsState((prev) => {
            if (
              prev &&
              prev.lastEvaluatedAt === nextAlerts.lastEvaluatedAt &&
              prev.activeCount === nextAlerts.activeCount &&
              prev.unacknowledgedCount === nextAlerts.unacknowledgedCount &&
              prev.historyCount === nextAlerts.historyCount &&
              prev.thresholds.enabled === nextAlerts.thresholds.enabled &&
              prev.thresholds.cpuWarningThreshold === nextAlerts.thresholds.cpuWarningThreshold &&
              prev.thresholds.memoryWarningThreshold === nextAlerts.thresholds.memoryWarningThreshold &&
              prev.thresholds.storageWarningThreshold === nextAlerts.thresholds.storageWarningThreshold &&
              prev.thresholds.cpuConsecutiveSamples === nextAlerts.thresholds.cpuConsecutiveSamples &&
              prev.thresholds.memoryConsecutiveSamples === nextAlerts.thresholds.memoryConsecutiveSamples &&
              prev.thresholds.cooldownMs === nextAlerts.thresholds.cooldownMs
            ) {
              return prev;
            }
            return nextAlerts;
          });
          setAlertsError(null);
        } else {
          setAlertsError(
            alertsRes.reason instanceof Error
              ? alertsRes.reason.message
              : 'System alerts request failed.'
          );
        }

        if (historyRes.status === 'fulfilled' && historyRes.value !== null) {
          const nextHistory = historyRes.value;
          if (telemetryWindowRef.current === requestedWindow) {
            setTelemetryHistory(nextHistory);
          }
        } else if (historyRes.status === 'rejected') {
          setTelemetryError(
            historyRes.reason instanceof Error
              ? historyRes.reason.message
              : 'Telemetry history request failed.'
          );
        }
      } finally {
        liveInFlightRef.current = false;
        if (mountedRef.current) {
          setTelemetryLoading(false);
          setAlertsLoading(false);
        }
      }
    },
    []
  );

  const setTelemetryWindow = useCallback(async (nextWindow: TelemetryWindow) => {
    setTelemetryWindowState(nextWindow);
    telemetryWindowRef.current = nextWindow;
    try {
      const history = await oracleClient.system.getTelemetryHistory(nextWindow);
      if (mountedRef.current && telemetryWindowRef.current === nextWindow) {
        setTelemetryHistory(history);
        setTelemetryError(null);
      }
    } catch (error) {
      if (mountedRef.current) {
        setTelemetryError(
          error instanceof Error ? error.message : 'Unable to switch telemetry window.'
        );
      }
    }
  }, []);

  const refreshNetworkLive = useCallback(
    async (opts?: {
      windowOverride?: TelemetryWindow;
      adapterIdOverride?: string;
      includeHistory?: boolean;
      force?: boolean;
    }) => {
      const lease = networkCoordinatorRef.current.beginRequest(opts);
      if (!lease.shouldProceed) {
        return;
      }

      const reqWindow = opts?.windowOverride ?? networkWindowRef.current;
      const reqAdapterId =
        opts?.adapterIdOverride ??
        (activeRouteRef.current === 'overview'
          ? 'aggregate-physical'
          : networkAdapterIdRef.current);
      const includeHistory = opts?.includeHistory ?? true;

      try {
        const [snapRes, histRes] = await Promise.allSettled([
          oracleClient.network.getSnapshot(),
          includeHistory
            ? oracleClient.network.getHistory(reqWindow, reqAdapterId)
            : Promise.resolve(null),
        ]);

        if (!mountedRef.current || lease.isStale()) return;

        if (snapRes.status === 'fulfilled') {
          setNetworkSnapshot(snapRes.value);
          setNetworkError(null);
        } else {
          setNetworkError(
            snapRes.reason instanceof Error
              ? snapRes.reason.message
              : 'Network snapshot request failed.'
          );
        }

        if (histRes.status === 'fulfilled' && histRes.value !== null) {
          const expectedAdapterId =
            activeRouteRef.current === 'overview'
              ? 'aggregate-physical'
              : networkAdapterIdRef.current;
          if (
            networkWindowRef.current === reqWindow &&
            expectedAdapterId === reqAdapterId
          ) {
            setNetworkHistory(histRes.value);
          }
        } else if (histRes.status === 'rejected') {
          setNetworkError(
            histRes.reason instanceof Error
              ? histRes.reason.message
              : 'Network history request failed.'
          );
        }
      } finally {
        lease.release();
        if (mountedRef.current) {
          setNetworkLoading(false);
        }
      }
    },
    []
  );

  const setNetworkWindow = useCallback(
    async (nextWindow: TelemetryWindow) => {
      setNetworkWindowState(nextWindow);
      networkWindowRef.current = nextWindow;
      const lease = networkCoordinatorRef.current.beginRequest({
        windowOverride: nextWindow,
        force: true,
      });
      const reqAdapterId =
        activeRouteRef.current === 'overview'
          ? 'aggregate-physical'
          : networkAdapterIdRef.current;
      try {
        const history = await oracleClient.network.getHistory(nextWindow, reqAdapterId);
        if (
          mountedRef.current &&
          !lease.isStale() &&
          networkWindowRef.current === nextWindow
        ) {
          setNetworkHistory(history);
          setNetworkError(null);
        }
      } catch (error) {
        if (mountedRef.current && !lease.isStale()) {
          setNetworkError(
            error instanceof Error ? error.message : 'Unable to switch network history window.'
          );
        }
      } finally {
        lease.release();
      }
    },
    []
  );

  const setNetworkAdapterId = useCallback(
    async (nextAdapterId: string) => {
      const normalized = nextAdapterId.trim() || 'aggregate-physical';
      setNetworkAdapterIdState(normalized);
      networkAdapterIdRef.current = normalized;
      const lease = networkCoordinatorRef.current.beginRequest({
        adapterIdOverride: normalized,
        force: true,
      });
      const reqWindow = networkWindowRef.current;
      try {
        const history = await oracleClient.network.getHistory(reqWindow, normalized);
        if (
          mountedRef.current &&
          !lease.isStale() &&
          networkAdapterIdRef.current === normalized &&
          networkWindowRef.current === reqWindow
        ) {
          setNetworkHistory(history);
          setNetworkError(null);
        }
      } catch (error) {
        if (mountedRef.current && !lease.isStale()) {
          setNetworkError(
            error instanceof Error ? error.message : 'Unable to switch network adapter history.'
          );
        }
      } finally {
        lease.release();
      }
    },
    []
  );

  useEffect(() => {
    let mounted = true;
    async function boot() {
      const [
        loadedSettings,
        loadedIdentity,
        loadedSnapshot,
        loadedActivity,
        loadedNotifications,
      ] = await Promise.all([
        oracleClient.settings.get(),
        oracleClient.system.getIdentity(),
        oracleClient.system.getSnapshot(),
        oracleClient.activity.list(50),
        oracleClient.notifications.list(),
      ]);
      if (!mounted) return;
      setSettings(loadedSettings);
      setSidebarCollapsed(loadedSettings.appearance.sidebarDefaultCollapsed);
      const initialRoute = loadedSettings.application.defaultRoute || 'overview';
      setActiveRoute(initialRoute);
      activeRouteRef.current = initialRoute;
      setIdentity(loadedIdentity);
      setBaseSnapshot(loadedSnapshot);
      setActivity(loadedActivity);
      setNotifications(loadedNotifications);
      setReady(true);

      // Load initial Stage 1-3 hardware profile, telemetry, and alerts once on boot
      void refreshHardwareProfile();
      void refreshSystemLive('15m', true);
    }
    void boot();
    return () => {
      mounted = false;
    };
  }, [refreshHardwareProfile, refreshSystemLive]);

  // Refresh history immediately when switching to Overview, System, Storage, or Network
  useEffect(() => {
    if (!ready) return;
    if (activeRoute === 'overview' || activeRoute === 'system' || activeRoute === 'storage') {
      void refreshSystemLive(telemetryWindowRef.current, true);
    }
    if (activeRoute === 'overview' || activeRoute === 'network') {
      void refreshNetworkLive({ includeHistory: true });
    }
  }, [ready, activeRoute, refreshSystemLive, refreshNetworkLive]);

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
      setProcessesNavContext(null);
      setStorageNavContext(null);
      setBlackBoxNavContext(null);
      setActiveRoute(route);
    });
  }, []);

  // Single coordinated polling loop for live telemetry and alerts in Electron runtime
  useEffect(() => {
    if (!isElectron || !ready || !pageVisible) return;
    const isDashboardVisible =
      activeRoute === 'overview' || activeRoute === 'system' || activeRoute === 'storage';
    const interval = isDashboardVisible
      ? Math.max(2000, telemetryState?.fastIntervalMs ?? 2000)
      : Math.max(5000, settings.application.monitoringIntervalMs || 5000);

    const id = window.setInterval(() => {
      void refreshSystemLive();
    }, interval);
    return () => window.clearInterval(id);
  }, [
    isElectron,
    ready,
    pageVisible,
    activeRoute,
    telemetryState?.fastIntervalMs,
    settings.application.monitoringIntervalMs,
    refreshSystemLive,
  ]);

  // Independent 5-second visibility-gated polling loop for Network monitoring
  useEffect(() => {
    if (!isElectron || !ready || !pageVisible) return;
    const isNetworkVisible = activeRoute === 'overview' || activeRoute === 'network';
    if (!isNetworkVisible) return;

    const id = window.setInterval(() => {
      void refreshNetworkLive({ includeHistory: true });
    }, 5000);
    return () => window.clearInterval(id);
  }, [isElectron, ready, pageVisible, activeRoute, refreshNetworkLive]);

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
    setProcessesNavContext(null);
    setStorageNavContext(null);
    setBlackBoxNavContext(null);
    setSimulationNavContext(null);
    setActiveRoute(route);
    setNotificationsOpen(false);
    setCommandOpen(false);
  }, []);

  const openProcessesWithContext = useCallback(
    (context: Omit<ProcessesNavigationContext, 'requestedAt'>) => {
      setStorageNavContext(null);
      setBlackBoxNavContext(null);
      setSimulationNavContext(null);
      setProcessesNavContext({
        ...context,
        requestedAt: new Date().toISOString(),
      });
      setActiveRoute('processes');
      setNotificationsOpen(false);
      setCommandOpen(false);
    },
    []
  );

  const clearProcessesNavContext = useCallback(() => {
    setProcessesNavContext(null);
  }, []);

  const openStorageWithContext = useCallback(
    (context: Omit<StorageNavigationContext, 'requestedAt'>) => {
      setProcessesNavContext(null);
      setBlackBoxNavContext(null);
      setSimulationNavContext(null);
      setStorageNavContext({
        ...context,
        requestedAt: new Date().toISOString(),
      });
      setActiveRoute('storage');
      setNotificationsOpen(false);
      setCommandOpen(false);
    },
    []
  );

  const clearStorageNavContext = useCallback(() => {
    setStorageNavContext(null);
  }, []);

  const openOracleAiWithContext = useCallback(
    (context: Omit<OracleAiNavigationContext, 'requestedAt'>) => {
      setProcessesNavContext(null);
      setStorageNavContext(null);
      setBlackBoxNavContext(null);
      setSimulationNavContext(null);
      setOracleAiNavContext({
        ...context,
        requestedAt: new Date().toISOString(),
      });
      setActiveRoute('oracle-ai');
      setNotificationsOpen(false);
      setCommandOpen(false);
    },
    []
  );

  const clearOracleAiNavContext = useCallback(() => {
    setOracleAiNavContext(null);
  }, []);

  const openBlackBoxWithContext = useCallback(
    (context: Omit<BlackBoxNavigationContext, 'requestedAt'>) => {
      setProcessesNavContext(null);
      setStorageNavContext(null);
      setOracleAiNavContext(null);
      setSimulationNavContext(null);
      setBlackBoxNavContext({
        ...context,
        requestedAt: new Date().toISOString(),
      });
      setActiveRoute('black-box');
      setNotificationsOpen(false);
      setCommandOpen(false);
    },
    []
  );

  const clearBlackBoxNavContext = useCallback(() => {
    setBlackBoxNavContext(null);
  }, []);

  const openSimulationWithContext = useCallback(
    (context: Omit<SimulationNavigationContext, 'requestedAt'>) => {
      setProcessesNavContext(null);
      setStorageNavContext(null);
      setOracleAiNavContext(null);
      setBlackBoxNavContext(null);
      setSimulationNavContext({
        ...context,
        requestedAt: new Date().toISOString(),
      });
      setActiveRoute('simulation');
      setNotificationsOpen(false);
      setCommandOpen(false);
    },
    []
  );

  const clearSimulationNavContext = useCallback(() => {
    setSimulationNavContext(null);
  }, []);

  const updateSettings = useCallback(
    async (updater: AppSettings | ((prev: AppSettings) => AppSettings)) => {
      const next = typeof updater === 'function' ? updater(settings) : updater;
      const saved = await oracleClient.settings.update(next);
      setSettings(saved);
      void refreshSystemLive();
    },
    [settings, refreshSystemLive]
  );

  const resetAllLocalData = useCallback(async () => {
    const result = await oracleClient.settings.resetAllLocalData();
    const freshSettings = await oracleClient.settings.get();
    setSettings(freshSettings);
    setSidebarCollapsed(freshSettings.appearance.sidebarDefaultCollapsed);
    setActivity([]);
    setNotifications([]);
    setActiveRoute('overview');
    void refreshSystemLive();
    showToast(result.message, 'success');
    return result;
  }, [refreshSystemLive, showToast]);

  const acknowledgeSystemAlert = useCallback(
    async (alertId: string) => {
      const result = await oracleClient.system.acknowledgeAlert(alertId);
      await refreshSystemLive();
      return result;
    },
    [refreshSystemLive]
  );

  const dismissSystemAlert = useCallback(
    async (alertId: string) => {
      const result = await oracleClient.system.dismissAlert(alertId);
      await refreshSystemLive();
      return result;
    },
    [refreshSystemLive]
  );

  const updateSystemAlertThresholds = useCallback(
    async (patch: Partial<SystemAlertThresholds>) => {
      const updated = await oracleClient.system.updateAlertThresholds(patch);
      await updateSettings((prev) => ({
        ...prev,
        notifications: {
          ...prev.notifications,
          enabled: updated.enabled,
          cpuWarningThreshold: updated.cpuWarningThreshold,
          memoryWarningThreshold: updated.memoryWarningThreshold,
          storageWarningThreshold: updated.storageWarningThreshold,
        },
      }));
      await refreshSystemLive();
      return updated;
    },
    [refreshSystemLive, updateSettings]
  );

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

  const snapshot = useMemo<SystemMetricSnapshot>(() => {
    const latest = telemetryState?.latest ?? null;
    const primaryGpu = hardwareProfile?.gpus[0] ?? null;

    if (!isElectron) {
      return baseSnapshot;
    }

    return {
      available: telemetryState?.available ?? baseSnapshot.available,
      reason: telemetryState?.reason ?? baseSnapshot.reason,
      capturedAt: latest?.timestamp ?? baseSnapshot.capturedAt,
      cpu: {
        usagePercent: latest?.cpuUsagePercent ?? baseSnapshot.cpu.usagePercent,
        cores: hardwareProfile?.cpu.logicalCores ?? baseSnapshot.cpu.cores,
        model: hardwareProfile?.cpu.model ?? baseSnapshot.cpu.model,
      },
      memory: {
        usedBytes: latest?.memoryUsedBytes ?? baseSnapshot.memory.usedBytes,
        totalBytes:
          latest?.memoryTotalBytes ??
          hardwareProfile?.memory.totalBytes ??
          baseSnapshot.memory.totalBytes,
        usagePercent: latest?.memoryUsagePercent ?? baseSnapshot.memory.usagePercent,
      },
      storage: {
        usedBytes: latest?.storageUsedBytes ?? baseSnapshot.storage.usedBytes,
        totalBytes: latest?.storageTotalBytes ?? baseSnapshot.storage.totalBytes,
        usagePercent: latest?.storageUsagePercent ?? baseSnapshot.storage.usagePercent,
        volume: latest?.storageVolume ?? baseSnapshot.storage.volume,
      },
      gpu: primaryGpu
        ? {
            name: primaryGpu.name,
            driverVersion: primaryGpu.driverVersion,
            available: true,
          }
        : baseSnapshot.gpu,
    };
  }, [isElectron, telemetryState, hardwareProfile, baseSnapshot]);

  const buildModuleContextSnapshot = useCallback((): ContextualAssistanceSnapshot => {
    const navItem = getNavItem(activeRoute);
    const lines: string[] = [];
    lines.push(`Active ORACLE view: ${navItem.label} (${activeRoute})`);
    lines.push(`Runtime mode: ${isElectron ? 'Windows Desktop (Electron)' : 'Browser Preview'}`);

    const latest = telemetryState?.latest;
    if (latest) {
      if (latest.cpuUsagePercent !== null) {
        lines.push(`CPU utilisation: ${latest.cpuUsagePercent.toFixed(1)}%`);
      }
      if (latest.memoryUsagePercent !== null) {
        lines.push(`Memory utilisation: ${latest.memoryUsagePercent.toFixed(1)}%`);
      }
      if (latest.storageUsagePercent !== null) {
        lines.push(
          `Primary volume (${latest.storageVolume ?? 'system'}): ${latest.storageUsagePercent.toFixed(1)}% used`
        );
      }
    } else {
      lines.push('Live CPU/RAM/disk sample: unavailable or not collected yet.');
    }

    if (alertsState) {
      if (alertsState.activeCount > 0) {
        lines.push(
          `Active system alerts (${alertsState.activeCount}): ${alertsState.activeAlerts
            .slice(0, 3)
            .map((a) => `${a.severity.toUpperCase()} — ${a.title}`)
            .join('; ')}`
        );
      } else {
        lines.push('Active system alerts: none.');
      }
    }

    if (networkSnapshot && networkSnapshot.available) {
      lines.push(
        `Network adapters: ${networkSnapshot.activePhysicalCount} active physical (${networkSnapshot.adapterCount} total)`
      );
    }

    if (hardwareProfile?.available) {
      lines.push(
        `Hardware summary: ${hardwareProfile.os.caption ?? hardwareProfile.os.platform}, ${hardwareProfile.cpu.model ?? 'CPU model unknown'}`
      );
    }

    return {
      moduleRoute: activeRoute,
      moduleLabel: navItem.label,
      capturedAt: new Date().toISOString(),
      summaryLines: lines,
      redactionsNote:
        'API keys, passwords, hostnames, MAC addresses, raw IP addresses, and file paths are omitted from module context.',
    };
  }, [activeRoute, isElectron, telemetryState, alertsState, networkSnapshot, hardwareProfile]);

  const value = useMemo<OracleContextValue>(
    () => ({
      ready,
      isElectron,
      activeRoute,
      navigate,
      processesNavContext,
      openProcessesWithContext,
      clearProcessesNavContext,
      storageNavContext,
      openStorageWithContext,
      clearStorageNavContext,
      oracleAiNavContext,
      openOracleAiWithContext,
      clearOracleAiNavContext,
      blackBoxNavContext,
      openBlackBoxWithContext,
      clearBlackBoxNavContext,
      simulationNavContext,
      openSimulationWithContext,
      clearSimulationNavContext,
      buildModuleContextSnapshot,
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
      hardwareProfile,
      hardwareLoading,
      hardwareError,
      refreshHardwareProfile,
      telemetryWindow,
      setTelemetryWindow,
      telemetryState,
      telemetryHistory,
      telemetryLoading,
      telemetryError,
      alertsState,
      alertsLoading,
      alertsError,
      refreshSystemLive,
      networkSnapshot,
      networkHistory,
      networkWindow,
      networkAdapterId,
      networkLoading,
      networkError,
      setNetworkWindow,
      setNetworkAdapterId,
      refreshNetworkLive,
      acknowledgeSystemAlert,
      dismissSystemAlert,
      updateSystemAlertThresholds,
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
      processesNavContext,
      openProcessesWithContext,
      clearProcessesNavContext,
      storageNavContext,
      openStorageWithContext,
      clearStorageNavContext,
      oracleAiNavContext,
      openOracleAiWithContext,
      clearOracleAiNavContext,
      blackBoxNavContext,
      openBlackBoxWithContext,
      clearBlackBoxNavContext,
      buildModuleContextSnapshot,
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
      hardwareProfile,
      hardwareLoading,
      hardwareError,
      refreshHardwareProfile,
      telemetryWindow,
      setTelemetryWindow,
      telemetryState,
      telemetryHistory,
      telemetryLoading,
      telemetryError,
      alertsState,
      alertsLoading,
      alertsError,
      refreshSystemLive,
      networkSnapshot,
      networkHistory,
      networkWindow,
      networkAdapterId,
      networkLoading,
      networkError,
      setNetworkWindow,
      setNetworkAdapterId,
      refreshNetworkLive,
      acknowledgeSystemAlert,
      dismissSystemAlert,
      updateSystemAlertThresholds,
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
