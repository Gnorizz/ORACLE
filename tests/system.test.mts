import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { SystemAlertService } from '../electron/services/system/alerts.js';
import { createCpuSampler, SystemTelemetryService } from '../electron/services/system/telemetry.js';

test('P2-AUD-14: SystemTelemetryService supports dynamic interval updates, monotonic windows, separate fast/slow errors, and shutdown draining', async () => {
  let wallMs = 1_700_000_000_000;
  let monoMs = 10_000;
  let failStatfs = true;
  let releaseSlow!: () => void;
  let gateSlow = false;

  const telemetry = new SystemTelemetryService({
    fastIntervalMs: 5000,
    statfsFn: async () => {
      if (gateSlow) {
        await new Promise<void>((resolve) => {
          releaseSlow = resolve;
        });
      }
      if (failStatfs) {
        throw new Error('EIO statfs failure');
      }
      return { bsize: 4096, blocks: 1000, bavail: 200, bfree: 200 };
    },
    nowMs: () => wallMs,
    nowMonotonicMs: () => monoMs,
  });

  // 1. Dynamic interval update clamps & updates separate slow cadence
  assert.equal(telemetry.getState().fastIntervalMs, 5000);
  telemetry.updateIntervals(3000);
  assert.equal(telemetry.getState().fastIntervalMs, 3000);
  assert.equal(telemetry.getState().slowIntervalMs, 30_000);
  telemetry.updateIntervals(500);
  assert.equal(telemetry.getState().fastIntervalMs, 1000);
  telemetry.updateIntervals(120_000);
  assert.equal(telemetry.getState().fastIntervalMs, 60_000);

  // 2. Fast sample success must NOT clear persistent slow statfs error
  telemetry.start();
  await new Promise((r) => setTimeout(r, 20));
  const stateAfterFast = telemetry.getState();
  assert.ok(stateAfterFast.lastFastSampleAt, 'fast sample should have run');
  assert.match(stateAfterFast.lastError ?? '', /EIO statfs failure/);

  // 3. Monotonic windowing survives backwards wall-clock jump (NTP correction)
  monoMs += 1000;
  wallMs -= 60 * 60 * 1000; // jump wall clock backward 1 hour
  const history = telemetry.getHistory('5m');
  assert.ok(history.sampleCount >= 1, 'monotonic window must retain recent sample despite wall clock jump');

  telemetry.stop();

  // 4. drainPendingOperations waits for in-flight slow statfs after stop()
  failStatfs = false;
  gateSlow = true;
  telemetry.start();
  await new Promise((r) => setTimeout(r, 10));
  telemetry.stop();
  let drained = false;
  const drainPromise = telemetry.drainPendingOperations().then(() => {
    drained = true;
  });
  await Promise.resolve();
  assert.equal(drained, false, 'drain must wait for in-flight slow statfs promise');
  releaseSlow();
  await drainPromise;
  assert.equal(drained, true);
  assert.equal(telemetry.getState().lastError, null, 'recovered slow sample clears slow error');
});

test('P2-AUD-14: SystemAlertService supports critical->warning downgrade and multi-volume storage tracking without clobbering', () => {
  const telemetry = new SystemTelemetryService();
  const alerts = new SystemAlertService({
    telemetryService: telemetry,
    initialThresholds: {
      enabled: true,
      cpuWarningThreshold: 80,
      memoryWarningThreshold: 80,
      storageWarningThreshold: 85,
      cpuConsecutiveSamples: 1,
      memoryConsecutiveSamples: 1,
      cooldownMs: 5000,
    },
  });

  const makeSample = (cpu: number, tsMs: number) => ({
    timestamp: new Date(tsMs).toISOString(),
    timestampMs: tsMs,
    cpuUsagePercent: cpu,
    memoryUsedBytes: null,
    memoryTotalBytes: null,
    memoryFreeBytes: null,
    memoryUsagePercent: null,
    storageVolume: null,
    storageUsedBytes: null,
    storageTotalBytes: null,
    storageFreeBytes: null,
    storageUsagePercent: null,
    uptimeSeconds: 100,
    loadAverage1m: null,
  });

  // Escalate CPU straight to critical (>= 95%), then drop to 86% (still >= 80% warning)
  alerts.evaluateEvent(makeSample(97, 10_000));
  let cpuAlert = alerts.getState().activeAlerts.find((a) => a.condition === 'cpu-high');
  assert.equal(cpuAlert?.severity, 'critical');

  alerts.evaluateEvent(makeSample(86, 12_000));
  cpuAlert = alerts.getState().activeAlerts.find((a) => a.condition === 'cpu-high');
  assert.equal(cpuAlert?.severity, 'warning', 'should downgrade from critical to warning while still above threshold');

  // Evaluate two distinct low-space volumes simultaneously
  alerts.evaluateVolumes(
    [
      { mount: 'C:', usagePercent: 90 },
      { mount: 'D:', usagePercent: 98 },
    ],
    20_000
  );
  const storageAlerts = alerts.getState().activeAlerts.filter((a) => a.condition === 'storage-high');
  assert.equal(storageAlerts.length, 2, 'C: and D: alerts must both stay active without clobbering');
  assert.equal(storageAlerts.find((a) => a.volume === 'C:')?.severity, 'warning');
  assert.equal(storageAlerts.find((a) => a.volume === 'D:')?.severity, 'critical');
});

test('P2-AUD-14: createCpuSampler isolates tray baseline from IPC snapshot and IPC persists alert thresholds to SQLite', () => {
  const traySampler = createCpuSampler();
  const ipcSampler = createCpuSampler();
  assert.equal(traySampler(), null, 'isolated tray first sample returns null');
  assert.equal(ipcSampler(), null, 'isolated IPC first sample returns null independently');

  const mainSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/main/index.ts'),
    'utf8'
  );
  assert.match(mainSource, /const trayCpuSampler = createCpuSampler\(\);/);
  assert.match(mainSource, /getSystemMetricSnapshot\(trayCpuSampler\)/);
  assert.match(mainSource, /telemetryService\?\.drainPendingOperations\(\)/);
  assert.match(mainSource, /fastIntervalMs:\s*initialSettings\.application\.monitoringIntervalMs/);

  const systemSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/services/system/index.ts'),
    'utf8'
  );
  assert.match(systemSource, /gpu:\s*\{\s*name:\s*null,\s*driverVersion:\s*null,\s*available:\s*false/);

  const ipcSource = fs.readFileSync(
    path.join(process.cwd(), 'electron/main/ipc/index.ts'),
    'utf8'
  );
  assert.match(
    ipcSource,
    /handleTrusted\('oracle:system-alerts-update-thresholds',[\s\S]*?dbGuard\.runWrite\([\s\S]*?db\.settings\.set\(/
  );
  assert.match(
    ipcSource,
    /telemetryService\.updateIntervals\(saved\.application\.monitoringIntervalMs\)/
  );
});
