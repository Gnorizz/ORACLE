import crypto from 'node:crypto';
import type { OracleDatabaseHandle } from '../../../database/migrations';
import type {
  ActionResult,
  AIProviderId,
  AiRequestErrorCode,
  ApplicationsDiscoverySnapshot,
  BlackBoxAiInvestigationRequest,
  BlackBoxAiInvestigationResult,
  BlackBoxDataAvailability,
  BlackBoxEventCategory,
  BlackBoxEventDetail,
  BlackBoxEventQueryRequest,
  BlackBoxEventQueryResult,
  BlackBoxEventRecord,
  BlackBoxEventSeverity,
  BlackBoxOverview,
  BlackBoxSessionInput,
  BlackBoxSessionRecord,
  BlackBoxSessionUpdateInput,
  BlackBoxTelemetryDelta,
  NetworkSnapshot,
  ProcessDiscoverySnapshot,
  StorageVolumesSnapshot,
  SystemAlert,
  TelemetrySample,
  TimeMachineEvent,
  TimeMachineSnapshot,
} from '../../../src/types/oracle';
import { redactSecrets } from '../../security/redact.js';
import type { OracleLogger } from '../../main/logger';
import type { AIProviderService } from './provider.js';
import type { SystemTimeMachineService } from './timeMachine.js';

const DEFAULT_COOLDOWN_MS = 120_000;
const PROCESS_COOLDOWN_MS = 180_000;
const APP_COOLDOWN_MS = 60_000;

const SENSITIVE_META_KEY_RE =
  /(password|passwd|secret|secret_key|token|access_token|refresh_token|id_token|auth_token|apikey|api_key|x-api-key|x-auth-token|client_secret|credential|authorization|bearer|cookie|session_id|sessionid|privatekey|private_key|keymaterial|aws_secret|pem|cert)/i;

export function sanitizeBlackBoxText(raw: string, maxLen = 400): string {
  return redactSecrets(raw, maxLen);
}

export function sanitizeBlackBoxMetadata(
  input: Record<string, unknown> | undefined,
  depth = 0
): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || depth > 3) {
    return {};
  }
  const out: Record<string, unknown> = {};
  let keys = 0;
  for (const [key, val] of Object.entries(input)) {
    if (keys >= 24) break;
    keys++;
    if (SENSITIVE_META_KEY_RE.test(key)) {
      out[key] = '[REDACTED]';
      continue;
    }
    if (val === null || typeof val === 'boolean' || typeof val === 'number') {
      out[key] = typeof val === 'number' && !Number.isFinite(val) ? null : val;
    } else if (typeof val === 'string') {
      out[key] = sanitizeBlackBoxText(val, 240);
    } else if (Array.isArray(val)) {
      out[key] = val.slice(0, 12).map((item) => {
        if (item === null || typeof item === 'boolean' || typeof item === 'number') {
          return typeof item === 'number' && !Number.isFinite(item) ? null : item;
        }
        if (typeof item === 'string') return sanitizeBlackBoxText(item, 120);
        if (typeof item === 'object' && !Array.isArray(item)) {
          return sanitizeBlackBoxMetadata(item as Record<string, unknown>, depth + 1);
        }
        return redactSecrets(String(item), 80);
      });
    } else if (typeof val === 'object') {
      out[key] = sanitizeBlackBoxMetadata(val as Record<string, unknown>, depth + 1);
    }
  }
  return out;
}

export interface BlackBoxServiceOptions {
  blackBoxStore: OracleDatabaseHandle['blackBox'];
  timeMachineStore: OracleDatabaseHandle['timeMachine'];
  timeMachineService?: SystemTimeMachineService;
  aiProviderService?: Pick<AIProviderService, 'generateText'>;
  getAiPolicySettings?: () => { provider: AIProviderId; localOnlyMode: boolean };
  subscribeTelemetry?: (
    cb: (payload: { sample: TelemetrySample | null; error: string | null }) => void
  ) => () => void;
  canReadDb?: () => boolean;
  canWriteDb?: () => boolean;
  canWriteInternal?: () => boolean;
  logger?: OracleLogger;
  nowMs?: () => number;
}

interface TrackedProcessState {
  name: string;
  pid: number;
  cpuPercent: number | null;
  memoryBytes: number | null;
}

interface TrackedNetworkState {
  activePhysicalCount: number;
  source: string;
  physicalStatuses: Map<string, { name: string; status: string }>;
}

export class BlackBoxService {
  private readonly blackBoxStore: OracleDatabaseHandle['blackBox'];
  private readonly timeMachineStore: OracleDatabaseHandle['timeMachine'];
  private readonly timeMachineService?: SystemTimeMachineService;
  private readonly aiProviderService?: Pick<AIProviderService, 'generateText'>;
  private readonly getAiPolicySettings?: () => { provider: AIProviderId; localOnlyMode: boolean };
  private readonly subscribeTelemetry?: BlackBoxServiceOptions['subscribeTelemetry'];
  private readonly canReadDb: () => boolean;
  private readonly canWriteDb: () => boolean;
  private readonly canWriteInternal: () => boolean;
  private readonly logger?: OracleLogger;
  private readonly nowMs: () => number;

  private unsubscribeTelemetry: (() => void) | null = null;
  private shuttingDown = false;
  private started = false;
  private lastSampleGapDetectedAt: string | null = null;
  private lastTelemetryErrorState: string | null = null;

  private readonly dedupeCooldowns = new Map<string, number>();

  // Rolling baseline / prior-state caches for genuine state-transition emission
  private cpuSpikeActive = false;
  private cpuSpikeCorrelationId: string | null = null;
  private memoryPressureActive = false;
  private storagePressureActive = false;
  private prevStoragePercent: number | null = null;

  private prevNotableProcesses: Map<string, TrackedProcessState> | null = null;
  private prevRunningAppIds: Set<string> | null = null;
  private prevAppNamesById = new Map<string, string>();
  private prevNetworkState: TrackedNetworkState | null = null;
  private prevVolumeMounts: Set<string> | null = null;
  private prevCriticalVolumes = new Set<string>();

  constructor(options: BlackBoxServiceOptions) {
    this.blackBoxStore = options.blackBoxStore;
    this.timeMachineStore = options.timeMachineStore;
    this.timeMachineService = options.timeMachineService;
    this.aiProviderService = options.aiProviderService;
    this.getAiPolicySettings = options.getAiPolicySettings;
    this.subscribeTelemetry = options.subscribeTelemetry;
    this.canReadDb = options.canReadDb ?? (() => true);
    this.canWriteDb = options.canWriteDb ?? (() => true);
    this.canWriteInternal = options.canWriteInternal ?? options.canWriteDb ?? (() => true);
    this.logger = options.logger;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  start(): void {
    if (this.shuttingDown || this.started) return;
    this.started = true;

    this.detectStartupGapAndRecordLifecycle();

    if (this.subscribeTelemetry) {
      this.unsubscribeTelemetry = this.subscribeTelemetry(({ sample, error }) => {
        this.observeTelemetrySample(sample, error);
      });
    }
    this.logger?.info('black-box', 'BlackBoxService event recording engine started');
  }

  beginShutdown(): void {
    if (this.shuttingDown) return;
    if (this.unsubscribeTelemetry) {
      this.unsubscribeTelemetry();
      this.unsubscribeTelemetry = null;
    }

    if (this.started && this.canWriteInternal()) {
      this.writeEventDirect(
        {
          category: 'oracle',
          eventType: 'lifecycle.shutdown',
          source: 'BlackBox',
          title: 'ORACLE session closing cleanly',
          detail: 'Desktop session initiated shutdown; Black Box recording stopped cleanly.',
          severity: 'info',
          dataAvailability: 'observed',
          metadata: { reason: 'graceful-shutdown' },
        },
        true
      );
    }
    this.shuttingDown = true;
  }

  isRunning(): boolean {
    return this.started && !this.shuttingDown;
  }

  private detectStartupGapAndRecordLifecycle(): void {
    if (!this.canReadDb() || !this.canWriteDb()) return;
    try {
      const cfg = this.timeMachineStore.getConfig();
      const overview = this.blackBoxStore.getOverviewStats();
      const now = this.nowMs();
      const nowIso = new Date(now).toISOString();
      const gapThresholdMs = Math.max(cfg.sampleIntervalMs * 3, 180_000);

      const latestPriorIso = overview.latestSnapshotAt ?? overview.latestEventAt;
      if (latestPriorIso) {
        const latestMs = Date.parse(latestPriorIso);
        if (Number.isFinite(latestMs) && now - latestMs > gapThresholdMs) {
          const gapMinutes = Math.round((now - latestMs) / 60_000);
          this.lastSampleGapDetectedAt = nowIso;
          this.recordEvent({
            category: 'system',
            eventType: 'recording.gap',
            source: 'BlackBox',
            title: 'Recording gap detected before session resume',
            detail: `No telemetry samples or events were recorded for ~${gapMinutes} minute(s) between ${latestPriorIso} and ${nowIso}. Missing intervals are not interpolated.`,
            severity: 'info',
            occurredAt: nowIso,
            dataAvailability: 'partial',
            dedupeKey: 'lifecycle:startup-gap',
            cooldownMs: 30_000,
            metadata: {
              previousRecordedAt: latestPriorIso,
              resumedAt: nowIso,
              gapMinutes,
            },
          });
        }
      }

      this.recordEvent({
        category: 'oracle',
        eventType: 'lifecycle.startup',
        source: 'BlackBox',
        title: 'ORACLE Black Box recording active',
        detail: cfg.enabled
          ? `Historical event recording started (snapshot interval ${Math.round(cfg.sampleIntervalMs / 1000)}s, retention ${cfg.maxAgeDays}d).`
          : 'ORACLE started with snapshot collection paused by user Time Machine setting; explicit events continue recording.',
        severity: 'info',
        occurredAt: nowIso,
        dataAvailability: cfg.enabled ? 'observed' : 'partial',
        dedupeKey: 'lifecycle:startup',
        cooldownMs: 10_000,
        metadata: {
          timeMachineEnabled: cfg.enabled,
          sampleIntervalMs: cfg.sampleIntervalMs,
          retentionDays: cfg.maxAgeDays,
        },
      });
    } catch (err) {
      this.logger?.warn(
        'black-box',
        `Failed startup gap/lifecycle check: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  recordEvent(input: {
    category: BlackBoxEventCategory;
    eventType?: string;
    source: string;
    title: string;
    detail: string;
    severity?: BlackBoxEventSeverity;
    occurredAt?: string;
    recordedAt?: string;
    correlationId?: string | null;
    dedupeKey?: string | null;
    cooldownMs?: number;
    dataAvailability?: BlackBoxDataAvailability;
    metadata?: Record<string, unknown>;
  }): TimeMachineEvent | null {
    if (this.shuttingDown || !this.canWriteDb()) return null;
    return this.writeEventDirect(input);
  }

  private writeEventDirect(
    input: {
      category: BlackBoxEventCategory;
      eventType?: string;
      source: string;
      title: string;
      detail: string;
      severity?: BlackBoxEventSeverity;
      occurredAt?: string;
      recordedAt?: string;
      correlationId?: string | null;
      dedupeKey?: string | null;
      cooldownMs?: number;
      dataAvailability?: BlackBoxDataAvailability;
      metadata?: Record<string, unknown>;
    },
    forceStoreDirect = false
  ): TimeMachineEvent | null {
    try {
      const now = this.nowMs();
      if (input.dedupeKey) {
        const cooldown = Math.max(0, input.cooldownMs ?? DEFAULT_COOLDOWN_MS);
        const lastMs = this.dedupeCooldowns.get(input.dedupeKey);
        if (lastMs !== undefined && now - lastMs < cooldown) {
          return null;
        }
        this.dedupeCooldowns.set(input.dedupeKey, now);
        // Bound cooldown map size safely
        if (this.dedupeCooldowns.size > 512) {
          const oldestKey = this.dedupeCooldowns.keys().next().value;
          if (oldestKey !== undefined) this.dedupeCooldowns.delete(oldestKey);
        }
      }

      const occurredAt = input.occurredAt ?? new Date(now).toISOString();
      const recordedAt = input.recordedAt ?? new Date(now).toISOString();
      const payload = {
        occurredAt,
        recordedAt,
        category: input.category,
        eventType: sanitizeBlackBoxText(input.eventType ?? 'general', 80) || 'general',
        source: sanitizeBlackBoxText(input.source, 80) || 'ORACLE',
        title: sanitizeBlackBoxText(input.title, 160) || 'Recorded event',
        detail: sanitizeBlackBoxText(input.detail, 400),
        severity: input.severity ?? 'info',
        correlationId: input.correlationId ?? null,
        dedupeKey: input.dedupeKey ?? null,
        dataAvailability: input.dataAvailability ?? ('observed' as const),
        metadata: sanitizeBlackBoxMetadata(input.metadata),
      };

      if (!forceStoreDirect && this.timeMachineService) {
        return this.timeMachineService.recordEvent(payload);
      }
      return this.timeMachineStore.appendEvent(payload);
    } catch {
      return null;
    }
  }

  observeTelemetrySample(sample: TelemetrySample | null, error: string | null): void {
    if (this.shuttingDown || !this.canWriteDb()) return;

    const nowIso = sample?.timestamp ?? new Date(this.nowMs()).toISOString();

    if (error) {
      if (this.lastTelemetryErrorState !== error) {
        this.lastTelemetryErrorState = error;
        this.recordEvent({
          category: 'system',
          eventType: 'telemetry.degraded',
          source: 'SystemTelemetry',
          title: 'System telemetry collection degraded',
          detail: sanitizeBlackBoxText(error, 350),
          severity: 'warning',
          occurredAt: nowIso,
          dedupeKey: 'telemetry:degraded',
          cooldownMs: 180_000,
          dataAvailability: 'degraded',
          metadata: { error: sanitizeBlackBoxText(error, 200) },
        });
      }
      return;
    }

    if (!sample) return;

    if (this.lastTelemetryErrorState !== null) {
      this.lastTelemetryErrorState = null;
      this.recordEvent({
        category: 'system',
        eventType: 'telemetry.restored',
        source: 'SystemTelemetry',
        title: 'System telemetry collection restored',
        detail: 'Live CPU, memory, and storage sampling resumed normally.',
        severity: 'success',
        occurredAt: nowIso,
        dedupeKey: 'telemetry:restored',
        cooldownMs: 60_000,
        dataAvailability: 'observed',
      });
    }

    // 1. CPU spike & recovery state transition
    if (sample.cpuUsagePercent !== null) {
      const cpu = sample.cpuUsagePercent;
      if (!this.cpuSpikeActive && cpu >= 88) {
        this.cpuSpikeActive = true;
        this.cpuSpikeCorrelationId = crypto.randomUUID();
        this.recordEvent({
          category: 'performance',
          eventType: 'telemetry.cpu_spike',
          source: 'SystemTelemetry',
          title: `CPU load spiked to ${cpu.toFixed(1)}%`,
          detail: `Processor utilization crossed high-load transition threshold at ${cpu.toFixed(1)}%.`,
          severity: cpu >= 95 ? 'critical' : 'warning',
          occurredAt: nowIso,
          correlationId: this.cpuSpikeCorrelationId,
          dedupeKey: 'perf:cpu-spike',
          cooldownMs: DEFAULT_COOLDOWN_MS,
          metadata: { cpuUsagePercent: cpu },
        });
      } else if (this.cpuSpikeActive && cpu <= 70) {
        const corr = this.cpuSpikeCorrelationId;
        this.cpuSpikeActive = false;
        this.cpuSpikeCorrelationId = null;
        this.recordEvent({
          category: 'performance',
          eventType: 'telemetry.cpu_recovered',
          source: 'SystemTelemetry',
          title: `CPU load returned to normal (${cpu.toFixed(1)}%)`,
          detail: `Processor utilization dropped below recovery band to ${cpu.toFixed(1)}%.`,
          severity: 'success',
          occurredAt: nowIso,
          correlationId: corr,
          dedupeKey: 'perf:cpu-recovered',
          cooldownMs: 60_000,
          metadata: { cpuUsagePercent: cpu },
        });
      }
    }

    // 2. Memory pressure & recovery transition
    if (sample.memoryUsagePercent !== null) {
      const mem = sample.memoryUsagePercent;
      if (!this.memoryPressureActive && mem >= 88) {
        this.memoryPressureActive = true;
        this.recordEvent({
          category: 'performance',
          eventType: 'telemetry.memory_pressure',
          source: 'SystemTelemetry',
          title: `Memory pressure reached ${mem.toFixed(1)}%`,
          detail: `Physical RAM utilization reached ${mem.toFixed(1)}%.`,
          severity: mem >= 95 ? 'critical' : 'warning',
          occurredAt: nowIso,
          dedupeKey: 'perf:memory-pressure',
          cooldownMs: DEFAULT_COOLDOWN_MS,
          metadata: {
            memoryUsagePercent: mem,
            memoryUsedBytes: sample.memoryUsedBytes,
            memoryTotalBytes: sample.memoryTotalBytes,
          },
        });
      } else if (this.memoryPressureActive && mem <= 78) {
        this.memoryPressureActive = false;
        this.recordEvent({
          category: 'performance',
          eventType: 'telemetry.memory_recovered',
          source: 'SystemTelemetry',
          title: `Memory pressure eased (${mem.toFixed(1)}%)`,
          detail: `Physical RAM utilization dropped back to ${mem.toFixed(1)}%.`,
          severity: 'success',
          occurredAt: nowIso,
          dedupeKey: 'perf:memory-recovered',
          cooldownMs: 60_000,
          metadata: { memoryUsagePercent: mem },
        });
      }
    }

    // 3. Primary volume storage threshold transition
    if (sample.storageUsagePercent !== null) {
      const disk = sample.storageUsagePercent;
      const prev = this.prevStoragePercent;
      this.prevStoragePercent = disk;
      if (!this.storagePressureActive && disk >= 90) {
        this.storagePressureActive = true;
        this.recordEvent({
          category: 'storage',
          eventType: 'storage.primary_pressure',
          source: 'SystemTelemetry',
          title: `Primary disk usage reached ${disk.toFixed(1)}%`,
          detail: `Volume ${sample.storageVolume ?? 'primary'} crossed 90% capacity.`,
          severity: disk >= 96 ? 'critical' : 'warning',
          occurredAt: nowIso,
          dedupeKey: `storage:pressure:${sample.storageVolume ?? 'primary'}`,
          cooldownMs: 300_000,
          metadata: {
            volume: sample.storageVolume,
            usagePercent: disk,
            freeBytes: sample.storageFreeBytes,
          },
        });
      } else if (this.storagePressureActive && disk <= 86) {
        this.storagePressureActive = false;
        this.recordEvent({
          category: 'storage',
          eventType: 'storage.primary_recovered',
          source: 'SystemTelemetry',
          title: `Primary disk usage dropped to ${disk.toFixed(1)}%`,
          detail: `Volume ${sample.storageVolume ?? 'primary'} returned below 86% capacity.`,
          severity: 'success',
          occurredAt: nowIso,
          dedupeKey: `storage:recovered:${sample.storageVolume ?? 'primary'}`,
          cooldownMs: 120_000,
          metadata: { volume: sample.storageVolume, usagePercent: disk },
        });
      } else if (prev !== null && disk - prev >= 2.5 && disk >= 75) {
        this.recordEvent({
          category: 'storage',
          eventType: 'storage.usage_jump',
          source: 'SystemTelemetry',
          title: `Rapid disk utilization increase (+${(disk - prev).toFixed(1)}%)`,
          detail: `Volume ${sample.storageVolume ?? 'primary'} rose from ${prev.toFixed(1)}% to ${disk.toFixed(1)}%.`,
          severity: 'info',
          occurredAt: nowIso,
          dedupeKey: `storage:jump:${sample.storageVolume ?? 'primary'}`,
          cooldownMs: 300_000,
          metadata: { volume: sample.storageVolume, previousPercent: prev, currentPercent: disk },
        });
      }
    }
  }

  observeAlertTriggered(alert: SystemAlert): void {
    if (this.shuttingDown || !this.canWriteDb()) return;
    const corr =
      alert.condition === 'cpu-high' && this.cpuSpikeCorrelationId
        ? this.cpuSpikeCorrelationId
        : crypto.randomUUID();
    this.recordEvent({
      category: 'alert',
      eventType: `alert.${alert.condition}`,
      source: 'SystemAlerts',
      title: alert.title,
      detail: alert.description,
      severity: alert.severity === 'critical' ? 'critical' : 'warning',
      occurredAt: alert.triggeredAt,
      correlationId: corr,
      dedupeKey: `alert:triggered:${alert.condition}:${alert.volume ?? 'global'}`,
      cooldownMs: 30_000,
      metadata: {
        alertId: alert.id,
        condition: alert.condition,
        currentValue: alert.currentValue,
        thresholdValue: alert.thresholdValue,
        unit: alert.unit,
        volume: alert.volume,
      },
    });
  }

  observeProcessSnapshot(snapshot: ProcessDiscoverySnapshot): void {
    if (this.shuttingDown || !this.canWriteDb() || !snapshot.available) return;

    const currentNotable = new Map<string, TrackedProcessState>();
    for (const proc of snapshot.processes) {
      const cpu = proc.cpuUsagePercent ?? 0;
      const mem = proc.workingSetBytes ?? 0;
      const isNotable = cpu >= 30 || mem >= 512 * 1024 * 1024;
      if (isNotable) {
        currentNotable.set(`${proc.name.toLowerCase()}:${proc.pid}`, {
          name: proc.name,
          pid: proc.pid,
          cpuPercent: proc.cpuUsagePercent,
          memoryBytes: proc.workingSetBytes,
        });
      }
    }

    if (this.prevNotableProcesses === null) {
      this.prevNotableProcesses = currentNotable;
      return;
    }

    const occurredAt = snapshot.collectedAt ?? new Date(this.nowMs()).toISOString();

    for (const [key, proc] of currentNotable.entries()) {
      const prev = this.prevNotableProcesses.get(key);
      const memMb = proc.memoryBytes !== null ? Math.round(proc.memoryBytes / (1024 * 1024)) : null;
      const highSpike = (proc.cpuPercent ?? 0) >= 40 || (memMb ?? 0) >= 1024;
      if (!prev && highSpike) {
        this.recordEvent({
          category: 'process',
          eventType: 'process.high_resource',
          source: 'ProcessMonitor',
          title: `High-resource process observed: ${proc.name}`,
          detail: `PID ${proc.pid}${proc.cpuPercent !== null ? ` · CPU ${proc.cpuPercent.toFixed(1)}%` : ''}${memMb !== null ? ` · RAM ${memMb} MB` : ''}`,
          severity: (proc.cpuPercent ?? 0) >= 75 ? 'warning' : 'info',
          occurredAt,
          correlationId: this.cpuSpikeCorrelationId,
          dedupeKey: `proc:spike:${proc.name.toLowerCase()}:${proc.pid}`,
          cooldownMs: PROCESS_COOLDOWN_MS,
          metadata: {
            pid: proc.pid,
            processName: proc.name,
            cpuPercent: proc.cpuPercent,
            memoryBytes: proc.memoryBytes,
          },
        });
      }
    }

    for (const [key, prevProc] of this.prevNotableProcesses.entries()) {
      if (!currentNotable.has(key)) {
        const memMb =
          prevProc.memoryBytes !== null ? Math.round(prevProc.memoryBytes / (1024 * 1024)) : null;
        if ((prevProc.cpuPercent ?? 0) >= 35 || (memMb ?? 0) >= 1024) {
          this.recordEvent({
            category: 'process',
            eventType: 'process.exited',
            source: 'ProcessMonitor',
            title: `Heavy process exited: ${prevProc.name}`,
            detail: `Previously active process PID ${prevProc.pid} is no longer running in latest process snapshot.`,
            severity: 'info',
            occurredAt,
            dedupeKey: `proc:exit:${prevProc.name.toLowerCase()}:${prevProc.pid}`,
            cooldownMs: PROCESS_COOLDOWN_MS,
            metadata: {
              pid: prevProc.pid,
              processName: prevProc.name,
              lastCpuPercent: prevProc.cpuPercent,
              lastMemoryBytes: prevProc.memoryBytes,
            },
          });
        }
      }
    }

    this.prevNotableProcesses = currentNotable;
  }

  observeApplicationsSnapshot(snapshot: ApplicationsDiscoverySnapshot): void {
    if (this.shuttingDown || !this.canWriteDb() || !snapshot.available) return;

    const currentRunning = new Set<string>();
    const currentNames = new Map<string, string>();
    for (const app of snapshot.applications) {
      currentNames.set(app.id, app.name);
      if (app.running) {
        currentRunning.add(app.id);
      }
    }

    if (this.prevRunningAppIds === null) {
      this.prevRunningAppIds = currentRunning;
      this.prevAppNamesById = currentNames;
      return;
    }

    const occurredAt = snapshot.collectedAt ?? new Date(this.nowMs()).toISOString();

    for (const appId of currentRunning) {
      if (!this.prevRunningAppIds.has(appId)) {
        const appName = currentNames.get(appId) ?? appId;
        this.recordEvent({
          category: 'applications',
          eventType: 'application.running',
          source: 'ApplicationsMonitor',
          title: `Application detected running: ${appName}`,
          detail: `Installed application "${appName}" transitioned to active running state.`,
          severity: 'info',
          occurredAt,
          dedupeKey: `app:running:${appId}`,
          cooldownMs: APP_COOLDOWN_MS,
          metadata: { appId, appName },
        });
      }
    }

    for (const prevId of this.prevRunningAppIds) {
      if (!currentRunning.has(prevId)) {
        const appName = currentNames.get(prevId) ?? this.prevAppNamesById.get(prevId) ?? prevId;
        this.recordEvent({
          category: 'applications',
          eventType: 'application.stopped',
          source: 'ApplicationsMonitor',
          title: `Application no longer running: ${appName}`,
          detail: `Installed application "${appName}" has no associated running processes in latest scan.`,
          severity: 'info',
          occurredAt,
          dedupeKey: `app:stopped:${prevId}`,
          cooldownMs: APP_COOLDOWN_MS,
          metadata: { appId: prevId, appName },
        });
      }
    }

    this.prevRunningAppIds = currentRunning;
    this.prevAppNamesById = currentNames;
  }

  observeNetworkSnapshot(snapshot: NetworkSnapshot): void {
    if (this.shuttingDown || !this.canWriteDb() || !snapshot.available) return;

    const physicalStatuses = new Map<string, { name: string; status: string }>();
    for (const adapter of snapshot.adapters) {
      if (!adapter.isVirtual && adapter.kind !== 'loopback' && adapter.kind !== 'virtual') {
        physicalStatuses.set(adapter.id, { name: adapter.name, status: adapter.status });
      }
    }

    if (this.prevNetworkState === null) {
      this.prevNetworkState = {
        activePhysicalCount: snapshot.activePhysicalCount,
        source: snapshot.source,
        physicalStatuses,
      };
      return;
    }

    const occurredAt = snapshot.collectedAt ?? new Date(this.nowMs()).toISOString();

    if (this.prevNetworkState.activePhysicalCount > 0 && snapshot.activePhysicalCount === 0) {
      this.recordEvent({
        category: 'network',
        eventType: 'network.connectivity_lost',
        source: 'NetworkMonitor',
        title: 'All active physical network adapters went down',
        detail: `Active physical adapter count dropped from ${this.prevNetworkState.activePhysicalCount} to 0.`,
        severity: 'warning',
        occurredAt,
        dedupeKey: 'net:connectivity-lost',
        cooldownMs: 30_000,
        metadata: { previousActivePhysical: this.prevNetworkState.activePhysicalCount },
      });
    } else if (this.prevNetworkState.activePhysicalCount === 0 && snapshot.activePhysicalCount > 0) {
      this.recordEvent({
        category: 'network',
        eventType: 'network.connectivity_restored',
        source: 'NetworkMonitor',
        title: 'Physical network connectivity restored',
        detail: `${snapshot.activePhysicalCount} active physical adapter(s) are now up.`,
        severity: 'success',
        occurredAt,
        dedupeKey: 'net:connectivity-restored',
        cooldownMs: 30_000,
        metadata: { activePhysicalCount: snapshot.activePhysicalCount },
      });
    }

    for (const [id, curr] of physicalStatuses.entries()) {
      const prev = this.prevNetworkState.physicalStatuses.get(id);
      if (prev && prev.status !== curr.status) {
        this.recordEvent({
          category: 'network',
          eventType: 'network.adapter_state_changed',
          source: 'NetworkMonitor',
          title: `Network adapter ${curr.name}: ${curr.status}`,
          detail: `Adapter operational status changed from "${prev.status}" to "${curr.status}".`,
          severity: curr.status === 'down' ? 'warning' : 'info',
          occurredAt,
          dedupeKey: `net:adapter:${id}:${curr.status}`,
          cooldownMs: 30_000,
          metadata: { adapterName: curr.name, previousStatus: prev.status, status: curr.status },
        });
      }
    }

    if (this.prevNetworkState.source !== snapshot.source && snapshot.source === 'os-fallback') {
      this.recordEvent({
        category: 'network',
        eventType: 'network.telemetry_degraded',
        source: 'NetworkMonitor',
        title: 'Network throughput switched to OS interface fallback',
        detail: 'Detailed adapter throughput counters were unavailable; reporting basic OS interface presence only.',
        severity: 'info',
        occurredAt,
        dedupeKey: 'net:source-fallback',
        cooldownMs: 180_000,
        dataAvailability: 'degraded',
      });
    }

    this.prevNetworkState = {
      activePhysicalCount: snapshot.activePhysicalCount,
      source: snapshot.source,
      physicalStatuses,
    };
  }

  observeStorageVolumesSnapshot(snapshot: StorageVolumesSnapshot): void {
    if (this.shuttingDown || !this.canWriteDb() || !snapshot.available) return;

    const currentMounts = new Set(snapshot.volumes.map((v) => v.mount.toUpperCase()));
    const occurredAt = snapshot.collectedAt ?? new Date(this.nowMs()).toISOString();

    if (this.prevVolumeMounts !== null) {
      for (const mount of currentMounts) {
        if (!this.prevVolumeMounts.has(mount)) {
          this.recordEvent({
            category: 'storage',
            eventType: 'storage.volume_detected',
            source: 'StorageMonitor',
            title: `Storage volume attached: ${mount}`,
            detail: `Volume ${mount} appeared in inspected local storage inventory.`,
            severity: 'info',
            occurredAt,
            dedupeKey: `storage:mount:${mount}`,
            cooldownMs: 30_000,
            metadata: { mount },
          });
        }
      }
      for (const oldMount of this.prevVolumeMounts) {
        if (!currentMounts.has(oldMount)) {
          this.recordEvent({
            category: 'storage',
            eventType: 'storage.volume_removed',
            source: 'StorageMonitor',
            title: `Storage volume no longer mounted: ${oldMount}`,
            detail: `Volume ${oldMount} is no longer present in inspected local storage inventory.`,
            severity: 'info',
            occurredAt,
            dedupeKey: `storage:unmount:${oldMount}`,
            cooldownMs: 30_000,
            metadata: { mount: oldMount },
          });
        }
      }
    }
    this.prevVolumeMounts = currentMounts;

    for (const vol of snapshot.volumes) {
      const mountKey = vol.mount.toUpperCase();
      if (vol.usagePercent !== null && vol.usagePercent >= snapshot.criticalThreshold) {
        if (!this.prevCriticalVolumes.has(mountKey)) {
          this.prevCriticalVolumes.add(mountKey);
          this.recordEvent({
            category: 'storage',
            eventType: 'storage.volume_critical',
            source: 'StorageMonitor',
            title: `Volume ${vol.mount} critically full (${vol.usagePercent.toFixed(1)}%)`,
            detail: `Free space fell below critical threshold on ${vol.mount}.`,
            severity: 'critical',
            occurredAt,
            dedupeKey: `storage:critical:${mountKey}`,
            cooldownMs: 300_000,
            metadata: { mount: vol.mount, usagePercent: vol.usagePercent, freeBytes: vol.freeBytes },
          });
        }
      } else {
        this.prevCriticalVolumes.delete(mountKey);
      }
    }
  }

  getOverview(): BlackBoxOverview {
    const cfg = this.timeMachineStore.getConfig();
    const stats = this.blackBoxStore.getOverviewStats();
    const recordingActive = this.isRunning() && cfg.enabled;

    let healthStatus: BlackBoxOverview['healthStatus'] = 'recording';
    let healthNote = `Actively recording state-transition events and periodic telemetry (${Math.round(cfg.sampleIntervalMs / 1000)}s cadence).`;

    if (this.lastTelemetryErrorState) {
      healthStatus = 'degraded';
      healthNote = `Live telemetry reported an error (${this.lastTelemetryErrorState}); explicit events continue recording.`;
    } else if (!cfg.enabled) {
      healthStatus = 'paused';
      healthNote = 'Periodic Time Machine snapshot capture is paused; state-transition events continue recording.';
    }

    const limitations: string[] = [
      'ORACLE Black Box captures system telemetry transitions, alerts, lifecycle boundaries, and explicit ORACLE/OS management actions—not keystrokes, screen contents, microphone audio, or network payloads.',
      `Telemetry snapshots are sampled at ${Math.round(cfg.sampleIntervalMs / 1000)}s intervals; sub-interval spikes between samples cannot be reconstructed unless an alert or process transition fired.`,
    ];
    if (this.lastSampleGapDetectedAt) {
      limitations.push(
        `A recording gap was detected when ORACLE resumed at ${this.lastSampleGapDetectedAt} (recorded when ORACLE is closed or suspended).`
      );
    }

    return {
      runtime: 'electron',
      recordingActive,
      timeMachineEnabled: cfg.enabled,
      sampleIntervalMs: cfg.sampleIntervalMs,
      retentionDays: cfg.maxAgeDays,
      maxEvents: cfg.maxEvents,
      maxSnapshots: cfg.maxSnapshots,
      totalEvents: stats.totalEvents,
      totalSnapshots: stats.totalSnapshots,
      totalSessions: stats.totalSessions,
      earliestEventAt: stats.earliestEventAt,
      latestEventAt: stats.latestEventAt,
      earliestSnapshotAt: stats.earliestSnapshotAt,
      latestSnapshotAt: stats.latestSnapshotAt,
      storageBytes: stats.storageBytes,
      categoryBreakdown: stats.categoryBreakdown,
      lastSampleGapDetectedAt: this.lastSampleGapDetectedAt,
      healthStatus,
      healthNote,
      limitations,
    };
  }

  queryEvents(request: BlackBoxEventQueryRequest = {}): BlackBoxEventQueryResult {
    const limit = Math.max(1, Math.min(200, Math.floor(request.limit ?? 80)));
    const offset = Math.max(0, Math.floor(request.offset ?? 0));
    const { events, totalMatchingEvents } = this.blackBoxStore.queryEvents({
      ...request,
      limit,
      offset,
    });

    let snapshots: TimeMachineSnapshot[] = [];
    const windowStartAt = request.startAt ?? null;
    const windowEndAt = request.endAt ?? null;

    if (request.includeSnapshots !== false) {
      const startIso = windowStartAt ?? '1970-01-01T00:00:00.000Z';
      const endIso = windowEndAt ?? new Date(this.nowMs() + 60_000).toISOString();
      snapshots = this.timeMachineStore.listSnapshotsBetween(startIso, endIso, 600);
    }

    const limitations: string[] = [];
    const cfg = this.timeMachineStore.getConfig();
    if (!cfg.enabled) {
      limitations.push('Periodic Time Machine snapshot capture is currently disabled.');
    }
    if (request.includeSnapshots !== false && snapshots.length === 0) {
      limitations.push('No measured telemetry snapshots exist in this exact time window.');
    }

    return {
      events,
      totalMatchingEvents,
      limit,
      offset,
      hasMore: offset + events.length < totalMatchingEvents,
      snapshots,
      windowStartAt,
      windowEndAt,
      limitations,
    };
  }

  getEventDetail(eventId: string, windowMinutes = 15): BlackBoxEventDetail | null {
    const event = this.blackBoxStore.getEventById(eventId);
    if (!event) return null;

    const safeWindowMin = Math.max(1, Math.min(180, Math.round(windowMinutes)));
    const windowMs = safeWindowMin * 60_000;
    const eventMs = Date.parse(event.occurredAt);
    const anchorMs = Number.isFinite(eventMs) ? eventMs : this.nowMs();
    const windowStartAt = new Date(anchorMs - windowMs).toISOString();
    const windowEndAt = new Date(anchorMs + windowMs).toISOString();

    const surroundingSnapshots = this.timeMachineStore.listSnapshotsBetween(
      windowStartAt,
      windowEndAt,
      400
    );
    const cfg = this.timeMachineStore.getConfig();
    const duringToleranceMs = Math.max(cfg.sampleIntervalMs, 60_000);

    let closestBefore: TimeMachineSnapshot | null = null;
    let closestAfter: TimeMachineSnapshot | null = null;
    let closestDuring: TimeMachineSnapshot | null = null;
    let closestDuringDiff = Infinity;

    for (const snap of surroundingSnapshots) {
      const snapMs = Date.parse(snap.capturedAt);
      if (!Number.isFinite(snapMs)) continue;
      if (snapMs <= anchorMs) {
        if (!closestBefore || Date.parse(closestBefore.capturedAt) < snapMs) {
          closestBefore = snap;
        }
      }
      if (snapMs >= anchorMs) {
        if (!closestAfter || Date.parse(closestAfter.capturedAt) > snapMs) {
          closestAfter = snap;
        }
      }
      const absDiff = Math.abs(snapMs - anchorMs);
      if (absDiff <= duringToleranceMs && absDiff < closestDuringDiff) {
        closestDuringDiff = absDiff;
        closestDuring = snap;
      }
    }

    const diffNum = (a: number | null | undefined, b: number | null | undefined): number | null =>
      typeof a === 'number' && Number.isFinite(a) && typeof b === 'number' && Number.isFinite(b)
        ? Math.round((a - b) * 100) / 100
        : null;

    const deltas: BlackBoxTelemetryDelta = {
      cpuPercentDelta: diffNum(closestAfter?.cpuUsagePercent, closestBefore?.cpuUsagePercent),
      memoryPercentDelta: diffNum(closestAfter?.memoryUsagePercent, closestBefore?.memoryUsagePercent),
      storagePercentDelta: diffNum(
        closestAfter?.storageUsagePercent,
        closestBefore?.storageUsagePercent
      ),
      networkRxBpsDelta: diffNum(closestAfter?.networkRxBps, closestBefore?.networkRxBps),
      networkTxBpsDelta: diffNum(closestAfter?.networkTxBps, closestBefore?.networkTxBps),
      elapsedSeconds:
        closestBefore && closestAfter
          ? Math.max(
              0,
              Math.round((Date.parse(closestAfter.capturedAt) - Date.parse(closestBefore.capturedAt)) / 1000)
            )
          : null,
    };

    const gaps: string[] = [];
    const expectedGapThresholdMs = Math.max(cfg.sampleIntervalMs * 2.5, 180_000);
    if (surroundingSnapshots.length === 0) {
      gaps.push(
        `No Time Machine telemetry samples were recorded within ±${safeWindowMin} minutes of this event.`
      );
    } else {
      if (!closestBefore) {
        gaps.push('No measured baseline telemetry sample exists immediately before this event.');
      }
      if (!closestAfter) {
        gaps.push('No measured telemetry sample was captured immediately after this event.');
      }
      for (let i = 1; i < surroundingSnapshots.length; i++) {
        const prevMs = Date.parse(surroundingSnapshots[i - 1].capturedAt);
        const currMs = Date.parse(surroundingSnapshots[i].capturedAt);
        if (Number.isFinite(prevMs) && Number.isFinite(currMs) && currMs - prevMs > expectedGapThresholdMs) {
          const gapMin = Math.round((currMs - prevMs) / 60_000);
          gaps.push(
            `Telemetry gap of ~${gapMin} minute(s) between ${surroundingSnapshots[i - 1].capturedAt} and ${surroundingSnapshots[i].capturedAt}.`
          );
          if (gaps.length >= 4) break;
        }
      }
    }

    const limitations: string[] = [];
    if (event.dataAvailability !== 'observed') {
      limitations.push(
        `Event was recorded with "${event.dataAvailability}" telemetry visibility.`
      );
    }
    if (!closestBefore || !closestAfter) {
      limitations.push(
        'Before/after metric deltas require measured snapshots on both sides of the event and are left unavailable rather than interpolated.'
      );
    }

    const relatedEvents = this.blackBoxStore.listRelatedEvents({
      occurredAt: event.occurredAt,
      correlationId: event.correlationId,
      excludeId: event.id,
      windowMs: 120_000,
      limit: 20,
    });

    return {
      event,
      windowMinutes: safeWindowMin,
      windowStartAt,
      windowEndAt,
      closestBefore,
      closestDuring,
      closestAfter,
      deltas,
      surroundingSnapshots,
      relatedEvents,
      gaps,
      limitations,
    };
  }

  listSessions(): BlackBoxSessionRecord[] {
    return this.blackBoxStore.listSessions();
  }

  createSession(input: BlackBoxSessionInput): BlackBoxSessionRecord {
    return this.blackBoxStore.createSession({
      ...input,
      title: sanitizeBlackBoxText(input.title, 120),
      notes: sanitizeBlackBoxText(input.notes, 4000),
    });
  }

  updateSession(input: BlackBoxSessionUpdateInput): BlackBoxSessionRecord {
    return this.blackBoxStore.updateSession({
      ...input,
      title: input.title !== undefined ? sanitizeBlackBoxText(input.title, 120) : undefined,
      notes: input.notes !== undefined ? sanitizeBlackBoxText(input.notes, 4000) : undefined,
    });
  }

  deleteSession(sessionId: string): void {
    this.blackBoxStore.deleteSession(sessionId);
  }

  clearHistory(confirmed: boolean, preserveSessions = true): ActionResult {
    if (!confirmed) {
      return {
        ok: false,
        code: 'CONFIRMATION_REQUIRED',
        message: 'Explicit confirmation is required before clearing Black Box recorded history.',
      };
    }
    this.blackBoxStore.clearHistory(preserveSessions);
    this.dedupeCooldowns.clear();
    return {
      ok: true,
      code: 'OK',
      message: preserveSessions
        ? 'Cleared Black Box events and telemetry snapshots. Saved investigation sessions were preserved.'
        : 'Cleared all Black Box events, telemetry snapshots, and saved investigation sessions.',
    };
  }

  async investigateWithAi(
    request: BlackBoxAiInvestigationRequest
  ): Promise<BlackBoxAiInvestigationResult> {
    const now = this.nowMs();
    const generatedAt = new Date(now).toISOString();
    const windowEndAt = request.endAt ?? generatedAt;
    const windowStartAt =
      request.startAt ?? new Date(Date.parse(windowEndAt) - 24 * 3_600_000).toISOString();

    const { events } = this.blackBoxStore.queryEvents({
      startAt: windowStartAt,
      endAt: windowEndAt,
      categories: request.categories,
      limit: 60,
      offset: 0,
    });
    const snapshots = this.timeMachineStore.listSnapshotsBetween(windowStartAt, windowEndAt, 200);
    const selectedDetail = request.selectedEventId
      ? this.getEventDetail(request.selectedEventId, 15)
      : null;

    // Deterministic baseline analysis strictly separating facts, correlations, hypotheses, and missing evidence
    const observedFacts: string[] = [];
    const correlations: string[] = [];
    const hypotheses: string[] = [];
    const missingEvidence: string[] = [];

    observedFacts.push(
      `Inspected ${events.length} recorded Black Box event(s) and ${snapshots.length} Time Machine snapshot(s) between ${windowStartAt} and ${windowEndAt}.`
    );

    const warningOrCritical = events.filter(
      (e) => e.severity === 'warning' || e.severity === 'error' || e.severity === 'critical'
    );
    if (warningOrCritical.length > 0) {
      observedFacts.push(
        `Detected ${warningOrCritical.length} warning/error/critical event(s): ${warningOrCritical
          .slice(0, 4)
          .map((e) => `${e.title} (${e.occurredAt})`)
          .join('; ')}.`
      );
    } else if (events.length > 0) {
      observedFacts.push('No warning, error, or critical severity events were recorded in this window.');
    }

    if (snapshots.length > 0) {
      const cpus = snapshots
        .map((s) => s.cpuUsagePercent)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const mems = snapshots
        .map((s) => s.memoryUsagePercent)
        .filter((v): v is number => v !== null && Number.isFinite(v));
      if (cpus.length > 0) {
        observedFacts.push(
          `Measured CPU range across ${cpus.length} sample(s): avg ${(
            cpus.reduce((a, b) => a + b, 0) / cpus.length
          ).toFixed(1)}%, peak ${Math.max(...cpus).toFixed(1)}%.`
        );
      }
      if (mems.length > 0) {
        observedFacts.push(
          `Measured memory range across ${mems.length} sample(s): avg ${(
            mems.reduce((a, b) => a + b, 0) / mems.length
          ).toFixed(1)}%, peak ${Math.max(...mems).toFixed(1)}%.`
        );
      }
    }

    if (selectedDetail) {
      observedFacts.push(
        `Focus event "${selectedDetail.event.title}" [${selectedDetail.event.category}/${selectedDetail.event.severity}] occurred at ${selectedDetail.event.occurredAt} from source ${selectedDetail.event.source}.`
      );
      if (selectedDetail.relatedEvents.length > 0) {
        correlations.push(
          `Found ${selectedDetail.relatedEvents.length} temporally nearby or correlation-linked event(s) within ±2 minutes (${selectedDetail.relatedEvents
            .slice(0, 3)
            .map((r) => `${r.category}: ${r.title}`)
            .join('; ')}). Temporal proximity alone does not confirm root causation.`
        );
      }
      if (selectedDetail.deltas.cpuPercentDelta !== null || selectedDetail.deltas.memoryPercentDelta !== null) {
        const parts: string[] = [];
        if (selectedDetail.deltas.cpuPercentDelta !== null) {
          parts.push(`CPU ${selectedDetail.deltas.cpuPercentDelta >= 0 ? '+' : ''}${selectedDetail.deltas.cpuPercentDelta}%`);
        }
        if (selectedDetail.deltas.memoryPercentDelta !== null) {
          parts.push(`RAM ${selectedDetail.deltas.memoryPercentDelta >= 0 ? '+' : ''}${selectedDetail.deltas.memoryPercentDelta}%`);
        }
        correlations.push(
          `Measured before-vs-after telemetry across ${selectedDetail.deltas.elapsedSeconds ?? '?'}s showed ${parts.join(', ')} around this event.`
        );
      }
      for (const gap of selectedDetail.gaps) {
        missingEvidence.push(gap);
      }
    }

    const gapEvents = events.filter((e) => e.eventType === 'recording.gap');
    if (gapEvents.length > 0) {
      missingEvidence.push(
        `${gapEvents.length} recording gap event(s) occurred in this timeframe (ORACLE was stopped or suspended during those intervals).`
      );
    }
    if (snapshots.length === 0) {
      missingEvidence.push('No Time Machine telemetry snapshots were available in this range to measure CPU, RAM, disk, or network deltas.');
    }
    if (events.length === 0) {
      missingEvidence.push('No Black Box events were recorded during this window.');
    }
    if (correlations.length === 0) {
      correlations.push('No multi-event correlation cluster or correlated telemetry shift was detected in the available samples.');
    }

    if (warningOrCritical.some((e) => e.category === 'performance' || e.category === 'alert')) {
      hypotheses.push(
        'Resource contention spikes (CPU or memory) may explain adjacent slowdowns or alert triggers; verify active processes in the Processes module.'
      );
    }
    if (warningOrCritical.some((e) => e.category === 'network')) {
      hypotheses.push(
        'Adapter state changes or throughput degradation may explain transient connectivity disruptions during this window.'
      );
    }
    if (hypotheses.length === 0) {
      hypotheses.push(
        events.length > 0
          ? 'Recorded activity appears consistent with normal system transitions without clear failure signatures.'
          : 'Insufficient recorded evidence to form an incident hypothesis for this range.'
      );
    }
    missingEvidence.push(
      'Sub-interval process execution spikes, Windows Kernel/ETW traces, and external network packet payloads are intentionally excluded from Black Box recording.'
    );

    const policy = this.getAiPolicySettings?.() ?? { provider: 'none' as const, localOnlyMode: true };

    if (!request.useAi || !this.aiProviderService || policy.provider === 'none') {
      return {
        generatedAt,
        runtime: 'electron',
        question: request.question,
        windowStartAt,
        windowEndAt,
        analyzedEventCount: events.length,
        analyzedSnapshotCount: snapshots.length,
        observedFacts,
        correlations,
        hypotheses,
        missingEvidence,
        aiUsed: false,
        provider: policy.provider,
        code: policy.provider === 'none' ? 'PROVIDER_NOT_CONFIGURED' : 'OK',
        note:
          policy.provider === 'none'
            ? 'Deterministic local forensic summary (no external AI provider configured).'
            : 'Deterministic local forensic summary.',
      };
    }

    const sanitizedQuestion = sanitizeBlackBoxText(request.question, 600);
    const evidenceLines = events
      .slice(0, 25)
      .map(
        (e) =>
          `- [${e.occurredAt}] [${e.category}/${e.severity}] (${e.eventType}) ${sanitizeBlackBoxText(e.title, 120)}: ${sanitizeBlackBoxText(e.detail, 180)}`
      )
      .join('\n');

    const prompt = [
      `User investigation question: ${sanitizedQuestion}`,
      `Window: ${windowStartAt} to ${windowEndAt}`,
      `Telemetry summary: ${snapshots.length} samples.`,
      observedFacts.map((f) => `Fact: ${f}`).join('\n'),
      selectedDetail
        ? `Selected event correlation: before=${selectedDetail.closestBefore?.capturedAt ?? 'none'}, after=${selectedDetail.closestAfter?.capturedAt ?? 'none'}, gaps=${selectedDetail.gaps.join('; ') || 'none'}`
        : '',
      'Recent redacted events:',
      evidenceLines || '(none)',
      '',
      'Respond concisely using EXACTLY these four uppercase section headings:',
      'OBSERVED FACTS:',
      'CORRELATIONS:',
      'HYPOTHESES:',
      'MISSING EVIDENCE:',
      'Never present temporal proximity as proven causation, and never invent unrecorded telemetry.',
    ]
      .filter(Boolean)
      .join('\n');

    const aiRes = await this.aiProviderService.generateText({
      prompt,
      systemInstruction:
        'You are ORACLE Black Box Forensic Analyst. Strictly separate direct observed facts, temporal correlations, cautious hypotheses, and missing evidence. Never fabricate system measurements.',
      maxOutputTokens: 900,
      temperature: 0.2,
      stream: false,
      timeoutMs: 25_000,
    });

    if (!aiRes.ok || !aiRes.text) {
      return {
        generatedAt,
        runtime: 'electron',
        question: request.question,
        windowStartAt,
        windowEndAt,
        analyzedEventCount: events.length,
        analyzedSnapshotCount: snapshots.length,
        observedFacts,
        correlations,
        hypotheses,
        missingEvidence,
        aiUsed: false,
        provider: aiRes.provider,
        code: aiRes.code,
        note: aiRes.message,
      };
    }

    const parsed = parseStructuredSections(aiRes.text);
    return {
      generatedAt,
      runtime: 'electron',
      question: request.question,
      windowStartAt,
      windowEndAt,
      analyzedEventCount: events.length,
      analyzedSnapshotCount: snapshots.length,
      observedFacts: parsed.observedFacts.length > 0 ? parsed.observedFacts : observedFacts,
      correlations: parsed.correlations.length > 0 ? parsed.correlations : correlations,
      hypotheses: parsed.hypotheses.length > 0 ? parsed.hypotheses : hypotheses,
      missingEvidence: parsed.missingEvidence.length > 0 ? parsed.missingEvidence : missingEvidence,
      aiUsed: true,
      provider: aiRes.provider,
      code: 'OK' as AiRequestErrorCode,
      note: `Structured analysis assisted by ${aiRes.provider === 'gemini' ? 'Gemini' : 'Local AI'} with deterministic grounding.`,
    };
  }
}

function parseStructuredSections(raw: string): {
  observedFacts: string[];
  correlations: string[];
  hypotheses: string[];
  missingEvidence: string[];
} {
  const buckets = {
    observedFacts: [] as string[],
    correlations: [] as string[],
    hypotheses: [] as string[],
    missingEvidence: [] as string[],
  };
  let active: keyof typeof buckets | null = null;
  for (const rawLine of raw.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const upper = line.replace(/[*#:]/g, '').trim().toUpperCase();
    if (upper === 'OBSERVED FACTS') {
      active = 'observedFacts';
      continue;
    }
    if (upper === 'CORRELATIONS') {
      active = 'correlations';
      continue;
    }
    if (upper === 'HYPOTHESES') {
      active = 'hypotheses';
      continue;
    }
    if (upper === 'MISSING EVIDENCE') {
      active = 'missingEvidence';
      continue;
    }
    if (active) {
      const cleaned = line.replace(/^[-•*\d.)]+\s*/, '').trim();
      if (cleaned) buckets[active].push(cleaned);
    }
  }
  return buckets;
}
