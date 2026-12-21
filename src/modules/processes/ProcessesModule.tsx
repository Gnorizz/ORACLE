import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Lock,
  Monitor,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { useOracle } from '../../app/providers/OracleProvider';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { oracleClient } from '../../services/oracleClient';
import type {
  ApplicationGroup,
  ProcessDiscoverySnapshot,
  ProcessInfo,
  ProcessTerminationMode,
  ProcessTerminationResult,
} from '../../types/oracle';
import { formatBytes, formatTimeOnly } from '../../utils/format';
import { ProcessDetailPanel } from './ProcessDetailPanel';
import {
  computeSnapshotMetrics,
  filterAndSortApplications,
  filterAndSortProcesses,
  formatProcessPercentage,
  getResourceHighlightTone,
  POLLING_INTERVAL_OPTIONS,
  ProcessSnapshotCoordinator,
  type PollingIntervalMs,
  type ProcessesViewMode,
  type ProcessFilterMode,
  type ProcessSortField,
  type SortDirection,
} from './processUtils';

interface PendingTerminationState {
  process: ProcessInfo;
  mode: ProcessTerminationMode;
}

const FILTER_OPTIONS: Array<{ value: ProcessFilterMode; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'user', label: 'Manageable' },
  { value: 'protected', label: 'Protected' },
  { value: 'oracle', label: 'ORACLE' },
];

const SORT_OPTIONS: Array<{ value: ProcessSortField; label: string }> = [
  { value: 'cpu', label: 'CPU' },
  { value: 'memory', label: 'Memory' },
  { value: 'name', label: 'Name' },
  { value: 'pid', label: 'PID' },
];

function toneTextClass(tone: 'normal' | 'warning' | 'critical'): string {
  if (tone === 'critical') return 'text-[var(--status-error)] font-medium';
  if (tone === 'warning') return 'text-[var(--status-warning)] font-medium';
  return 'text-[var(--text-primary)]';
}

export function getTerminationFeedbackStyle(result: ProcessTerminationResult): string {
  if (result.outcome === 'terminated') {
    return 'border-[var(--status-success)]/45 bg-[var(--status-success)]/10 text-[var(--text-primary)]';
  }
  if (result.outcome === 'close_requested') {
    return 'border-[var(--accent)]/45 bg-[var(--accent-soft)] text-[var(--text-primary)]';
  }
  if (result.outcome === 'rejected') {
    return 'border-[var(--status-warning)]/45 bg-[var(--status-warning)]/10 text-[var(--text-primary)]';
  }
  return 'border-[var(--status-error)]/45 bg-[var(--status-error)]/10 text-[var(--text-primary)]';
}

export function getTerminationToastLevel(
  result: ProcessTerminationResult
): 'success' | 'info' | 'warning' | 'error' {
  if (result.outcome === 'terminated') return 'success';
  if (result.outcome === 'close_requested') return 'info';
  if (result.outcome === 'rejected') return 'warning';
  return 'error';
}

export function getTerminationFeedbackHeading(result: ProcessTerminationResult): string {
  if (result.outcome === 'terminated') return 'Process termination confirmed';
  if (result.outcome === 'close_requested') {
    return 'Graceful close request delivered (exit not yet confirmed)';
  }
  if (result.outcome === 'rejected') return 'Process termination blocked';
  return 'Process termination failed';
}

export function TerminationFeedbackBanner({
  result,
  onDismiss,
}: {
  result: ProcessTerminationResult;
  onDismiss: () => void;
}) {
  return (
    <div
      role="status"
      className={`flex items-start justify-between gap-4 rounded-md border px-4 py-3 text-xs ${getTerminationFeedbackStyle(
        result
      )}`}
    >
      <div className="space-y-0.5">
        <p className="font-medium">
          {getTerminationFeedbackHeading(result)}{' '}
          <span className="font-mono-tabular text-[11px] opacity-80">
            [{result.code}]
          </span>
        </p>
        <p className="text-[var(--text-secondary)]">
          {result.message} (PID {result.pid}
          {result.processName ? ` · ${result.processName}` : ''} · mode: {result.mode})
        </p>
      </div>
      <button
        type="button"
        aria-label="Dismiss termination status"
        onClick={onDismiss}
        className="rounded p-1 text-[var(--text-muted)] hover:bg-black/15 hover:text-[var(--text-primary)]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function ProcessesModule() {
  const {
    isElectron,
    settings,
    processesNavContext,
    clearProcessesNavContext,
    refreshActivity,
    setAssistantOpen,
    showToast,
  } = useOracle();

  const [snapshot, setSnapshot] = useState<ProcessDiscoverySnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [pollingIntervalMs, setPollingIntervalMs] = useState<PollingIntervalMs>(5000);
  const [viewMode, setViewMode] = useState<ProcessesViewMode>('processes');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterMode, setFilterMode] = useState<ProcessFilterMode>('all');
  const [sortField, setSortField] = useState<ProcessSortField>('cpu');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Set<string>>(() => new Set());
  const [pendingTermination, setPendingTermination] = useState<PendingTerminationState | null>(null);
  const [terminatingAction, setTerminatingAction] = useState<{
    pid: number;
    mode: ProcessTerminationMode;
  } | null>(null);
  const [lastTerminationResult, setLastTerminationResult] =
    useState<ProcessTerminationResult | null>(null);
  const [contextBanner, setContextBanner] = useState<{
    kind: 'info' | 'warning';
    message: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const coordinatorRef = useRef<ProcessSnapshotCoordinator | null>(null);

  if (!coordinatorRef.current) {
    coordinatorRef.current = new ProcessSnapshotCoordinator({
      fetchSnapshot: () => oracleClient.processes.getSnapshot(),
      isMounted: () => mountedRef.current,
      onRefreshingChange: (nextRefreshing) => setRefreshing(nextRefreshing),
      onLoadingComplete: () => setLoading(false),
      onSnapshotApplied: (next) => {
        setSnapshot(next);
        setFetchError(next.error ?? null);
      },
      onFetchError: (message) => setFetchError(message),
      onContextResolved: (resolution) => {
        if (resolution.matchedProcess) {
          setSelectedPid(resolution.matchedProcess.pid);
        }
        if (resolution.errorNotice) {
          setContextBanner({ kind: 'warning', message: resolution.errorNotice });
        } else if (resolution.notice) {
          setContextBanner({ kind: 'info', message: resolution.notice });
        }
      },
    });
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchSnapshot = useCallback((options?: { queueIfBusy?: boolean }) => {
    return coordinatorRef.current?.requestSnapshot(options) ?? Promise.resolve();
  }, []);

  // Initial load on mount
  useEffect(() => {
    void fetchSnapshot();
  }, [fetchSnapshot]);

  // Apply contextual navigation from System alerts or Overview indicators cleanly,
  // queueing a fresh snapshot even if an earlier snapshot request is currently in flight.
  useEffect(() => {
    if (!processesNavContext) return;

    setViewMode(processesNavContext.viewMode);
    setSortField(processesNavContext.sortField);
    setSortDirection('desc');
    setFilterMode('all');
    setSearchQuery('');
    setSelectedPid(null);
    setLastTerminationResult(null);

    if (!isElectron) {
      const label = processesNavContext.alertTitle
        ? `Opened from "${processesNavContext.alertTitle}"`
        : 'Opened from system monitor';
      setContextBanner({
        kind: 'info',
        message: `${label} — sorted by highest ${
          processesNavContext.sortField === 'memory' ? 'memory' : 'CPU'
        }. Live process inspection requires the Windows desktop runtime.`,
      });
      clearProcessesNavContext();
      return;
    }

    clearProcessesNavContext();
    void coordinatorRef.current?.enqueueNavigationContext(processesNavContext);
  }, [processesNavContext, isElectron, clearProcessesNavContext]);

  // Demand-driven polling scoped strictly to active view visibility & non-paused interval
  useEffect(() => {
    if (!isElectron || pollingIntervalMs <= 0) {
      return;
    }

    const triggerIfVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchSnapshot();
      }
    };

    const timer = window.setInterval(triggerIfVisible, pollingIntervalMs);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchSnapshot();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isElectron, pollingIntervalMs, fetchSnapshot]);

  const metrics = useMemo(() => computeSnapshotMetrics(snapshot), [snapshot]);

  const filteredProcesses = useMemo(
    () =>
      filterAndSortProcesses(snapshot?.processes ?? [], {
        search: searchQuery,
        filterMode,
        sortField,
        sortDirection,
      }),
    [snapshot?.processes, searchQuery, filterMode, sortField, sortDirection]
  );

  const filteredApplications = useMemo(
    () =>
      filterAndSortApplications(snapshot?.applications ?? [], {
        search: searchQuery,
        filterMode,
        sortField,
        sortDirection,
      }),
    [snapshot?.applications, searchQuery, filterMode, sortField, sortDirection]
  );

  const selectedProcess = useMemo(() => {
    if (selectedPid === null || !snapshot) return null;
    return snapshot.processes.find((p) => p.pid === selectedPid) ?? null;
  }, [selectedPid, snapshot]);

  // Clear selection automatically if the process no longer exists after a snapshot update
  useEffect(() => {
    if (selectedPid !== null && snapshot && !selectedProcess) {
      setSelectedPid(null);
    }
  }, [selectedPid, snapshot, selectedProcess]);

  const handleSortHeaderClick = useCallback(
    (field: ProcessSortField) => {
      if (sortField === field) {
        setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
      } else {
        setSortField(field);
        setSortDirection(field === 'name' || field === 'pid' ? 'asc' : 'desc');
      }
    },
    [sortField]
  );

  const toggleGroupExpanded = useCallback((groupKey: string) => {
    setExpandedGroupKeys((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
  }, []);

  const handleRequestTerminate = useCallback(
    (process: ProcessInfo, mode: ProcessTerminationMode) => {
      if (!isElectron || process.isProtected || process.isOracleProcess || terminatingAction !== null) {
        return;
      }
      setPendingTermination({ process, mode });
    },
    [isElectron, terminatingAction]
  );

  const handleConfirmTermination = useCallback(async () => {
    const pending = pendingTermination;
    if (!pending) return;
    setPendingTermination(null);

    const { process, mode } = pending;
    setTerminatingAction({ pid: process.pid, mode });

    try {
      const requestPayload = {
        pid: process.pid,
        confirmed: true,
        expectedStartTime: process.startTime,
        expectedName: process.name,
        expectedExecutablePath: process.executablePath,
      };

      const result =
        mode === 'force'
          ? await oracleClient.processes.terminateForce(requestPayload)
          : await oracleClient.processes.terminateGraceful(requestPayload);

      if (!mountedRef.current) return;

      setLastTerminationResult(result);
      showToast(result.message, getTerminationToastLevel(result));

      await Promise.allSettled([
        fetchSnapshot({ queueIfBusy: true }),
        refreshActivity(),
      ]);
    } catch (error) {
      if (!mountedRef.current) return;
      const fallbackMessage =
        error instanceof Error ? error.message : 'Process termination request failed.';
      setLastTerminationResult({
        ok: false,
        pid: process.pid,
        mode,
        outcome: 'failed',
        code: 'EXEC_FAILED',
        message: fallbackMessage,
        timestamp: new Date().toISOString(),
        processName: process.name,
        executablePath: process.executablePath,
        startTime: process.startTime,
        verified: false,
      });
      showToast(fallbackMessage, 'error');
      await fetchSnapshot({ queueIfBusy: true });
    } finally {
      if (mountedRef.current) {
        setTerminatingAction(null);
      }
    }
  }, [pendingTermination, fetchSnapshot, refreshActivity, showToast]);

  const densityPadding = settings.appearance.density === 'compact' ? 'p-4 lg:p-5' : 'p-6 lg:p-8';
  const cpuThreshold = settings.notifications.cpuWarningThreshold;
  const memoryThreshold = settings.notifications.memoryWarningThreshold;

  const statusLine = !isElectron
    ? 'Browser preview mode'
    : snapshot?.collectedAt
    ? `Updated ${formatTimeOnly(snapshot.collectedAt)} · ${
        snapshot.baselineEstablished ? 'CPU baseline active' : 'Establishing CPU baseline'
      }`
    : loading
    ? 'Inspecting running Windows processes...'
    : 'Awaiting live process snapshot';

  const summaryTiles = [
    {
      id: 'processes',
      label: 'Total processes',
      value: isElectron && snapshot?.available ? String(metrics.totalProcesses) : '—',
      subtext:
        isElectron && snapshot?.available
          ? `${snapshot.logicalCores ?? '—'} logical cores tracked`
          : 'Requires Windows runtime',
    },
    {
      id: 'applications',
      label: 'Applications',
      value: isElectron && snapshot?.available ? String(metrics.applicationCount) : '—',
      subtext: 'Grouped by executable path',
    },
    {
      id: 'cpu',
      label: 'Aggregate CPU',
      value:
        isElectron && snapshot?.available
          ? formatProcessPercentage(metrics.aggregateCpuPercent)
          : '—',
      subtext:
        isElectron && snapshot?.available && !snapshot.baselineEstablished
          ? 'Sampling second snapshot for delta'
          : `Alert threshold ${cpuThreshold}%`,
    },
    {
      id: 'memory',
      label: 'Aggregate memory',
      value:
        isElectron && snapshot?.available && metrics.aggregateMemoryBytes !== null
          ? formatBytes(metrics.aggregateMemoryBytes)
          : '—',
      subtext:
        isElectron && snapshot?.available && metrics.aggregateMemoryPercent !== null
          ? `${metrics.aggregateMemoryPercent.toFixed(1)}% of installed RAM`
          : 'Working set attribution',
    },
    {
      id: 'protected',
      label: 'Protected processes',
      value: isElectron && snapshot?.available ? String(metrics.protectedCount) : '—',
      subtext:
        isElectron && snapshot?.available
          ? `${metrics.oracleCount} active ORACLE ${metrics.oracleCount === 1 ? 'process' : 'processes'}`
          : 'Locked in main process',
    },
  ];

  const renderSortIcon = (field: ProcessSortField) => {
    if (sortField !== field) return null;
    return sortDirection === 'asc' ? (
      <ArrowUp className="h-3 w-3 text-[var(--accent)]" />
    ) : (
      <ArrowDown className="h-3 w-3 text-[var(--accent)]" />
    );
  };

  return (
    <div className={`mx-auto w-full max-w-[1440px] space-y-6 ${densityPadding}`}>
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Processes
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)]">
            <span className={isElectron ? 'text-[var(--status-success)]' : 'text-[var(--status-warning)]'}>
              {statusLine}
            </span>
            {isElectron && pollingIntervalMs > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">
                  Polling every {pollingIntervalMs / 1000}s while active
                </span>
              </>
            )}
            {isElectron && pollingIntervalMs === 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>Auto-refresh paused</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Polling Interval Selector */}
          <div
            role="group"
            aria-label="Polling interval"
            className="inline-flex items-center rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-0.5"
          >
            {POLLING_INTERVAL_OPTIONS.map((opt) => {
              const active = pollingIntervalMs === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={!isElectron}
                  onClick={() => setPollingIntervalMs(opt.value)}
                  className={`whitespace-nowrap rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  } disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            disabled={refreshing || !isElectron}
            onClick={() => void fetchSnapshot({ queueIfBusy: true })}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-2 rounded border border-[var(--border-default)] bg-[var(--bg-card)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-[var(--accent)] ${refreshing ? 'animate-spin' : ''}`}
            />
            <span>{refreshing ? 'Refreshing...' : 'Refresh now'}</span>
          </button>
          <button
            type="button"
            onClick={() => setAssistantOpen(true)}
            className="inline-flex whitespace-nowrap shrink-0 items-center gap-1.5 rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]/60"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>Ask ORACLE</span>
          </button>
        </div>
      </div>

      {/* Browser preview banner */}
      {!isElectron && (
        <div className="rounded-md border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/10 px-4 py-3 text-xs leading-relaxed text-[var(--text-primary)]">
          Running in browser preview. Live Windows process discovery, normalised CPU/memory
          attribution, application grouping, and safe process termination require the Windows
          Electron desktop runtime.
        </div>
      )}

      {/* Contextual Alert / Overview Navigation Banner */}
      {contextBanner && (
        <div
          role="status"
          className={`flex items-start justify-between gap-4 rounded-md border px-4 py-3 text-xs ${
            contextBanner.kind === 'warning'
              ? 'border-[var(--status-warning)]/45 bg-[var(--status-warning)]/10 text-[var(--text-primary)]'
              : 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--text-primary)]'
          }`}
        >
          <p className="leading-relaxed">{contextBanner.message}</p>
          <button
            type="button"
            aria-label="Dismiss navigation context"
            onClick={() => setContextBanner(null)}
            className="rounded p-1 text-[var(--text-muted)] hover:bg-black/15 hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Fetch / query error or PowerShell warnings */}
      {fetchError && isElectron && (
        <div className="rounded-md border border-[var(--status-error)]/45 bg-[var(--status-error)]/10 px-4 py-3 text-xs text-[var(--text-primary)]">
          {fetchError}
        </div>
      )}

      {isElectron && snapshot && snapshot.warnings.length > 0 && (
        <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-4 py-3 text-xs text-[var(--text-secondary)]">
          <p className="font-medium text-[var(--status-warning)]">Process inspection notes</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
            {snapshot.warnings.map((warning, idx) => (
              <li key={idx}>{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Last Termination Feedback Banner */}
      {lastTerminationResult && (
        <TerminationFeedbackBanner
          result={lastTerminationResult}
          onDismiss={() => setLastTerminationResult(null)}
        />
      )}

      {/* Summary metrics strip */}
      <section
        aria-label="Process summary metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5"
      >
        {summaryTiles.map((tile) => (
          <div
            key={tile.id}
            className="flex flex-col justify-between rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4"
          >
            <p className="text-xs font-medium text-[var(--text-secondary)]">{tile.label}</p>
            <p className="mt-2.5 truncate font-mono-tabular text-2xl font-semibold text-[var(--text-primary)]">
              {tile.value}
            </p>
            <p className="mt-2 truncate text-[11px] text-[var(--text-muted)]" title={tile.subtext}>
              {tile.subtext}
            </p>
          </div>
        ))}
      </section>

      {/* Main Content */}
      {!isElectron ? (
        <section
          aria-label="Browser preview placeholder"
          className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-12 text-center"
        >
          <Monitor className="mx-auto h-9 w-9 text-[var(--accent)] opacity-85" />
          <h2 className="mt-4 text-base font-semibold text-[var(--text-primary)]">
            Windows Desktop Runtime Required
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-xs leading-relaxed text-[var(--text-secondary)]">
            ORACLE never displays synthetic or simulated process lists in browser preview. Export
            and launch the Electron desktop build on Windows to inspect live processes, application
            groupings, resource attribution, and safe process termination.
          </p>
        </section>
      ) : (
        <div
          className={`grid grid-cols-1 gap-6 ${
            selectedProcess ? 'xl:grid-cols-[minmax(0,1fr)_360px]' : ''
          }`}
        >
          <div className="min-w-0 space-y-4">
            {/* Controls toolbar */}
            <div className="flex flex-col gap-3 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 xl:flex-row xl:items-center xl:justify-between">
              {/* View switcher + Filter */}
              <div className="flex flex-wrap items-center gap-3">
                <div
                  role="tablist"
                  aria-label="Process view mode"
                  className="inline-flex rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'processes'}
                    onClick={() => setViewMode('processes')}
                    className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                      viewMode === 'processes'
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Processes ({filteredProcesses.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'applications'}
                    onClick={() => setViewMode('applications')}
                    className={`rounded px-3 py-1.5 text-xs font-medium transition-colors ${
                      viewMode === 'applications'
                        ? 'bg-[var(--bg-elevated)] text-[var(--accent)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Applications ({filteredApplications.length})
                  </button>
                </div>

                <div
                  role="group"
                  aria-label="Process protection filter"
                  className="inline-flex flex-wrap rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-0.5"
                >
                  {FILTER_OPTIONS.map((opt) => {
                    const active = filterMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setFilterMode(opt.value)}
                        className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Search + Sort */}
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative min-w-[220px] flex-1 sm:flex-initial">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search name, PID, or path..."
                    aria-label="Search processes"
                    className="w-full rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="inline-flex items-center gap-1.5">
                  <label htmlFor="oracle-process-sort" className="text-[11px] text-[var(--text-muted)]">
                    Sort
                  </label>
                  <select
                    id="oracle-process-sort"
                    value={sortField}
                    onChange={(event) => setSortField(event.target.value as ProcessSortField)}
                    className="rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label={`Sort direction: ${sortDirection === 'asc' ? 'ascending' : 'descending'}`}
                    onClick={() => setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
                    className="inline-flex items-center justify-center rounded border border-[var(--border-default)] bg-[var(--bg-secondary)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {sortDirection === 'asc' ? (
                      <ArrowUp className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Data Table */}
            <div className="overflow-hidden rounded-md border border-[var(--border-subtle)] bg-[var(--bg-card)]">
              <div className="oracle-scroll max-h-[640px] overflow-auto">
                {viewMode === 'processes' ? (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-4 py-3 font-medium">
                          <button
                            type="button"
                            onClick={() => handleSortHeaderClick('pid')}
                            className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                          >
                            <span>PID</span>
                            {renderSortIcon('pid')}
                          </button>
                        </th>
                        <th className="px-4 py-3 font-medium">
                          <button
                            type="button"
                            onClick={() => handleSortHeaderClick('name')}
                            className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                          >
                            <span>Process</span>
                            {renderSortIcon('name')}
                          </button>
                        </th>
                        <th className="hidden px-4 py-3 font-medium lg:table-cell">
                          Executable
                        </th>
                        <th className="px-4 py-3 text-right font-medium">
                          <button
                            type="button"
                            onClick={() => handleSortHeaderClick('cpu')}
                            className="inline-flex items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                          >
                            <span>CPU</span>
                            {renderSortIcon('cpu')}
                          </button>
                        </th>
                        <th className="px-4 py-3 text-right font-medium">
                          <button
                            type="button"
                            onClick={() => handleSortHeaderClick('memory')}
                            className="inline-flex items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                          >
                            <span>Memory</span>
                            {renderSortIcon('memory')}
                          </button>
                        </th>
                        <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">
                          Working Set
                        </th>
                        <th className="hidden px-4 py-3 text-right font-medium md:table-cell">
                          Threads
                        </th>
                        <th className="px-4 py-3 font-medium">Protection</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {filteredProcesses.length === 0 ? (
                        <tr>
                          <td
                            colSpan={8}
                            className="px-4 py-10 text-center text-xs text-[var(--text-muted)]"
                          >
                            {loading
                              ? 'Loading running processes...'
                              : 'No running processes match the current search or filter.'}
                          </td>
                        </tr>
                      ) : (
                        filteredProcesses.map((proc) => {
                          const isSelected = selectedPid === proc.pid;
                          const tone = getResourceHighlightTone(
                            proc.cpuUsagePercent,
                            proc.memoryPercent,
                            cpuThreshold,
                            memoryThreshold
                          );
                          return (
                            <tr
                              key={proc.pid}
                              onClick={() => setSelectedPid(proc.pid)}
                              className={`cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[var(--accent-soft)]'
                                  : 'hover:bg-[var(--bg-elevated)]/70'
                              }`}
                            >
                              <td className="whitespace-nowrap px-4 py-2.5 font-mono-tabular text-[var(--text-secondary)]">
                                {proc.pid}
                              </td>
                              <td className="max-w-[220px] px-4 py-2.5">
                                <p className="truncate font-medium text-[var(--text-primary)]" title={proc.name}>
                                  {proc.name}
                                </p>
                                {proc.windowTitle && (
                                  <p
                                    className="truncate text-[11px] text-[var(--text-muted)]"
                                    title={proc.windowTitle}
                                  >
                                    {proc.windowTitle}
                                  </p>
                                )}
                              </td>
                              <td className="hidden max-w-[280px] px-4 py-2.5 lg:table-cell">
                                <span
                                  className={`block truncate text-[11px] ${
                                    proc.executablePath
                                      ? 'font-mono-tabular text-[var(--text-secondary)]'
                                      : 'text-[var(--text-muted)]'
                                  }`}
                                  title={proc.executablePath ?? 'Executable path unavailable'}
                                >
                                  {proc.executablePath ?? 'Unavailable'}
                                </span>
                              </td>
                              <td
                                className={`whitespace-nowrap px-4 py-2.5 text-right font-mono-tabular ${toneTextClass(
                                  proc.cpuUsagePercent !== null &&
                                    proc.cpuUsagePercent >= cpuThreshold
                                    ? tone
                                    : 'normal'
                                )}`}
                              >
                                {formatProcessPercentage(proc.cpuUsagePercent)}
                              </td>
                              <td
                                className={`whitespace-nowrap px-4 py-2.5 text-right font-mono-tabular ${toneTextClass(
                                  proc.memoryPercent !== null &&
                                    proc.memoryPercent >= memoryThreshold
                                    ? tone
                                    : 'normal'
                                )}`}
                              >
                                {formatProcessPercentage(proc.memoryPercent)}
                              </td>
                              <td className="hidden whitespace-nowrap px-4 py-2.5 text-right font-mono-tabular text-[var(--text-secondary)] sm:table-cell">
                                {formatBytes(proc.workingSetBytes)}
                              </td>
                              <td className="hidden whitespace-nowrap px-4 py-2.5 text-right font-mono-tabular text-[var(--text-secondary)] md:table-cell">
                                {proc.threadCount ?? '—'}
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5">
                                {proc.isOracleProcess ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--accent)]">
                                    <Lock className="h-3 w-3" />
                                    ORACLE
                                  </span>
                                ) : proc.isProtected ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
                                    <Lock className="h-3 w-3 text-[var(--status-warning)]" />
                                    Protected
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--status-success)]">
                                    <ShieldCheck className="h-3 w-3" />
                                    User
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 z-10 border-b border-[var(--border-default)] bg-[var(--bg-elevated)] text-[11px] uppercase tracking-wider text-[var(--text-secondary)]">
                      <tr>
                        <th className="px-4 py-3 font-medium">
                          <button
                            type="button"
                            onClick={() => handleSortHeaderClick('name')}
                            className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                          >
                            <span>Application</span>
                            {renderSortIcon('name')}
                          </button>
                        </th>
                        <th className="px-4 py-3 font-medium">
                          <button
                            type="button"
                            onClick={() => handleSortHeaderClick('pid')}
                            className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                          >
                            <span>Primary PID</span>
                            {renderSortIcon('pid')}
                          </button>
                        </th>
                        <th className="px-4 py-3 text-right font-medium">Processes</th>
                        <th className="hidden px-4 py-3 text-right font-medium md:table-cell">
                          Child PIDs
                        </th>
                        <th className="px-4 py-3 text-right font-medium">
                          <button
                            type="button"
                            onClick={() => handleSortHeaderClick('cpu')}
                            className="inline-flex items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                          >
                            <span>CPU</span>
                            {renderSortIcon('cpu')}
                          </button>
                        </th>
                        <th className="px-4 py-3 text-right font-medium">
                          <button
                            type="button"
                            onClick={() => handleSortHeaderClick('memory')}
                            className="inline-flex items-center justify-end gap-1 hover:text-[var(--text-primary)]"
                          >
                            <span>Memory</span>
                            {renderSortIcon('memory')}
                          </button>
                        </th>
                        <th className="hidden px-4 py-3 text-right font-medium sm:table-cell">
                          Total Memory
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {filteredApplications.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="px-4 py-10 text-center text-xs text-[var(--text-muted)]"
                          >
                            {loading
                              ? 'Loading grouped applications...'
                              : 'No applications match the current search or filter.'}
                          </td>
                        </tr>
                      ) : (
                        filteredApplications.map((group: ApplicationGroup) => {
                          const expanded = expandedGroupKeys.has(group.groupKey);
                          const hasChildren = group.processes.length > 1;
                          const isPrimarySelected = selectedPid === group.primaryPid;
                          const tone = getResourceHighlightTone(
                            group.cpuUsagePercent,
                            group.memoryPercent,
                            cpuThreshold,
                            memoryThreshold
                          );

                          return (
                            <FragmentApplicationRows
                              key={group.groupKey}
                              group={group}
                              expanded={expanded}
                              hasChildren={hasChildren}
                              isPrimarySelected={isPrimarySelected}
                              selectedPid={selectedPid}
                              tone={tone}
                              cpuThreshold={cpuThreshold}
                              memoryThreshold={memoryThreshold}
                              onToggleExpand={() => toggleGroupExpanded(group.groupKey)}
                              onSelectPid={setSelectedPid}
                            />
                          );
                        })
                      )}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>

          {/* Process Detail Drawer */}
          {selectedProcess && (
            <ProcessDetailPanel
              process={selectedProcess}
              snapshotCollectedAt={snapshot?.collectedAt ?? null}
              isElectron={isElectron}
              terminatingAction={terminatingAction}
              onClose={() => setSelectedPid(null)}
              onRequestTerminate={handleRequestTerminate}
            />
          )}
        </div>
      )}

      {/* Explicit Confirmation Dialog for Termination */}
      <ConfirmDialog
        open={pendingTermination !== null}
        title={
          pendingTermination?.mode === 'force'
            ? `Force Terminate "${pendingTermination.process.name}" (PID ${pendingTermination.process.pid})?`
            : `End Process "${pendingTermination?.process.name ?? ''}" (PID ${pendingTermination?.process.pid ?? ''})?`
        }
        description={
          pendingTermination?.mode === 'force'
            ? `WARNING: Force termination stops ${pendingTermination.process.name} (PID ${pendingTermination.process.pid}) immediately without giving it a chance to save open files or flush state. Unsaved work may be permanently lost. ORACLE will reinspect the live process identity in the main process before executing.`
            : `Sends a close request (WM_CLOSE) to ${pendingTermination?.process.name ?? ''} (PID ${pendingTermination?.process.pid ?? ''}) so the application can attempt to close cleanly. This is a request and does not guarantee exit (for example, if it prompts to save work or stays in the tray). ORACLE will verify the live process identity in the main process before executing and will never auto-escalate to force termination.`
        }
        confirmLabel={
          pendingTermination?.mode === 'force' ? 'Force Terminate' : 'End Process'
        }
        destructive={pendingTermination?.mode === 'force'}
        onConfirm={() => void handleConfirmTermination()}
        onCancel={() => setPendingTermination(null)}
      />
    </div>
  );
}

interface FragmentApplicationRowsProps {
  group: ApplicationGroup;
  expanded: boolean;
  hasChildren: boolean;
  isPrimarySelected: boolean;
  selectedPid: number | null;
  tone: 'normal' | 'warning' | 'critical';
  cpuThreshold: number;
  memoryThreshold: number;
  onToggleExpand: () => void;
  onSelectPid: (pid: number) => void;
}

function FragmentApplicationRows({
  group,
  expanded,
  hasChildren,
  isPrimarySelected,
  selectedPid,
  tone,
  cpuThreshold,
  memoryThreshold,
  onToggleExpand,
  onSelectPid,
}: FragmentApplicationRowsProps) {
  return (
    <>
      <tr
        onClick={() => onSelectPid(group.primaryPid)}
        className={`cursor-pointer transition-colors ${
          isPrimarySelected
            ? 'bg-[var(--accent-soft)]'
            : 'hover:bg-[var(--bg-elevated)]/70'
        }`}
      >
        <td className="max-w-[300px] px-4 py-2.5">
          <div className="flex items-start gap-2">
            {hasChildren ? (
              <button
                type="button"
                aria-label={expanded ? `Collapse ${group.name}` : `Expand ${group.name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleExpand();
                }}
                className="mt-0.5 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]"
              >
                {expanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            ) : (
              <span className="mt-0.5 inline-block h-3.5 w-4 shrink-0" />
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="truncate font-medium text-[var(--text-primary)]" title={group.name}>
                  {group.name}
                </span>
                {group.isOracleProcess && (
                  <Lock className="h-3 w-3 shrink-0 text-[var(--accent)]" aria-label="ORACLE process" />
                )}
                {!group.isOracleProcess && group.isProtected && (
                  <Lock className="h-3 w-3 shrink-0 text-[var(--status-warning)]" aria-label="Protected OS process" />
                )}
              </div>
              <p
                className="truncate text-[11px] text-[var(--text-muted)]"
                title={group.executablePath ?? 'Grouped by process name (executable path unavailable)'}
              >
                {group.executablePath ?? 'Executable path unavailable (grouped by name)'}
              </p>
            </div>
          </div>
        </td>
        <td className="whitespace-nowrap px-4 py-2.5 font-mono-tabular text-[var(--text-secondary)]">
          {group.primaryPid}
        </td>
        <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono-tabular text-[var(--text-primary)]">
          {group.processCount}
        </td>
        <td className="hidden whitespace-nowrap px-4 py-2.5 text-right font-mono-tabular text-[var(--text-secondary)] md:table-cell">
          {group.childPids.length}
        </td>
        <td
          className={`whitespace-nowrap px-4 py-2.5 text-right font-mono-tabular ${toneTextClass(
            group.cpuUsagePercent !== null && group.cpuUsagePercent >= cpuThreshold ? tone : 'normal'
          )}`}
        >
          {formatProcessPercentage(group.cpuUsagePercent)}
        </td>
        <td
          className={`whitespace-nowrap px-4 py-2.5 text-right font-mono-tabular ${toneTextClass(
            group.memoryPercent !== null && group.memoryPercent >= memoryThreshold
              ? tone
              : 'normal'
          )}`}
        >
          {formatProcessPercentage(group.memoryPercent)}
        </td>
        <td className="hidden whitespace-nowrap px-4 py-2.5 text-right font-mono-tabular text-[var(--text-secondary)] sm:table-cell">
          {formatBytes(group.workingSetBytes)}
        </td>
      </tr>

      {expanded &&
        group.processes.map((proc) => (
          <tr
            key={`${group.groupKey}-${proc.pid}`}
            onClick={() => onSelectPid(proc.pid)}
            className={`cursor-pointer bg-[var(--bg-secondary)]/70 transition-colors ${
              selectedPid === proc.pid
                ? 'bg-[var(--accent-soft)]'
                : 'hover:bg-[var(--bg-elevated)]/60'
            }`}
          >
            <td className="px-4 py-2 pl-11">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-[var(--text-primary)]">
                  {proc.name}
                </span>
                {proc.pid === group.primaryPid && (
                  <span className="text-[10px] uppercase tracking-wider text-[var(--accent)]">
                    Primary
                  </span>
                )}
              </div>
              {proc.windowTitle && (
                <p className="truncate text-[11px] text-[var(--text-muted)]" title={proc.windowTitle}>
                  {proc.windowTitle}
                </p>
              )}
            </td>
            <td className="whitespace-nowrap px-4 py-2 font-mono-tabular text-[11px] text-[var(--text-secondary)]">
              {proc.pid}
            </td>
            <td className="whitespace-nowrap px-4 py-2 text-right font-mono-tabular text-[11px] text-[var(--text-muted)]">
              {proc.threadCount ?? '—'} thr
            </td>
            <td className="hidden whitespace-nowrap px-4 py-2 text-right font-mono-tabular text-[11px] text-[var(--text-muted)] md:table-cell">
              Parent {proc.parentPid ?? '—'}
            </td>
            <td className="whitespace-nowrap px-4 py-2 text-right font-mono-tabular text-[11px] text-[var(--text-primary)]">
              {formatProcessPercentage(proc.cpuUsagePercent)}
            </td>
            <td className="whitespace-nowrap px-4 py-2 text-right font-mono-tabular text-[11px] text-[var(--text-primary)]">
              {formatProcessPercentage(proc.memoryPercent)}
            </td>
            <td className="hidden whitespace-nowrap px-4 py-2 text-right font-mono-tabular text-[11px] text-[var(--text-secondary)] sm:table-cell">
              {formatBytes(proc.workingSetBytes)}
            </td>
          </tr>
        ))}
    </>
  );
}
