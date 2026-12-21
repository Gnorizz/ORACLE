import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { initOracleDatabase, LATEST_SCHEMA_VERSION } from '../database/migrations/index.js';
import {
  BlackBoxService,
  sanitizeBlackBoxMetadata,
  sanitizeBlackBoxText,
} from '../electron/services/ai/blackBox.js';
import type {
  ApplicationsDiscoverySnapshot,
  NetworkSnapshot,
  ProcessDiscoverySnapshot,
  StorageVolumesSnapshot,
  SystemAlert,
  TelemetrySample,
} from '../src/types/oracle';

const SCHEMA_ROOT = path.join(process.cwd(), 'database', 'schema');

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function cleanupDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

function makeSample(overrides: Partial<TelemetrySample> = {}): TelemetrySample {
  return {
    timestamp: new Date().toISOString(),
    cpuUsagePercent: 28.4,
    memoryUsedBytes: 12 * 1024 ** 3,
    memoryTotalBytes: 32 * 1024 ** 3,
    memoryUsagePercent: 37.5,
    storageVolume: 'C:',
    storageUsedBytes: 200 * 1024 ** 3,
    storageFreeBytes: 300 * 1024 ** 3,
    storageTotalBytes: 500 * 1024 ** 3,
    storageUsagePercent: 40,
    uptimeSeconds: 3600,
    ...overrides,
  };
}

test('Black Box migration upgrades v4 database cleanly without losing Time Machine snapshots or events', () => {
  const dir = makeTempDir('oracle-bb-mig-');
  try {
    const dataDir = path.join(dir, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = path.join(dataDir, 'oracle.db');
    const rawDb = new Database(dbPath);
    rawDb.exec(`
      CREATE TABLE schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);
    for (const [ver, file] of [
      [1, '001_initial.sql'],
      [2, '002_phase3_pc_management.sql'],
      [3, '003_phase4_workspace.sql'],
      [4, '004_phase5_ai_automation.sql'],
    ] as const) {
      rawDb.exec(fs.readFileSync(path.join(SCHEMA_ROOT, file), 'utf8'));
      rawDb
        .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(ver, file.replace('.sql', ''), '2026-12-10T00:00:00.000Z');
    }
    rawDb
      .prepare(
        `INSERT INTO time_machine_snapshots (
          id, captured_at, cpu_usage_percent, memory_used_bytes, memory_total_bytes,
          memory_usage_percent, storage_volume, storage_used_bytes, storage_total_bytes,
          storage_usage_percent, network_rx_bps, network_tx_bps, uptime_seconds, alert_count, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'snap-legacy',
        '2026-12-19T12:00:00.000Z',
        42.0,
        8000,
        16000,
        50.0,
        'C:',
        1000,
        2000,
        50.0,
        null,
        null,
        500,
        0,
        '{}'
      );
    rawDb
      .prepare(
        `INSERT INTO time_machine_events (
          id, occurred_at, category, source, title, detail, severity, metadata_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        'evt-legacy',
        '2026-12-19T12:01:00.000Z',
        'system',
        'LegacySource',
        'Pre-BlackBox event',
        'Preserved across v5 upgrade',
        'info',
        '{}'
      );
    rawDb.close();

    const handle = initOracleDatabase(dir, SCHEMA_ROOT);
    try {
      assert.equal(handle.schemaVersion, 6);
      assert.equal(LATEST_SCHEMA_VERSION, 6);

      const snapshots = handle.timeMachine.listSnapshots(null, 50);
      assert.equal(snapshots.some((s) => s.id === 'snap-legacy'), true);

      const migratedEvent = handle.blackBox.getEventById('evt-legacy');
      assert.ok(migratedEvent);
      assert.equal(migratedEvent.title, 'Pre-BlackBox event');
      assert.equal(migratedEvent.eventType, 'general');
      assert.equal(migratedEvent.dataAvailability, 'observed');
      assert.equal(migratedEvent.recordedAt, '2026-12-19T12:01:00.000Z');
    } finally {
      handle.close();
    }
  } finally {
    cleanupDir(dir);
  }
});

test('Black Box redaction strips API keys, Bearer tokens, and sensitive metadata fields', () => {
  const sanitizedText = sanitizeBlackBoxText(
    'Failed call with key=AIzaSyA1234567890abcdefghij and sk-proj1234567890abcdef and Bearer tok_secret_xyz?token=abc'
  );
  assert.doesNotMatch(sanitizedText, /AIzaSy/);
  assert.doesNotMatch(sanitizedText, /sk-proj/);
  assert.doesNotMatch(sanitizedText, /tok_secret_xyz/);
  assert.match(sanitizedText, /\[REDACTED_KEY\]/);
  assert.match(sanitizedText, /\[REDACTED_TOKEN\]/);

  const meta = sanitizeBlackBoxMetadata({
    apiKey: 'secret-val',
    authorization: 'Bearer topsecret',
    nested: { password: 'p@ss', safeField: 'hello Bearer mysecret' },
  });
  assert.equal(meta.apiKey, '[REDACTED]');
  assert.equal(meta.authorization, '[REDACTED]');
  assert.equal((meta.nested as Record<string, unknown>).password, '[REDACTED]');
  assert.doesNotMatch(String((meta.nested as Record<string, unknown>).safeField), /mysecret/);
});

test('Black Box records genuine transitions, deduplicates within cooldown, detects gaps, and writes clean shutdown', () => {
  const dir = makeTempDir('oracle-bb-eng-');
  let clockMs = Date.parse('2026-12-20T10:00:00.000Z');
  const handle = initOracleDatabase(dir, SCHEMA_ROOT);
  try {
    // Seed an older snapshot 20 minutes before startup to verify recording.gap detection
    handle.timeMachine.appendSnapshot({
      capturedAt: new Date(clockMs - 20 * 60_000).toISOString(),
      cpuUsagePercent: 20,
      memoryUsedBytes: 1000,
      memoryTotalBytes: 4000,
      memoryUsagePercent: 25,
      storageVolume: 'C:',
      storageUsedBytes: 100,
      storageTotalBytes: 200,
      storageUsagePercent: 50,
      networkRxBps: null,
      networkTxBps: null,
      uptimeSeconds: 100,
      alertCount: 0,
      metadata: {},
    });

    const bb = new BlackBoxService({
      blackBoxStore: handle.blackBox,
      timeMachineStore: handle.timeMachine,
      nowMs: () => clockMs,
    });
    bb.start();

    const afterStart = bb.queryEvents({ limit: 50 });
    assert.equal(afterStart.events.some((e) => e.eventType === 'recording.gap'), true);
    assert.equal(afterStart.events.some((e) => e.eventType === 'lifecycle.startup'), true);

    // Cooldown deduplication test
    const first = bb.recordEvent({
      category: 'security',
      eventType: 'privacy.local_only_toggled',
      source: 'PrivacySettings',
      title: 'Local-Only Mode changed',
      detail: 'Toggled',
      dedupeKey: 'sec:test',
      cooldownMs: 60_000,
    });
    assert.ok(first);
    const second = bb.recordEvent({
      category: 'security',
      eventType: 'privacy.local_only_toggled',
      source: 'PrivacySettings',
      title: 'Local-Only Mode changed',
      detail: 'Toggled again immediately',
      dedupeKey: 'sec:test',
      cooldownMs: 60_000,
    });
    assert.equal(second, null);

    // Telemetry transitions: error -> restored, CPU spike -> recovery
    clockMs += 5_000;
    bb.observeTelemetrySample(null, 'WMI timeout');
    clockMs += 5_000;
    bb.observeTelemetrySample(makeSample({ timestamp: new Date(clockMs).toISOString(), cpuUsagePercent: 94.2 }), null);
    clockMs += 5_000;
    bb.observeTelemetrySample(makeSample({ timestamp: new Date(clockMs).toISOString(), cpuUsagePercent: 25.0 }), null);

    // Alert transition
    const alert: SystemAlert = {
      id: 'alert-1',
      condition: 'cpu-high',
      severity: 'critical',
      status: 'active',
      title: 'Sustained CPU Load',
      description: 'CPU exceeded 90%',
      metricName: 'CPU %',
      currentValue: 94.2,
      thresholdValue: 85,
      unit: '%',
      triggeredAt: new Date(clockMs).toISOString(),
      lastObservedAt: new Date(clockMs).toISOString(),
      resolvedAt: null,
      acknowledgedAt: null,
      dismissed: false,
      volume: null,
    };
    bb.observeAlertTriggered(alert);

    // Process transition (baseline -> spike -> exit)
    const procBase: ProcessDiscoverySnapshot = {
      available: true,
      runtime: 'electron',
      source: 'windows-powershell',
      collectedAt: new Date(clockMs).toISOString(),
      totalProcesses: 1,
      warnings: [],
      processes: [],
    };
    bb.observeProcessSnapshot(procBase);
    clockMs += 5_000;
    bb.observeProcessSnapshot({
      ...procBase,
      collectedAt: new Date(clockMs).toISOString(),
      processes: [
        {
          pid: 4444,
          parentPid: 100,
          name: 'heavy_worker.exe',
          executablePath: 'C:\\Tools\\heavy_worker.exe',
          commandLine: null,
          cpuUsagePercent: 68.5,
          workingSetBytes: 2 * 1024 ** 3,
          privateBytes: null,
          threadCount: 8,
          handleCount: 200,
          status: 'running',
          startTime: null,
          userName: null,
          companyName: null,
          description: null,
          isCritical: false,
        },
      ],
    });
    clockMs += 5_000;
    bb.observeProcessSnapshot({
      ...procBase,
      collectedAt: new Date(clockMs).toISOString(),
      processes: [],
    });

    // Applications transition (baseline -> started)
    const appBase: ApplicationsDiscoverySnapshot = {
      available: true,
      runtime: 'electron',
      collectedAt: new Date(clockMs).toISOString(),
      totalCount: 1,
      runningCount: 0,
      warnings: [],
      applications: [
        {
          id: 'app-code',
          name: 'Code Studio',
          publisher: 'Test',
          version: '1.0',
          category: 'Development',
          source: 'registry-64',
          installLocation: null,
          executablePath: null,
          uninstallString: null,
          quietUninstallString: null,
          packageFamilyName: null,
          installDate: null,
          estimatedSizeBytes: null,
          running: false,
          processCount: 0,
          cpuUsagePercent: null,
          memoryBytes: null,
          pids: [],
          canLaunch: false,
          canUninstall: false,
          canOpenInstallFolder: false,
        },
      ],
    };
    bb.observeApplicationsSnapshot(appBase);
    clockMs += 5_000;
    bb.observeApplicationsSnapshot({
      ...appBase,
      runningCount: 1,
      collectedAt: new Date(clockMs).toISOString(),
      applications: [{ ...appBase.applications[0], running: true, processCount: 2, pids: [10, 11] }],
    });

    // Network transition (up -> lost)
    const netBase: NetworkSnapshot = {
      available: true,
      runtime: 'electron',
      source: 'windows-powershell',
      collectedAt: new Date(clockMs).toISOString(),
      activePhysicalCount: 1,
      totalPhysicalCount: 1,
      totalVirtualCount: 0,
      totalRxBps: 1024,
      totalTxBps: 512,
      throughputAvailable: true,
      warnings: [],
      adapters: [
        {
          id: 'eth0',
          name: 'Ethernet',
          description: 'PCIe NIC',
          kind: 'ethernet',
          isVirtual: false,
          status: 'up',
          macAddress: '00:11:22:33:44:55',
          linkSpeedBps: 1_000_000_000,
          mediaType: '802.3',
          ipv4Addresses: ['192.168.1.50'],
          ipv6Addresses: [],
          gateways: ['192.168.1.1'],
          dnsServers: ['1.1.1.1'],
          dhcpEnabled: true,
          rxBps: 1024,
          txBps: 512,
          rxTotalBytes: 10000,
          txTotalBytes: 5000,
        },
      ],
    };
    bb.observeNetworkSnapshot(netBase);
    clockMs += 5_000;
    bb.observeNetworkSnapshot({
      ...netBase,
      collectedAt: new Date(clockMs).toISOString(),
      activePhysicalCount: 0,
      adapters: [{ ...netBase.adapters[0], status: 'down' }],
    });

    // Storage volume transition (new mount + critical)
    const storBase: StorageVolumesSnapshot = {
      available: true,
      runtime: 'electron',
      source: 'windows-powershell',
      collectedAt: new Date(clockMs).toISOString(),
      criticalThreshold: 92,
      warningThreshold: 85,
      warnings: [],
      volumes: [
        {
          mount: 'C:',
          label: 'System',
          fileSystem: 'NTFS',
          driveType: 'fixed',
          totalBytes: 500 * 1024 ** 3,
          usedBytes: 250 * 1024 ** 3,
          freeBytes: 250 * 1024 ** 3,
          usagePercent: 50,
          isSystem: true,
        },
      ],
    };
    bb.observeStorageVolumesSnapshot(storBase);
    clockMs += 5_000;
    bb.observeStorageVolumesSnapshot({
      ...storBase,
      collectedAt: new Date(clockMs).toISOString(),
      volumes: [
        ...storBase.volumes,
        {
          mount: 'D:',
          label: 'Scratch',
          fileSystem: 'NTFS',
          driveType: 'fixed',
          totalBytes: 100 * 1024 ** 3,
          usedBytes: 96 * 1024 ** 3,
          freeBytes: 4 * 1024 ** 3,
          usagePercent: 96,
          isSystem: false,
        },
      ],
    });

    // Begin shutdown and verify clean shutdown event is written
    bb.beginShutdown();

    const allEvents = bb.queryEvents({ limit: 200 }).events;
    const types = new Set(allEvents.map((e) => e.eventType));
    for (const expected of [
      'telemetry.degraded',
      'telemetry.restored',
      'telemetry.cpu_spike',
      'telemetry.cpu_recovered',
      'alert.cpu-high',
      'process.high_resource',
      'process.exited',
      'application.running',
      'network.connectivity_lost',
      'network.adapter_state_changed',
      'storage.volume_detected',
      'storage.volume_critical',
      'lifecycle.shutdown',
    ]) {
      assert.equal(types.has(expected), true, `Missing expected Black Box eventType "${expected}"`);
    }
  } finally {
    handle.close();
    cleanupDir(dir);
  }
});

test('Black Box correlation computes honest deltas when telemetry exists and nulls when absent, protects pinned events, and enforces clearHistory confirmation', async () => {
  const dir = makeTempDir('oracle-bb-corr-');
  const handle = initOracleDatabase(dir, SCHEMA_ROOT);
  try {
    const bb = new BlackBoxService({
      blackBoxStore: handle.blackBox,
      timeMachineStore: handle.timeMachine,
      getAiPolicySettings: () => ({ provider: 'none', localOnlyMode: true }),
    });

    // Event 1 with before + after snapshots
    const t0 = '2026-12-20T08:00:00.000Z';
    const tEvt = '2026-12-20T08:01:00.000Z';
    const tAfter = '2026-12-20T08:02:00.000Z';
    handle.timeMachine.appendSnapshot({
      capturedAt: t0,
      cpuUsagePercent: 20,
      memoryUsedBytes: 1000,
      memoryTotalBytes: 4000,
      memoryUsagePercent: 40,
      storageVolume: 'C:',
      storageUsedBytes: 100,
      storageTotalBytes: 200,
      storageUsagePercent: 50,
      networkRxBps: 1000,
      networkTxBps: 500,
      uptimeSeconds: 100,
      alertCount: 0,
      metadata: {},
    });
    handle.timeMachine.appendSnapshot({
      capturedAt: tAfter,
      cpuUsagePercent: 80,
      memoryUsedBytes: 2400,
      memoryTotalBytes: 4000,
      memoryUsagePercent: 60,
      storageVolume: 'C:',
      storageUsedBytes: 100,
      storageTotalBytes: 200,
      storageUsagePercent: 50,
      networkRxBps: 5000,
      networkTxBps: 1500,
      uptimeSeconds: 220,
      alertCount: 1,
      metadata: {},
    });

    const evt1 = bb.recordEvent({
      category: 'performance',
      eventType: 'telemetry.cpu_spike',
      source: 'SystemTelemetry',
      title: 'CPU jump event',
      detail: 'Test spike',
      severity: 'warning',
      occurredAt: tEvt,
      correlationId: 'corr-abc',
    })!;
    const evt2 = bb.recordEvent({
      category: 'alert',
      eventType: 'alert.cpu-high',
      source: 'SystemAlerts',
      title: 'Related CPU alert',
      detail: 'Same correlation ID',
      severity: 'critical',
      occurredAt: '2026-12-20T08:01:30.000Z',
      correlationId: 'corr-abc',
    })!;

    // Event 3 far away with NO snapshots -> deltas must be null and gaps populated
    const evtSparse = bb.recordEvent({
      category: 'system',
      eventType: 'system.sparse_check',
      source: 'BlackBox',
      title: 'Sparse telemetry event',
      detail: 'No nearby snapshots exist',
      occurredAt: '2026-12-18T02:00:00.000Z',
    })!;

    const detail = bb.getEventDetail(evt1.id, 15)!;
    assert.ok(detail.closestBefore);
    assert.ok(detail.closestAfter);
    assert.equal(detail.deltas.cpuPercentDelta, 60);
    assert.equal(detail.deltas.memoryPercentDelta, 20);
    assert.equal(detail.deltas.elapsedSeconds, 120);
    assert.equal(detail.relatedEvents.some((r) => r.id === evt2.id), true);

    const sparseDetail = bb.getEventDetail(evtSparse.id, 15)!;
    assert.equal(sparseDetail.closestBefore, null);
    assert.equal(sparseDetail.closestAfter, null);
    assert.equal(sparseDetail.deltas.cpuPercentDelta, null);
    assert.equal(sparseDetail.gaps.length > 0, true);

    // Search + pagination
    const page1 = bb.queryEvents({ limit: 2, offset: 0, search: 'CPU' });
    assert.equal(page1.totalMatchingEvents, 2);
    assert.equal(page1.events.length, 2);

    // Investigation session CRUD + prune protection
    const sess = bb.createSession({
      title: 'CPU Incident',
      notes: 'Investigating jump',
      startAt: t0,
      endAt: tAfter,
      eventIds: [evt1.id],
      filters: { categories: ['performance'] },
    });
    assert.equal(bb.listSessions().length, 1);

    const updated = bb.updateSession({ id: sess.id, notes: 'Updated notes' });
    assert.equal(updated.notes, 'Updated notes');

    // Prune with maxEvents = 1 should retain evt1 because it is pinned in sess!
    handle.timeMachine.prune({
      enabled: true,
      sampleIntervalMs: 60_000,
      maxSnapshots: 500,
      maxAgeDays: 30,
      maxEvents: 1,
    });
    assert.ok(handle.blackBox.getEventById(evt1.id), 'Pinned event must survive pruning');

    // Forensic AI investigation enforces deterministic local-only fallback when no provider configured
    const forensic = await bb.investigateWithAi({
      question: 'Why did CPU spike?',
      startAt: t0,
      endAt: tAfter,
      selectedEventId: evt1.id,
      useAi: true,
    });
    assert.equal(forensic.aiUsed, false);
    assert.equal(forensic.observedFacts.length > 0, true);
    assert.equal(forensic.correlations.length > 0, true);
    assert.equal(forensic.hypotheses.length > 0, true);
    assert.equal(forensic.missingEvidence.length > 0, true);

    // Clear history must require confirmed = true, and preserves sessions when requested
    const rejectedClear = bb.clearHistory(false, true);
    assert.equal(rejectedClear.ok, false);
    assert.equal(rejectedClear.code, 'CONFIRMATION_REQUIRED');

    const acceptedClear = bb.clearHistory(true, true);
    assert.equal(acceptedClear.ok, true);
    assert.equal(bb.queryEvents().totalMatchingEvents, 0);
    assert.equal(bb.listSessions().length, 1);

    bb.deleteSession(sess.id);
    assert.equal(bb.listSessions().length, 0);
  } finally {
    handle.close();
    cleanupDir(dir);
  }
});
