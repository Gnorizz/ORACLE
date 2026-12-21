import type {
  ApplicationGroup,
  ProcessDiscoverySnapshot,
  ProcessesNavigationContext,
  ProcessHistoryResult,
  ProcessInfo,
  ProcessResourceHistorySample,
  SystemAlert,
} from '../../types/oracle';

export type ProcessesViewMode = 'processes' | 'applications';
export type ProcessSortField = 'cpu' | 'memory' | 'name' | 'pid';
export type SortDirection = 'asc' | 'desc';
export type ProcessFilterMode = 'all' | 'user' | 'protected' | 'oracle';
export type PollingIntervalMs = 3000 | 5000 | 10000 | 0;

export const PROCESS_HISTORY_GAP_THRESHOLD_MS = 30_000;

export interface ProcessAggregateMetrics {
  totalProcesses: number;
  applicationCount: number;
  aggregateCpuPercent: number | null;
  aggregateMemoryBytes: number | null;
  aggregateMemoryPercent: number | null;
  protectedCount: number;
  oracleCount: number;
}

export interface ProcessQueryOptions {
  search: string;
  filterMode: ProcessFilterMode;
  sortField: ProcessSortField;
  sortDirection: SortDirection;
}

export interface ProcessHistoryChartPoint {
  timestampMs: number;
  label: string;
  fullTime: string;
  cpu: number | null;
  memory: number | null;
  isGap?: boolean;
}

export interface ProcessHistorySeriesStats {
  cpuCurrent: number | null;
  cpuAvg: number | null;
  cpuPeak: number | null;
  memCurrent: number | null;
  memAvg: number | null;
  memPeak: number | null;
  hasAnyCpu: boolean;
  hasAnyMemory: boolean;
}

export interface ProcessHistoryHeaderState {
  status: 'browser-preview' | 'loading' | 'error' | 'inactive' | 'empty' | 'ready';
  subtitle: string;
}

export interface ExtractedAlertProcessTarget {
  pid: number;
  expectedStartTime: string | null;
  expectedName: string | null;
}

export interface ContextualProcessResolution {
  matchedProcess: ProcessInfo | null;
  notice: string | null;
  errorNotice: string | null;
}

export const POLLING_INTERVAL_OPTIONS: Array<{ value: PollingIntervalMs; label: string }> = [
  { value: 3000, label: '3s' },
  { value: 5000, label: '5s' },
  { value: 10000, label: '10s' },
  { value: 0, label: 'Paused' },
];

export function computeSnapshotMetrics(
  snapshot: ProcessDiscoverySnapshot | null
): ProcessAggregateMetrics {
  if (!snapshot || !snapshot.available) {
    return {
      totalProcesses: 0,
      applicationCount: 0,
      aggregateCpuPercent: null,
      aggregateMemoryBytes: null,
      aggregateMemoryPercent: null,
      protectedCount: 0,
      oracleCount: 0,
    };
  }

  let hasCpu = false;
  let cpuSum = 0;
  let hasMemoryBytes = false;
  let memoryBytesSum = 0;
  let hasMemoryPercent = false;
  let memoryPercentSum = 0;
  let protectedCount = 0;
  let oracleCount = 0;

  for (const proc of snapshot.processes) {
    if (proc.cpuUsagePercent !== null) {
      hasCpu = true;
      cpuSum += proc.cpuUsagePercent;
    }
    if (proc.workingSetBytes !== null) {
      hasMemoryBytes = true;
      memoryBytesSum += proc.workingSetBytes;
    }
    if (proc.memoryPercent !== null) {
      hasMemoryPercent = true;
      memoryPercentSum += proc.memoryPercent;
    }
    if (proc.isProtected) {
      protectedCount += 1;
    }
    if (proc.isOracleProcess) {
      oracleCount += 1;
    }
  }

  const aggregateCpuPercent = hasCpu
    ? Math.max(0, Math.min(100, Math.round(cpuSum * 10) / 10))
    : null;

  let aggregateMemoryPercent: number | null = null;
  if (hasMemoryBytes && snapshot.totalMemoryBytes && snapshot.totalMemoryBytes > 0) {
    aggregateMemoryPercent = Math.max(
      0,
      Math.min(100, Math.round((memoryBytesSum / snapshot.totalMemoryBytes) * 1000) / 10)
    );
  } else if (hasMemoryPercent) {
    aggregateMemoryPercent = Math.max(
      0,
      Math.min(100, Math.round(memoryPercentSum * 10) / 10)
    );
  }

  return {
    totalProcesses: snapshot.processCount,
    applicationCount: snapshot.applicationCount,
    aggregateCpuPercent,
    aggregateMemoryBytes: hasMemoryBytes ? Math.round(memoryBytesSum) : null,
    aggregateMemoryPercent,
    protectedCount,
    oracleCount,
  };
}

function matchesFilter(
  item: { isProtected: boolean; isOracleProcess: boolean },
  filterMode: ProcessFilterMode
): boolean {
  switch (filterMode) {
    case 'user':
      return !item.isProtected;
    case 'protected':
      return item.isProtected;
    case 'oracle':
      return item.isOracleProcess;
    case 'all':
    default:
      return true;
  }
}

function compareNullableNumbers(
  a: number | null,
  b: number | null,
  direction: SortDirection
): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1; // Keep unavailable metrics after populated rows
  if (b === null) return -1;
  return direction === 'asc' ? a - b : b - a;
}

export function filterAndSortProcesses(
  processes: ProcessInfo[],
  options: ProcessQueryOptions
): ProcessInfo[] {
  const query = options.search.trim().toLowerCase();

  const filtered = processes.filter((proc) => {
    if (!matchesFilter(proc, options.filterMode)) {
      return false;
    }
    if (!query) {
      return true;
    }
    return (
      proc.name.toLowerCase().includes(query) ||
      String(proc.pid).includes(query) ||
      (proc.executablePath !== null && proc.executablePath.toLowerCase().includes(query)) ||
      (proc.windowTitle !== null && proc.windowTitle.toLowerCase().includes(query))
    );
  });

  return [...filtered].sort((a, b) => {
    let diff = 0;
    switch (options.sortField) {
      case 'cpu':
        diff = compareNullableNumbers(a.cpuUsagePercent, b.cpuUsagePercent, options.sortDirection);
        break;
      case 'memory':
        diff = compareNullableNumbers(a.workingSetBytes, b.workingSetBytes, options.sortDirection);
        if (diff === 0) {
          diff = compareNullableNumbers(a.memoryPercent, b.memoryPercent, options.sortDirection);
        }
        break;
      case 'name': {
        const cmp = a.name.localeCompare(b.name);
        diff = options.sortDirection === 'asc' ? cmp : -cmp;
        break;
      }
      case 'pid':
        diff = options.sortDirection === 'asc' ? a.pid - b.pid : b.pid - a.pid;
        break;
    }
    if (diff !== 0) return diff;
    const nameFallback = a.name.localeCompare(b.name);
    if (nameFallback !== 0) return nameFallback;
    return a.pid - b.pid;
  });
}

export function filterAndSortApplications(
  applications: ApplicationGroup[],
  options: ProcessQueryOptions
): ApplicationGroup[] {
  const query = options.search.trim().toLowerCase();

  const filtered = applications.filter((group) => {
    if (!matchesFilter(group, options.filterMode)) {
      return false;
    }
    if (!query) {
      return true;
    }
    if (
      group.name.toLowerCase().includes(query) ||
      String(group.primaryPid).includes(query) ||
      (group.executablePath !== null && group.executablePath.toLowerCase().includes(query)) ||
      (group.windowTitle !== null && group.windowTitle.toLowerCase().includes(query))
    ) {
      return true;
    }
    return group.processes.some(
      (proc) =>
        String(proc.pid).includes(query) ||
        proc.name.toLowerCase().includes(query) ||
        (proc.executablePath !== null && proc.executablePath.toLowerCase().includes(query))
    );
  });

  return [...filtered].sort((a, b) => {
    let diff = 0;
    switch (options.sortField) {
      case 'cpu':
        diff = compareNullableNumbers(a.cpuUsagePercent, b.cpuUsagePercent, options.sortDirection);
        break;
      case 'memory':
        diff = compareNullableNumbers(a.workingSetBytes, b.workingSetBytes, options.sortDirection);
        if (diff === 0) {
          diff = compareNullableNumbers(a.memoryPercent, b.memoryPercent, options.sortDirection);
        }
        break;
      case 'name': {
        const cmp = a.name.localeCompare(b.name);
        diff = options.sortDirection === 'asc' ? cmp : -cmp;
        break;
      }
      case 'pid':
        diff =
          options.sortDirection === 'asc'
            ? a.primaryPid - b.primaryPid
            : b.primaryPid - a.primaryPid;
        break;
    }
    if (diff !== 0) return diff;
    const nameFallback = a.name.localeCompare(b.name);
    if (nameFallback !== 0) return nameFallback;
    return a.primaryPid - b.primaryPid;
  });
}

export function getResourceHighlightTone(
  cpuUsagePercent: number | null,
  memoryPercent: number | null,
  cpuThreshold: number,
  memoryThreshold: number
): 'normal' | 'warning' | 'critical' {
  const cpuHitCritical =
    cpuUsagePercent !== null && cpuUsagePercent >= Math.max(95, cpuThreshold + 8);
  const memHitCritical =
    memoryPercent !== null && memoryPercent >= Math.max(95, memoryThreshold + 8);
  if (cpuHitCritical || memHitCritical) {
    return 'critical';
  }

  const cpuHitWarning = cpuUsagePercent !== null && cpuUsagePercent >= cpuThreshold;
  const memHitWarning = memoryPercent !== null && memoryPercent >= memoryThreshold;
  if (cpuHitWarning || memHitWarning) {
    return 'warning';
  }

  return 'normal';
}

export function formatProcessPercentage(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `${value.toFixed(1)}%`;
}

export function getProcessIdentityKey(
  process: Pick<ProcessInfo, 'pid' | 'startTime' | 'name'>
): string {
  return `${process.pid}:${process.startTime ?? process.name}`;
}

export function resolveProcessHistoryViewState(params: {
  isElectron: boolean;
  loading: boolean;
  error: string | null;
  history: ProcessHistoryResult | null;
}): ProcessHistoryHeaderState {
  const { isElectron, loading, error, history } = params;
  if (!isElectron) {
    return { status: 'browser-preview', subtitle: 'Requires Windows desktop' };
  }
  if (loading && !history) {
    return { status: 'loading', subtitle: 'Loading history...' };
  }
  if (error) {
    return { status: 'error', subtitle: 'History unavailable' };
  }
  if (!history) {
    return { status: 'inactive', subtitle: 'History unavailable (0 samples)' };
  }
  if (!history.active) {
    return {
      status: 'inactive',
      subtitle: `${history.sampleCount} / ${history.maxSamplesPerProcess} samples · Inactive`,
    };
  }
  if (history.sampleCount === 0) {
    return {
      status: 'empty',
      subtitle: `0 / ${history.maxSamplesPerProcess} samples`,
    };
  }
  return {
    status: 'ready',
    subtitle: `${history.sampleCount} / ${history.maxSamplesPerProcess} samples`,
  };
}

export function formatHistoryAxisTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs)) return '—';
  const date = new Date(timestampMs);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function buildProcessHistoryChartPoints(
  samples: ProcessResourceHistorySample[],
  gapThresholdMs = PROCESS_HISTORY_GAP_THRESHOLD_MS
): ProcessHistoryChartPoint[] {
  const validSorted = samples
    .filter((s) => typeof s.timestampMs === 'number' && Number.isFinite(s.timestampMs))
    .slice()
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const points: ProcessHistoryChartPoint[] = [];
  let prev: ProcessResourceHistorySample | null = null;

  for (const sample of validSorted) {
    if (prev !== null && sample.timestampMs - prev.timestampMs > gapThresholdMs) {
      const gapTimestamp = prev.timestampMs + Math.floor((sample.timestampMs - prev.timestampMs) / 2);
      const gapTime = formatHistoryAxisTime(gapTimestamp);
      points.push({
        timestampMs: gapTimestamp,
        label: gapTime,
        fullTime: gapTime,
        cpu: null,
        memory: null,
        isGap: true,
      });
    }

    const formatted = formatHistoryAxisTime(sample.timestampMs);
    points.push({
      timestampMs: sample.timestampMs,
      label: formatted,
      fullTime: formatted,
      cpu: sample.cpuUsagePercent,
      memory: sample.memoryPercent,
      isGap: false,
    });
    prev = sample;
  }

  return points;
}

export function computeHistoryTimeDomain(
  points: ProcessHistoryChartPoint[]
): [number, number] | ['dataMin', 'dataMax'] {
  if (points.length === 0) {
    return ['dataMin', 'dataMax'];
  }
  const min = points[0].timestampMs;
  const max = points[points.length - 1].timestampMs;
  if (min === max) {
    return [min - 1000, max + 1000];
  }
  return [min, max];
}

function computeSingleSeriesStats(
  samples: ProcessResourceHistorySample[],
  selector: (sample: ProcessResourceHistorySample) => number | null
): { current: number | null; avg: number | null; peak: number | null; hasAny: boolean } {
  let current: number | null = null;
  let sum = 0;
  let count = 0;
  let peak: number | null = null;

  for (const sample of samples) {
    const value = selector(sample);
    if (value === null || !Number.isFinite(value)) continue;
    current = value;
    sum += value;
    count += 1;
    if (peak === null || value > peak) peak = value;
  }

  return {
    current,
    avg: count > 0 ? Math.round((sum / count) * 10) / 10 : null,
    peak,
    hasAny: count > 0,
  };
}

export function computeHistorySeriesStats(
  samples: ProcessResourceHistorySample[]
): ProcessHistorySeriesStats {
  const cpu = computeSingleSeriesStats(samples, (s) => s.cpuUsagePercent);
  const mem = computeSingleSeriesStats(samples, (s) => s.memoryPercent);

  return {
    cpuCurrent: cpu.current,
    cpuAvg: cpu.avg,
    cpuPeak: cpu.peak,
    memCurrent: mem.current,
    memAvg: mem.avg,
    memPeak: mem.peak,
    hasAnyCpu: cpu.hasAny,
    hasAnyMemory: mem.hasAny,
  };
}

/**
 * Extracts a specific process PID ONLY if the alert genuinely contains one.
 * Never fabricates PID information for OS-wide CPU/memory threshold alerts.
 */
export function extractProcessTargetFromAlert(
  alert: SystemAlert & { pid?: unknown; startTime?: unknown; processName?: unknown }
): ExtractedAlertProcessTarget | null {
  if (
    typeof alert.pid === 'number' &&
    Number.isInteger(alert.pid) &&
    alert.pid >= 0 &&
    alert.pid <= 4_194_304
  ) {
    return {
      pid: alert.pid,
      expectedStartTime: typeof alert.startTime === 'string' ? alert.startTime : null,
      expectedName: typeof alert.processName === 'string' ? alert.processName : null,
    };
  }

  const combinedText = `${alert.title} ${alert.description}`;
  const match = /\bPID\s*[:=#]?\s*(\d+)\b/i.exec(combinedText);
  if (match) {
    const parsedPid = Number.parseInt(match[1], 10);
    if (Number.isInteger(parsedPid) && parsedPid >= 0 && parsedPid <= 4_194_304) {
      return {
        pid: parsedPid,
        expectedStartTime: typeof alert.startTime === 'string' ? alert.startTime : null,
        expectedName: typeof alert.processName === 'string' ? alert.processName : null,
      };
    }
  }

  return null;
}

export function resolveContextualProcessSelection(
  processes: ProcessInfo[],
  context: ProcessesNavigationContext
): ContextualProcessResolution {
  const metricLabel = context.sortField === 'memory' ? 'memory' : 'CPU';

  if (context.targetPid === undefined || context.targetPid === null) {
    const prefix = context.alertTitle
      ? `Opened from "${context.alertTitle}"`
      : 'Opened from system monitor';
    return {
      matchedProcess: null,
      notice: `${prefix} — sorted by highest ${metricLabel} consumers.`,
      errorNotice: null,
    };
  }

  const candidate = processes.find((p) => p.pid === context.targetPid);
  if (!candidate) {
    return {
      matchedProcess: null,
      notice: null,
      errorNotice: `Process PID ${context.targetPid} is no longer running (exited before inspection). Showing top ${metricLabel} consumers instead.`,
    };
  }

  if (
    context.expectedStartTime !== undefined &&
    context.expectedStartTime !== null &&
    candidate.startTime !== context.expectedStartTime
  ) {
    return {
      matchedProcess: null,
      notice: null,
      errorNotice: `Process PID ${context.targetPid} has restarted with a different start time (PID reuse detected); skipped auto-selection.`,
    };
  }

  if (
    context.expectedName !== undefined &&
    context.expectedName !== null &&
    candidate.name.toLowerCase() !== context.expectedName.toLowerCase()
  ) {
    return {
      matchedProcess: null,
      notice: null,
      errorNotice: `Process PID ${context.targetPid} now belongs to "${candidate.name}" rather than "${context.expectedName}"; skipped auto-selection.`,
    };
  }

  return {
    matchedProcess: candidate,
    notice: `Selected "${candidate.name}" (PID ${candidate.pid}) from alert context.`,
    errorNotice: null,
  };
}

export interface ProcessSnapshotCoordinatorHandlers {
  fetchSnapshot: () => Promise<ProcessDiscoverySnapshot>;
  isMounted: () => boolean;
  onRefreshingChange: (refreshing: boolean) => void;
  onLoadingComplete: () => void;
  onSnapshotApplied: (snapshot: ProcessDiscoverySnapshot) => void;
  onFetchError: (message: string) => void;
  onContextResolved: (resolution: ContextualProcessResolution) => void;
}

/**
 * Coordinates snapshot fetches, queued post-context refreshes, and monotonic request sequencing
 * so navigation context arriving mid-flight always resolves against a fresh snapshot.
 */
export class ProcessSnapshotCoordinator {
  private inFlight = false;
  private pendingRefetch = false;
  private requestSeq = 0;
  private latestAppliedSeq = 0;
  private pendingContext: ProcessesNavigationContext | null = null;
  private readonly handlers: ProcessSnapshotCoordinatorHandlers;

  constructor(handlers: ProcessSnapshotCoordinatorHandlers) {
    this.handlers = handlers;
  }

  isRequestInFlight(): boolean {
    return this.inFlight;
  }

  hasPendingRefetch(): boolean {
    return this.pendingRefetch;
  }

  enqueueNavigationContext(context: ProcessesNavigationContext): Promise<void> {
    this.pendingContext = context;
    return this.requestSnapshot({ queueIfBusy: true });
  }

  async requestSnapshot(options?: { queueIfBusy?: boolean }): Promise<void> {
    if (this.inFlight) {
      if (options?.queueIfBusy) {
        this.pendingRefetch = true;
      }
      return;
    }

    this.inFlight = true;
    const seq = ++this.requestSeq;

    if (this.handlers.isMounted()) {
      this.handlers.onRefreshingChange(true);
    }

    try {
      const next = await this.handlers.fetchSnapshot();
      if (!this.handlers.isMounted() || seq < this.latestAppliedSeq) {
        return;
      }
      this.latestAppliedSeq = seq;
      this.handlers.onSnapshotApplied(next);

      if (this.pendingContext && !this.pendingRefetch) {
        const ctx = this.pendingContext;
        this.pendingContext = null;
        this.handlers.onContextResolved(resolveContextualProcessSelection(next.processes, ctx));
      }
    } catch (error) {
      if (!this.handlers.isMounted() || seq < this.latestAppliedSeq) {
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Unable to retrieve running processes.';
      this.handlers.onFetchError(message);

      if (this.pendingContext && !this.pendingRefetch) {
        const failedCtx = this.pendingContext;
        this.pendingContext = null;
        if (failedCtx.targetPid !== undefined && failedCtx.targetPid !== null) {
          this.handlers.onContextResolved({
            matchedProcess: null,
            notice: null,
            errorNotice: `Unable to verify process PID ${failedCtx.targetPid} against a live snapshot: ${message}`,
          });
        }
      }
    } finally {
      this.inFlight = false;
      if (this.handlers.isMounted()) {
        this.handlers.onLoadingComplete();
        this.handlers.onRefreshingChange(false);
        if (this.pendingRefetch) {
          this.pendingRefetch = false;
          await this.requestSnapshot();
        }
      } else {
        this.pendingRefetch = false;
      }
    }
  }
}
