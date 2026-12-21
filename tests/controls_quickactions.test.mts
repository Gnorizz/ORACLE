import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { initOracleDatabase, LATEST_SCHEMA_VERSION } from '../database/migrations/index.js';
import {
  SYSTEM_CONTROL_REGISTRY,
  SystemControlsService,
} from '../electron/services/system/controls.js';
import {
  QUICK_ACTION_REGISTRY,
  QuickActionsService,
} from '../electron/services/system/quickActions.js';

test('SystemControlsService: enforces confirmations, cooldown mutex, pinned paths, and non-Windows guard', async () => {
  const calls: string[] = [];
  const service = new SystemControlsService({
    platform: 'win32',
    cooldownMs: 250,
    executor: {
      execPinned: async (exe, args) => {
        calls.push(`exec:${exe} ${args.join(' ')}`);
        return { ok: true };
      },
      openSettingsUri: async (uri) => {
        calls.push(`settings:${uri}`);
        return { ok: true };
      },
    },
  });

  const controls = service.listControls();
  assert.equal(controls.length, SYSTEM_CONTROL_REGISTRY.length);
  assert.ok(controls.length >= 10);

  // Disruptive & sleep controls must reject unconfirmed execution
  for (const id of ['restart', 'shutdown', 'sign-out', 'sleep'] as const) {
    const res = await service.execute({ controlId: id, confirmed: false });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'CONFIRMATION_REQUIRED');
  }
  assert.equal(calls.length, 0);

  // Reversible lock succeeds using pinned System32 rundll32.exe
  const lockRes = await service.execute({ controlId: 'lock-workstation', confirmed: false });
  assert.equal(lockRes.ok, true);
  assert.match(calls[0], /System32\\rundll32\.exe user32\.dll,LockWorkStation$/i);

  // Immediate second trigger is rejected by cooldown mutex
  const rapidRes = await service.execute({ controlId: 'open-display-settings', confirmed: false });
  assert.equal(rapidRes.ok, false);
  assert.equal(rapidRes.code, 'BUSY');

  await new Promise((r) => setTimeout(r, 270));
  const restartRes = await service.execute({ controlId: 'restart', confirmed: true });
  assert.equal(restartRes.ok, true);
  assert.match(calls[1], /System32\\shutdown\.exe \/r \/t 5/i);

  // Non-Windows runtime returns WINDOWS_ONLY
  const linuxSvc = new SystemControlsService({ platform: 'linux' });
  const winOnly = await linuxSvc.execute({ controlId: 'lock-workstation', confirmed: false });
  assert.equal(winOnly.ok, false);
  assert.equal(winOnly.code, 'WINDOWS_ONLY');
});

test('QuickActionsService: lists 12 actions, persists favourites/ordering/usage, and rejects unknown IDs', async () => {
  assert.equal(QUICK_ACTION_REGISTRY.length, 12);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oracle-qa-'));
  const schemaRoot = path.join(process.cwd(), 'database', 'schema');
  const db = initOracleDatabase(tmpRoot, schemaRoot);
  try {
    const executed: string[] = [];
    const service = new QuickActionsService({
      platform: 'win32',
      store: db.quickActions,
      executor: {
        execPinned: async (exe, args) => {
          executed.push(`${exe}:${args.join(',')}`);
          return { ok: true };
        },
        openPath: async (p) => {
          executed.push(`path:${p}`);
          return { ok: true };
        },
        openSettingsUri: async (u) => {
          executed.push(`settings:${u}`);
          return { ok: true };
        },
      },
    });

    const initial = service.list();
    assert.equal(initial.length, 12);
    assert.ok(initial.some((a) => a.id === 'open-event-viewer'));

    service.updatePreference({ actionId: 'open-services', isFavorite: true });
    service.reorder(['open-services', 'open-task-manager']);

    const afterPref = service.list();
    assert.equal(afterPref[0].id, 'open-services');
    assert.equal(afterPref[0].isFavorite, true);

    const runRes = await service.execute('open-services');
    assert.equal(runRes.ok, true);
    assert.match(executed[0], /mmc\.exe:services\.msc/i);

    const afterUse = service.list().find((a) => a.id === 'open-services')!;
    assert.equal(afterUse.useCount, 1);
    assert.ok(afterUse.lastUsedAt);

    await assert.rejects(() => service.execute('run-powershell' as any), /allowlist/i);
  } finally {
    db.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('SQLite migration v1 -> v2 preserves existing Phase 1/2 rows and creates Phase 3 tables', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oracle-mig-'));
  const dataDir = path.join(tmpRoot, 'data');
  const schemaRoot = path.join(process.cwd(), 'database', 'schema');
  fs.mkdirSync(dataDir, { recursive: true });

  const dbPath = path.join(dataDir, 'oracle.db');
  const legacyDb = new Database(dbPath);
  legacyDb.pragma('journal_mode = WAL');
  legacyDb.exec(`
    CREATE TABLE schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);
  const sql001 = fs.readFileSync(path.join(schemaRoot, '001_initial.sql'), 'utf8');
  legacyDb.exec(sql001);
  legacyDb
    .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
    .run(1, '001_initial', '2026-12-01T00:00:00Z');
  legacyDb
    .prepare('INSERT INTO notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run('note-legacy', 'Keep me', 'Phase 1 note data', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z');
  legacyDb.close();

  const upgraded = initOracleDatabase(tmpRoot, schemaRoot);
  try {
    assert.equal(upgraded.schemaVersion, LATEST_SCHEMA_VERSION);
    assert.ok(upgraded.schemaVersion >= 2);

    const notes = upgraded.notes.list();
    assert.equal(notes.length, 1);
    assert.equal(notes[0].title, 'Keep me');

    const hist = upgraded.maintenanceHistory.append({
      actionType: 'cleanup',
      summary: 'Cleared temp files',
      itemsAffected: 4,
      bytesBefore: 4096,
      bytesAfter: 512,
      bytesReclaimed: 3584,
      status: 'completed',
      details: { source: 'test' },
    });
    assert.equal(hist.bytesReclaimed, 3584);
    assert.equal(upgraded.maintenanceHistory.list().length, 1);

    upgraded.startupBackups.upsert({
      entryId: 'su-0123456789abcdef',
      originalName: 'OneDrive',
      originalLocation: 'HKCU\\Run',
      originalValue: 'C:\\OneDrive.exe',
      scope: 'user',
      sourceKind: 'registry-run',
      disabledAt: '2026-12-20T00:00:00Z',
    });
    assert.equal(upgraded.startupBackups.get('su-0123456789abcdef')?.originalName, 'OneDrive');
  } finally {
    upgraded.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
