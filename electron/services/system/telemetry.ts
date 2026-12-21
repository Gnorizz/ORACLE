import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import type {
  SystemTelemetryHistory,
  SystemTelemetryState,
  TelemetrySample,
  TelemetryWindow,
} from '../../../src/types/oracle';
import type { OracleLogger } from '../../main/logger';

export const TELEMETRY_FAST_INTERVAL_MS = 2000;
export const TELEMETRY_SLOW_INTERVAL_MS = 30000;
export const TELEMETRY_MAX_BUFFER_SAMPLES = 1800; // 1 hour at 2-second sampling
export const TELEMETRY_MAX_AGE_MS = 60 * 60 * 1000;

const WINDOW_MS: Record<TelemetryWindow, number> = {
  '5m': 5 * 60 * 1000,
  '15m': 15 * 60 * 1000,
  '1h': 60 * 60 * 1000,
};

interface CpuTotals {
  idle: number;
  total: number;
}

export function createCpuSampler(): () => number | null {
  let previousCpu: CpuTotals | null = null;
  return () => {
    try {
      const cpus = os.cpus();
      if (!cpus || cpus.length === 0) return null;

      let idle = 0;
      let total = 0;
      for (const cpu of cpus) {
        idle += cpu.times.idle;
        total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
      }

      if (!previousCpu) {
        previousCpu = { idle, total };
        return null;
      }

      const idleDelta = idle - previousCpu.idle;
      const totalDelta = total - previousCpu.total;
      previousCpu = { idle, total };

      if (totalDelta <= 0) return null;
      const pct = (1 - idleDelta / totalDelta) * 100;
      return Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
    } catch {
      return null;
    }
  };
}

interface StorageReading {
  volume: string | null;
  usedBytes: number | null;
  totalBytes: number | null;
  freeBytes: number | null;
  usagePercent: number | null;
}

interface BufferedTelemetryEntry {
  sample: TelemetrySample;
  monoMs: number;
}

export interface SystemTelemetryOptions {
  logger?: OracleLogger;
  fastIntervalMs?: number;
  slowIntervalMs?: number;
  maxBufferSamples?: number;
  statfsFn?: (targetPath: string) => Promise<{
    bsize: number;
    blocks: number;
    bavail: number;
    bfree: number;
  }>;
  nowMs?: () => number;
  nowMonotonicMs?: () => number;
}

export class SystemTelemetryService {
  private readonly logger?: OracleLogger;
  private readonly maxBufferSamples: number;
  private readonly storageTargetPath: string;
  private readonly statfsFn: NonNullable<SystemTelemetryOptions['statfsFn']>;
  private readonly nowMs: () => number;
  private readonly nowMonotonicMs: () => number;

  private fastIntervalMs: number;
  private slowIntervalMs: number;

  private fastTimer: NodeJS.Timeout | null = null;
  private slowTimer: NodeJS.Timeout | null = null;
  private running = false;
  private slowInFlight = false;
  private activeSlowPromise: Promise<void> | null = null;

  private previousCpu: CpuTotals | null = null;
  private latestStorage: StorageReading = {
    volume: null,
    usedBytes: null,
    totalBytes: null,
    freeBytes: null,
    usagePercent: null,
  };

  private readonly buffer: BufferedTelemetryEntry[] = [];
  private readonly listeners = new Set<
    (event: { sample: TelemetrySample | null; error: string | null }) => void
  >();
  private startedAt: string | null = null;
  private lastFastSampleAt: string | null = null;
  private lastSlowSampleAt: string | null = null;
  private lastFastError: string | null = null;
  private lastSlowError: string | null = null;

  constructor(options: SystemTelemetryOptions = {}) {
    this.logger = options.logger;
    this.fastIntervalMs = this.clampFastInterval(options.fastIntervalMs ?? TELEMETRY_FAST_INTERVAL_MS);
    this.slowIntervalMs = Math.max(5000, Math.min(120_000, options.slowIntervalMs ?? TELEMETRY_SLOW_INTERVAL_MS));
    this.maxBufferSamples = Math.max(60, options.maxBufferSamples ?? TELEMETRY_MAX_BUFFER_SAMPLES);
    this.statfsFn = options.statfsFn ?? ((targetPath) => fs.statfs(targetPath));
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.nowMonotonicMs = options.nowMonotonicMs ?? (() => performance.now());

    const anchor = os.homedir() || process.cwd();
    const parsedRoot = path.parse(anchor).root;
    this.storageTargetPath = parsedRoot || (process.platform === 'win32' ? 'C:\\' : '/');
  }

  private clampFastInterval(ms: number): number {
    if (!Number.isFinite(ms)) return TELEMETRY_FAST_INTERVAL_MS;
    return Math.max(1000, Math.min(60_000, Math.round(ms)));
  }

  private getLastError(): string | null {
    return this.lastFastError ?? this.lastSlowError;
  }

  /**
   * Dynamically applies the user-configured monitoring cadence while preserving
   * a slower independent cadence for disk statfs polling.
   */
  updateIntervals(monitoringIntervalMs: number): void {
    const nextFast = this.clampFastInterval(monitoringIntervalMs);
    const nextSlow = Math.max(15_000, Math.min(120_000, nextFast * 10));
    const fastChanged = nextFast !== this.fastIntervalMs;
    const slowChanged = nextSlow !== this.slowIntervalMs;

    this.fastIntervalMs = nextFast;
    this.slowIntervalMs = nextSlow;

    if (this.running) {
      if (fastChanged && this.fastTimer) {
        clearInterval(this.fastTimer);
        this.fastTimer = setInterval(() => {
          this.collectFastSample();
        }, this.fastIntervalMs);
      }
      if (slowChanged && this.slowTimer) {
        clearInterval(this.slowTimer);
        this.slowTimer = setInterval(() => {
          void this.collectSlowSample();
        }, this.slowIntervalMs);
      }
    }

    if (fastChanged || slowChanged) {
      this.logger?.info(
        'telemetry',
        `Updated telemetry intervals (fast=${this.fastIntervalMs}ms, slow=${this.slowIntervalMs}ms)`
      );
    }
  }

  start(): void {
    if (this.running) {
      return;
    }

    this.running = true;
    this.startedAt = new Date(this.nowMs()).toISOString();
    this.lastFastError = null;
    this.lastSlowError = null;

    // Prime CPU baseline before scheduling fast interval so first tick computes a real delta
    this.previousCpu = this.readCpuTotals();

    // Run initial slow storage read, then initial fast sample
    void this.collectSlowSample().finally(() => {
      if (this.running) {
        this.collectFastSample();
      }
    });

    this.fastTimer = setInterval(() => {
      this.collectFastSample();
    }, this.fastIntervalMs);

    this.slowTimer = setInterval(() => {
      void this.collectSlowSample();
    }, this.slowIntervalMs);

    this.logger?.info(
      'telemetry',
      `SystemTelemetryService started (fast=${this.fastIntervalMs}ms, slow=${this.slowIntervalMs}ms, maxSamples=${this.maxBufferSamples})`
    );
  }

  stop(): void {
    if (!this.running && !this.fastTimer && !this.slowTimer) {
      return;
    }

    if (this.fastTimer) {
      clearInterval(this.fastTimer);
      this.fastTimer = null;
    }
    if (this.slowTimer) {
      clearInterval(this.slowTimer);
      this.slowTimer = null;
    }

    this.running = false;
    // Do NOT clear slowInFlight synchronously here — drainPendingOperations() awaits
    // activeSlowPromise and its finally block resets slowInFlight cleanly.
    this.previousCpu = null;
    this.logger?.info('telemetry', 'SystemTelemetryService stopped cleanly');
  }

  async drainPendingOperations(): Promise<void> {
    if (this.activeSlowPromise) {
      await Promise.allSettled([this.activeSlowPromise]);
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  subscribe(
    listener: (event: { sample: TelemetrySample | null; error: string | null }) => void
  ): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(sample: TelemetrySample | null, error: string | null): void {
    for (const listener of this.listeners) {
      try {
        listener({ sample, error });
      } catch {
        // Keep telemetry sampling isolated from subscriber errors
      }
    }
  }

  getState(): SystemTelemetryState {
    const latest = this.buffer.length > 0 ? this.buffer[this.buffer.length - 1].sample : null;
    return {
      available: true,
      running: this.running,
      runtime: 'electron',
      fastIntervalMs: this.fastIntervalMs,
      slowIntervalMs: this.slowIntervalMs,
      maxBufferSamples: this.maxBufferSamples,
      bufferedSamples: this.buffer.length,
      startedAt: this.startedAt,
      lastFastSampleAt: this.lastFastSampleAt,
      lastSlowSampleAt: this.lastSlowSampleAt,
      lastError: this.getLastError(),
      latest,
    };
  }

  getHistory(window: TelemetryWindow = '15m'): SystemTelemetryHistory {
    const nowWallMs = this.nowMs();
    const nowMonoMs = this.nowMonotonicMs();
    const windowMs = WINDOW_MS[window];
    const cutoffMonoMs = nowMonoMs - windowMs;

    const samples = this.buffer
      .filter((entry) => entry.monoMs >= cutoffMonoMs)
      .map((entry) => entry.sample);

    return {
      available: true,
      runtime: 'electron',
      window,
      windowMs,
      retrievedAt: new Date(nowWallMs).toISOString(),
      sampleCount: samples.length,
      samples,
    };
  }

  private readCpuTotals(): CpuTotals | null {
    try {
      const cpus = os.cpus();
      if (!cpus || cpus.length === 0) return null;

      let idle = 0;
      let total = 0;
      for (const cpu of cpus) {
        idle += cpu.times.idle;
        total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
      }
      return { idle, total };
    } catch {
      return null;
    }
  }

  private sampleCpuPercent(): number | null {
    const current = this.readCpuTotals();
    if (!current) return null;

    if (!this.previousCpu) {
      this.previousCpu = current;
      return null;
    }

    const idleDelta = current.idle - this.previousCpu.idle;
    const totalDelta = current.total - this.previousCpu.total;
    this.previousCpu = current;

    if (totalDelta <= 0) return null;
    const pct = (1 - idleDelta / totalDelta) * 100;
    return Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
  }

  private collectFastSample(): void {
    try {
      const nowWallMs = this.nowMs();
      const nowMonoMs = this.nowMonotonicMs();
      const timestamp = new Date(nowWallMs).toISOString();

      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const validMem = Number.isFinite(totalMem) && totalMem > 0 && Number.isFinite(freeMem) && freeMem >= 0;
      const usedMem = validMem ? Math.max(0, totalMem - freeMem) : null;
      const memoryUsagePercent =
        validMem && usedMem !== null ? Math.round((usedMem / totalMem) * 1000) / 10 : null;

      const rawUptime = os.uptime();
      const uptimeSeconds = Number.isFinite(rawUptime) && rawUptime >= 0 ? Math.floor(rawUptime) : null;

      let loadAverage1m: number | null = null;
      if (process.platform !== 'win32') {
        const avg = os.loadavg();
        if (Array.isArray(avg) && Number.isFinite(avg[0])) {
          loadAverage1m = Math.round(avg[0] * 100) / 100;
        }
      }

      const sample: TelemetrySample = {
        timestamp,
        timestampMs: nowWallMs,
        cpuUsagePercent: this.sampleCpuPercent(),
        memoryUsedBytes: usedMem,
        memoryTotalBytes: validMem ? totalMem : null,
        memoryFreeBytes: validMem ? freeMem : null,
        memoryUsagePercent,
        storageVolume: this.latestStorage.volume,
        storageUsedBytes: this.latestStorage.usedBytes,
        storageTotalBytes: this.latestStorage.totalBytes,
        storageFreeBytes: this.latestStorage.freeBytes,
        storageUsagePercent: this.latestStorage.usagePercent,
        uptimeSeconds,
        loadAverage1m,
      };

      this.pushSample(sample, nowMonoMs);
      this.lastFastSampleAt = timestamp;
      this.lastFastError = null;
      this.notifyListeners(sample, null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Fast telemetry sampling failed';
      this.lastFastError = message;
      this.logger?.warn('telemetry', `Fast telemetry error: ${message}`);
      this.notifyListeners(null, message);
    }
  }

  private async collectSlowSample(): Promise<void> {
    if (this.slowInFlight || !this.running) {
      return;
    }
    this.slowInFlight = true;

    const work = (async (): Promise<void> => {
      try {
        const stats = await this.statfsFn(this.storageTargetPath);
        const bsize = Number(stats.bsize);
        const blocks = Number(stats.blocks);
        const bavail = Number(stats.bavail);
        const bfree = Number(stats.bfree);

        if (Number.isFinite(bsize) && bsize > 0 && Number.isFinite(blocks) && blocks > 0) {
          const totalBytes = Math.round(blocks * bsize);
          const rawFreeBlocks = Number.isFinite(bavail) && bavail >= 0 ? bavail : bfree;
          const freeBytes =
            Number.isFinite(rawFreeBlocks) && rawFreeBlocks >= 0
              ? Math.round(rawFreeBlocks * bsize)
              : null;
          const usedBytes = freeBytes !== null ? Math.max(0, totalBytes - freeBytes) : null;
          const usagePercent =
            usedBytes !== null && totalBytes > 0
              ? Math.round((usedBytes / totalBytes) * 1000) / 10
              : null;

          this.latestStorage = {
            volume: this.storageTargetPath.replace(/\\+$/, '') || this.storageTargetPath,
            usedBytes,
            totalBytes,
            freeBytes,
            usagePercent,
          };
        }
        this.lastSlowSampleAt = new Date(this.nowMs()).toISOString();
        this.lastSlowError = null;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Slow storage telemetry sampling failed';
        this.lastSlowError = message;
        this.logger?.warn('telemetry', `Slow telemetry error: ${message}`);
        this.notifyListeners(null, message);
      } finally {
        this.slowInFlight = false;
      }
    })();

    this.activeSlowPromise = work;
    void work.finally(() => {
      if (this.activeSlowPromise === work) {
        this.activeSlowPromise = null;
      }
    });
    return work;
  }

  private pushSample(sample: TelemetrySample, monoMs: number): void {
    this.buffer.push({ sample, monoMs });

    const minMonoMs = monoMs - TELEMETRY_MAX_AGE_MS;
    while (this.buffer.length > 0 && this.buffer[0].monoMs < minMonoMs) {
      this.buffer.shift();
    }

    if (this.buffer.length > this.maxBufferSamples) {
      this.buffer.splice(0, this.buffer.length - this.maxBufferSamples);
    }
  }
}
