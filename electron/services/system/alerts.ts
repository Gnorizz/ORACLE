import crypto from 'node:crypto';
import type {
  ActionResult,
  SystemAlert,
  SystemAlertCondition,
  SystemAlertSeverity,
  SystemAlertSummary,
  SystemAlertThresholds,
  TelemetrySample,
} from '../../../src/types/oracle';
import type { OracleLogger } from '../../main/logger';
import type { SystemTelemetryService } from './telemetry';

export const DEFAULT_ALERT_THRESHOLDS: SystemAlertThresholds = {
  enabled: true,
  cpuWarningThreshold: 85,
  memoryWarningThreshold: 85,
  storageWarningThreshold: 90,
  cpuConsecutiveSamples: 3,
  memoryConsecutiveSamples: 2,
  cooldownMs: 5 * 60 * 1000, // 5 minutes
};

export const MAX_ALERT_HISTORY = 100;

const RECOVERY_HYSTERESIS_PERCENT = 5;
const STORAGE_HYSTERESIS_PERCENT = 3;
const RECOVERY_CONSECUTIVE_SAMPLES = 2;
const TELEMETRY_ERROR_CONSECUTIVE_SAMPLES = 3;

export interface SystemAlertServiceOptions {
  telemetryService: SystemTelemetryService;
  logger?: OracleLogger;
  initialThresholds?: Partial<SystemAlertThresholds>;
  maxHistoryCount?: number;
  onAlertTriggered?: (alert: SystemAlert) => void;
}

function clampThreshold(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(50, Math.min(98, Math.round(value)));
}

export class SystemAlertService {
  private readonly telemetryService: SystemTelemetryService;
  private readonly logger?: OracleLogger;
  private readonly maxHistoryCount: number;
  private readonly onAlertTriggered?: (alert: SystemAlert) => void;

  private thresholds: SystemAlertThresholds;
  private running = false;
  private unsubscribeTelemetry: (() => void) | null = null;
  private lastEvaluatedAt: string | null = null;

  private readonly activeByKey = new Map<string, SystemAlert>();
  private readonly history: SystemAlert[] = [];
  private readonly lastTriggeredMs = new Map<string, number>();

  private readonly breachStreaks = new Map<string, number>();
  private readonly recoveryStreaks = new Map<string, number>();

  constructor(options: SystemAlertServiceOptions) {
    this.telemetryService = options.telemetryService;
    this.logger = options.logger;
    this.maxHistoryCount = Math.max(20, options.maxHistoryCount ?? MAX_ALERT_HISTORY);
    this.onAlertTriggered = options.onAlertTriggered;
    this.thresholds = {
      ...DEFAULT_ALERT_THRESHOLDS,
      ...this.sanitizeThresholdsPatch(options.initialThresholds ?? {}),
    };
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.unsubscribeTelemetry = this.telemetryService.subscribe(({ sample, error }) => {
      this.evaluateEvent(sample, error);
    });
    this.logger?.info('alerts', 'SystemAlertService started');
  }

  stop(): void {
    if (!this.running && !this.unsubscribeTelemetry) {
      return;
    }
    if (this.unsubscribeTelemetry) {
      this.unsubscribeTelemetry();
      this.unsubscribeTelemetry = null;
    }
    this.running = false;
    this.breachStreaks.clear();
    this.recoveryStreaks.clear();
    this.logger?.info('alerts', 'SystemAlertService stopped cleanly');
  }

  isRunning(): boolean {
    return this.running;
  }

  updateThresholds(patch: Partial<SystemAlertThresholds>): SystemAlertThresholds {
    const clean = this.sanitizeThresholdsPatch(patch);
    this.thresholds = {
      ...this.thresholds,
      ...clean,
    };
    if (!this.thresholds.enabled) {
      this.breachStreaks.clear();
      this.recoveryStreaks.clear();
    }
    this.logger?.info(
      'alerts',
      `Updated alert thresholds (enabled=${this.thresholds.enabled}, cpu=${this.thresholds.cpuWarningThreshold}%, mem=${this.thresholds.memoryWarningThreshold}%, storage=${this.thresholds.storageWarningThreshold}%)`
    );
    return { ...this.thresholds };
  }

  getThresholds(): SystemAlertThresholds {
    return { ...this.thresholds };
  }

  acknowledgeAlert(alertId: string): ActionResult {
    const target = this.history.find((a) => a.id === alertId);
    if (!target) {
      return { ok: false, code: 'ALERT_NOT_FOUND', message: 'Alert record was not found.' };
    }
    if (target.status === 'resolved') {
      return { ok: false, code: 'ALREADY_RESOLVED', message: 'Resolved alerts cannot be acknowledged.' };
    }
    if (target.status === 'acknowledged') {
      return { ok: true, message: 'Alert is already acknowledged.' };
    }
    target.status = 'acknowledged';
    target.acknowledgedAt = new Date().toISOString();
    return { ok: true, message: 'Alert acknowledged.' };
  }

  dismissAlert(alertId: string): ActionResult {
    const target = this.history.find((a) => a.id === alertId);
    if (!target) {
      return { ok: false, code: 'ALERT_NOT_FOUND', message: 'Alert record was not found.' };
    }
    target.dismissed = true;
    return { ok: true, message: 'Alert dismissed.' };
  }

  getState(): SystemAlertSummary {
    const activeAlerts = Array.from(this.activeByKey.values())
      .filter((alert) => !alert.dismissed && alert.status !== 'resolved')
      .map((alert) => ({ ...alert }));

    const unacknowledgedCount = activeAlerts.filter((a) => a.status === 'active').length;

    return {
      available: true,
      running: this.running,
      runtime: 'electron',
      thresholds: { ...this.thresholds },
      activeCount: activeAlerts.length,
      unacknowledgedCount,
      historyCount: this.history.length,
      maxHistoryCount: this.maxHistoryCount,
      lastEvaluatedAt: this.lastEvaluatedAt,
      activeAlerts,
      history: this.history.map((item) => ({ ...item })),
    };
  }

  evaluateEvent(sample: TelemetrySample | null, error: string | null = null): void {
    try {
      const nowMs = sample ? sample.timestampMs : Date.now();
      const nowIso = sample ? sample.timestamp : new Date(nowMs).toISOString();
      this.lastEvaluatedAt = nowIso;

      if (!this.thresholds.enabled) {
        return;
      }

      if (error) {
        this.evaluateTelemetryError(error, nowMs, nowIso);
        return;
      }

      if (!sample) {
        return;
      }

      // Clean sample clears telemetry-degraded condition
      this.resolveCondition('telemetry-degraded', nowIso);
      this.breachStreaks.set('telemetry-degraded', 0);

      // 1. CPU usage evaluation
      if (sample.cpuUsagePercent !== null) {
        const cpuThreshold = this.thresholds.cpuWarningThreshold;
        const cpuCritical = Math.max(95, Math.min(99, cpuThreshold + 8));
        const severity: SystemAlertSeverity =
          sample.cpuUsagePercent >= cpuCritical ? 'critical' : 'warning';

        this.evaluateNumericCondition({
          condition: 'cpu-high',
          value: sample.cpuUsagePercent,
          threshold: cpuThreshold,
          recoveryThreshold: Math.max(0, cpuThreshold - RECOVERY_HYSTERESIS_PERCENT),
          requiredBreachStreak: this.thresholds.cpuConsecutiveSamples,
          requiredRecoveryStreak: RECOVERY_CONSECUTIVE_SAMPLES,
          severity,
          nowMs,
          nowIso,
          metricName: 'CPU Utilisation',
          unit: '%',
          title: severity === 'critical' ? 'Critical CPU load sustained' : 'High CPU load detected',
          description: `Processor utilisation reached ${sample.cpuUsagePercent.toFixed(1)}% (threshold ${cpuThreshold}%).`,
        });
      }

      // 2. Memory usage evaluation
      if (sample.memoryUsagePercent !== null) {
        const memThreshold = this.thresholds.memoryWarningThreshold;
        const memCritical = Math.max(95, Math.min(99, memThreshold + 8));
        const severity: SystemAlertSeverity =
          sample.memoryUsagePercent >= memCritical ? 'critical' : 'warning';

        this.evaluateNumericCondition({
          condition: 'memory-high',
          value: sample.memoryUsagePercent,
          threshold: memThreshold,
          recoveryThreshold: Math.max(0, memThreshold - RECOVERY_HYSTERESIS_PERCENT),
          requiredBreachStreak: this.thresholds.memoryConsecutiveSamples,
          requiredRecoveryStreak: RECOVERY_CONSECUTIVE_SAMPLES,
          severity,
          nowMs,
          nowIso,
          metricName: 'Memory Utilisation',
          unit: '%',
          title: severity === 'critical' ? 'Critical memory pressure' : 'High memory usage detected',
          description: `System memory utilisation reached ${sample.memoryUsagePercent.toFixed(1)}% (threshold ${memThreshold}%).`,
        });
      }

      // 3. Storage usage evaluation (primary volume)
      if (sample.storageUsagePercent !== null) {
        this.evaluateSingleVolumeStorage(
          sample.storageVolume,
          sample.storageUsagePercent,
          nowMs,
          nowIso
        );
      }
    } catch (err) {
      this.logger?.warn(
        'alerts',
        `Alert evaluation error: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  /**
   * Evaluates storage-high thresholds across multiple discovered volumes without
   * overwriting alerts belonging to distinct drive mounts.
   */
  evaluateVolumes(
    volumes: Array<{ mount: string; usagePercent: number | null }>,
    nowMs = Date.now(),
    nowIso = new Date(nowMs).toISOString()
  ): void {
    if (!this.thresholds.enabled) {
      return;
    }
    for (const vol of volumes) {
      if (vol && typeof vol.usagePercent === 'number' && Number.isFinite(vol.usagePercent)) {
        this.evaluateSingleVolumeStorage(vol.mount, vol.usagePercent, nowMs, nowIso);
      }
    }
  }

  private evaluateSingleVolumeStorage(
    rawVolume: string | null,
    usagePercent: number,
    nowMs: number,
    nowIso: string
  ): void {
    const storageThreshold = this.thresholds.storageWarningThreshold;
    const storageCritical = Math.max(97, Math.min(99, storageThreshold + 5));
    const severity: SystemAlertSeverity =
      usagePercent >= storageCritical ? 'critical' : 'warning';
    const volumeLabel = rawVolume ?? 'Primary volume';
    const stateKey = rawVolume ? `storage-high:${rawVolume.toLowerCase()}` : 'storage-high';

    this.evaluateNumericCondition({
      stateKey,
      condition: 'storage-high',
      value: usagePercent,
      threshold: storageThreshold,
      recoveryThreshold: Math.max(0, storageThreshold - STORAGE_HYSTERESIS_PERCENT),
      requiredBreachStreak: 1,
      requiredRecoveryStreak: 1,
      severity,
      nowMs,
      nowIso,
      metricName: 'Storage Utilisation',
      unit: '%',
      volume: rawVolume,
      title:
        severity === 'critical'
          ? `Critical disk space on ${volumeLabel}`
          : `Low disk space on ${volumeLabel}`,
      description: `${volumeLabel} is ${usagePercent.toFixed(1)}% full (threshold ${storageThreshold}%).`,
    });
  }

  private evaluateTelemetryError(errorMessage: string, nowMs: number, nowIso: string): void {
    const streak = (this.breachStreaks.get('telemetry-degraded') ?? 0) + 1;
    this.breachStreaks.set('telemetry-degraded', streak);

    const existing = this.activeByKey.get('telemetry-degraded');
    if (existing) {
      existing.lastObservedAt = nowIso;
      existing.description = `Live telemetry sampling encountered repeated errors: ${errorMessage}`;
      return;
    }

    if (streak < TELEMETRY_ERROR_CONSECUTIVE_SAMPLES) {
      return;
    }

    const lastTrig = this.lastTriggeredMs.get('telemetry-degraded') ?? 0;
    if (nowMs - lastTrig < this.thresholds.cooldownMs) {
      return;
    }

    this.recordAlert({
      stateKey: 'telemetry-degraded',
      condition: 'telemetry-degraded',
      severity: 'warning',
      title: 'Telemetry sampling degraded',
      description: `Live telemetry sampling encountered repeated errors: ${errorMessage}`,
      metricName: 'Telemetry Health',
      currentValue: streak,
      thresholdValue: TELEMETRY_ERROR_CONSECUTIVE_SAMPLES,
      unit: 'errors',
      nowMs,
      nowIso,
    });
  }

  private evaluateNumericCondition(params: {
    stateKey?: string;
    condition: SystemAlertCondition;
    value: number;
    threshold: number;
    recoveryThreshold: number;
    requiredBreachStreak: number;
    requiredRecoveryStreak: number;
    severity: SystemAlertSeverity;
    nowMs: number;
    nowIso: string;
    metricName: string;
    unit: string;
    volume?: string | null;
    title: string;
    description: string;
  }): void {
    const {
      condition,
      value,
      threshold,
      recoveryThreshold,
      requiredBreachStreak,
      requiredRecoveryStreak,
      severity,
      nowMs,
      nowIso,
    } = params;
    const key = params.stateKey ?? condition;

    const existing = this.activeByKey.get(key);

    if (value >= threshold) {
      this.recoveryStreaks.set(key, 0);
      const streak = (this.breachStreaks.get(key) ?? 0) + 1;
      this.breachStreaks.set(key, streak);

      if (existing) {
        existing.currentValue = value;
        existing.thresholdValue = threshold;
        existing.lastObservedAt = nowIso;
        existing.description = params.description;
        if (existing.severity !== severity) {
          existing.severity = severity;
          existing.title = params.title;
        }
        return;
      }

      if (streak < requiredBreachStreak) {
        return;
      }

      const lastTrig = this.lastTriggeredMs.get(key) ?? 0;
      if (nowMs - lastTrig < this.thresholds.cooldownMs) {
        return;
      }

      this.recordAlert({
        stateKey: key,
        condition,
        severity,
        title: params.title,
        description: params.description,
        metricName: params.metricName,
        currentValue: value,
        thresholdValue: threshold,
        unit: params.unit,
        volume: params.volume,
        nowMs,
        nowIso,
      });
      return;
    }

    // Below threshold: reset breach streak
    this.breachStreaks.set(key, 0);

    if (existing && value <= recoveryThreshold) {
      const recStreak = (this.recoveryStreaks.get(key) ?? 0) + 1;
      this.recoveryStreaks.set(key, recStreak);
      if (recStreak >= requiredRecoveryStreak) {
        this.resolveCondition(key, nowIso);
        this.recoveryStreaks.set(key, 0);
      }
    } else {
      this.recoveryStreaks.set(key, 0);
    }
  }

  private recordAlert(input: {
    stateKey?: string;
    condition: SystemAlertCondition;
    severity: SystemAlertSeverity;
    title: string;
    description: string;
    metricName: string;
    currentValue: number | null;
    thresholdValue: number | null;
    unit: string | null;
    volume?: string | null;
    nowMs: number;
    nowIso: string;
  }): void {
    const key = input.stateKey ?? input.condition;
    const alert: SystemAlert = {
      id: crypto.randomUUID(),
      condition: input.condition,
      severity: input.severity,
      status: 'active',
      title: input.title,
      description: input.description,
      metricName: input.metricName,
      currentValue: input.currentValue,
      thresholdValue: input.thresholdValue,
      unit: input.unit,
      volume: input.volume ?? null,
      triggeredAt: input.nowIso,
      lastObservedAt: input.nowIso,
      acknowledgedAt: null,
      resolvedAt: null,
      dismissed: false,
    };

    this.activeByKey.set(key, alert);
    this.lastTriggeredMs.set(key, input.nowMs);
    this.history.unshift(alert);
    this.pruneHistory();

    this.logger?.warn('alerts', `${alert.title} (${key})`);
    try {
      this.onAlertTriggered?.({ ...alert });
    } catch {
      // Never allow external listener errors to disrupt alert tracking
    }
  }

  private resolveCondition(stateKey: string, resolvedIso: string): void {
    const existing = this.activeByKey.get(stateKey);
    if (!existing) return;

    existing.status = 'resolved';
    existing.resolvedAt = resolvedIso;
    this.activeByKey.delete(stateKey);
    this.logger?.info('alerts', `Alert condition recovered: ${stateKey}`);
  }

  private pruneHistory(): void {
    if (this.history.length <= this.maxHistoryCount) return;

    // Prefer evicting oldest resolved/dismissed alerts first
    for (let i = this.history.length - 1; i >= 0 && this.history.length > this.maxHistoryCount; i--) {
      if (this.history[i].status === 'resolved' || this.history[i].dismissed) {
        this.history.splice(i, 1);
      }
    }

    if (this.history.length > this.maxHistoryCount) {
      this.history.length = this.maxHistoryCount;
    }
  }

  private sanitizeThresholdsPatch(patch: Partial<SystemAlertThresholds>): Partial<SystemAlertThresholds> {
    const out: Partial<SystemAlertThresholds> = {};
    if (typeof patch.enabled === 'boolean') out.enabled = patch.enabled;
    if (patch.cpuWarningThreshold !== undefined) {
      out.cpuWarningThreshold = clampThreshold(
        patch.cpuWarningThreshold,
        DEFAULT_ALERT_THRESHOLDS.cpuWarningThreshold
      );
    }
    if (patch.memoryWarningThreshold !== undefined) {
      out.memoryWarningThreshold = clampThreshold(
        patch.memoryWarningThreshold,
        DEFAULT_ALERT_THRESHOLDS.memoryWarningThreshold
      );
    }
    if (patch.storageWarningThreshold !== undefined) {
      out.storageWarningThreshold = clampThreshold(
        patch.storageWarningThreshold,
        DEFAULT_ALERT_THRESHOLDS.storageWarningThreshold
      );
    }
    if (
      typeof patch.cpuConsecutiveSamples === 'number' &&
      Number.isFinite(patch.cpuConsecutiveSamples)
    ) {
      out.cpuConsecutiveSamples = Math.max(1, Math.min(30, Math.round(patch.cpuConsecutiveSamples)));
    }
    if (
      typeof patch.memoryConsecutiveSamples === 'number' &&
      Number.isFinite(patch.memoryConsecutiveSamples)
    ) {
      out.memoryConsecutiveSamples = Math.max(
        1,
        Math.min(30, Math.round(patch.memoryConsecutiveSamples))
      );
    }
    if (typeof patch.cooldownMs === 'number' && Number.isFinite(patch.cooldownMs)) {
      out.cooldownMs = Math.max(5000, Math.min(3_600_000, Math.round(patch.cooldownMs)));
    }
    return out;
  }
}
