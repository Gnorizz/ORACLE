import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { initOracleDatabase, LATEST_SCHEMA_VERSION } from '../database/migrations/index.js';
import {
  SimulationChamberService,
  sanitizeSimulationText,
} from '../electron/services/ai/simulationChamber.js';

const SCHEMA_ROOT = path.join(process.cwd(), 'database', 'schema');

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function cleanupDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

test('Simulation Chamber migration upgrades v5 database cleanly without losing prior records', () => {
  const dir = makeTempDir('oracle-sim-mig-');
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
      [5, '005_black_box.sql'],
    ] as const) {
      rawDb.exec(fs.readFileSync(path.join(SCHEMA_ROOT, file), 'utf8'));
      rawDb
        .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(ver, file.replace('.sql', ''), '2026-12-10T00:00:00.000Z');
    }
    rawDb.exec(`
      ALTER TABLE notes ADD COLUMN category TEXT NOT NULL DEFAULT 'General';
      ALTER TABLE notes ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE notes ADD COLUMN archived INTEGER NOT NULL DEFAULT 0;
    `);
    rawDb
      .prepare(
        'INSERT INTO notes (id, title, content, category, pinned, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run('n-legacy', 'Pre-Simulation Note', 'Keep safe', 'General', 0, 0, '2026-12-19T00:00:00.000Z', '2026-12-19T00:00:00.000Z');
    rawDb.close();

    const handle = initOracleDatabase(dir, SCHEMA_ROOT);
    try {
      assert.equal(handle.schemaVersion, 6);
      assert.equal(LATEST_SCHEMA_VERSION, 6);

      const notes = handle.notes.list();
      assert.equal(notes.some((n) => n.id === 'n-legacy'), true);

      // Verify simulation_scenarios table exists and supports CRUD
      const baseline = {
        capturedAt: new Date().toISOString(),
        isStale: false,
        system: {
          cpuModel: 'Test CPU',
          physicalCores: 8,
          logicalCores: 16,
          currentCpuPercent: 30,
          totalMemoryBytes: 32 * 1024 ** 3,
          usedMemoryBytes: 12 * 1024 ** 3,
          memoryUsagePercent: 37.5,
          uptimeSeconds: 7200,
        },
        storage: { volumes: [] },
        startup: { totalCount: 2, enabledCount: 2, disabledCount: 0, entries: [] },
        processes: { totalProcesses: 1, topProcesses: [] },
        historicalContext: {
          hasTimeMachineData: false,
          hasBlackBoxData: false,
          avgCpu24h: null,
          peakCpu24h: null,
          avgMemory24h: null,
          peakMemory24h: null,
          recentAlertCount24h: 0,
          storageGrowthNote: null,
        },
      };

      const results = {
        modelVersion: '1.0',
        generatedAt: new Date().toISOString(),
        confidence: { overall: 'high' as const, scorePercent: 90, factors: ['Deterministic mapping'] },
        risks: [],
        assumptions: [],
        limitations: [],
        missingEvidence: [],
        metrics: {
          memory: { currentTotalBytes: 32e9, currentUsedBytes: 12e9, currentUsagePercent: 37.5, proposedUsedBytes: 10e9, proposedUsagePercent: 31.2, estimatedReclaimableBytesMin: 1e9, estimatedReclaimableBytesMax: 2e9 },
          startup: { currentEnabledCount: 2, proposedEnabledCount: 1, disabledCount: 1, estimatedBootTimeDeltaSec: -3, highImpactItemsRemoved: 1 },
          storage: { affectedVolumes: [], estimatedTotalReclaimedBytes: 0 },
          hardware: { currentMemoryBytes: 32e9, proposedMemoryBytes: 32e9, memoryExpansionDeltaBytes: 0 },
        },
        commandArchitectHandoff: { available: true, title: 'Apply Simulation', summary: 'Apply', actionPlan: { steps: [] }, warnings: ['Non-executing simulation warning'] },
      };

      const scId = handle.simulationChamber.saveScenario({
        id: 'sim-1',
        title: 'Test Scenario',
        description: 'Testing migration table',
        scenarioType: 'startup',
        modelVersion: '1.0',
        inputs: { scenarioType: 'startup', startup: { disabledEntryIds: ['su-1'] } },
        baseline,
        results,
        isSaved: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      assert.equal(scId.id, 'sim-1');
      assert.equal(handle.simulationChamber.listScenarios().length, 1);

      handle.settings.resetAll();
      assert.equal(handle.notes.list().length, 0);
      assert.equal(handle.simulationChamber.listScenarios().length, 0);
    } finally {
      handle.close();
    }
  } finally {
    cleanupDir(dir);
  }
});

test('Simulation Chamber text sanitization redacts sensitive data and controls', () => {
  const clean = sanitizeSimulationText('Simulation with key=AIzaSyA1234567890abcdefghijklmnopqrstuvwxyz and token=bearer_xyz\nand bad chars\x00');
  assert.doesNotMatch(clean, /AIzaSyA1234567890abcdefghijklmnopqrstuvwxyz/);
  assert.doesNotMatch(clean, /bearer_xyz/);
  assert.match(clean, /\[REDACTED_KEY\]/);
  assert.match(clean, /\[REDACTED_TOKEN\]/);
  assert.doesNotMatch(clean, /\x00/);
});

test('Simulation Chamber Service handles scenario persistence, simulation execution, comparison, and results handoff', async () => {
  const dir = makeTempDir('oracle-sim-svc-');
  const db = initOracleDatabase(dir, SCHEMA_ROOT);
  try {
    const svc = new SimulationChamberService({
      simulationStore: db.simulationChamber,
      getHardwareProfile: async () => ({
        available: true,
        source: 'powershell',
        collectedAt: new Date().toISOString(),
        cpu: { model: 'Test CPU', physicalCores: 8, logicalCores: 16, maxClockSpeedMhz: 3800 },
        memory: { totalBytes: 32 * 1024 ** 3, speedMhz: 3200, type: 'DDR5' },
        os: { platform: 'win32', release: '11', buildNumber: '22621', uptimeSeconds: 7200 },
        motherboard: { manufacturer: 'Test', product: 'Test' },
        graphics: [],
        warnings: [],
      }),
      getTelemetryState: () => ({
        available: true,
        pollingIntervalMs: 2000,
        reason: null,
        latest: {
          timestamp: new Date().toISOString(),
          cpuUsagePercent: 35.0,
          memoryUsedBytes: 12 * 1024 ** 3,
          memoryTotalBytes: 32 * 1024 ** 3,
          memoryUsagePercent: 37.5,
          storageVolume: 'C:',
          storageUsedBytes: 250 * 1024 ** 3,
          storageFreeBytes: 250 * 1024 ** 3,
          storageTotalBytes: 500 * 1024 ** 3,
          storageUsagePercent: 50,
          uptimeSeconds: 7200,
        },
      }),
      getStartupSnapshot: async () => ({
        available: true,
        collectedAt: new Date().toISOString(),
        totalCount: 3,
        enabledCount: 3,
        disabledCount: 0,
        missingTargetCount: 0,
        warnings: [],
        entries: [
          { id: 'su-1', name: 'App1', publisher: 'Test', command: '', executablePath: '', location: '', scope: 'user', sourceKind: 'registry-run', status: 'enabled', impact: 'high', category: 'General', targetExists: true, canToggle: true },
          { id: 'su-2', name: 'App2', publisher: 'Test', command: '', executablePath: '', location: '', scope: 'user', sourceKind: 'registry-run', status: 'enabled', impact: 'medium', category: 'General', targetExists: true, canToggle: true },
        ],
      }),
      getProcessSnapshot: async () => ({
        available: true,
        running: true,
        runtime: 'electron',
        collectedAt: new Date().toISOString(),
        warnings: [],
        cpuBasis: 'normalized-logical-cores',
        logicalCores: 16,
        totalMemoryBytes: 32 * 1024 ** 3,
        processCount: 2,
        applicationCount: 2,
        baselineEstablished: true,
        historyTrackedProcesses: 0,
        maxHistorySamplesPerProcess: 60,
        applications: [],
        processes: [
          { pid: 100, parentPid: 1, name: 'csrss.exe', executablePath: 'C:\\Windows\\System32\\csrss.exe', cpuUsagePercent: 1.0, workingSetBytes: 512 * 1024 * 1024, privateBytes: null, memoryPercent: null, cpuTimeMs: null, threadCount: 10, sessionId: 0, startTime: null, windowTitle: null, isProtected: true, protectionReason: 'System process', isOracleProcess: false },
          { pid: 200, parentPid: 1, name: 'bloatware.exe', executablePath: 'C:\\Tools\\bloatware.exe', cpuUsagePercent: 18.5, workingSetBytes: 3 * 1024 ** 3, privateBytes: null, memoryPercent: null, cpuTimeMs: null, threadCount: 20, sessionId: 1, startTime: null, windowTitle: null, isProtected: false, protectionReason: null, isOracleProcess: false },
        ],
      }),
      getStorageVolumes: async () => ({
        available: true,
        runtime: 'electron',
        collectedAt: new Date().toISOString(),
        powershellAvailable: true,
        primaryMount: 'C:',
        criticalThreshold: 90,
        warningThreshold: 80,
        warnings: [],
        devices: [],
        volumes: [
          { mount: 'C:', label: 'Windows', fileSystem: 'NTFS', driveType: 'fixed', totalBytes: 500 * 1024 ** 3, usedBytes: 250 * 1024 ** 3, freeBytes: 250 * 1024 ** 3, usagePercent: 50, isPrimary: true, status: 'ok' },
        ],
      }),
      getAiConfig: () => ({ provider: 'none', localOnlyMode: true, hasStoredApiKey: false }),
    });

    const scenario = await svc.saveScenario({
      title: 'Reduce Startup & Bloat',
      description: 'Test scenario execution',
      inputs: {
        scenarioType: 'startup',
        startup: { disableEntryIds: ['su-1', 'su-2'] },
      },
    });

    assert.ok(scenario);
    assert.equal(svc.listScenarios().length, 1);

    const retrieved = svc.getScenario(scenario.id);
    assert.ok(retrieved);
    assert.equal(retrieved.title, 'Reduce Startup & Bloat');

    const updated = svc.updateScenario({
      id: scenario.id,
      title: 'Updated Scenario Title',
    });
    assert.equal(updated.title, 'Updated Scenario Title');

    const comparison = await svc.compareScenarios([scenario.id]);
    assert.equal(comparison.scenarios.length, 1);

    // Verify command architect handoff object exists
    assert.ok(retrieved.results.commandArchitectHandoff);

    svc.deleteScenario(scenario.id);
    assert.equal(svc.listScenarios().length, 0);
  } finally {
    db.close();
    cleanupDir(dir);
  }
});

test('Simulation Chamber security validators enforce bounds and reject malformed inputs', async () => {
  const {
    ALLOWED_ROUTES,
    assertSimulationScenarioType,
    assertSimulationSaveScenarioInput,
    assertSimulationUpdateScenarioInput,
    assertSimulationCompareRequest,
    assertSimulationExplainAiRequest,
  } = await import('../electron/security/validators.js');

  assert.equal(ALLOWED_ROUTES.has('simulation'), true);
  assert.equal(assertSimulationScenarioType('startup'), 'startup');
  assert.throws(() => assertSimulationScenarioType('malicious_vector' as any), /Invalid simulation/i);

  const validSave = assertSimulationSaveScenarioInput({
    title: 'Safe Scenario',
    description: 'Testing input',
    inputs: { scenarioType: 'storage', storage: { operation: 'free-space', targetVolume: 'C:' } },
  });
  assert.equal(validSave.inputs.scenarioType, 'storage');

  assert.throws(
    () =>
      assertSimulationSaveScenarioInput({
        title: 'Bad\nTitle',
        description: '',
        inputs: { scenarioType: 'startup' },
      }),
    /control characters/i
  );

  const validUpdate = assertSimulationUpdateScenarioInput({
    id: 'sim-123',
    title: 'New Name',
  });
  assert.equal(validUpdate.title, 'New Name');
  assert.throws(() => assertSimulationUpdateScenarioInput({ id: 'bad;id', title: 'x' }), /id/i);

  assert.throws(() => assertSimulationCompareRequest({ scenarioIds: [] }), /between 2 and 10/i);

  const validAi = assertSimulationExplainAiRequest({ scenarioId: 'sim-1', userQuestion: 'How is this calculated?' });
  assert.equal(validAi.scenarioId, 'sim-1');
  assert.throws(() => assertSimulationExplainAiRequest({ scenarioId: 'bad;id', userQuestion: 'x' }), /scenarioId/i);
});
