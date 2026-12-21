import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { initOracleDatabase, LATEST_SCHEMA_VERSION } from '../database/migrations/index.js';
import { computeFocusIntelligence } from '../electron/services/workspace/intelligence.js';
import { DEFAULT_APP_SETTINGS } from '../src/services/oracleClient';

const SCHEMA_ROOT = path.join(process.cwd(), 'database', 'schema');

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function cleanupDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

test('Phase 4 DB migration v1 -> v3 preserves existing notes, tasks, and conversations and backfills completed tasks', () => {
  const dir = makeTempDir('oracle-p4-mig-');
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
    const v1Sql = fs.readFileSync(path.join(SCHEMA_ROOT, '001_initial.sql'), 'utf8');
    rawDb.exec(v1Sql);
    rawDb
      .prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
      .run(1, '001_initial', '2026-01-01T00:00:00.000Z');
    rawDb
      .prepare('INSERT INTO notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('n-legacy', 'Legacy note', 'Preserved body', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
    rawDb
      .prepare(
        'INSERT INTO tasks (id, title, notes, completed, due_date, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run('t-done', 'Finished task', 'Old note', 1, '2026-01-05', 'high', '2026-01-02T00:00:00.000Z', '2026-01-03T00:00:00.000Z');
    rawDb
      .prepare(
        'INSERT INTO tasks (id, title, notes, completed, due_date, priority, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .run('t-open', 'Pending task', '', 0, null, 'normal', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
    rawDb
      .prepare('INSERT INTO conversations (id, title, provider, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('c-legacy', 'Legacy chat', 'none', '', '2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
    rawDb
      .prepare('INSERT INTO conversation_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('m-legacy', 'c-legacy', 'user', 'Keep this message', '2026-01-02T00:01:00.000Z');
    rawDb.close();

    const handle = initOracleDatabase(dir, SCHEMA_ROOT);
    try {
      assert.equal(handle.schemaVersion, LATEST_SCHEMA_VERSION);
      assert.ok(LATEST_SCHEMA_VERSION >= 3);

      const notes = handle.notes.list();
      assert.equal(notes.length, 1);
      assert.equal(notes[0].id, 'n-legacy');
      assert.equal(notes[0].category, 'General');
      assert.equal(notes[0].pinned, false);
      assert.equal(notes[0].archived, false);

      const tasks = handle.tasks.list();
      const doneTask = tasks.find((t) => t.id === 't-done');
      const openTask = tasks.find((t) => t.id === 't-open');
      assert.equal(doneTask?.status, 'done');
      assert.equal(doneTask?.completed, true);
      assert.equal(doneTask?.completedAt, '2026-01-03T00:00:00.000Z');
      assert.equal(openTask?.status, 'todo');
      assert.equal(openTask?.category, 'General');

      const msgs = handle.conversations.getMessages('c-legacy');
      assert.equal(msgs.length, 1);
      assert.equal(msgs[0].content, 'Keep this message');
    } finally {
      handle.close();
    }
  } finally {
    cleanupDir(dir);
  }
});

test('Phase 4 Notes & Tasks CRUD, pin/archive/restore, status sync, and urgent priority', () => {
  const dir = makeTempDir('oracle-p4-nt-');
  const handle = initOracleDatabase(dir, SCHEMA_ROOT);
  try {
    const n1 = handle.notes.create({ title: 'First', content: 'Alpha', category: 'System', pinned: false, archived: false });
    const n2 = handle.notes.create({ title: 'Second', content: 'Beta', category: 'Checklist', pinned: true, archived: false });
    let listed = handle.notes.list();
    assert.equal(listed[0].id, n2.id, 'Pinned note must sort first');

    const archived = handle.notes.update({ id: n2.id, archived: true, pinned: false });
    assert.equal(archived.archived, true);
    listed = handle.notes.list();
    assert.equal(listed[0].id, n1.id, 'Active note should precede archived note');

    const restored = handle.notes.update({ id: n2.id, archived: false });
    assert.equal(restored.archived, false);
    assert.throws(() => handle.notes.update({ id: 'missing-id', title: 'X' }), /not found/i);
    handle.notes.remove(n1.id);
    assert.equal(handle.notes.list().length, 1);

    const task = handle.tasks.create({
      title: 'Critical check',
      notes: 'Verify NVMe health',
      dueDate: '2026-12-19',
      priority: 'urgent',
      status: 'in-progress',
      category: 'Maintenance',
    });
    assert.equal(task.completed, false);
    assert.equal(task.status, 'in-progress');
    assert.equal(task.priority, 'urgent');
    assert.equal(task.completedAt, null);

    const finished = handle.tasks.update({ id: task.id, status: 'done' });
    assert.equal(finished.completed, true);
    assert.ok(finished.completedAt);

    const reopened = handle.tasks.update({ id: task.id, completed: false });
    assert.equal(reopened.status, 'todo');
    assert.equal(reopened.completedAt, null);

    handle.tasks.remove(task.id);
    assert.equal(handle.tasks.list().length, 0);
  } finally {
    handle.close();
    cleanupDir(dir);
  }
});

test('Phase 4 Conversations reuse existing tables with rename, wildcard-safe search, ordered messages, and cascade delete', () => {
  const dir = makeTempDir('oracle-p4-conv-');
  const handle = initOracleDatabase(dir, SCHEMA_ROOT);
  try {
    const conv = handle.conversations.create('Initial title', 'none', '');
    handle.conversations.addMessage({ conversationId: conv.id, role: 'user', content: 'CPU usage hit 100% during backup_01' });
    handle.conversations.addMessage({ conversationId: conv.id, role: 'assistant', content: 'Check background indexing tasks.' });

    const renamed = handle.conversations.rename(conv.id, 'Backup Investigation');
    assert.equal(renamed.title, 'Backup Investigation');

    // Wildcards must be escaped literally
    const wildcardHit = handle.conversations.search('100%');
    assert.equal(wildcardHit.length, 1);
    assert.equal(wildcardHit[0].matchSource, 'message');
    assert.match(wildcardHit[0].snippet ?? '', /100%/);

    const underscoreMiss = handle.conversations.search('backupX01');
    assert.equal(underscoreMiss.length, 0, 'Underscore must not act as SQL LIKE wildcard');

    const titleHit = handle.conversations.search('Investigation');
    assert.equal(titleHit.length, 1);
    assert.equal(titleHit[0].matchSource, 'title');

    const ordered = handle.conversations.getMessages(conv.id);
    assert.equal(ordered.length, 2);
    assert.equal(ordered[0].role, 'user');
    assert.equal(ordered[1].role, 'assistant');

    handle.conversations.remove(conv.id);
    assert.equal(handle.conversations.list().length, 0);
    assert.equal(handle.conversations.getMessages(conv.id).length, 0);
  } finally {
    handle.close();
    cleanupDir(dir);
  }
});

test('Phase 4 Workspace Presets preserve unrelated settings and handle corrupted rows safely', () => {
  const dir = makeTempDir('oracle-p4-presets-');
  const handle = initOracleDatabase(dir, SCHEMA_ROOT);
  try {
    const p1 = handle.workspacePresets.create({
      name: 'Focus',
      description: 'Compact obsidian',
      isDefault: true,
      config: {
        theme: 'slate',
        accent: 'steel',
        density: 'compact',
        sidebarCollapsed: true,
        defaultRoute: 'workspace',
        preferredWorkspaceTab: 'tools',
        dashboardWidgets: {
          showSystemSummary: true,
          showPerformanceCharts: false,
          showQuickActions: true,
          showRecentActivity: false,
        },
      },
    });
    const p2 = handle.workspacePresets.create({
      name: 'Paper',
      description: 'Light theme',
      isDefault: false,
      config: {
        theme: 'paper',
        accent: 'sage',
        density: 'comfortable',
        sidebarCollapsed: false,
        defaultRoute: 'overview',
        preferredWorkspaceTab: 'notes',
        dashboardWidgets: { ...DEFAULT_APP_SETTINGS.dashboardWidgets },
      },
    });
    assert.equal(p1.isDefault, true);
    const updatedList = handle.workspacePresets.setDefault(p2.id);
    assert.equal(updatedList[0].id, p2.id);
    assert.equal(updatedList[0].isDefault, true);
    assert.equal(updatedList.find((p) => p.id === p1.id)?.isDefault, false);

    // Inject corrupted JSON row directly and ensure list() skips it gracefully
    handle.db
      .prepare(
        'INSERT INTO workspace_presets (id, name, description, config_json, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run('corrupt-1', 'Broken', '', '{not-json', 0, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    assert.equal(handle.workspacePresets.list().length, 2);

    handle.workspacePresets.remove(p1.id);
    assert.equal(handle.workspacePresets.list().length, 1);
  } finally {
    handle.close();
    cleanupDir(dir);
  }
});

test('Phase 4 Focus Sessions & Focus Intelligence compute honest exact stats and empty states', () => {
  const empty = computeFocusIntelligence([], [], new Date(2026, 11, 20, 12, 0, 0));
  assert.equal(empty.totalFocusSeconds, 0);
  assert.equal(empty.averageFocusSessionSec, null);
  assert.equal(empty.dailyBuckets.length, 7);
  assert.match(empty.observations[0], /No recorded focus sessions/i);

  const dir = makeTempDir('oracle-p4-focus-');
  const handle = initOracleDatabase(dir, SCHEMA_ROOT);
  try {
    const now = new Date(2026, 11, 20, 15, 0, 0);
    const todayStart = new Date(2026, 11, 20, 10, 0, 0).toISOString();
    const todayEnd = new Date(2026, 11, 20, 10, 25, 0).toISOString();
    const yestStart = new Date(2026, 11, 19, 14, 0, 0).toISOString();
    const yestEnd = new Date(2026, 11, 19, 14, 10, 0).toISOString();

    handle.focusSessions.record({
      mode: 'focus',
      status: 'completed',
      targetDurationSec: 1500,
      actualDurationSec: 1500,
      label: 'Morning focus',
      startedAt: todayStart,
      completedAt: todayEnd,
    });
    handle.focusSessions.record({
      mode: 'focus',
      status: 'interrupted',
      targetDurationSec: 1500,
      actualDurationSec: 600,
      label: 'Interrupted block',
      startedAt: yestStart,
      completedAt: yestEnd,
    });
    handle.focusSessions.record({
      mode: 'short-break',
      status: 'completed',
      targetDurationSec: 300,
      actualDurationSec: 300,
      label: 'Break',
      startedAt: todayEnd,
      completedAt: new Date(2026, 11, 20, 10, 30, 0).toISOString(),
    });

    const overdue = handle.tasks.create({
      title: 'Overdue task',
      notes: '',
      dueDate: '2026-12-18',
      priority: 'high',
      status: 'todo',
      category: 'Work',
    });
    const done = handle.tasks.create({
      title: 'Completed task',
      notes: '',
      dueDate: '2026-12-20',
      priority: 'normal',
      status: 'done',
      category: 'Work',
    });
    assert.ok(overdue.id && done.id);

    const sessions = handle.focusSessions.list(100);
    const tasks = handle.tasks.list();
    const intel = computeFocusIntelligence(sessions, tasks, now);

    assert.equal(intel.totalFocusSeconds, 2100);
    assert.equal(intel.todayFocusSeconds, 1500);
    assert.equal(intel.weekFocusSeconds, 2100);
    assert.equal(intel.completedFocusSessions, 1);
    assert.equal(intel.interruptedFocusSessions, 1);
    assert.equal(intel.averageFocusSessionSec, 1500);
    assert.equal(intel.tasksTotal, 2);
    assert.equal(intel.tasksCompleted, 1);
    assert.equal(intel.tasksPending, 1);
    assert.equal(intel.tasksOverdue, 1);
  } finally {
    handle.close();
    cleanupDir(dir);
  }
});
