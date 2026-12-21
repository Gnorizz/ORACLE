import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { OracleLogger } from '../electron/main/logger.js';
import { redactSecrets } from '../electron/security/redact.js';
import { sanitizeBlackBoxMetadata } from '../electron/services/ai/blackBox.js';
import {
  AISecretStore,
  classifyAiError,
  isLoopbackEndpoint,
} from '../electron/services/ai/provider.js';
import { SimulationChamberService } from '../electron/services/ai/simulationChamber.js';
import { initOracleDatabase } from '../database/migrations/index.js';

const SCHEMA_ROOT = path.join(process.cwd(), 'database', 'schema');

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function cleanupDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

test('redactSecrets strips platform keys, auth headers, query params, and standalone assignments', () => {
  const sample = [
    'google=AIzaSy1234567890abcdefghijklmnop',
    'openai=sk-1234567890abcdef1234',
    'gh=ghp_1234567890abcdefghij123456',
    'gl=glpat-1234567890abcdefghij1234',
    'hf=hf_1234567890abcdefghij1234',
    'aws=AKIAIOSFODNN7EXAMPLE',
    'slack=xoxb-1234567890-abcdef',
    'Authorization: Bearer my_secret_bearer_token',
    'Authorization: Basic dXNlcjpwYXNzMTIzNA==',
    'https://example.test/api?access_token=abc&sig=xyz&x-api-key=foo',
    'client_secret=supersecretvalue123',
  ].join(' ');

  const cleaned = redactSecrets(sample, 2000);
  for (const leaked of [
    'AIzaSy1234567890abcdefghijklmnop',
    'sk-1234567890abcdef1234',
    'ghp_1234567890abcdefghij123456',
    'glpat-1234567890abcdefghij1234',
    'hf_1234567890abcdefghij1234',
    'AKIAIOSFODNN7EXAMPLE',
    'xoxb-1234567890-abcdef',
    'my_secret_bearer_token',
    'dXNlcjpwYXNzMTIzNA==',
    'access_token=abc',
    'sig=xyz',
    'x-api-key=foo',
    'supersecretvalue123',
  ]) {
    assert.equal(cleaned.includes(leaked), false, `Expected secret to be redacted: ${leaked}`);
  }
});

test('sanitizeBlackBoxMetadata recursively sanitizes objects inside arrays', () => {
  const sanitized = sanitizeBlackBoxMetadata({
    items: [
      {
        label: 'safe',
        access_token: 'secret-token-value',
        note: 'token=my_inline_secret',
      },
    ],
    session_id: 'sess-12345',
  });

  assert.equal(sanitized.session_id, '[REDACTED]');
  const items = sanitized.items as Array<Record<string, unknown>>;
  assert.equal(items[0].label, 'safe');
  assert.equal(items[0].access_token, '[REDACTED]');
  assert.equal(String(items[0].note).includes('my_inline_secret'), false);
});

test('AISecretStore writes atomically and treats zero-byte files as missing', () => {
  const dir = makeTempDir('oracle-secret-store-');
  try {
    const adapter = {
      isEncryptionAvailable: () => true,
      encryptString: (plain: string) => Buffer.from(`enc:${plain}`, 'utf8'),
      decryptString: (buf: Buffer) => buf.toString('utf8').replace(/^enc:/, ''),
    };
    const store = new AISecretStore(dir, adapter);
    assert.equal(store.hasKey(), false);

    // Zero-byte file should not report as a valid stored key
    const keyFile = path.join(dir, 'secure', 'ai-key.enc');
    fs.writeFileSync(keyFile, Buffer.alloc(0));
    assert.equal(store.hasKey(), false);
    assert.equal(store.readKey(), null);

    // Atomic save rotates cleanly with no leftover .tmp files
    store.saveKey('my-test-secret-value');
    assert.equal(store.hasKey(), true);
    assert.equal(store.readKey(), 'my-test-secret-value');
    const files = fs.readdirSync(path.join(dir, 'secure'));
    assert.deepEqual(files, ['ai-key.enc']);
  } finally {
    cleanupDir(dir);
  }
});

test('isLoopbackEndpoint rejects non-HTTP schemes and embedded credentials', () => {
  assert.equal(isLoopbackEndpoint('http://127.0.0.1:11434'), true);
  assert.equal(isLoopbackEndpoint('http://localhost:11434/api/tags'), true);
  assert.equal(isLoopbackEndpoint('https://[::1]:11434'), true);
  assert.equal(isLoopbackEndpoint('file:///etc/passwd'), false);
  assert.equal(isLoopbackEndpoint('http://user:pass@127.0.0.1:11434'), false);
  assert.equal(isLoopbackEndpoint('https://example.com:11434'), false);
});

test('classifyAiError redacts embedded secrets from provider errors', () => {
  const res = classifyAiError(new Error('Request failed with Bearer abcdef123456 and sk-1234567890abcdef1234'));
  assert.equal(res.message.includes('abcdef123456'), false);
  assert.equal(res.message.includes('sk-1234567890abcdef1234'), false);
});

test('OracleLogger redacts secrets and rotates oracle.log when maxBytes is exceeded', () => {
  const dir = makeTempDir('oracle-logger-');
  try {
    const logger = new OracleLogger(dir, 1024);
    for (let i = 0; i < 15; i++) {
      logger.info('test', `Entry ${i} with token=secret_log_token_${i}`, {
        detail: 'Bearer log_bearer_value_xyz',
      });
    }
    const logPath = path.join(dir, 'logs', 'oracle.log');
    const backupPath = path.join(dir, 'logs', 'oracle.log.1');
    assert.equal(fs.existsSync(logPath), true);
    assert.equal(fs.existsSync(backupPath), true);

    const combined =
      fs.readFileSync(logPath, 'utf8') + '\n' + fs.readFileSync(backupPath, 'utf8');
    assert.equal(combined.includes('secret_log_token_'), false);
    assert.equal(combined.includes('log_bearer_value_xyz'), false);
  } finally {
    cleanupDir(dir);
  }
});

test('Simulation Chamber service stays strictly non-executing and never fabricates missing telemetry', async () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), 'electron', 'services', 'ai', 'simulationChamber.ts'),
    'utf8'
  );
  for (const forbidden of [
    'node:child_process',
    'child_process',
    'node:fs',
    'process.kill',
    'execFile',
    'spawn(',
    'powershell',
  ]) {
    assert.equal(
      source.includes(forbidden),
      false,
      `Simulation Chamber must not reference ${forbidden}`
    );
  }

  const dir = makeTempDir('oracle-sim-honest-');
  const db = initOracleDatabase(dir, SCHEMA_ROOT);
  try {
    const svc = new SimulationChamberService({
      simulationStore: db.simulationChamber,
      getHardwareProfile: async () => {
        throw new Error('Unavailable');
      },
      getTelemetryState: () => ({
        available: false,
        pollingIntervalMs: 2000,
        reason: 'Telemetry unavailable',
        latest: null,
      }),
      getStartupSnapshot: async () => ({
        available: false,
        runtime: 'electron',
        collectedAt: null,
        totalCount: 0,
        enabledCount: 0,
        disabledCount: 0,
        missingTargetCount: 0,
        warnings: [],
        entries: [],
      }),
      getProcessSnapshot: async () => ({
        available: false,
        running: false,
        runtime: 'electron',
        collectedAt: null,
        warnings: [],
        cpuBasis: 'normalized-logical-cores',
        logicalCores: null,
        totalMemoryBytes: null,
        processCount: 0,
        applicationCount: 0,
        baselineEstablished: false,
        historyTrackedProcesses: 0,
        maxHistorySamplesPerProcess: 60,
        processes: [],
        applications: [],
      }),
      getStorageVolumes: async () => ({
        available: false,
        runtime: 'electron',
        collectedAt: null,
        powershellAvailable: false,
        warnings: [],
        primaryMount: null,
        warningThreshold: 80,
        criticalThreshold: 90,
        devices: [],
        volumes: [],
      }),
    });

    const baseline = await svc.getBaseline();
    assert.equal(baseline.system.totalMemoryBytes, null);
    assert.equal(baseline.system.usedMemoryBytes, null);
    assert.equal(baseline.system.memoryUsagePercent, null);
    assert.equal(baseline.storage.volumes.length, 0);
    assert.equal(baseline.historicalContext.storageGrowthNote, null);

    const out = await svc.runSimulation({ scenarioType: 'process', process: { targetPids: [999] } }, baseline);
    assert.equal(out.metrics.memory.currentTotalBytes, null);
    assert.equal(out.metrics.memory.currentUsedBytes, null);
    assert.equal(out.metrics.memory.proposedUsagePercent, null);
    assert.ok(out.confidence.missingEvidence.length >= 3);
    assert.equal(out.confidence.overall, 'cautious');
  } finally {
    db.close();
    cleanupDir(dir);
  }
});

test('oracleClient browser preview Simulation Chamber contains no fabricated system data', () => {
  const clientSource = fs.readFileSync(
    path.join(process.cwd(), 'src', 'services', 'oracleClient.ts'),
    'utf8'
  );
  const simStart = clientSource.indexOf('simulationChamber: {');
  assert.ok(simStart > 0);
  const simBlock = clientSource.slice(simStart);
  for (const fake of [
    'Browser Emulated Host CPU',
    'Discord.exe',
    'steam.exe',
    'Spotify.exe',
    '17_179_869_184',
    '512_000_000_000',
    'avgMemoryUsagePercent24h: 60.1',
  ]) {
    assert.equal(simBlock.includes(fake), false, `Found fabricated preview string: ${fake}`);
  }
});
