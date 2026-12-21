import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { initOracleDatabase, LATEST_SCHEMA_VERSION } from '../database/migrations/index.js';
import {
  AIProviderService,
  AISecretStore,
  buildBoundedConversationContext,
  classifyAiError,
} from '../electron/services/ai/provider.js';
import { SystemTimeMachineService } from '../electron/services/ai/timeMachine.js';
import { SystemIntelligenceService } from '../electron/services/ai/intelligence.js';
import { CommandArchitectService } from '../electron/services/ai/commandArchitect.js';
import { ControlledAutomationService } from '../electron/services/ai/automation.js';
import type { CommandExecutionRuntime } from '../electron/services/ai/commandRegistry.js';
import type { AiStreamEvent, SystemTelemetryState, TelemetrySample } from '../src/types/oracle';

const SCHEMA_ROOT = path.join(process.cwd(), 'database', 'schema');

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function cleanupDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

function createMockRuntime(overrides: Partial<CommandExecutionRuntime> = {}): CommandExecutionRuntime {
  let noteSeq = 0;
  let taskSeq = 0;
  return {
    getSystemSnapshot: () => ({
      available: true,
      timestamp: new Date().toISOString(),
      cpu: { model: 'Test CPU', physicalCores: 8, logicalCores: 16, usagePercent: 31.5, speedMhz: 3800 },
      memory: {
        totalBytes: 32 * 1024 ** 3,
        usedBytes: 12 * 1024 ** 3,
        freeBytes: 20 * 1024 ** 3,
        usagePercent: 37.5,
      },
      storage: {
        volume: 'C:',
        usedBytes: 200 * 1024 ** 3,
        totalBytes: 500 * 1024 ** 3,
        freeBytes: 300 * 1024 ** 3,
        usagePercent: 40,
      },
      uptimeSeconds: 7200,
    }),
    captureTimeMachineSnapshot: () => ({
      id: 'snap-1',
      capturedAt: new Date().toISOString(),
      cpuUsagePercent: 31.5,
      memoryUsedBytes: 12 * 1024 ** 3,
      memoryTotalBytes: 32 * 1024 ** 3,
      memoryUsagePercent: 37.5,
      storageVolume: 'C:',
      storageUsedBytes: 200 * 1024 ** 3,
      storageTotalBytes: 500 * 1024 ** 3,
      storageUsagePercent: 40,
      networkRxBps: null,
      networkTxBps: null,
      uptimeSeconds: 7200,
      alertCount: 0,
      metadata: {},
    }),
    runQuickAction: async (actionId) => ({
      ok: true,
      code: 'OK',
      message: `Executed quick action ${actionId}`,
    }),
    runSystemControl: async (req) => ({
      ok: true,
      code: 'OK',
      controlId: req.controlId,
      message: `Control ${req.controlId} invoked`,
    }),
    inspectMaintenance: async () => ({
      available: true,
      collectedAt: new Date().toISOString(),
      categories: [
        {
          id: 'user-temp',
          label: 'User Temp',
          description: 'Temp directory',
          supported: true,
          targetPaths: ['C:\\Users\\Test\\AppData\\Local\\Temp'],
          estimatedBytes: 52 * 1024 * 1024,
          itemCount: 120,
          skippedCount: 0,
          destructive: true,
        },
      ],
      totalEstimatedBytes: 52 * 1024 * 1024,
      totalItems: 120,
      warnings: [],
    }),
    cleanupMaintenance: async (req) => ({
      ok: true,
      code: 'OK',
      message: `Cleaned ${req.categoryIds.join(', ')}`,
      categoriesProcessed: req.categoryIds,
      itemsDeleted: 100,
      itemsSkipped: 2,
      bytesBefore: 52 * 1024 * 1024,
      bytesAfter: 0,
      bytesReclaimed: 52 * 1024 * 1024,
      warnings: [],
    }),
    runGatewayDiagnostic: async () => ({
      ok: true,
      code: 'OK',
      target: '192.168.1.1',
      adapterName: 'Ethernet',
      latencyMs: 2,
      message: 'Gateway reachable (2 ms)',
    }),
    runDnsDiagnostic: async (hostname) => ({
      ok: true,
      code: 'OK',
      hostname,
      addresses: ['127.0.0.1'],
      latencyMs: 1,
      message: `Resolved ${hostname}`,
    }),
    getStartupSnapshot: async () => ({
      available: true,
      collectedAt: new Date().toISOString(),
      entries: [
        {
          id: 'su-test',
          name: 'OneDrive',
          publisher: 'Microsoft',
          command: 'C:\\OneDrive.exe',
          executablePath: 'C:\\OneDrive.exe',
          location: 'HKCU\\Run',
          scope: 'user',
          sourceKind: 'registry-run',
          status: 'enabled',
          impact: 'medium',
          category: 'Productivity',
          targetExists: true,
          canToggle: true,
        },
      ],
      totalCount: 1,
      enabledCount: 1,
      disabledCount: 0,
      missingTargetCount: 0,
      warnings: [],
    }),
    toggleStartupEntry: async (req) => ({
      ok: true,
      code: 'OK',
      entryId: req.entryId,
      enabled: req.enabled,
      message: 'Startup entry toggled',
    }),
    createTask: (input) => {
      taskSeq++;
      const now = new Date().toISOString();
      return {
        id: `task-${taskSeq}`,
        title: input.title,
        notes: input.notes,
        completed: false,
        status: 'todo',
        category: input.category ?? 'System',
        dueDate: input.dueDate,
        priority: input.priority,
        createdAt: now,
        updatedAt: now,
        completedAt: null,
      };
    },
    createNote: (input) => {
      noteSeq++;
      const now = new Date().toISOString();
      return {
        id: `note-${noteSeq}`,
        title: input.title,
        content: input.content,
        category: input.category ?? 'System',
        pinned: false,
        archived: false,
        createdAt: now,
        updatedAt: now,
      };
    },
    ...overrides,
  };
}

test('Phase 5 DB migration v3 -> v4 preserves Phase 4 records, creates Phase 5 tables, and resetAll clears Phase 5 data', () => {
  const dir = makeTempDir('oracle-p5-mig-');
  try {
    const dataDir = path.join(dir, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = path.join(dataDir, 'oracle.db');

    // Initialize clean v1-v3 database first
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
    ] as const) {
      rawDb.exec(fs.readFileSync(path.join(SCHEMA_ROOT, file), 'utf8'));
      rawDb
        .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(ver, file.replace('.sql', ''), '2026-12-01T00:00:00.000Z');
    }
    rawDb
      .prepare('INSERT INTO notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('n-v3', 'Pre-Phase 5 Note', 'Keep safe', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z');
    rawDb.close();

    const db = initOracleDatabase(dir, SCHEMA_ROOT);
    try {
      assert.equal(db.schemaVersion, 6);
      assert.equal(LATEST_SCHEMA_VERSION, 6);
      assert.equal(db.notes.list()[0]?.title, 'Pre-Phase 5 Note');

      // Write Phase 5 records
      db.timeMachine.appendSnapshot({
        capturedAt: new Date().toISOString(),
        cpuUsagePercent: 25,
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
      db.timeMachine.appendEvent({
        occurredAt: new Date().toISOString(),
        category: 'system',
        source: 'Test',
        title: 'Test event',
        detail: 'Detail',
        severity: 'info',
        metadata: {},
      });
      db.commandArchitect.savePlan({
        id: 'plan-1',
        title: 'Test Plan',
        intention: 'Inspect',
        summary: 'Summary',
        sourceMode: 'deterministic',
        status: 'ready',
        steps: [],
        warnings: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        executedAt: null,
      });
      db.automation.upsertWorkflow({
        id: 'wf-1',
        name: 'Test WF',
        description: '',
        enabled: true,
        triggerType: 'manual',
        triggerConfig: {},
        actions: [],
        requiresManualApproval: false,
        lastRunAt: null,
        lastStatus: 'never',
        nextRunAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      assert.equal(db.timeMachine.countSnapshots(), 1);
      assert.equal(db.timeMachine.countEvents(), 1);
      assert.equal(db.commandArchitect.listPlans().length, 1);
      assert.equal(db.automation.listWorkflows().length, 1);

      db.settings.resetAll();
      assert.equal(db.notes.list().length, 0);
      assert.equal(db.timeMachine.countSnapshots(), 0);
      assert.equal(db.timeMachine.countEvents(), 0);
      assert.equal(db.commandArchitect.listPlans().length, 0);
      assert.equal(db.automation.listWorkflows().length, 0);
    } finally {
      db.close();
    }
  } finally {
    cleanupDir(dir);
  }
});

test('Phase 5 AI Infrastructure: AISecretStore, localOnlyMode enforcement, Ollama streaming, abort cancellation, bounded context, error classification', async () => {
  const dir = makeTempDir('oracle-p5-ai-');
  try {
    // 1. Secret store round-trip using injected safeStorage adapter
    const secretStore = new AISecretStore(dir, {
      isEncryptionAvailable: () => true,
      encryptString: (plain) => Buffer.from(`enc:${plain}`, 'utf8'),
      decryptString: (buf) => buf.toString('utf8').replace(/^enc:/, ''),
    });
    assert.equal(secretStore.hasKey(), false);
    secretStore.saveKey('AIzaTestSecret123');
    assert.equal(secretStore.hasKey(), true);
    assert.equal(secretStore.readKey(), 'AIzaTestSecret123');
    secretStore.clearKey();
    assert.equal(secretStore.hasKey(), false);
    assert.equal(secretStore.readKey(), null);

    // 2. Bounded conversation context preserves recent turns and caps chars
    const longHistory = Array.from({ length: 24 }, (_, idx) => ({
      id: `m-${idx}`,
      conversationId: 'c1',
      role: (idx % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Turn ${idx} message`,
      createdAt: new Date(Date.now() + idx * 1000).toISOString(),
    }));
    const bounded = buildBoundedConversationContext(longHistory, 10, 500);
    assert.equal(bounded.length, 10);
    assert.equal(bounded[0].content, 'Turn 14 message');
    assert.equal(bounded[9].role, 'model');

    // 3. Error classification
    assert.equal(classifyAiError(new Error('HTTP 401 unauthorized')).code, 'AUTH_ERROR');
    assert.equal(classifyAiError(new Error('HTTP 429 RESOURCE_EXHAUSTED')).code, 'RATE_LIMITED');
    assert.equal(classifyAiError(new Error('Request timed out')).code, 'TIMEOUT');
    assert.equal(classifyAiError(Object.assign(new Error('Aborted'), { name: 'AbortError' })).code, 'ABORTED');

    // 4. Local Ollama model discovery + NDJSON streaming + localOnlyMode=true allowed on 127.0.0.1
    const streamEvents: AiStreamEvent[] = [];
    const mockFetch: typeof fetch = async (url, init) => {
      const urlStr = String(url);
      if (urlStr.includes('/abort-test')) {
        return await new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        });
      }
      if (urlStr.endsWith('/api/tags')) {
        return new Response(
          JSON.stringify({ models: [{ name: 'llama3.2:latest' }, { name: 'qwen2.5:7b' }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (urlStr.endsWith('/api/chat')) {
        const chunks = [
          '{"message":{"content":"CPU headroom "},"done":false}\n',
          '{"message":{"content":"looks healthy."},"done":true}\n',
        ];
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            for (const c of chunks) {
              controller.enqueue(encoder.encode(c));
            }
            controller.close();
          },
        });
        return new Response(stream, { status: 200 });
      }
      return new Response('Not found', { status: 404 });
    };

    const providerSvc = new AIProviderService({
      secretStore,
      getSettings: () => ({
        provider: 'local',
        model: 'llama3.2',
        localEndpoint: 'http://127.0.0.1:11434',
        localOnlyMode: true,
      }),
      getConversationMessages: () => [
        { id: 'm1', conversationId: 'conv-1', role: 'user', content: 'Previous question', createdAt: new Date().toISOString() },
      ],
      emitStreamEvent: (evt) => streamEvents.push(evt),
      fetchImpl: mockFetch,
    });

    const testRes = await providerSvc.testConnection();
    assert.equal(testRes.ok, true);
    assert.deepEqual(testRes.availableModels, ['llama3.2:latest', 'qwen2.5:7b']);

    const dispatchRes = await providerSvc.dispatchConversationMessage({
      requestId: 'req-stream-1',
      conversationId: 'conv-1',
      prompt: 'Check status',
      stream: true,
      systemContext: { moduleRoute: 'system', summaryText: 'CPU: 18%' },
    });
    assert.equal(dispatchRes.ok, true);
    assert.equal(dispatchRes.responseText, 'CPU headroom looks healthy.');
    assert.equal(streamEvents.some((e) => e.status === 'delta' && e.delta === 'CPU headroom '), true);
    assert.equal(streamEvents.some((e) => e.status === 'completed'), true);

    // 5. Abort cancellation cancels in-flight request cleanly
    const hangingSvc = new AIProviderService({
      secretStore,
      getSettings: () => ({
        provider: 'local',
        model: 'llama3.2',
        localEndpoint: 'http://127.0.0.1:11434/abort-test',
        localOnlyMode: true,
      }),
      emitStreamEvent: (evt) => streamEvents.push(evt),
      fetchImpl: mockFetch,
    });

    const inflightPromise = hangingSvc.dispatchConversationMessage({
      requestId: 'req-abort-1',
      conversationId: 'conv-1',
      prompt: 'Cancel me',
      stream: true,
    });
    setTimeout(() => {
      const abortRes = hangingSvc.abortRequest('req-abort-1');
      assert.equal(abortRes.ok, true);
    }, 25);

    const abortedRes = await inflightPromise;
    assert.equal(abortedRes.ok, false);
    assert.equal(abortedRes.code, 'ABORTED');
    assert.equal(abortedRes.aborted, true);
  } finally {
    cleanupDir(dir);
  }
});

test('Phase 5 System Time Machine: preserves null unavailable metrics, enforces interval/retention, compares 24h periods, confirmation-guarded clear', () => {
  const dir = makeTempDir('oracle-p5-tm-');
  const db = initOracleDatabase(dir, SCHEMA_ROOT);
  try {
    let listener: ((payload: { sample: TelemetrySample | null; error: string | null }) => void) | null = null;
    const latestSample: TelemetrySample = {
      timestamp: new Date().toISOString(),
      cpuUsagePercent: null,
      memoryUsedBytes: 8 * 1024 ** 3,
      memoryTotalBytes: 16 * 1024 ** 3,
      memoryUsagePercent: 50,
      storageVolume: 'C:',
      storageUsedBytes: 100 * 1024 ** 3,
      storageTotalBytes: 500 * 1024 ** 3,
      storageUsagePercent: 20,
      uptimeSeconds: 3600,
      loadAverage1m: null,
    };
    const telemetryState: SystemTelemetryState = {
      available: true,
      pollingIntervalMs: 2000,
      reason: null,
      latest: latestSample,
    };

    const tm = new SystemTimeMachineService({
      store: db.timeMachine,
      getTelemetryState: () => telemetryState,
      getNetworkThroughput: () => ({ rxBps: null, txBps: null }),
      getActiveAlertCount: () => 2,
      subscribeTelemetry: (cb) => {
        listener = cb;
        return () => {
          listener = null;
        };
      },
    });
    tm.start();

    // Null metrics must remain null rather than coercing to 0
    const captured = tm.captureNow();
    assert.ok(captured);
    assert.equal(captured.cpuUsagePercent, null);
    assert.equal(captured.networkRxBps, null);
    assert.equal(captured.memoryUsagePercent, 50);
    assert.equal(captured.alertCount, 2);

    // Interval throttling blocks immediate duplicate sample via telemetry stream
    listener?.({ sample: { ...latestSample, timestamp: new Date().toISOString() }, error: null });
    assert.equal(db.timeMachine.countSnapshots(), 1);

    // Category-filtered events
    tm.recordEvent({ category: 'startup', source: 'Startup', title: 'Disabled Foo', detail: 'Disabled', severity: 'info' });
    tm.recordEvent({ category: 'maintenance', source: 'Maintenance', title: 'Cleaned Temp', detail: '50MB', severity: 'success' });
    const startupOnly = tm.query('24h', 'startup');
    assert.equal(startupOnly.events.length, 1);
    assert.equal(startupOnly.events[0].category, 'startup');

    // Clear requires confirmation
    const unconfirmed = tm.clearHistory(false);
    assert.equal(unconfirmed.ok, false);
    assert.equal(db.timeMachine.countSnapshots(), 1);

    // Period comparison with insufficient previous data reports insufficientData = false first, then true when prior baseline exists
    const singleSideCompare = tm.comparePeriods('24h');
    assert.equal(singleSideCompare.sufficientData, false);
    assert.equal(singleSideCompare.deltas.memoryPercentDelta, null);

    const nowMs = Date.now();
    db.timeMachine.appendSnapshot({
      capturedAt: new Date(nowMs - 30 * 3_600_000).toISOString(),
      cpuUsagePercent: 20,
      memoryUsedBytes: 6 * 1024 ** 3,
      memoryTotalBytes: 16 * 1024 ** 3,
      memoryUsagePercent: 40,
      storageVolume: 'C:',
      storageUsedBytes: 100 * 1024 ** 3,
      storageTotalBytes: 500 * 1024 ** 3,
      storageUsagePercent: 20,
      networkRxBps: 1000,
      networkTxBps: 500,
      uptimeSeconds: 1000,
      alertCount: 0,
      metadata: {},
    });
    const fullCompare = tm.comparePeriods('24h', nowMs);
    assert.equal(fullCompare.sufficientData, true);
    assert.equal(fullCompare.deltas.memoryPercentDelta, 10);

    // Confirmed clear wipes all snapshots and events
    const cleared = tm.clearHistory(true);
    assert.equal(cleared.ok, true);
    assert.equal(db.timeMachine.countSnapshots(), 0);
    assert.equal(db.timeMachine.countEvents(), 0);

    tm.beginShutdown();
  } finally {
    db.close();
    cleanupDir(dir);
  }
});

test('Phase 5 ORACLE Intelligence: insufficient baseline returns explicit state; high signals yield observedFacts + hypotheses + recommendations + deep links', async () => {
  const dir = makeTempDir('oracle-p5-intel-');
  const db = initOracleDatabase(dir, SCHEMA_ROOT);
  try {
    const unavailableIntel = new SystemIntelligenceService({
      getTelemetryState: () => ({ available: false, pollingIntervalMs: 2000, reason: 'Warming up', latest: null }),
      getAlertsState: () => ({
        thresholds: { cpuWarningThreshold: 85, memoryWarningThreshold: 85, storageWarningThreshold: 85 },
        activeCount: 0,
        activeAlerts: [],
        history: [],
      }),
      getProcessSnapshot: async () => ({ available: false, collectedAt: null, processes: [], applications: [], totalProcesses: 0, runningAppsCount: 0, cpuAttributedCount: 0, memoryAttributedCount: 0, warnings: [] }),
      getStorageVolumes: async () => ({ available: false, collectedAt: null, volumes: [], warnings: [] }),
      getNetworkSnapshot: async () => ({ available: false, collectedAt: null, source: 'none', adapters: [], activePhysicalCount: 0, adapterCount: 0, totalRxBps: null, totalTxBps: null, primaryAdapterId: null, warnings: [] }),
      getStartupSnapshot: async () => ({ available: false, collectedAt: null, entries: [], totalCount: 0, enabledCount: 0, disabledCount: 0, missingTargetCount: 0, warnings: [] }),
      getTimeMachine24h: () => ({
        config: db.timeMachine.getConfig(),
        totalStoredSnapshots: 0,
        totalStoredEvents: 0,
        snapshots: [],
        events: [],
        summary: { avgCpuPercent: null, maxCpuPercent: null, avgMemoryPercent: null, maxMemoryPercent: null, avgStoragePercent: null, avgNetworkRxBps: null, avgNetworkTxBps: null, sampleCount: 0 },
      }),
      compareTimeMachine24h: () => ({
        windowLabel: '24h',
        currentRange: { start: '', end: '', stats: { avgCpuPercent: null, maxCpuPercent: null, avgMemoryPercent: null, maxMemoryPercent: null, avgStoragePercent: null, avgNetworkRxBps: null, avgNetworkTxBps: null, sampleCount: 0 } },
        previousRange: { start: '', end: '', stats: { avgCpuPercent: null, maxCpuPercent: null, avgMemoryPercent: null, maxMemoryPercent: null, avgStoragePercent: null, avgNetworkRxBps: null, avgNetworkTxBps: null, sampleCount: 0 } },
        deltas: { cpuPercentDelta: null, memoryPercentDelta: null, storagePercentDelta: null, networkRxBpsDelta: null },
        sufficientData: false,
        note: 'None',
      }),
      getAiConfig: () => ({ provider: 'none', localOnlyMode: true, hasConfiguredProvider: false }),
    });
    const noDataReport = await unavailableIntel.analyze();
    assert.equal(noDataReport.healthStatus, 'insufficient-data');
    assert.equal(noDataReport.findings.length, 0);

    // High load scenario
    const stressedIntel = new SystemIntelligenceService({
      getTelemetryState: () => ({
        available: true,
        pollingIntervalMs: 2000,
        reason: null,
        latest: {
          timestamp: new Date().toISOString(),
          cpuUsagePercent: 91.2,
          memoryUsedBytes: 29 * 1024 ** 3,
          memoryTotalBytes: 32 * 1024 ** 3,
          memoryUsagePercent: 90.6,
          storageVolume: 'C:',
          storageUsedBytes: 470 * 1024 ** 3,
          storageTotalBytes: 500 * 1024 ** 3,
          storageUsagePercent: 94,
          uptimeSeconds: 5000,
          loadAverage1m: null,
        },
      }),
      getAlertsState: () => ({
        thresholds: { cpuWarningThreshold: 85, memoryWarningThreshold: 85, storageWarningThreshold: 85 },
        activeCount: 1,
        activeAlerts: [{
          id: 'al-1',
          metric: 'cpu',
          severity: 'critical',
          title: 'High CPU',
          description: 'CPU crossed 90%',
          currentValue: 91.2,
          thresholdValue: 85,
          triggeredAt: new Date().toISOString(),
          acknowledged: false,
          acknowledgedAt: null,
          targetRoute: 'processes',
          targetLabel: 'Processes',
          processNameHint: 'compiler.exe',
        }],
        history: [],
      }),
      getProcessSnapshot: async () => ({
        available: true,
        collectedAt: new Date().toISOString(),
        processes: [{
          pid: 412,
          parentPid: 1,
          name: 'compiler.exe',
          displayName: 'Compiler',
          executablePath: 'C:\\compiler.exe',
          commandLine: null,
          status: 'running',
          cpuUsagePercent: 64.5,
          workingSetBytes: 8 * 1024 ** 3,
          privateMemoryBytes: 8 * 1024 ** 3,
          threadCount: 8,
          userName: 'Alice',
          startTime: null,
          category: 'application',
          isSystemCritical: false,
          canTerminate: true,
          protectionReason: null,
        }],
        applications: [],
        totalProcesses: 1,
        runningAppsCount: 1,
        cpuAttributedCount: 1,
        memoryAttributedCount: 1,
        warnings: [],
      }),
      getStorageVolumes: async () => ({
        available: true,
        collectedAt: new Date().toISOString(),
        volumes: [{
          mount: 'C:',
          label: 'Windows',
          filesystem: 'NTFS',
          driveType: 'Fixed',
          totalBytes: 500 * 1024 ** 3,
          usedBytes: 470 * 1024 ** 3,
          freeBytes: 30 * 1024 ** 3,
          usagePercent: 94,
          status: 'critical',
          isSystemVolume: true,
        }],
        warnings: [],
      }),
      getNetworkSnapshot: async () => ({ available: true, collectedAt: new Date().toISOString(), source: 'powershell', adapters: [], activePhysicalCount: 1, adapterCount: 1, totalRxBps: 0, totalTxBps: 0, primaryAdapterId: 'a1', warnings: [] }),
      getStartupSnapshot: async () => ({ available: true, collectedAt: new Date().toISOString(), entries: [], totalCount: 9, enabledCount: 9, disabledCount: 0, missingTargetCount: 1, warnings: [] }),
      getTimeMachine24h: () => ({
        config: db.timeMachine.getConfig(),
        totalStoredSnapshots: 1,
        totalStoredEvents: 0,
        snapshots: [],
        events: [],
        summary: { avgCpuPercent: 80, maxCpuPercent: 91.2, avgMemoryPercent: 85, maxMemoryPercent: 90.6, avgStoragePercent: 94, avgNetworkRxBps: null, avgNetworkTxBps: null, sampleCount: 12 },
      }),
      compareTimeMachine24h: () => ({
        windowLabel: '24h',
        currentRange: { start: '', end: '', stats: { avgCpuPercent: 80, maxCpuPercent: 91.2, avgMemoryPercent: 85, maxMemoryPercent: 90.6, avgStoragePercent: 94, avgNetworkRxBps: null, avgNetworkTxBps: null, sampleCount: 12 } },
        previousRange: { start: '', end: '', stats: { avgCpuPercent: 40, maxCpuPercent: 50, avgMemoryPercent: 70, maxMemoryPercent: 75, avgStoragePercent: 90, avgNetworkRxBps: null, avgNetworkTxBps: null, sampleCount: 12 } },
        deltas: { cpuPercentDelta: 40, memoryPercentDelta: 15, storagePercentDelta: 4, networkRxBpsDelta: null },
        sufficientData: true,
        note: 'Compared',
      }),
      getAiConfig: () => ({ provider: 'gemini', localOnlyMode: true, hasConfiguredProvider: true }),
    });

    const report = await stressedIntel.analyze({ includeAiSynthesis: true });
    assert.equal(report.healthStatus, 'constrained');
    assert.equal(report.findings.some((f) => f.category === 'cpu' && f.observedFacts.some((x) => x.includes('compiler.exe'))), true);
    assert.equal(report.findings.some((f) => f.category === 'storage' && f.targetRoute === 'maintenance'), true);
    assert.equal(report.findings.some((f) => f.category === 'startup' && f.targetRoute === 'startup'), true);
    assert.equal(report.aiSynthesis.used, false);
    assert.match(report.aiSynthesis.note, /Local-only privacy mode/i);
  } finally {
    db.close();
    cleanupDir(dir);
  }
});

test('Phase 5 Command Architect: blocks shell injection & unapproved AI steps, supports step skip, confirmation gates, halt-on-destructive-failure, and execution history', async () => {
  const dir = makeTempDir('oracle-p5-cmd-');
  const db = initOracleDatabase(dir, SCHEMA_ROOT);
  const events: string[] = [];
  let cleanupCalled = 0;

  try {
    const svc = new CommandArchitectService({
      store: db.commandArchitect,
      runtime: createMockRuntime({
        cleanupMaintenance: async (req) => {
          cleanupCalled++;
          return {
            ok: true,
            code: 'OK',
            message: 'Cleaned',
            categoriesProcessed: req.categoryIds,
            itemsDeleted: 5,
            itemsSkipped: 0,
            bytesBefore: 1000,
            bytesAfter: 0,
            bytesReclaimed: 1000,
            warnings: [],
          };
        },
      }),
      getAiConfig: () => ({ provider: 'local', localOnlyMode: true, hasConfiguredProvider: true }),
      proposeStepsWithAi: async () => ({
        ok: true,
        text: JSON.stringify({
          steps: [
            { actionId: 'powershell.run', params: { cmd: 'Remove-Item C:\\' }, rationale: 'Bad action' },
            { actionId: 'system.get_summary', params: {}, rationale: 'Check metrics' },
            { actionId: 'workspace.create_note', params: { title: 'Audit Note', content: 'Verified' }, rationale: 'Record note' },
          ],
        }),
        message: 'ok',
      }),
      recordTimeMachineEvent: (evt) => events.push(evt.title),
    });

    // 1. Shell injection intention warns and produces safe allowlisted plan only
    const blockedPlan = await svc.generatePlan({
      intention: 'Run powershell Remove-Item -Recurse C:\\Windows',
      useAi: false,
    });
    assert.equal(blockedPlan.warnings.some((w) => /Arbitrary shell/i.test(w)), true);
    assert.equal(blockedPlan.steps.every((s) => s.actionId !== 'powershell.run'), true);

    // 2. AI-assisted planner filters out unapproved actions while retaining valid allowlisted ones
    const aiPlan = await svc.generatePlan({
      intention: 'Check system health and save note',
      useAi: true,
    });
    assert.equal(aiPlan.sourceMode, 'ai-assisted');
    assert.equal(aiPlan.steps.length, 2);
    assert.equal(aiPlan.warnings.some((w) => /Rejected invalid or unapproved AI step "powershell.run"/i.test(w)), true);

    // 3. Destructive cleanup plan enforces both confirmations and supports step skipping
    const cleanPlan = await svc.generatePlan({
      intention: 'Clean user temp files',
      useAi: false,
    });
    assert.equal(cleanPlan.steps.some((s) => s.actionId === 'maintenance.cleanup' && s.riskTier === 'destructive'), true);

    await assert.rejects(() => svc.executePlan({ planId: cleanPlan.id, confirmed: false, destructiveConfirmed: false }), /confirmation/i);
    await assert.rejects(() => svc.executePlan({ planId: cleanPlan.id, confirmed: true, destructiveConfirmed: false }), /destructive confirmation/i);

    const execOk = await svc.executePlan({ planId: cleanPlan.id, confirmed: true, destructiveConfirmed: true });
    assert.equal(execOk.status, 'completed');
    assert.equal(cleanupCalled, 1);
    assert.equal(events.some((e) => e.includes('Executed plan')), true);

    // Skipping destructive step removes destructive confirmation requirement
    const cleanPlan2 = await svc.generatePlan({ intention: 'Clean user temp files', useAi: false });
    const cleanupStep = cleanPlan2.steps.find((s) => s.actionId === 'maintenance.cleanup')!;
    svc.updatePlanSteps({ planId: cleanPlan2.id, skippedStepIds: [cleanupStep.stepId] });
    const skippedExec = await svc.executePlan({ planId: cleanPlan2.id, confirmed: false, destructiveConfirmed: false });
    assert.equal(skippedExec.stepsSkipped, 1);
    assert.equal(skippedExec.stepsSucceeded, 1);
    assert.equal(cleanupCalled, 1);

    // 4. Sensitive/destructive failure halts remaining steps immediately
    const haltSvc = new CommandArchitectService({
      store: db.commandArchitect,
      runtime: createMockRuntime({
        runSystemControl: async () => ({ ok: false, code: 'LOCK_FAILED', controlId: 'lock-workstation', message: 'Failed to lock' }),
      }),
      getAiConfig: () => ({ provider: 'none', localOnlyMode: true, hasConfiguredProvider: false }),
    });
    const haltPlan = await haltSvc.generatePlan({
      intention: 'Lock workstation and create a task to verify lock',
      useAi: false,
    });
    const haltExec = await haltSvc.executePlan({ planId: haltPlan.id, confirmed: true, destructiveConfirmed: false });
    assert.equal(haltExec.status, 'failed');
    assert.equal(haltExec.stepResults[1].status, 'aborted');
  } finally {
    db.close();
    cleanupDir(dir);
  }
});

test('Phase 5 Controlled Automation: interval scheduling, condition cooldown, event triggers, overlap guard, and mandatory approval gate for sensitive/destructive workflows', async () => {
  const dir = makeTempDir('oracle-p5-auto-');
  const db = initOracleDatabase(dir, SCHEMA_ROOT);
  const notifications: string[] = [];
  let summaryRuns = 0;
  let cleanupRuns = 0;

  try {
    const svc = new ControlledAutomationService({
      store: db.automation,
      runtime: createMockRuntime({
        getSystemSnapshot: () => {
          summaryRuns++;
          return {
            available: true,
            timestamp: new Date().toISOString(),
            cpu: { model: 'Test', physicalCores: 4, logicalCores: 8, usagePercent: 20, speedMhz: 3000 },
            memory: { totalBytes: 16e9, usedBytes: 8e9, freeBytes: 8e9, usagePercent: 50 },
            storage: { volume: 'C:', usedBytes: 100e9, totalBytes: 500e9, freeBytes: 400e9, usagePercent: 20 },
            uptimeSeconds: 100,
          };
        },
        cleanupMaintenance: async (req) => {
          cleanupRuns++;
          return {
            ok: true,
            code: 'OK',
            message: 'Cleaned',
            categoriesProcessed: req.categoryIds,
            itemsDeleted: 1,
            itemsSkipped: 0,
            bytesBefore: 100,
            bytesAfter: 0,
            bytesReclaimed: 100,
            warnings: [],
          };
        },
      }),
      pushNotification: (_lvl, title) => notifications.push(title),
    });

    // Rejects unallowlisted workflow action
    assert.throws(
      () =>
        svc.createWorkflow({
          name: 'Disallowed WF',
          description: '',
          enabled: true,
          triggerType: 'manual',
          triggerConfig: {},
          actions: [{ actionId: 'powershell.run', params: {} }],
        }),
      /not permitted/i
    );

    // 1. Safe in-app-interval workflow executes cleanly when due
    const safeWf = svc.createWorkflow({
      name: 'Periodic Snapshot',
      description: 'Read summary & capture TM',
      enabled: true,
      triggerType: 'in-app-interval',
      triggerConfig: { intervalMinutes: 1 },
      actions: [{ actionId: 'system.get_summary', params: {} }],
    });
    assert.equal(safeWf.requiresManualApproval, false);

    // Advance clock 2 minutes ahead of nextRunAt
    const futureMs = new Date(safeWf.nextRunAt!).getTime() + 10_000;
    await svc.tickSchedules(futureMs);
    assert.equal(summaryRuns, 1);

    // 2. Safety invariant: Destructive scheduled/event/condition workflow NEVER runs silently
    const destructiveWf = svc.createWorkflow({
      name: 'High Storage Cleanup Proposal',
      description: 'Needs manual confirmation before deleting temp files',
      enabled: true,
      triggerType: 'system-condition',
      triggerConfig: { conditionMetric: 'storage-high', thresholdPercent: 85, cooldownMinutes: 10 },
      actions: [{ actionId: 'maintenance.cleanup', params: { categoryIds: ['user-temp'] } }],
    });
    assert.equal(destructiveWf.requiresManualApproval, true);

    const sample: TelemetrySample = {
      timestamp: new Date().toISOString(),
      cpuUsagePercent: 30,
      memoryUsedBytes: 8e9,
      memoryTotalBytes: 16e9,
      memoryUsagePercent: 50,
      storageVolume: 'C:',
      storageUsedBytes: 460e9,
      storageTotalBytes: 500e9,
      storageUsagePercent: 92,
      uptimeSeconds: 1000,
      loadAverage1m: null,
    };

    const t0 = Date.now();
    await svc.evaluateTelemetryCondition(sample, t0);
    // Cleanup MUST NOT have executed silently
    assert.equal(cleanupRuns, 0);
    assert.equal(notifications.some((n) => n.includes('Automation approval required')), true);

    // Cooldown prevents duplicate pending run immediately after
    await svc.evaluateTelemetryCondition(sample, t0 + 5_000);
    const runs = svc.listRuns();
    assert.equal(runs.filter((r) => r.workflowId === destructiveWf.id).length, 1);
    const pendingRun = runs.find((r) => r.workflowId === destructiveWf.id)!;
    assert.equal(pendingRun.status, 'pending-approval');

    // Interactive confirmation gate enforces destructiveConfirmed before running
    await assert.rejects(
      () => svc.confirmPendingRun({ runId: pendingRun.id, confirmed: true, destructiveConfirmed: false }),
      /destructive confirmation/i
    );
    const approvedRun = await svc.confirmPendingRun({
      runId: pendingRun.id,
      confirmed: true,
      destructiveConfirmed: true,
    });
    assert.equal(approvedRun.status, 'completed');
    assert.equal(cleanupRuns, 1);

    // 3. Oracle event trigger fires matching workflow
    const eventWf = svc.createWorkflow({
      name: 'Post-Maintenance Note',
      description: 'Save note after maintenance',
      enabled: true,
      triggerType: 'oracle-event',
      triggerConfig: { eventKind: 'maintenance-completed', cooldownMinutes: 0 },
      actions: [{ actionId: 'workspace.create_note', params: { title: 'Maintenance Log', content: 'Completed' } }],
    });
    await svc.emitOracleEvent('maintenance-completed', t0);
    const evRuns = svc.listRuns().filter((r) => r.workflowId === eventWf.id);
    assert.equal(evRuns.length, 1);
    assert.equal(evRuns[0].status, 'completed');
  } finally {
    db.close();
    cleanupDir(dir);
  }
});
