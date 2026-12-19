import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import type {
  ActivityEntry,
  AppSettings,
  ConversationMessage,
  ConversationRecord,
  NoteRecord,
  NotificationEntry,
  TaskRecord,
} from '../../src/types/oracle';

export const LATEST_SCHEMA_VERSION = 1;

export interface OracleDatabaseHandle {
  db: Database.Database;
  schemaVersion: number;
  settings: {
    get: (fallback: AppSettings) => AppSettings;
    set: (next: AppSettings) => AppSettings;
    resetAll: () => void;
  };
  notes: {
    list: () => NoteRecord[];
    create: (input: Pick<NoteRecord, 'title' | 'content'>) => NoteRecord;
    update: (input: Pick<NoteRecord, 'id' | 'title' | 'content'>) => NoteRecord;
    remove: (id: string) => void;
  };
  tasks: {
    list: () => TaskRecord[];
    create: (input: Pick<TaskRecord, 'title' | 'notes' | 'dueDate' | 'priority'>) => TaskRecord;
    update: (input: Partial<Omit<TaskRecord, 'createdAt' | 'updatedAt'>> & { id: string }) => TaskRecord;
    remove: (id: string) => void;
  };
  conversations: {
    list: () => ConversationRecord[];
    create: (title: string, provider: AppSettings['ai']['provider'], model: string) => ConversationRecord;
    getMessages: (conversationId: string) => ConversationMessage[];
    addMessage: (input: Pick<ConversationMessage, 'conversationId' | 'role' | 'content'>) => ConversationMessage;
    clearMessages: (conversationId: string) => void;
    remove: (conversationId: string) => void;
  };
  activity: {
    list: (limit?: number) => ActivityEntry[];
    append: (input: Pick<ActivityEntry, 'category' | 'title' | 'detail'>) => ActivityEntry;
    clear: () => void;
  };
  notifications: {
    list: () => NotificationEntry[];
    push: (input: Pick<NotificationEntry, 'level' | 'title' | 'message'>) => NotificationEntry;
    markAllRead: () => void;
    clear: () => void;
  };
  close: () => void;
}

interface Migration {
  version: number;
  name: string;
  sqlFile: string;
}

const MIGRATIONS: Migration[] = [
  { version: 1, name: '001_initial', sqlFile: '001_initial.sql' },
];

export function initOracleDatabase(userDataDir: string, schemaRoot: string): OracleDatabaseHandle {
  const dataDir = path.join(userDataDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const dbPath = path.join(dataDir, 'oracle.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: number }>;
  const applied = new Set(appliedRows.map((row) => row.version));

  const recordMigration = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
  );

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    const sqlPath = path.join(schemaRoot, migration.sqlFile);
    const sql = fs.readFileSync(sqlPath, 'utf8');
    const applyTx = db.transaction(() => {
      db.exec(sql);
      recordMigration.run(migration.version, migration.name, new Date().toISOString());
    });
    applyTx();
  }

  const now = () => new Date().toISOString();
  const makeId = () => crypto.randomUUID();

  return {
    db,
    schemaVersion: LATEST_SCHEMA_VERSION,
    settings: {
      get(fallback) {
        const row = db
          .prepare('SELECT value_json FROM app_settings WHERE key = ?')
          .get('main') as { value_json: string } | undefined;
        if (!row) return fallback;
        try {
          const parsed = JSON.parse(row.value_json) as Partial<AppSettings>;
          return {
            ...fallback,
            ...parsed,
            appearance: { ...fallback.appearance, ...parsed.appearance },
            application: { ...fallback.application, ...parsed.application },
            notifications: { ...fallback.notifications, ...parsed.notifications },
            ai: { ...fallback.ai, ...parsed.ai },
            privacy: { ...fallback.privacy, ...parsed.privacy },
            dashboardWidgets: { ...fallback.dashboardWidgets, ...parsed.dashboardWidgets },
            quickActions: Array.isArray(parsed.quickActions) ? parsed.quickActions : fallback.quickActions,
          };
        } catch {
          return fallback;
        }
      },
      set(next) {
        const timestamp = now();
        db.prepare(
          `INSERT INTO app_settings (key, value_json, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
        ).run('main', JSON.stringify(next), timestamp);
        db.prepare(
          `INSERT INTO dashboard_config (id, config_json, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at`
        ).run('overview', JSON.stringify(next.dashboardWidgets), timestamp);
        return next;
      },
      resetAll() {
        const resetTx = db.transaction(() => {
          db.prepare('DELETE FROM notes').run();
          db.prepare('DELETE FROM tasks').run();
          db.prepare('DELETE FROM conversation_messages').run();
          db.prepare('DELETE FROM conversations').run();
          db.prepare('DELETE FROM activity_history').run();
          db.prepare('DELETE FROM notification_history').run();
          db.prepare('DELETE FROM app_settings').run();
          db.prepare('DELETE FROM user_preferences').run();
          db.prepare('DELETE FROM dashboard_config').run();
        });
        resetTx();
      },
    },
    notes: {
      list() {
        const rows = db
          .prepare('SELECT id, title, content, created_at, updated_at FROM notes ORDER BY updated_at DESC')
          .all() as Array<{ id: string; title: string; content: string; created_at: string; updated_at: string }>;
        return rows.map((r) => ({
          id: r.id,
          title: r.title,
          content: r.content,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        }));
      },
      create(input) {
        const id = makeId();
        const ts = now();
        db.prepare('INSERT INTO notes (id, title, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(
          id,
          input.title,
          input.content,
          ts,
          ts
        );
        return { id, title: input.title, content: input.content, createdAt: ts, updatedAt: ts };
      },
      update(input) {
        const ts = now();
        db.prepare('UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ?').run(
          input.title,
          input.content,
          ts,
          input.id
        );
        const row = db
          .prepare('SELECT id, title, content, created_at, updated_at FROM notes WHERE id = ?')
          .get(input.id) as { id: string; title: string; content: string; created_at: string; updated_at: string } | undefined;
        if (!row) throw new Error('Note not found');
        return {
          id: row.id,
          title: row.title,
          content: row.content,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      },
      remove(id) {
        db.prepare('DELETE FROM notes WHERE id = ?').run(id);
      },
    },
    tasks: {
      list() {
        const rows = db
          .prepare(
            'SELECT id, title, notes, completed, due_date, priority, created_at, updated_at FROM tasks ORDER BY completed ASC, COALESCE(due_date, \'9999-12-31\') ASC, updated_at DESC'
          )
          .all() as Array<{
          id: string;
          title: string;
          notes: string;
          completed: number;
          due_date: string | null;
          priority: TaskRecord['priority'];
          created_at: string;
          updated_at: string;
        }>;
        return rows.map((r) => ({
          id: r.id,
          title: r.title,
          notes: r.notes,
          completed: r.completed === 1,
          dueDate: r.due_date,
          priority: r.priority,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        }));
      },
      create(input) {
        const id = makeId();
        const ts = now();
        db.prepare(
          'INSERT INTO tasks (id, title, notes, completed, due_date, priority, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)'
        ).run(id, input.title, input.notes, input.dueDate, input.priority, ts, ts);
        return {
          id,
          title: input.title,
          notes: input.notes,
          completed: false,
          dueDate: input.dueDate,
          priority: input.priority,
          createdAt: ts,
          updatedAt: ts,
        };
      },
      update(input) {
        const existing = db
          .prepare(
            'SELECT id, title, notes, completed, due_date, priority, created_at, updated_at FROM tasks WHERE id = ?'
          )
          .get(input.id) as
          | {
              id: string;
              title: string;
              notes: string;
              completed: number;
              due_date: string | null;
              priority: TaskRecord['priority'];
              created_at: string;
              updated_at: string;
            }
          | undefined;
        if (!existing) throw new Error('Task not found');
        const ts = now();
        const nextTitle = input.title ?? existing.title;
        const nextNotes = input.notes ?? existing.notes;
        const nextCompleted = input.completed ?? existing.completed === 1;
        const nextDue = input.dueDate !== undefined ? input.dueDate : existing.due_date;
        const nextPriority = input.priority ?? existing.priority;

        db.prepare(
          'UPDATE tasks SET title = ?, notes = ?, completed = ?, due_date = ?, priority = ?, updated_at = ? WHERE id = ?'
        ).run(nextTitle, nextNotes, nextCompleted ? 1 : 0, nextDue, nextPriority, ts, input.id);

        return {
          id: existing.id,
          title: nextTitle,
          notes: nextNotes,
          completed: nextCompleted,
          dueDate: nextDue,
          priority: nextPriority,
          createdAt: existing.created_at,
          updatedAt: ts,
        };
      },
      remove(id) {
        db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
      },
    },
    conversations: {
      list() {
        const rows = db
          .prepare('SELECT id, title, provider, model, created_at, updated_at FROM conversations ORDER BY updated_at DESC')
          .all() as Array<{
          id: string;
          title: string;
          provider: ConversationRecord['provider'];
          model: string;
          created_at: string;
          updated_at: string;
        }>;
        return rows.map((r) => ({
          id: r.id,
          title: r.title,
          provider: r.provider,
          model: r.model,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        }));
      },
      create(title, provider, model) {
        const id = makeId();
        const ts = now();
        db.prepare(
          'INSERT INTO conversations (id, title, provider, model, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(id, title, provider, model, ts, ts);
        return { id, title, provider, model, createdAt: ts, updatedAt: ts };
      },
      getMessages(conversationId) {
        const rows = db
          .prepare(
            'SELECT id, conversation_id, role, content, created_at FROM conversation_messages WHERE conversation_id = ? ORDER BY created_at ASC'
          )
          .all(conversationId) as Array<{
          id: string;
          conversation_id: string;
          role: ConversationMessage['role'];
          content: string;
          created_at: string;
        }>;
        return rows.map((r) => ({
          id: r.id,
          conversationId: r.conversation_id,
          role: r.role,
          content: r.content,
          createdAt: r.created_at,
        }));
      },
      addMessage(input) {
        const id = makeId();
        const ts = now();
        db.prepare(
          'INSERT INTO conversation_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)'
        ).run(id, input.conversationId, input.role, input.content, ts);
        db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(ts, input.conversationId);
        return {
          id,
          conversationId: input.conversationId,
          role: input.role,
          content: input.content,
          createdAt: ts,
        };
      },
      clearMessages(conversationId) {
        db.prepare('DELETE FROM conversation_messages WHERE conversation_id = ?').run(conversationId);
        db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now(), conversationId);
      },
      remove(conversationId) {
        db.prepare('DELETE FROM conversations WHERE id = ?').run(conversationId);
      },
    },
    activity: {
      list(limit = 50) {
        const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
        const rows = db
          .prepare(
            'SELECT id, category, title, detail, created_at FROM activity_history ORDER BY created_at DESC LIMIT ?'
          )
          .all(safeLimit) as Array<{
          id: string;
          category: ActivityEntry['category'];
          title: string;
          detail: string;
          created_at: string;
        }>;
        return rows.map((r) => ({
          id: r.id,
          category: r.category,
          title: r.title,
          detail: r.detail,
          createdAt: r.created_at,
        }));
      },
      append(input) {
        const id = makeId();
        const ts = now();
        db.prepare(
          'INSERT INTO activity_history (id, category, title, detail, created_at) VALUES (?, ?, ?, ?, ?)'
        ).run(id, input.category, input.title, input.detail, ts);
        return { id, category: input.category, title: input.title, detail: input.detail, createdAt: ts };
      },
      clear() {
        db.prepare('DELETE FROM activity_history').run();
      },
    },
    notifications: {
      list() {
        const rows = db
          .prepare(
            'SELECT id, level, title, message, read, created_at FROM notification_history ORDER BY created_at DESC LIMIT 100'
          )
          .all() as Array<{
          id: string;
          level: NotificationEntry['level'];
          title: string;
          message: string;
          read: number;
          created_at: string;
        }>;
        return rows.map((r) => ({
          id: r.id,
          level: r.level,
          title: r.title,
          message: r.message,
          read: r.read === 1,
          createdAt: r.created_at,
        }));
      },
      push(input) {
        const id = makeId();
        const ts = now();
        db.prepare(
          'INSERT INTO notification_history (id, level, title, message, read, created_at) VALUES (?, ?, ?, ?, 0, ?)'
        ).run(id, input.level, input.title, input.message, ts);
        return { id, level: input.level, title: input.title, message: input.message, read: false, createdAt: ts };
      },
      markAllRead() {
        db.prepare('UPDATE notification_history SET read = 1 WHERE read = 0').run();
      },
      clear() {
        db.prepare('DELETE FROM notification_history').run();
      },
    },
    close() {
      db.close();
    },
  };
}
