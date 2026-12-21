import type {
  ActionResult,
  SystemTelemetryState,
  TelemetrySample,
  TimeMachineConfig,
  TimeMachineEvent,
  TimeMachineEventCategory,
  TimeMachineEventSeverity,
  TimeMachinePeriodComparison,
  TimeMachineQueryResult,
  TimeMachineRange,
  TimeMachineSnapshot,
  TimeMachineSummaryStats,
} from '../../../src/types/oracle';

export interface TimeMachineStore {
  getConfig: () => TimeMachineConfig;
  setConfig: (patch: Partial<TimeMachineConfig>) => TimeMachineConfig;
  appendSnapshot: (input: Omit<TimeMachineSnapshot, 'id'>) => TimeMachineSnapshot;
  listSnapshots: (sinceIso?: string | null, limit?: number) => TimeMachineSnapshot[];
  listSnapshotsBetween: (startIso: string, endIso: string, limit?: number) => TimeMachineSnapshot[];
  countSnapshots: () => number;
  appendEvent: (input: Omit<TimeMachineEvent, 'id'>) => TimeMachineEvent;
  listEvents: (options?: {
    sinceIso?: string | null;
    category?: TimeMachineEventCategory | 'all';
    limit?: number;
  }) => TimeMachineEvent[];
  countEvents: () => number;
  prune: (config?: TimeMachineConfig) => void;
  clearAll: () => void;
}

export interface TimeMachineServiceOptions {
  store: TimeMachineStore;
  canReadDb?: () => boolean;
  canWriteDb?: () => boolean;
  getTelemetryState: () => SystemTelemetryState;
  getNetworkThroughput?: () => { rxBps: number | null; txBps: number | null } | null;
  getActiveAlertCount?: () => number;
  subscribeTelemetry?: (cb: (payload: { sample: TelemetrySample | null; error: string | null }) => void) => () => void;
}

function roundTo2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeSummaryStats(snapshots: TimeMachineSnapshot[]): TimeMachineSummaryStats {
  if (snapshots.length === 0) {
    return {
      avgCpuPercent: null,
      maxCpuPercent: null,
      avgMemoryPercent: null,
      maxMemoryPercent: null,
      avgStoragePercent: null,
      avgNetworkRxBps: null,
      avgNetworkTxBps: null,
      sampleCount: 0,
    };
  }

  let cpuSum = 0;
  let cpuCount = 0;
  let cpuMax: number | null = null;
  let memSum = 0;
  let memCount = 0;
  let memMax: number | null = null;
  let storageSum = 0;
  let storageCount = 0;
  let rxSum = 0;
  let rxCount = 0;
  let txSum = 0;
  let txCount = 0;

  for (const s of snapshots) {
    if (typeof s.cpuUsagePercent === 'number' && Number.isFinite(s.cpuUsagePercent)) {
      cpuSum += s.cpuUsagePercent;
      cpuCount++;
      cpuMax = cpuMax === null ? s.cpuUsagePercent : Math.max(cpuMax, s.cpuUsagePercent);
    }
    if (typeof s.memoryUsagePercent === 'number' && Number.isFinite(s.memoryUsagePercent)) {
      memSum += s.memoryUsagePercent;
      memCount++;
      memMax = memMax === null ? s.memoryUsagePercent : Math.max(memMax, s.memoryUsagePercent);
    }
    if (typeof s.storageUsagePercent === 'number' && Number.isFinite(s.storageUsagePercent)) {
      storageSum += s.storageUsagePercent;
      storageCount++;
    }
    if (typeof s.networkRxBps === 'number' && Number.isFinite(s.networkRxBps)) {
      rxSum += s.networkRxBps;
      rxCount++;
    }
    if (typeof s.networkTxBps === 'number' && Number.isFinite(s.networkTxBps)) {
      txSum += s.networkTxBps;
      txCount++;
    }
  }

  return {
    avgCpuPercent: cpuCount > 0 ? roundTo2(cpuSum / cpuCount) : null,
    maxCpuPercent: cpuMax !== null ? roundTo2(cpuMax) : null,
    avgMemoryPercent: memCount > 0 ? roundTo2(memSum / memCount) : null,
    maxMemoryPercent: memMax !== null ? roundTo2(memMax) : null,
    avgStoragePercent: storageCount > 0 ? roundTo2(storageSum / storageCount) : null,
    avgNetworkRxBps: rxCount > 0 ? Math.round(rxSum / rxCount) : null,
    avgNetworkTxBps: txCount > 0 ? Math.round(txSum / txCount) : null,
    sampleCount: snapshots.length,
  };
}

export function rangeToSinceIso(range: TimeMachineRange, nowMs = Date.now()): string | null {
  switch (range) {
    case '1h':
      return new Date(nowMs - 3_600_000).toISOString();
    case '24h':
      return new Date(nowMs - 86_400_000).toISOString();
    case '7d':
      return new Date(nowMs - 7 * 86_400_000).toISOString();
    case '30d':
      return new Date(nowMs - 30 * 86_400_000).toISOString();
    case 'all':
      return null;
  }
}

export class SystemTimeMachineService {
  private readonly store: TimeMachineStore;
  private readonly canReadDb: () => boolean;
  private readonly canWriteDb: () => boolean;
  private readonly getTelemetryState: TimeMachineServiceOptions['getTelemetryState'];
  private readonly getNetworkThroughput?: TimeMachineServiceOptions['getNetworkThroughput'];
  private readonly getActiveAlertCount?: TimeMachineServiceOptions['getActiveAlertCount'];
  private readonly subscribeTelemetry?: TimeMachineServiceOptions['subscribeTelemetry'];

  private unsubscribeTelemetry: (() => void) | null = null;
  private lastCapturedMs = 0;
  private sampleCounter = 0;
  private shuttingDown = false;

  constructor(options: TimeMachineServiceOptions) {
    this.store = options.store;
    this.canReadDb = options.canReadDb ?? (() => true);
    this.canWriteDb = options.canWriteDb ?? (() => true);
    this.getTelemetryState = options.getTelemetryState;
    this.getNetworkThroughput = options.getNetworkThroughput;
    this.getActiveAlertCount = options.getActiveAlertCount;
    this.subscribeTelemetry = options.subscribeTelemetry;
  }

  start(): void {
    if (this.shuttingDown || this.unsubscribeTelemetry) return;
    if (this.subscribeTelemetry) {
      this.unsubscribeTelemetry = this.subscribeTelemetry(({ sample }) => {
        if (!sample || this.shuttingDown || !this.canReadDb() || !this.canWriteDb()) return;
        const cfg = this.store.getConfig();
        if (!cfg.enabled) return;
        const nowMs = Date.now();
        if (nowMs - this.lastCapturedMs >= cfg.sampleIntervalMs) {
          this.persistSample(sample, nowMs, cfg);
        }
      });
    }
  }

  beginShutdown(): void {
    this.shuttingDown = true;
    if (this.unsubscribeTelemetry) {
      this.unsubscribeTelemetry();
      this.unsubscribeTelemetry = null;
    }
  }

  private persistSample(sample: TelemetrySample, nowMs: number, cfg?: TimeMachineConfig): TimeMachineSnapshot | null {
    if (this.shuttingDown || !this.canWriteDb()) return null;
    try {
      const net = this.getNetworkThroughput ? this.getNetworkThroughput() : null;
      const alertCount = this.getActiveAlertCount ? this.getActiveAlertCount() : 0;
      const snapshot = this.store.appendSnapshot({
        capturedAt: sample.timestamp || new Date(nowMs).toISOString(),
        cpuUsagePercent: sample.cpuUsagePercent,
        memoryUsedBytes: sample.memoryUsedBytes,
        memoryTotalBytes: sample.memoryTotalBytes,
        memoryUsagePercent: sample.memoryUsagePercent,
        storageVolume: sample.storageVolume,
        storageUsedBytes: sample.storageUsedBytes,
        storageTotalBytes: sample.storageTotalBytes,
        storageUsagePercent: sample.storageUsagePercent,
        networkRxBps: net?.rxBps ?? null,
        networkTxBps: net?.txBps ?? null,
        uptimeSeconds: sample.uptimeSeconds,
        alertCount,
        metadata: {
          loadAverage1m: sample.loadAverage1m,
        },
      });
      this.lastCapturedMs = nowMs;
      this.sampleCounter += 1;
      if (this.sampleCounter % 20 === 0) {
        this.store.prune(cfg);
      }
      return snapshot;
    } catch {
      return null;
    }
  }

  captureNow(): TimeMachineSnapshot | null {
    if (this.shuttingDown || !this.canWriteDb()) return null;
    const state = this.getTelemetryState();
    const latest = state.latest;
    if (!latest) return null;
    const cfg = this.store.getConfig();
    return this.persistSample(latest, Date.now(), cfg);
  }

  recordEvent(input: {
    category: TimeMachineEventCategory;
    source: string;
    title: string;
    detail: string;
    severity?: TimeMachineEventSeverity;
    occurredAt?: string;
    recordedAt?: string;
    eventType?: string;
    correlationId?: string | null;
    dedupeKey?: string | null;
    dataAvailability?: 'observed' | 'partial' | 'degraded';
    metadata?: Record<string, unknown>;
  }): TimeMachineEvent | null {
    if (this.shuttingDown || !this.canWriteDb()) return null;
    try {
      const occurredAt = input.occurredAt ?? new Date().toISOString();
      return this.store.appendEvent({
        occurredAt,
        recordedAt: input.recordedAt ?? new Date().toISOString(),
        category: input.category,
        eventType: input.eventType ?? 'general',
        source: input.source.slice(0, 80),
        title: input.title.slice(0, 160),
        detail: input.detail.slice(0, 400),
        severity: input.severity ?? 'info',
        correlationId: input.correlationId ?? null,
        dedupeKey: input.dedupeKey ?? null,
        dataAvailability: input.dataAvailability ?? 'observed',
        metadata: input.metadata ?? {},
      });
    } catch {
      return null;
    }
  }

  getConfig(): TimeMachineConfig {
    return this.store.getConfig();
  }

  updateConfig(patch: Partial<TimeMachineConfig>): TimeMachineConfig {
    const next = this.store.setConfig(patch);
    this.store.prune(next);
    return next;
  }

  clearHistory(confirmed: boolean): ActionResult {
    if (!confirmed) {
      return {
        ok: false,
        code: 'CONFIRMATION_REQUIRED',
        message: 'Confirm before clearing Time Machine snapshots and observed event history.',
      };
    }
    this.store.clearAll();
    this.lastCapturedMs = 0;
    return { ok: true, code: 'OK', message: 'Cleared all Time Machine snapshots and events.' };
  }

  query(range: TimeMachineRange = '24h', category: TimeMachineEventCategory | 'all' = 'all'): TimeMachineQueryResult {
    const config = this.store.getConfig();
    const sinceIso = rangeToSinceIso(range);
    const snapshots = this.store.listSnapshots(sinceIso, 1200);
    const events = this.store.listEvents({ sinceIso, category, limit: 150 });
    return {
      config,
      totalStoredSnapshots: this.store.countSnapshots(),
      totalStoredEvents: this.store.countEvents(),
      snapshots,
      events,
      summary: computeSummaryStats(snapshots),
    };
  }

  comparePeriods(windowKey: '24h' | '7d' = '24h', nowMs = Date.now()): TimeMachinePeriodComparison {
    const durationMs = windowKey === '7d' ? 7 * 86_400_000 : 86_400_000;
    const currentEnd = new Date(nowMs).toISOString();
    const currentStart = new Date(nowMs - durationMs).toISOString();
    const prevEnd = currentStart;
    const prevStart = new Date(nowMs - durationMs * 2).toISOString();

    const currentSnaps = this.store.listSnapshotsBetween(currentStart, currentEnd, 4000);
    const prevSnaps = this.store.listSnapshotsBetween(prevStart, prevEnd, 4000);

    const currStats = computeSummaryStats(currentSnaps);
    const prevStats = computeSummaryStats(prevSnaps);

    const diff = (a: number | null, b: number | null): number | null =>
      a !== null && b !== null ? roundTo2(a - b) : null;

    const sufficientData = currStats.sampleCount > 0 && prevStats.sampleCount > 0;
    const note = sufficientData
      ? `Comparing ${currStats.sampleCount} samples in current ${windowKey} against ${prevStats.sampleCount} samples in previous ${windowKey}.`
      : currStats.sampleCount === 0
      ? `No historical snapshots recorded in the current ${windowKey} window yet.`
      : `Only current ${windowKey} window has ${currStats.sampleCount} sample(s); previous ${windowKey} baseline has not accumulated yet.`;

    return {
      windowLabel: windowKey === '7d' ? 'Last 7 days vs previous 7 days' : 'Last 24h vs previous 24h',
      currentRange: { start: currentStart, end: currentEnd, stats: currStats },
      previousRange: { start: prevStart, end: prevEnd, stats: prevStats },
      deltas: {
        cpuPercentDelta: diff(currStats.avgCpuPercent, prevStats.avgCpuPercent),
        memoryPercentDelta: diff(currStats.avgMemoryPercent, prevStats.avgMemoryPercent),
        storagePercentDelta: diff(currStats.avgStoragePercent, prevStats.avgStoragePercent),
        networkRxBpsDelta: diff(currStats.avgNetworkRxBps, prevStats.avgNetworkRxBps),
      },
      sufficientData,
      note,
    };
  }
}
