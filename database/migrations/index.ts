import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import type {
  ActivityEntry,
  AppSettings,
  AutomationActionBinding,
  AutomationRunRecord,
  AutomationTriggerConfig,
  AutomationTriggerType,
  AutomationWorkflowRecord,
  BlackBoxCategoryBreakdownItem,
  BlackBoxDataAvailability,
  BlackBoxEventCategory,
  BlackBoxEventQueryRequest,
  BlackBoxEventRecord,
  BlackBoxSessionFilters,
  BlackBoxSessionInput,
  BlackBoxSessionRecord,
  BlackBoxSessionUpdateInput,
  CommandExecutionRecord,
  CommandPlanRecord,
  CommandPlanStep,
  CommandStepExecutionResult,
  ConversationMessage,
  ConversationRecord,
  ConversationSearchResult,
  CreateFocusSessionInput,
  FocusSessionMode,
  FocusSessionRecord,
  FocusSessionStatus,
  MaintenanceHistoryEntry,
  MaintenanceHistoryStatus,
  NoteRecord,
  NotificationEntry,
  QuickActionId,
  QuickActionPreference,
  StartupBackupRecord,
  TaskRecord,
  TaskStatus,
  TimeMachineConfig,
  TimeMachineEvent,
  TimeMachineEventCategory,
  TimeMachineEventSeverity,
  TimeMachineSnapshot,
  WorkspacePresetConfig,
  WorkspacePresetInput,
  WorkspacePresetRecord,
  SimulationScenarioRecord,
} from '../../src/types/oracle';

export const LATEST_SCHEMA_VERSION = 6;

export const DEFAULT_TIME_MACHINE_CONFIG: TimeMachineConfig = {
  enabled: true,
  sampleIntervalMs: 60_000,
  maxSnapshots: 10_080,
  maxAgeDays: 30,
  maxEvents: 2000,
};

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
    create: (input: {
      title: string;
      content: string;
      category?: string;
      pinned?: boolean;
      archived?: boolean;
    }) => NoteRecord;
    update: (input: {
      id: string;
      title?: string;
      content?: string;
      category?: string;
      pinned?: boolean;
      archived?: boolean;
    }) => NoteRecord;
    remove: (id: string) => void;
  };
  tasks: {
    list: () => TaskRecord[];
    create: (input: {
      title: string;
      notes: string;
      dueDate: string | null;
      priority: TaskRecord['priority'];
      status?: TaskStatus;
      category?: string;
    }) => TaskRecord;
    update: (input: Partial<Omit<TaskRecord, 'createdAt' | 'updatedAt'>> & { id: string }) => TaskRecord;
    remove: (id: string) => void;
  };
  conversations: {
    list: () => ConversationRecord[];
    create: (title: string, provider: AppSettings['ai']['provider'], model: string) => ConversationRecord;
    rename: (conversationId: string, title: string) => ConversationRecord;
    search: (query: string) => ConversationSearchResult[];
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
  quickActions: {
    list: () => QuickActionPreference[];
    upsert: (input: {
      actionId: QuickActionId;
      isFavorite?: boolean;
      sortOrder?: number;
      enabled?: boolean;
    }) => QuickActionPreference;
    reorder: (orderedIds: QuickActionId[]) => QuickActionPreference[];
    recordUse: (actionId: QuickActionId) => QuickActionPreference;
  };
  maintenanceHistory: {
    list: (limit?: number) => MaintenanceHistoryEntry[];
    append: (input: {
      actionType: string;
      summary: string;
      itemsAffected: number;
      bytesBefore: number;
      bytesAfter: number;
      bytesReclaimed: number;
      status: MaintenanceHistoryStatus;
      details?: Record<string, unknown>;
    }) => MaintenanceHistoryEntry;
    clear: () => void;
  };
  startupBackups: {
    list: () => StartupBackupRecord[];
    get: (entryId: string) => StartupBackupRecord | null;
    upsert: (input: Omit<StartupBackupRecord, 'updatedAt'>) => StartupBackupRecord;
    remove: (entryId: string) => void;
  };
  focusSessions: {
    list: (limit?: number) => FocusSessionRecord[];
    record: (input: CreateFocusSessionInput) => FocusSessionRecord;
    remove: (id: string) => void;
  };
  workspacePresets: {
    list: () => WorkspacePresetRecord[];
    get: (id: string) => WorkspacePresetRecord | null;
    create: (input: WorkspacePresetInput) => WorkspacePresetRecord;
    update: (input: WorkspacePresetInput & { id: string }) => WorkspacePresetRecord;
    remove: (id: string) => void;
    setDefault: (id: string) => WorkspacePresetRecord[];
  };
  timeMachine: {
    getConfig: () => TimeMachineConfig;
    setConfig: (patch: Partial<TimeMachineConfig>) => TimeMachineConfig;
    appendSnapshot: (input: Omit<TimeMachineSnapshot, 'id'>) => TimeMachineSnapshot;
    listSnapshots: (sinceIso?: string | null, limit?: number) => TimeMachineSnapshot[];
    listSnapshotsBetween: (startIso: string, endIso: string, limit?: number) => TimeMachineSnapshot[];
    countSnapshots: () => number;
    appendEvent: (input: Omit<TimeMachineEvent, 'id'>) => TimeMachineEvent;
    listEvents: (options?: { sinceIso?: string | null; category?: TimeMachineEventCategory | 'all'; limit?: number }) => TimeMachineEvent[];
    countEvents: () => number;
    prune: (config?: TimeMachineConfig) => void;
    clearAll: () => void;
  };
  blackBox: {
    queryEvents: (request?: BlackBoxEventQueryRequest) => {
      events: BlackBoxEventRecord[];
      totalMatchingEvents: number;
    };
    getEventById: (eventId: string) => BlackBoxEventRecord | null;
    listRelatedEvents: (params: {
      occurredAt: string;
      correlationId?: string | null;
      excludeId: string;
      windowMs?: number;
      limit?: number;
    }) => BlackBoxEventRecord[];
    getOverviewStats: () => {
      totalEvents: number;
      totalSnapshots: number;
      totalSessions: number;
      earliestEventAt: string | null;
      latestEventAt: string | null;
      earliestSnapshotAt: string | null;
      latestSnapshotAt: string | null;
      storageBytes: number;
      categoryBreakdown: BlackBoxCategoryBreakdownItem[];
    };
    getPinnedEventIds: () => Set<string>;
    listSessions: () => BlackBoxSessionRecord[];
    getSession: (id: string) => BlackBoxSessionRecord | null;
    createSession: (input: BlackBoxSessionInput) => BlackBoxSessionRecord;
    updateSession: (input: BlackBoxSessionUpdateInput) => BlackBoxSessionRecord;
    deleteSession: (id: string) => void;
    clearHistory: (preserveSessions: boolean) => void;
  };
  commandArchitect: {
    savePlan: (plan: CommandPlanRecord) => CommandPlanRecord;
    getPlan: (planId: string) => CommandPlanRecord | null;
    listPlans: (limit?: number) => CommandPlanRecord[];
    deletePlan: (planId: string) => void;
    recordExecution: (execution: CommandExecutionRecord) => CommandExecutionRecord;
    listExecutions: (limit?: number) => CommandExecutionRecord[];
  };
  automation: {
    listWorkflows: () => AutomationWorkflowRecord[];
    getWorkflow: (id: string) => AutomationWorkflowRecord | null;
    upsertWorkflow: (workflow: AutomationWorkflowRecord) => AutomationWorkflowRecord;
    deleteWorkflow: (id: string) => void;
    appendRun: (run: AutomationRunRecord) => AutomationRunRecord;
    getRun: (runId: string) => AutomationRunRecord | null;
    updateRun: (run: AutomationRunRecord) => AutomationRunRecord;
    listRuns: (limit?: number) => AutomationRunRecord[];
  };
  simulationChamber: {
    saveScenario: (scenario: SimulationScenarioRecord) => SimulationScenarioRecord;
    getScenario: (id: string) => SimulationScenarioRecord | null;
    listScenarios: (limit?: number) => SimulationScenarioRecord[];
    updateScenario: (input: { id: string; title?: string; description?: string }) => SimulationScenarioRecord;
    deleteScenario: (id: string) => void;
    clearScenarios: () => void;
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
  { version: 2, name: '002_phase3_pc_management', sqlFile: '002_phase3_pc_management.sql' },
  { version: 3, name: '003_phase4_workspace', sqlFile: '003_phase4_workspace.sql' },
  { version: 4, name: '004_phase5_ai_automation', sqlFile: '004_phase5_ai_automation.sql' },
  { version: 5, name: '005_black_box', sqlFile: '005_black_box.sql' },
  { version: 6, name: '006_simulation_chamber', sqlFile: '006_simulation_chamber.sql' },
];

function ensureColumnExists(
  db: Database.Database,
  tableName: string,
  columnName: string,
  definitionSql: string
): void {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === columnName)) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definitionSql}`);
  }
}

export function initOracleDatabase(userDataDir: string, schemaRoot: string): OracleDatabaseHandle {
  const dataDir = path.join(userDataDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const dbPath = path.join(dataDir, 'oracle.db');
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('busy_timeout = 5000');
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
      if (migration.version === 3) {
        ensureColumnExists(db, 'notes', 'category', "TEXT NOT NULL DEFAULT 'General'");
        ensureColumnExists(db, 'notes', 'pinned', 'INTEGER NOT NULL DEFAULT 0');
        ensureColumnExists(db, 'notes', 'archived', 'INTEGER NOT NULL DEFAULT 0');
        db.exec(
          'CREATE INDEX IF NOT EXISTS idx_notes_archived_pinned_updated ON notes(archived, pinned DESC, updated_at DESC)'
        );

        ensureColumnExists(db, 'tasks', 'status', "TEXT NOT NULL DEFAULT 'todo'");
        ensureColumnExists(db, 'tasks', 'category', "TEXT NOT NULL DEFAULT 'General'");
        ensureColumnExists(db, 'tasks', 'completed_at', 'TEXT');
        db.exec('CREATE INDEX IF NOT EXISTS idx_tasks_status_due ON tasks(status, due_date)');

        // Backfill pre-existing completed tasks from Phases 1-3 cleanly without data loss
        db.prepare(
          "UPDATE tasks SET status = 'done', completed_at = COALESCE(completed_at, updated_at) WHERE completed = 1 AND status != 'done'"
        ).run();
      }
      if (migration.version === 5) {
        ensureColumnExists(db, 'time_machine_events', 'recorded_at', 'TEXT');
        ensureColumnExists(db, 'time_machine_events', 'event_type', "TEXT NOT NULL DEFAULT 'general'");
        ensureColumnExists(db, 'time_machine_events', 'correlation_id', 'TEXT');
        ensureColumnExists(db, 'time_machine_events', 'dedupe_key', 'TEXT');
        ensureColumnExists(
          db,
          'time_machine_events',
          'data_availability',
          "TEXT NOT NULL DEFAULT 'observed'"
        );
        db.prepare(
          'UPDATE time_machine_events SET recorded_at = occurred_at WHERE recorded_at IS NULL'
        ).run();
        db.exec(
          'CREATE INDEX IF NOT EXISTS idx_tm_events_category_severity_occurred ON time_machine_events(category, severity, occurred_at DESC)'
        );
        db.exec(
          'CREATE INDEX IF NOT EXISTS idx_tm_events_correlation ON time_machine_events(correlation_id)'
        );
      }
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
          db.prepare('DELETE FROM quick_action_preferences').run();
          db.prepare('DELETE FROM maintenance_history').run();
          db.prepare('DELETE FROM startup_backups').run();
          db.prepare('DELETE FROM focus_sessions').run();
          db.prepare('DELETE FROM workspace_presets').run();
          db.prepare('DELETE FROM time_machine_snapshots').run();
          db.prepare('DELETE FROM time_machine_events').run();
          db.prepare('DELETE FROM time_machine_config').run();
          db.prepare('DELETE FROM black_box_sessions').run();
          db.prepare('DELETE FROM command_executions').run();
          db.prepare('DELETE FROM command_plans').run();
          db.prepare('DELETE FROM automation_runs').run();
          db.prepare('DELETE FROM automation_workflows').run();
          db.prepare('DELETE FROM simulation_scenarios').run();
        });
        resetTx();
      },
    },
    notes: {
      list() {
        const rows = db
          .prepare(
            'SELECT id, title, content, category, pinned, archived, created_at, updated_at FROM notes ORDER BY archived ASC, pinned DESC, updated_at DESC'
          )
          .all() as Array<{
          id: string;
          title: string;
          content: string;
          category: string;
          pinned: number;
          archived: number;
          created_at: string;
          updated_at: string;
        }>;
        return rows.map((r) => ({
          id: r.id,
          title: r.title,
          content: r.content,
          category: r.category || 'General',
          pinned: r.pinned === 1,
          archived: r.archived === 1,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        }));
      },
      create(input) {
        const id = makeId();
        const ts = now();
        const category = (input.category ?? 'General').trim() || 'General';
        const pinned = Boolean(input.pinned);
        const archived = Boolean(input.archived);
        db.prepare(
          'INSERT INTO notes (id, title, content, category, pinned, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(id, input.title, input.content, category, pinned ? 1 : 0, archived ? 1 : 0, ts, ts);
        return {
          id,
          title: input.title,
          content: input.content,
          category,
          pinned,
          archived,
          createdAt: ts,
          updatedAt: ts,
        };
      },
      update(input) {
        const existing = db
          .prepare(
            'SELECT id, title, content, category, pinned, archived, created_at, updated_at FROM notes WHERE id = ?'
          )
          .get(input.id) as
          | {
              id: string;
              title: string;
              content: string;
              category: string;
              pinned: number;
              archived: number;
              created_at: string;
              updated_at: string;
            }
          | undefined;
        if (!existing) throw new Error('Note not found');
        const ts = now();
        const nextTitle = input.title ?? existing.title;
        const nextContent = input.content ?? existing.content;
        const nextCategory =
          input.category !== undefined ? input.category.trim() || 'General' : existing.category || 'General';
        const nextPinned = input.pinned !== undefined ? input.pinned : existing.pinned === 1;
        const nextArchived = input.archived !== undefined ? input.archived : existing.archived === 1;
        db.prepare(
          'UPDATE notes SET title = ?, content = ?, category = ?, pinned = ?, archived = ?, updated_at = ? WHERE id = ?'
        ).run(nextTitle, nextContent, nextCategory, nextPinned ? 1 : 0, nextArchived ? 1 : 0, ts, input.id);
        return {
          id: existing.id,
          title: nextTitle,
          content: nextContent,
          category: nextCategory,
          pinned: nextPinned,
          archived: nextArchived,
          createdAt: existing.created_at,
          updatedAt: ts,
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
            "SELECT id, title, notes, completed, status, category, due_date, priority, completed_at, created_at, updated_at FROM tasks ORDER BY completed ASC, COALESCE(due_date, '9999-12-31') ASC, updated_at DESC"
          )
          .all() as Array<{
          id: string;
          title: string;
          notes: string;
          completed: number;
          status: TaskStatus;
          category: string;
          due_date: string | null;
          priority: TaskRecord['priority'];
          completed_at: string | null;
          created_at: string;
          updated_at: string;
        }>;
        return rows.map((r) => ({
          id: r.id,
          title: r.title,
          notes: r.notes,
          completed: r.completed === 1,
          status: r.completed === 1 ? 'done' : r.status || 'todo',
          category: r.category || 'General',
          dueDate: r.due_date,
          priority: r.priority,
          completedAt: r.completed_at,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        }));
      },
      create(input) {
        const id = makeId();
        const ts = now();
        const status: TaskStatus = input.status ?? 'todo';
        const completed = status === 'done';
        const completedAt = completed ? ts : null;
        const category = (input.category ?? 'General').trim() || 'General';
        db.prepare(
          'INSERT INTO tasks (id, title, notes, completed, status, category, due_date, priority, completed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          id,
          input.title,
          input.notes,
          completed ? 1 : 0,
          status,
          category,
          input.dueDate,
          input.priority,
          completedAt,
          ts,
          ts
        );
        return {
          id,
          title: input.title,
          notes: input.notes,
          completed,
          status,
          category,
          dueDate: input.dueDate,
          priority: input.priority,
          completedAt,
          createdAt: ts,
          updatedAt: ts,
        };
      },
      update(input) {
        const existing = db
          .prepare(
            'SELECT id, title, notes, completed, status, category, due_date, priority, completed_at, created_at, updated_at FROM tasks WHERE id = ?'
          )
          .get(input.id) as
          | {
              id: string;
              title: string;
              notes: string;
              completed: number;
              status: TaskStatus;
              category: string;
              due_date: string | null;
              priority: TaskRecord['priority'];
              completed_at: string | null;
              created_at: string;
              updated_at: string;
            }
          | undefined;
        if (!existing) throw new Error('Task not found');
        const ts = now();
        const nextTitle = input.title ?? existing.title;
        const nextNotes = input.notes ?? existing.notes;
        const nextCategory =
          input.category !== undefined ? input.category.trim() || 'General' : existing.category || 'General';

        // Keep completed boolean and status enum strictly synchronized
        let nextStatus: TaskStatus = existing.status || (existing.completed === 1 ? 'done' : 'todo');
        let nextCompleted = existing.completed === 1;
        if (input.status !== undefined) {
          nextStatus = input.status;
          nextCompleted = input.status === 'done';
        } else if (input.completed !== undefined) {
          nextCompleted = input.completed;
          nextStatus = input.completed ? 'done' : nextStatus === 'done' ? 'todo' : nextStatus;
        }

        const nextCompletedAt = nextCompleted
          ? existing.completed === 1
            ? existing.completed_at ?? ts
            : ts
          : null;
        const nextDue = input.dueDate !== undefined ? input.dueDate : existing.due_date;
        const nextPriority = input.priority ?? existing.priority;

        db.prepare(
          'UPDATE tasks SET title = ?, notes = ?, completed = ?, status = ?, category = ?, due_date = ?, priority = ?, completed_at = ?, updated_at = ? WHERE id = ?'
        ).run(
          nextTitle,
          nextNotes,
          nextCompleted ? 1 : 0,
          nextStatus,
          nextCategory,
          nextDue,
          nextPriority,
          nextCompletedAt,
          ts,
          input.id
        );

        return {
          id: existing.id,
          title: nextTitle,
          notes: nextNotes,
          completed: nextCompleted,
          status: nextStatus,
          category: nextCategory,
          dueDate: nextDue,
          priority: nextPriority,
          completedAt: nextCompletedAt,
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
      rename(conversationId, title) {
        const ts = now();
        const info = db
          .prepare('UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?')
          .run(title, ts, conversationId);
        if (info.changes === 0) throw new Error('Conversation not found');
        const row = db
          .prepare('SELECT id, title, provider, model, created_at, updated_at FROM conversations WHERE id = ?')
          .get(conversationId) as {
          id: string;
          title: string;
          provider: ConversationRecord['provider'];
          model: string;
          created_at: string;
          updated_at: string;
        };
        return {
          id: row.id,
          title: row.title,
          provider: row.provider,
          model: row.model,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      },
      search(query) {
        const trimmed = query.trim();
        if (!trimmed) {
          return (
            db
              .prepare(
                'SELECT id, title, provider, model, created_at, updated_at FROM conversations ORDER BY updated_at DESC LIMIT 100'
              )
              .all() as Array<{
              id: string;
              title: string;
              provider: ConversationRecord['provider'];
              model: string;
              created_at: string;
              updated_at: string;
            }>
          ).map((r) => ({
            conversation: {
              id: r.id,
              title: r.title,
              provider: r.provider,
              model: r.model,
              createdAt: r.created_at,
              updatedAt: r.updated_at,
            },
            matchSource: 'title' as const,
            snippet: null,
          }));
        }
        const escaped = trimmed.replace(/[\\%_]/g, '\\$&');
        const pattern = `%${escaped}%`;
        const titleMatches = db
          .prepare(
            "SELECT id, title, provider, model, created_at, updated_at FROM conversations WHERE title LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 100"
          )
          .all(pattern) as Array<{
          id: string;
          title: string;
          provider: ConversationRecord['provider'];
          model: string;
          created_at: string;
          updated_at: string;
        }>;
        const results: ConversationSearchResult[] = [];
        const seen = new Set<string>();
        for (const r of titleMatches) {
          seen.add(r.id);
          results.push({
            conversation: {
              id: r.id,
              title: r.title,
              provider: r.provider,
              model: r.model,
              createdAt: r.created_at,
              updatedAt: r.updated_at,
            },
            matchSource: 'title',
            snippet: null,
          });
        }

        const messageMatches = db
          .prepare(
            `SELECT c.id, c.title, c.provider, c.model, c.created_at, c.updated_at, m.content
             FROM conversation_messages m
             INNER JOIN conversations c ON c.id = m.conversation_id
             WHERE m.content LIKE ? ESCAPE '\\'
             ORDER BY c.updated_at DESC, m.created_at DESC
             LIMIT 100`
          )
          .all(pattern) as Array<{
          id: string;
          title: string;
          provider: ConversationRecord['provider'];
          model: string;
          created_at: string;
          updated_at: string;
          content: string;
        }>;
        for (const r of messageMatches) {
          if (seen.has(r.id)) continue;
          seen.add(r.id);
          const idx = r.content.toLowerCase().indexOf(trimmed.toLowerCase());
          const start = Math.max(0, idx - 32);
          const end = Math.min(r.content.length, idx + trimmed.length + 64);
          const snippet = `${start > 0 ? '…' : ''}${r.content.slice(start, end)}${end < r.content.length ? '…' : ''}`;
          results.push({
            conversation: {
              id: r.id,
              title: r.title,
              provider: r.provider,
              model: r.model,
              createdAt: r.created_at,
              updatedAt: r.updated_at,
            },
            matchSource: 'message',
            snippet,
          });
        }
        results.sort((a, b) => b.conversation.updatedAt.localeCompare(a.conversation.updatedAt));
        return results;
      },
      getMessages(conversationId) {
        const rows = db
          .prepare(
            'SELECT id, conversation_id, role, content, created_at FROM conversation_messages WHERE conversation_id = ? ORDER BY created_at ASC, rowid ASC'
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
        const tx = db.transaction(() => {
          db.prepare(
            'INSERT INTO conversation_messages (id, conversation_id, role, content, created_at) VALUES (?, ?, ?, ?, ?)'
          ).run(id, input.conversationId, input.role, input.content, ts);
          db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(ts, input.conversationId);
        });
        tx();
        return {
          id,
          conversationId: input.conversationId,
          role: input.role,
          content: input.content,
          createdAt: ts,
        };
      },
      clearMessages(conversationId) {
        const tx = db.transaction(() => {
          db.prepare('DELETE FROM conversation_messages WHERE conversation_id = ?').run(conversationId);
          db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now(), conversationId);
        });
        tx();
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
    quickActions: {
      list() {
        const rows = db
          .prepare(
            'SELECT action_id, is_favorite, sort_order, enabled, last_used_at, use_count, updated_at FROM quick_action_preferences ORDER BY is_favorite DESC, sort_order ASC, action_id ASC'
          )
          .all() as Array<{
          action_id: QuickActionId;
          is_favorite: number;
          sort_order: number;
          enabled: number;
          last_used_at: string | null;
          use_count: number;
          updated_at: string;
        }>;
        return rows.map((r) => ({
          actionId: r.action_id,
          isFavorite: r.is_favorite === 1,
          sortOrder: r.sort_order,
          enabled: r.enabled === 1,
          lastUsedAt: r.last_used_at,
          useCount: r.use_count,
          updatedAt: r.updated_at,
        }));
      },
      upsert(input) {
        const existing = db
          .prepare(
            'SELECT action_id, is_favorite, sort_order, enabled, last_used_at, use_count FROM quick_action_preferences WHERE action_id = ?'
          )
          .get(input.actionId) as
          | {
              action_id: QuickActionId;
              is_favorite: number;
              sort_order: number;
              enabled: number;
              last_used_at: string | null;
              use_count: number;
            }
          | undefined;
        const ts = now();
        const isFavorite = input.isFavorite ?? (existing ? existing.is_favorite === 1 : false);
        const sortOrder = input.sortOrder ?? (existing ? existing.sort_order : 100);
        const enabled = input.enabled ?? (existing ? existing.enabled === 1 : true);
        const lastUsedAt = existing?.last_used_at ?? null;
        const useCount = existing?.use_count ?? 0;

        db.prepare(
          `INSERT INTO quick_action_preferences (action_id, is_favorite, sort_order, enabled, last_used_at, use_count, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(action_id) DO UPDATE SET
             is_favorite = excluded.is_favorite,
             sort_order = excluded.sort_order,
             enabled = excluded.enabled,
             updated_at = excluded.updated_at`
        ).run(input.actionId, isFavorite ? 1 : 0, sortOrder, enabled ? 1 : 0, lastUsedAt, useCount, ts);

        return {
          actionId: input.actionId,
          isFavorite,
          sortOrder,
          enabled,
          lastUsedAt,
          useCount,
          updatedAt: ts,
        };
      },
      reorder(orderedIds) {
        const ts = now();
        const tx = db.transaction(() => {
          const stmt = db.prepare(
            `INSERT INTO quick_action_preferences (action_id, is_favorite, sort_order, enabled, last_used_at, use_count, updated_at)
             VALUES (?, 0, ?, 1, NULL, 0, ?)
             ON CONFLICT(action_id) DO UPDATE SET
               sort_order = excluded.sort_order,
               updated_at = excluded.updated_at`
          );
          orderedIds.forEach((id, index) => {
            stmt.run(id, index, ts);
          });
        });
        tx();
        const rows = db
          .prepare(
            'SELECT action_id, is_favorite, sort_order, enabled, last_used_at, use_count, updated_at FROM quick_action_preferences ORDER BY is_favorite DESC, sort_order ASC, action_id ASC'
          )
          .all() as Array<{
          action_id: QuickActionId;
          is_favorite: number;
          sort_order: number;
          enabled: number;
          last_used_at: string | null;
          use_count: number;
          updated_at: string;
        }>;
        return rows.map((r) => ({
          actionId: r.action_id,
          isFavorite: r.is_favorite === 1,
          sortOrder: r.sort_order,
          enabled: r.enabled === 1,
          lastUsedAt: r.last_used_at,
          useCount: r.use_count,
          updatedAt: r.updated_at,
        }));
      },
      recordUse(actionId) {
        const ts = now();
        db.prepare(
          `INSERT INTO quick_action_preferences (action_id, is_favorite, sort_order, enabled, last_used_at, use_count, updated_at)
           VALUES (?, 0, 100, 1, ?, 1, ?)
           ON CONFLICT(action_id) DO UPDATE SET
             last_used_at = excluded.last_used_at,
             use_count = quick_action_preferences.use_count + 1,
             updated_at = excluded.updated_at`
        ).run(actionId, ts, ts);
        const row = db
          .prepare(
            'SELECT action_id, is_favorite, sort_order, enabled, last_used_at, use_count, updated_at FROM quick_action_preferences WHERE action_id = ?'
          )
          .get(actionId) as {
          action_id: QuickActionId;
          is_favorite: number;
          sort_order: number;
          enabled: number;
          last_used_at: string | null;
          use_count: number;
          updated_at: string;
        };
        return {
          actionId: row.action_id,
          isFavorite: row.is_favorite === 1,
          sortOrder: row.sort_order,
          enabled: row.enabled === 1,
          lastUsedAt: row.last_used_at,
          useCount: row.use_count,
          updatedAt: row.updated_at,
        };
      },
    },
    maintenanceHistory: {
      list(limit = 50) {
        const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
        const rows = db
          .prepare(
            'SELECT id, action_type, summary, items_affected, bytes_before, bytes_after, bytes_reclaimed, status, details_json, created_at FROM maintenance_history ORDER BY created_at DESC LIMIT ?'
          )
          .all(safeLimit) as Array<{
          id: string;
          action_type: string;
          summary: string;
          items_affected: number;
          bytes_before: number;
          bytes_after: number;
          bytes_reclaimed: number;
          status: MaintenanceHistoryStatus;
          details_json: string;
          created_at: string;
        }>;
        return rows.map((r) => {
          let details: Record<string, unknown> = {};
          try {
            const parsed = JSON.parse(r.details_json) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              details = parsed as Record<string, unknown>;
            }
          } catch {
            details = {};
          }
          return {
            id: r.id,
            actionType: r.action_type,
            summary: r.summary,
            itemsAffected: r.items_affected,
            bytesBefore: r.bytes_before,
            bytesAfter: r.bytes_after,
            bytesReclaimed: r.bytes_reclaimed,
            status: r.status,
            details,
            createdAt: r.created_at,
          };
        });
      },
      append(input) {
        const id = makeId();
        const ts = now();
        const details = input.details ?? {};
        db.prepare(
          `INSERT INTO maintenance_history (id, action_type, summary, items_affected, bytes_before, bytes_after, bytes_reclaimed, status, details_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          input.actionType,
          input.summary,
          Math.max(0, Math.floor(input.itemsAffected)),
          Math.max(0, Math.floor(input.bytesBefore)),
          Math.max(0, Math.floor(input.bytesAfter)),
          Math.max(0, Math.floor(input.bytesReclaimed)),
          input.status,
          JSON.stringify(details),
          ts
        );
        return {
          id,
          actionType: input.actionType,
          summary: input.summary,
          itemsAffected: Math.max(0, Math.floor(input.itemsAffected)),
          bytesBefore: Math.max(0, Math.floor(input.bytesBefore)),
          bytesAfter: Math.max(0, Math.floor(input.bytesAfter)),
          bytesReclaimed: Math.max(0, Math.floor(input.bytesReclaimed)),
          status: input.status,
          details,
          createdAt: ts,
        };
      },
      clear() {
        db.prepare('DELETE FROM maintenance_history').run();
      },
    },
    startupBackups: {
      list() {
        const rows = db
          .prepare(
            'SELECT entry_id, original_name, original_location, original_value, scope, source_kind, disabled_at, updated_at FROM startup_backups ORDER BY updated_at DESC'
          )
          .all() as Array<{
          entry_id: string;
          original_name: string;
          original_location: string;
          original_value: string;
          scope: StartupBackupRecord['scope'];
          source_kind: StartupBackupRecord['sourceKind'];
          disabled_at: string;
          updated_at: string;
        }>;
        return rows.map((r) => ({
          entryId: r.entry_id,
          originalName: r.original_name,
          originalLocation: r.original_location,
          originalValue: r.original_value,
          scope: r.scope,
          sourceKind: r.source_kind,
          disabledAt: r.disabled_at,
          updatedAt: r.updated_at,
        }));
      },
      get(entryId) {
        const row = db
          .prepare(
            'SELECT entry_id, original_name, original_location, original_value, scope, source_kind, disabled_at, updated_at FROM startup_backups WHERE entry_id = ?'
          )
          .get(entryId) as
          | {
              entry_id: string;
              original_name: string;
              original_location: string;
              original_value: string;
              scope: StartupBackupRecord['scope'];
              source_kind: StartupBackupRecord['sourceKind'];
              disabled_at: string;
              updated_at: string;
            }
          | undefined;
        if (!row) return null;
        return {
          entryId: row.entry_id,
          originalName: row.original_name,
          originalLocation: row.original_location,
          originalValue: row.original_value,
          scope: row.scope,
          sourceKind: row.source_kind,
          disabledAt: row.disabled_at,
          updatedAt: row.updated_at,
        };
      },
      upsert(input) {
        const ts = now();
        db.prepare(
          `INSERT INTO startup_backups (entry_id, original_name, original_location, original_value, scope, source_kind, disabled_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(entry_id) DO UPDATE SET
             original_name = excluded.original_name,
             original_location = excluded.original_location,
             original_value = excluded.original_value,
             scope = excluded.scope,
             source_kind = excluded.source_kind,
             disabled_at = excluded.disabled_at,
             updated_at = excluded.updated_at`
        ).run(
          input.entryId,
          input.originalName,
          input.originalLocation,
          input.originalValue,
          input.scope,
          input.sourceKind,
          input.disabledAt,
          ts
        );
        return { ...input, updatedAt: ts };
      },
      remove(entryId) {
        db.prepare('DELETE FROM startup_backups WHERE entry_id = ?').run(entryId);
      },
    },
    focusSessions: {
      list(limit = 200) {
        const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
        const rows = db
          .prepare(
            'SELECT id, mode, target_duration_sec, actual_duration_sec, status, label, started_at, completed_at, created_at FROM focus_sessions ORDER BY started_at DESC, rowid DESC LIMIT ?'
          )
          .all(safeLimit) as Array<{
          id: string;
          mode: FocusSessionMode;
          target_duration_sec: number;
          actual_duration_sec: number;
          status: FocusSessionStatus;
          label: string;
          started_at: string;
          completed_at: string;
          created_at: string;
        }>;
        return rows.map((r) => ({
          id: r.id,
          mode: r.mode,
          targetDurationSec: r.target_duration_sec,
          actualDurationSec: r.actual_duration_sec,
          status: r.status,
          label: r.label,
          startedAt: r.started_at,
          completedAt: r.completed_at,
          createdAt: r.created_at,
        }));
      },
      record(input) {
        const id = makeId();
        const ts = now();
        const targetSec = Math.max(1, Math.floor(input.targetDurationSec));
        const actualSec = Math.max(0, Math.floor(input.actualDurationSec));
        const label = (input.label ?? '').trim().slice(0, 120);
        db.prepare(
          'INSERT INTO focus_sessions (id, mode, target_duration_sec, actual_duration_sec, status, label, started_at, completed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(id, input.mode, targetSec, actualSec, input.status, label, input.startedAt, input.completedAt, ts);
        return {
          id,
          mode: input.mode,
          targetDurationSec: targetSec,
          actualDurationSec: actualSec,
          status: input.status,
          label,
          startedAt: input.startedAt,
          completedAt: input.completedAt,
          createdAt: ts,
        };
      },
      remove(id) {
        db.prepare('DELETE FROM focus_sessions WHERE id = ?').run(id);
      },
    },
    workspacePresets: {
      list() {
        const rows = db
          .prepare(
            'SELECT id, name, description, config_json, is_default, created_at, updated_at FROM workspace_presets ORDER BY is_default DESC, updated_at DESC'
          )
          .all() as Array<{
          id: string;
          name: string;
          description: string;
          config_json: string;
          is_default: number;
          created_at: string;
          updated_at: string;
        }>;
        const result: WorkspacePresetRecord[] = [];
        for (const r of rows) {
          try {
            const config = JSON.parse(r.config_json) as WorkspacePresetConfig;
            result.push({
              id: r.id,
              name: r.name,
              description: r.description,
              config,
              isDefault: r.is_default === 1,
              createdAt: r.created_at,
              updatedAt: r.updated_at,
            });
          } catch {
            // Skip corrupted preset rows safely
          }
        }
        return result;
      },
      get(id) {
        const row = db
          .prepare(
            'SELECT id, name, description, config_json, is_default, created_at, updated_at FROM workspace_presets WHERE id = ?'
          )
          .get(id) as
          | {
              id: string;
              name: string;
              description: string;
              config_json: string;
              is_default: number;
              created_at: string;
              updated_at: string;
            }
          | undefined;
        if (!row) return null;
        try {
          const config = JSON.parse(row.config_json) as WorkspacePresetConfig;
          return {
            id: row.id,
            name: row.name,
            description: row.description,
            config,
            isDefault: row.is_default === 1,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          };
        } catch {
          return null;
        }
      },
      create(input) {
        const id = makeId();
        const ts = now();
        const isDefault = Boolean(input.isDefault);
        const tx = db.transaction(() => {
          if (isDefault) {
            db.prepare('UPDATE workspace_presets SET is_default = 0').run();
          }
          db.prepare(
            'INSERT INTO workspace_presets (id, name, description, config_json, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
          ).run(id, input.name, input.description, JSON.stringify(input.config), isDefault ? 1 : 0, ts, ts);
        });
        tx();
        return {
          id,
          name: input.name,
          description: input.description,
          config: input.config,
          isDefault,
          createdAt: ts,
          updatedAt: ts,
        };
      },
      update(input) {
        const existing = db
          .prepare('SELECT id, created_at, is_default FROM workspace_presets WHERE id = ?')
          .get(input.id) as { id: string; created_at: string; is_default: number } | undefined;
        if (!existing) throw new Error('Workspace preset not found');
        const ts = now();
        const nextDefault = input.isDefault !== undefined ? input.isDefault : existing.is_default === 1;
        const tx = db.transaction(() => {
          if (nextDefault) {
            db.prepare('UPDATE workspace_presets SET is_default = 0').run();
          }
          db.prepare(
            'UPDATE workspace_presets SET name = ?, description = ?, config_json = ?, is_default = ?, updated_at = ? WHERE id = ?'
          ).run(input.name, input.description, JSON.stringify(input.config), nextDefault ? 1 : 0, ts, input.id);
        });
        tx();
        return {
          id: existing.id,
          name: input.name,
          description: input.description,
          config: input.config,
          isDefault: nextDefault,
          createdAt: existing.created_at,
          updatedAt: ts,
        };
      },
      remove(id) {
        db.prepare('DELETE FROM workspace_presets WHERE id = ?').run(id);
      },
      setDefault(id) {
        const existing = db.prepare('SELECT id FROM workspace_presets WHERE id = ?').get(id) as
          | { id: string }
          | undefined;
        if (!existing) throw new Error('Workspace preset not found');
        const tx = db.transaction(() => {
          db.prepare('UPDATE workspace_presets SET is_default = 0').run();
          db.prepare('UPDATE workspace_presets SET is_default = 1, updated_at = ? WHERE id = ?').run(now(), id);
        });
        tx();
        const rows = db
          .prepare(
            'SELECT id, name, description, config_json, is_default, created_at, updated_at FROM workspace_presets ORDER BY is_default DESC, updated_at DESC'
          )
          .all() as Array<{
          id: string;
          name: string;
          description: string;
          config_json: string;
          is_default: number;
          created_at: string;
          updated_at: string;
        }>;
        return rows
          .map((r) => {
            try {
              return {
                id: r.id,
                name: r.name,
                description: r.description,
                config: JSON.parse(r.config_json) as WorkspacePresetConfig,
                isDefault: r.is_default === 1,
                createdAt: r.created_at,
                updatedAt: r.updated_at,
              };
            } catch {
              return null;
            }
          })
          .filter((x): x is WorkspacePresetRecord => x !== null);
      },
    },
    timeMachine: {
      getConfig() {
        const row = db
          .prepare('SELECT config_json FROM time_machine_config WHERE key = ?')
          .get('main') as { config_json: string } | undefined;
        if (!row) return { ...DEFAULT_TIME_MACHINE_CONFIG };
        try {
          const parsed = JSON.parse(row.config_json) as Partial<TimeMachineConfig>;
          return {
            enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_TIME_MACHINE_CONFIG.enabled,
            sampleIntervalMs:
              typeof parsed.sampleIntervalMs === 'number' && Number.isFinite(parsed.sampleIntervalMs)
                ? Math.max(15_000, Math.min(900_000, Math.round(parsed.sampleIntervalMs)))
                : DEFAULT_TIME_MACHINE_CONFIG.sampleIntervalMs,
            maxSnapshots:
              typeof parsed.maxSnapshots === 'number' && Number.isFinite(parsed.maxSnapshots)
                ? Math.max(200, Math.min(50_000, Math.round(parsed.maxSnapshots)))
                : DEFAULT_TIME_MACHINE_CONFIG.maxSnapshots,
            maxAgeDays:
              typeof parsed.maxAgeDays === 'number' && Number.isFinite(parsed.maxAgeDays)
                ? Math.max(1, Math.min(365, Math.round(parsed.maxAgeDays)))
                : DEFAULT_TIME_MACHINE_CONFIG.maxAgeDays,
            maxEvents:
              typeof parsed.maxEvents === 'number' && Number.isFinite(parsed.maxEvents)
                ? Math.max(100, Math.min(10_000, Math.round(parsed.maxEvents)))
                : DEFAULT_TIME_MACHINE_CONFIG.maxEvents,
          };
        } catch {
          return { ...DEFAULT_TIME_MACHINE_CONFIG };
        }
      },
      setConfig(patch) {
        const current = this.getConfig();
        const next: TimeMachineConfig = {
          enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
          sampleIntervalMs:
            patch.sampleIntervalMs !== undefined
              ? Math.max(15_000, Math.min(900_000, Math.round(patch.sampleIntervalMs)))
              : current.sampleIntervalMs,
          maxSnapshots:
            patch.maxSnapshots !== undefined
              ? Math.max(200, Math.min(50_000, Math.round(patch.maxSnapshots)))
              : current.maxSnapshots,
          maxAgeDays:
            patch.maxAgeDays !== undefined
              ? Math.max(1, Math.min(365, Math.round(patch.maxAgeDays)))
              : current.maxAgeDays,
          maxEvents:
            patch.maxEvents !== undefined
              ? Math.max(100, Math.min(10_000, Math.round(patch.maxEvents)))
              : current.maxEvents,
        };
        db.prepare(
          `INSERT INTO time_machine_config (key, config_json, updated_at)
           VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET config_json = excluded.config_json, updated_at = excluded.updated_at`
        ).run('main', JSON.stringify(next), now());
        return next;
      },
      appendSnapshot(input) {
        const id = makeId();
        const metadataJson = JSON.stringify(input.metadata ?? {});
        db.prepare(
          `INSERT INTO time_machine_snapshots (
            id, captured_at, cpu_usage_percent, memory_used_bytes, memory_total_bytes, memory_usage_percent,
            storage_volume, storage_used_bytes, storage_total_bytes, storage_usage_percent,
            network_rx_bps, network_tx_bps, uptime_seconds, alert_count, metadata_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          input.capturedAt,
          input.cpuUsagePercent,
          input.memoryUsedBytes,
          input.memoryTotalBytes,
          input.memoryUsagePercent,
          input.storageVolume,
          input.storageUsedBytes,
          input.storageTotalBytes,
          input.storageUsagePercent,
          input.networkRxBps,
          input.networkTxBps,
          input.uptimeSeconds,
          Math.max(0, Math.floor(input.alertCount)),
          metadataJson
        );
        return { ...input, id };
      },
      listSnapshots(sinceIso = null, limit = 1500) {
        const safeLimit = Math.max(1, Math.min(10_000, Math.floor(limit)));
        const rows = (
          sinceIso
            ? db
                .prepare(
                  `SELECT id, captured_at, cpu_usage_percent, memory_used_bytes, memory_total_bytes, memory_usage_percent,
                          storage_volume, storage_used_bytes, storage_total_bytes, storage_usage_percent,
                          network_rx_bps, network_tx_bps, uptime_seconds, alert_count, metadata_json
                   FROM time_machine_snapshots
                   WHERE captured_at >= ?
                   ORDER BY captured_at ASC
                   LIMIT ?`
                )
                .all(sinceIso, safeLimit)
            : db
                .prepare(
                  `SELECT id, captured_at, cpu_usage_percent, memory_used_bytes, memory_total_bytes, memory_usage_percent,
                          storage_volume, storage_used_bytes, storage_total_bytes, storage_usage_percent,
                          network_rx_bps, network_tx_bps, uptime_seconds, alert_count, metadata_json
                   FROM (
                     SELECT id, captured_at, cpu_usage_percent, memory_used_bytes, memory_total_bytes, memory_usage_percent,
                            storage_volume, storage_used_bytes, storage_total_bytes, storage_usage_percent,
                            network_rx_bps, network_tx_bps, uptime_seconds, alert_count, metadata_json
                     FROM time_machine_snapshots
                     ORDER BY captured_at DESC
                     LIMIT ?
                   )
                   ORDER BY captured_at ASC`
                )
                .all(safeLimit)
        ) as Array<{
          id: string;
          captured_at: string;
          cpu_usage_percent: number | null;
          memory_used_bytes: number | null;
          memory_total_bytes: number | null;
          memory_usage_percent: number | null;
          storage_volume: string | null;
          storage_used_bytes: number | null;
          storage_total_bytes: number | null;
          storage_usage_percent: number | null;
          network_rx_bps: number | null;
          network_tx_bps: number | null;
          uptime_seconds: number | null;
          alert_count: number;
          metadata_json: string;
        }>;
        return rows.map((r) => {
          let metadata: Record<string, unknown> = {};
          try {
            const parsed = JSON.parse(r.metadata_json) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              metadata = parsed as Record<string, unknown>;
            }
          } catch {
            metadata = {};
          }
          return {
            id: r.id,
            capturedAt: r.captured_at,
            cpuUsagePercent: r.cpu_usage_percent,
            memoryUsedBytes: r.memory_used_bytes,
            memoryTotalBytes: r.memory_total_bytes,
            memoryUsagePercent: r.memory_usage_percent,
            storageVolume: r.storage_volume,
            storageUsedBytes: r.storage_used_bytes,
            storageTotalBytes: r.storage_total_bytes,
            storageUsagePercent: r.storage_usage_percent,
            networkRxBps: r.network_rx_bps,
            networkTxBps: r.network_tx_bps,
            uptimeSeconds: r.uptime_seconds,
            alertCount: r.alert_count,
            metadata,
          };
        });
      },
      listSnapshotsBetween(startIso, endIso, limit = 5000) {
        const safeLimit = Math.max(1, Math.min(10_000, Math.floor(limit)));
        const rows = db
          .prepare(
            `SELECT id, captured_at, cpu_usage_percent, memory_used_bytes, memory_total_bytes, memory_usage_percent,
                    storage_volume, storage_used_bytes, storage_total_bytes, storage_usage_percent,
                    network_rx_bps, network_tx_bps, uptime_seconds, alert_count, metadata_json
             FROM time_machine_snapshots
             WHERE captured_at >= ? AND captured_at <= ?
             ORDER BY captured_at ASC
             LIMIT ?`
          )
          .all(startIso, endIso, safeLimit) as Array<{
          id: string;
          captured_at: string;
          cpu_usage_percent: number | null;
          memory_used_bytes: number | null;
          memory_total_bytes: number | null;
          memory_usage_percent: number | null;
          storage_volume: string | null;
          storage_used_bytes: number | null;
          storage_total_bytes: number | null;
          storage_usage_percent: number | null;
          network_rx_bps: number | null;
          network_tx_bps: number | null;
          uptime_seconds: number | null;
          alert_count: number;
          metadata_json: string;
        }>;
        return rows.map((r) => {
          let metadata: Record<string, unknown> = {};
          try {
            const parsed = JSON.parse(r.metadata_json) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              metadata = parsed as Record<string, unknown>;
            }
          } catch {
            metadata = {};
          }
          return {
            id: r.id,
            capturedAt: r.captured_at,
            cpuUsagePercent: r.cpu_usage_percent,
            memoryUsedBytes: r.memory_used_bytes,
            memoryTotalBytes: r.memory_total_bytes,
            memoryUsagePercent: r.memory_usage_percent,
            storageVolume: r.storage_volume,
            storageUsedBytes: r.storage_used_bytes,
            storageTotalBytes: r.storage_total_bytes,
            storageUsagePercent: r.storage_usage_percent,
            networkRxBps: r.network_rx_bps,
            networkTxBps: r.network_tx_bps,
            uptimeSeconds: r.uptime_seconds,
            alertCount: r.alert_count,
            metadata,
          };
        });
      },
      countSnapshots() {
        const row = db.prepare('SELECT COUNT(*) AS cnt FROM time_machine_snapshots').get() as { cnt: number };
        return row?.cnt ?? 0;
      },
      appendEvent(input) {
        const id = makeId();
        const recordedAt = input.recordedAt ?? now();
        const eventType = input.eventType ?? 'general';
        const correlationId = input.correlationId ?? null;
        const dedupeKey = input.dedupeKey ?? null;
        const dataAvailability: BlackBoxDataAvailability = input.dataAvailability ?? 'observed';
        db.prepare(
          `INSERT INTO time_machine_events (
             id, occurred_at, recorded_at, category, event_type, source, title, detail, severity,
             correlation_id, dedupe_key, data_availability, metadata_json
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          input.occurredAt,
          recordedAt,
          input.category,
          eventType,
          input.source,
          input.title,
          input.detail,
          input.severity,
          correlationId,
          dedupeKey,
          dataAvailability,
          JSON.stringify(input.metadata ?? {})
        );
        return {
          ...input,
          id,
          recordedAt,
          eventType,
          correlationId,
          dedupeKey,
          dataAvailability,
        };
      },
      listEvents(options = {}) {
        const safeLimit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 150)));
        const sinceIso = options.sinceIso ?? null;
        const category = options.category ?? 'all';
        const where: string[] = [];
        const args: unknown[] = [];
        if (sinceIso) {
          where.push('occurred_at >= ?');
          args.push(sinceIso);
        }
        if (category && category !== 'all') {
          where.push('category = ?');
          args.push(category);
        }
        const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
        args.push(safeLimit);
        const rows = db
          .prepare(
            `SELECT id, occurred_at, recorded_at, category, event_type, source, title, detail, severity,
                    correlation_id, dedupe_key, data_availability, metadata_json
             FROM time_machine_events
             ${whereSql}
             ORDER BY occurred_at DESC
             LIMIT ?`
          )
          .all(...args) as Array<{
          id: string;
          occurred_at: string;
          recorded_at: string | null;
          category: TimeMachineEventCategory;
          event_type: string | null;
          source: string;
          title: string;
          detail: string;
          severity: TimeMachineEventSeverity;
          correlation_id: string | null;
          dedupe_key: string | null;
          data_availability: BlackBoxDataAvailability | null;
          metadata_json: string;
        }>;
        return rows.map((r) => {
          let metadata: Record<string, unknown> = {};
          try {
            const parsed = JSON.parse(r.metadata_json) as unknown;
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              metadata = parsed as Record<string, unknown>;
            }
          } catch {
            metadata = {};
          }
          return {
            id: r.id,
            occurredAt: r.occurred_at,
            recordedAt: r.recorded_at ?? r.occurred_at,
            category: r.category,
            eventType: r.event_type ?? 'general',
            source: r.source,
            title: r.title,
            detail: r.detail,
            severity: r.severity,
            correlationId: r.correlation_id ?? null,
            dedupeKey: r.dedupe_key ?? null,
            dataAvailability: r.data_availability ?? 'observed',
            metadata,
          };
        });
      },
      countEvents() {
        const row = db.prepare('SELECT COUNT(*) AS cnt FROM time_machine_events').get() as { cnt: number };
        return row?.cnt ?? 0;
      },
      prune(configOverride) {
        const cfg = configOverride ?? this.getConfig();
        const cutoffIso = new Date(Date.now() - cfg.maxAgeDays * 86_400_000).toISOString();
        const pinnedIds = collectPinnedEventIds(db);
        const tx = db.transaction(() => {
          db.prepare('DELETE FROM time_machine_snapshots WHERE captured_at < ?').run(cutoffIso);
          if (pinnedIds.size === 0) {
            db.prepare('DELETE FROM time_machine_events WHERE occurred_at < ?').run(cutoffIso);
            db.prepare(
              `DELETE FROM time_machine_events
               WHERE id NOT IN (
                 SELECT id FROM time_machine_events ORDER BY occurred_at DESC LIMIT ?
               )`
            ).run(cfg.maxEvents);
          } else {
            const pinnedArray = Array.from(pinnedIds);
            const placeholders = pinnedArray.map(() => '?').join(', ');
            db.prepare(
              `DELETE FROM time_machine_events WHERE occurred_at < ? AND id NOT IN (${placeholders})`
            ).run(cutoffIso, ...pinnedArray);
            db.prepare(
              `DELETE FROM time_machine_events
               WHERE id NOT IN (
                 SELECT id FROM time_machine_events ORDER BY occurred_at DESC LIMIT ?
               )
               AND id NOT IN (${placeholders})`
            ).run(cfg.maxEvents, ...pinnedArray);
          }
          db.prepare(
            `DELETE FROM time_machine_snapshots
             WHERE id NOT IN (
               SELECT id FROM time_machine_snapshots ORDER BY captured_at DESC LIMIT ?
             )`
          ).run(cfg.maxSnapshots);
        });
        tx();
      },
      clearAll() {
        const tx = db.transaction(() => {
          db.prepare('DELETE FROM time_machine_snapshots').run();
          db.prepare('DELETE FROM time_machine_events').run();
        });
        tx();
      },
    },
    blackBox: {
      queryEvents(request = {}) {
        const safeLimit = Math.max(1, Math.min(500, Math.floor(request.limit ?? 100)));
        const safeOffset = Math.max(0, Math.floor(request.offset ?? 0));
        const where: string[] = [];
        const args: unknown[] = [];

        if (request.startAt) {
          where.push('occurred_at >= ?');
          args.push(request.startAt);
        }
        if (request.endAt) {
          where.push('occurred_at <= ?');
          args.push(request.endAt);
        }
        if (Array.isArray(request.categories) && request.categories.length > 0) {
          const placeholders = request.categories.map(() => '?').join(', ');
          where.push(`category IN (${placeholders})`);
          args.push(...request.categories);
        }
        if (Array.isArray(request.severities) && request.severities.length > 0) {
          const placeholders = request.severities.map(() => '?').join(', ');
          where.push(`severity IN (${placeholders})`);
          args.push(...request.severities);
        }
        if (request.source && request.source.trim().length > 0) {
          where.push('LOWER(source) = LOWER(?)');
          args.push(request.source.trim());
        }
        if (request.correlationId && request.correlationId.trim().length > 0) {
          where.push('correlation_id = ?');
          args.push(request.correlationId.trim());
        }
        if (request.search && request.search.trim().length > 0) {
          const escaped = request.search.trim().replace(/[\\%_]/g, '\\$&');
          const pattern = `%${escaped}%`;
          where.push(
            "(title LIKE ? ESCAPE '\\' OR detail LIKE ? ESCAPE '\\' OR source LIKE ? ESCAPE '\\' OR event_type LIKE ? ESCAPE '\\' OR metadata_json LIKE ? ESCAPE '\\')"
          );
          args.push(pattern, pattern, pattern, pattern, pattern);
        }

        const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
        const countRow = db
          .prepare(`SELECT COUNT(*) AS cnt FROM time_machine_events ${whereSql}`)
          .get(...args) as { cnt: number };

        const rows = db
          .prepare(
            `SELECT id, occurred_at, recorded_at, category, event_type, source, title, detail, severity,
                    correlation_id, dedupe_key, data_availability, metadata_json
             FROM time_machine_events
             ${whereSql}
             ORDER BY occurred_at DESC, recorded_at DESC
             LIMIT ? OFFSET ?`
          )
          .all(...args, safeLimit, safeOffset) as RawEventRow[];

        return {
          events: rows.map(mapEventRow),
          totalMatchingEvents: countRow?.cnt ?? 0,
        };
      },
      getEventById(eventId) {
        const row = db
          .prepare(
            `SELECT id, occurred_at, recorded_at, category, event_type, source, title, detail, severity,
                    correlation_id, dedupe_key, data_availability, metadata_json
             FROM time_machine_events WHERE id = ?`
          )
          .get(eventId) as RawEventRow | undefined;
        return row ? mapEventRow(row) : null;
      },
      listRelatedEvents(params) {
        const safeLimit = Math.max(1, Math.min(50, Math.floor(params.limit ?? 20)));
        const windowMs = Math.max(30_000, Math.min(3_600_000, params.windowMs ?? 120_000));
        const anchorMs = Date.parse(params.occurredAt);
        const startIso = new Date((Number.isFinite(anchorMs) ? anchorMs : Date.now()) - windowMs).toISOString();
        const endIso = new Date((Number.isFinite(anchorMs) ? anchorMs : Date.now()) + windowMs).toISOString();

        const rows = params.correlationId
          ? (db
              .prepare(
                `SELECT id, occurred_at, recorded_at, category, event_type, source, title, detail, severity,
                        correlation_id, dedupe_key, data_availability, metadata_json
                 FROM time_machine_events
                 WHERE id != ? AND (correlation_id = ? OR (occurred_at >= ? AND occurred_at <= ?))
                 ORDER BY occurred_at ASC
                 LIMIT ?`
              )
              .all(params.excludeId, params.correlationId, startIso, endIso, safeLimit) as RawEventRow[])
          : (db
              .prepare(
                `SELECT id, occurred_at, recorded_at, category, event_type, source, title, detail, severity,
                        correlation_id, dedupe_key, data_availability, metadata_json
                 FROM time_machine_events
                 WHERE id != ? AND occurred_at >= ? AND occurred_at <= ?
                 ORDER BY occurred_at ASC
                 LIMIT ?`
              )
              .all(params.excludeId, startIso, endIso, safeLimit) as RawEventRow[]);

        return rows.map(mapEventRow);
      },
      getOverviewStats() {
        const eventAgg = db
          .prepare(
            `SELECT COUNT(*) AS cnt,
                    MIN(occurred_at) AS earliest,
                    MAX(occurred_at) AS latest,
                    COALESCE(SUM(LENGTH(id) + LENGTH(occurred_at) + LENGTH(COALESCE(recorded_at, '')) + LENGTH(category) + LENGTH(COALESCE(event_type, '')) + LENGTH(source) + LENGTH(title) + LENGTH(detail) + LENGTH(severity) + LENGTH(COALESCE(correlation_id, '')) + LENGTH(metadata_json)), 0) AS bytes
             FROM time_machine_events`
          )
          .get() as { cnt: number; earliest: string | null; latest: string | null; bytes: number };
        const snapAgg = db
          .prepare(
            `SELECT COUNT(*) AS cnt,
                    MIN(captured_at) AS earliest,
                    MAX(captured_at) AS latest,
                    COALESCE(SUM(LENGTH(id) + LENGTH(captured_at) + LENGTH(COALESCE(storage_volume, '')) + LENGTH(metadata_json) + 64), 0) AS bytes
             FROM time_machine_snapshots`
          )
          .get() as { cnt: number; earliest: string | null; latest: string | null; bytes: number };
        const sessAgg = db
          .prepare(
            `SELECT COUNT(*) AS cnt,
                    COALESCE(SUM(LENGTH(id) + LENGTH(title) + LENGTH(notes) + LENGTH(start_at) + LENGTH(end_at) + LENGTH(event_ids_json) + LENGTH(filters_json)), 0) AS bytes
             FROM black_box_sessions`
          )
          .get() as { cnt: number; bytes: number };
        const cats = db
          .prepare(
            `SELECT category, COUNT(*) AS cnt FROM time_machine_events GROUP BY category ORDER BY cnt DESC`
          )
          .all() as Array<{ category: BlackBoxEventCategory; cnt: number }>;

        return {
          totalEvents: eventAgg?.cnt ?? 0,
          totalSnapshots: snapAgg?.cnt ?? 0,
          totalSessions: sessAgg?.cnt ?? 0,
          earliestEventAt: eventAgg?.earliest ?? null,
          latestEventAt: eventAgg?.latest ?? null,
          earliestSnapshotAt: snapAgg?.earliest ?? null,
          latestSnapshotAt: snapAgg?.latest ?? null,
          storageBytes: (eventAgg?.bytes ?? 0) + (snapAgg?.bytes ?? 0) + (sessAgg?.bytes ?? 0),
          categoryBreakdown: cats.map((c) => ({ category: c.category, count: c.cnt })),
        };
      },
      getPinnedEventIds() {
        return collectPinnedEventIds(db);
      },
      listSessions() {
        const rows = db
          .prepare(
            `SELECT id, title, notes, start_at, end_at, event_ids_json, filters_json, created_at, updated_at
             FROM black_box_sessions ORDER BY updated_at DESC`
          )
          .all() as RawSessionRow[];
        return rows.map(mapSessionRow);
      },
      getSession(id) {
        const row = db
          .prepare(
            `SELECT id, title, notes, start_at, end_at, event_ids_json, filters_json, created_at, updated_at
             FROM black_box_sessions WHERE id = ?`
          )
          .get(id) as RawSessionRow | undefined;
        return row ? mapSessionRow(row) : null;
      },
      createSession(input) {
        const id = makeId();
        const ts = now();
        const filters = input.filters ?? {};
        const eventIds = Array.from(new Set(input.eventIds)).slice(0, 100);
        db.prepare(
          `INSERT INTO black_box_sessions (id, title, notes, start_at, end_at, event_ids_json, filters_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          input.title,
          input.notes,
          input.startAt,
          input.endAt,
          JSON.stringify(eventIds),
          JSON.stringify(filters),
          ts,
          ts
        );
        return {
          id,
          title: input.title,
          notes: input.notes,
          startAt: input.startAt,
          endAt: input.endAt,
          eventIds,
          filters,
          createdAt: ts,
          updatedAt: ts,
        };
      },
      updateSession(input) {
        const existing = db
          .prepare(
            `SELECT id, title, notes, start_at, end_at, event_ids_json, filters_json, created_at, updated_at
             FROM black_box_sessions WHERE id = ?`
          )
          .get(input.id) as RawSessionRow | undefined;
        if (!existing) throw new Error('Investigation session not found');
        const current = mapSessionRow(existing);
        const ts = now();
        const nextTitle = input.title ?? current.title;
        const nextNotes = input.notes ?? current.notes;
        const nextStart = input.startAt ?? current.startAt;
        const nextEnd = input.endAt ?? current.endAt;
        const nextEventIds =
          input.eventIds !== undefined
            ? Array.from(new Set(input.eventIds)).slice(0, 100)
            : current.eventIds;
        const nextFilters = input.filters !== undefined ? input.filters : current.filters;

        db.prepare(
          `UPDATE black_box_sessions
           SET title = ?, notes = ?, start_at = ?, end_at = ?, event_ids_json = ?, filters_json = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          nextTitle,
          nextNotes,
          nextStart,
          nextEnd,
          JSON.stringify(nextEventIds),
          JSON.stringify(nextFilters),
          ts,
          input.id
        );
        return {
          id: current.id,
          title: nextTitle,
          notes: nextNotes,
          startAt: nextStart,
          endAt: nextEnd,
          eventIds: nextEventIds,
          filters: nextFilters,
          createdAt: current.createdAt,
          updatedAt: ts,
        };
      },
      deleteSession(id) {
        db.prepare('DELETE FROM black_box_sessions WHERE id = ?').run(id);
      },
      clearHistory(preserveSessions) {
        const tx = db.transaction(() => {
          db.prepare('DELETE FROM time_machine_snapshots').run();
          db.prepare('DELETE FROM time_machine_events').run();
          if (!preserveSessions) {
            db.prepare('DELETE FROM black_box_sessions').run();
          }
        });
        tx();
      },
    },
    commandArchitect: {
      savePlan(plan) {
        db.prepare(
          `INSERT INTO command_plans (id, title, intention, summary, source_mode, status, plan_json, created_at, updated_at, executed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             title = excluded.title,
             intention = excluded.intention,
             summary = excluded.summary,
             source_mode = excluded.source_mode,
             status = excluded.status,
             plan_json = excluded.plan_json,
             updated_at = excluded.updated_at,
             executed_at = excluded.executed_at`
        ).run(
          plan.id,
          plan.title,
          plan.intention,
          plan.summary,
          plan.sourceMode,
          plan.status,
          JSON.stringify({ steps: plan.steps, warnings: plan.warnings }),
          plan.createdAt,
          plan.updatedAt,
          plan.executedAt
        );
        return plan;
      },
      getPlan(planId) {
        const row = db
          .prepare(
            'SELECT id, title, intention, summary, source_mode, status, plan_json, created_at, updated_at, executed_at FROM command_plans WHERE id = ?'
          )
          .get(planId) as
          | {
              id: string;
              title: string;
              intention: string;
              summary: string;
              source_mode: CommandPlanRecord['sourceMode'];
              status: CommandPlanRecord['status'];
              plan_json: string;
              created_at: string;
              updated_at: string;
              executed_at: string | null;
            }
          | undefined;
        if (!row) return null;
        try {
          const parsed = JSON.parse(row.plan_json) as { steps?: CommandPlanStep[]; warnings?: string[] };
          return {
            id: row.id,
            title: row.title,
            intention: row.intention,
            summary: row.summary,
            sourceMode: row.source_mode,
            status: row.status,
            steps: Array.isArray(parsed.steps) ? parsed.steps : [],
            warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            executedAt: row.executed_at,
          };
        } catch {
          return null;
        }
      },
      listPlans(limit = 30) {
        const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
        const rows = db
          .prepare(
            'SELECT id, title, intention, summary, source_mode, status, plan_json, created_at, updated_at, executed_at FROM command_plans ORDER BY updated_at DESC LIMIT ?'
          )
          .all(safeLimit) as Array<{
          id: string;
          title: string;
          intention: string;
          summary: string;
          source_mode: CommandPlanRecord['sourceMode'];
          status: CommandPlanRecord['status'];
          plan_json: string;
          created_at: string;
          updated_at: string;
          executed_at: string | null;
        }>;
        const plans: CommandPlanRecord[] = [];
        for (const row of rows) {
          try {
            const parsed = JSON.parse(row.plan_json) as { steps?: CommandPlanStep[]; warnings?: string[] };
            plans.push({
              id: row.id,
              title: row.title,
              intention: row.intention,
              summary: row.summary,
              sourceMode: row.source_mode,
              status: row.status,
              steps: Array.isArray(parsed.steps) ? parsed.steps : [],
              warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
              createdAt: row.created_at,
              updatedAt: row.updated_at,
              executedAt: row.executed_at,
            });
          } catch {
            // Skip malformed row safely
          }
        }
        return plans;
      },
      deletePlan(planId) {
        db.prepare('DELETE FROM command_plans WHERE id = ?').run(planId);
      },
      recordExecution(execution) {
        db.prepare(
          `INSERT INTO command_executions (
            id, plan_id, status, started_at, completed_at, steps_total, steps_succeeded, steps_skipped, steps_failed, result_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          execution.id,
          execution.planId,
          execution.status,
          execution.startedAt,
          execution.completedAt,
          execution.stepsTotal,
          execution.stepsSucceeded,
          execution.stepsSkipped,
          execution.stepsFailed,
          JSON.stringify(execution.stepResults)
        );
        return execution;
      },
      listExecutions(limit = 40) {
        const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
        const rows = db
          .prepare(
            `SELECT id, plan_id, status, started_at, completed_at, steps_total, steps_succeeded, steps_skipped, steps_failed, result_json
             FROM command_executions ORDER BY started_at DESC LIMIT ?`
          )
          .all(safeLimit) as Array<{
          id: string;
          plan_id: string;
          status: CommandExecutionRecord['status'];
          started_at: string;
          completed_at: string;
          steps_total: number;
          steps_succeeded: number;
          steps_skipped: number;
          steps_failed: number;
          result_json: string;
        }>;
        return rows.map((r) => {
          let stepResults: CommandStepExecutionResult[] = [];
          try {
            const parsed = JSON.parse(r.result_json) as unknown;
            if (Array.isArray(parsed)) stepResults = parsed as CommandStepExecutionResult[];
          } catch {
            stepResults = [];
          }
          return {
            id: r.id,
            planId: r.plan_id,
            status: r.status,
            startedAt: r.started_at,
            completedAt: r.completed_at,
            stepsTotal: r.steps_total,
            stepsSucceeded: r.steps_succeeded,
            stepsSkipped: r.steps_skipped,
            stepsFailed: r.steps_failed,
            stepResults,
          };
        });
      },
    },
    automation: {
      listWorkflows() {
        const rows = db
          .prepare(
            `SELECT id, name, description, enabled, trigger_type, trigger_config_json, actions_json, last_run_at, last_status, next_run_at, created_at, updated_at
             FROM automation_workflows ORDER BY updated_at DESC`
          )
          .all() as Array<{
          id: string;
          name: string;
          description: string;
          enabled: number;
          trigger_type: AutomationTriggerType;
          trigger_config_json: string;
          actions_json: string;
          last_run_at: string | null;
          last_status: AutomationWorkflowRecord['lastStatus'];
          next_run_at: string | null;
          created_at: string;
          updated_at: string;
        }>;
        return rows.map((r) => {
          let triggerConfig: AutomationTriggerConfig = {};
          let actions: AutomationActionBinding[] = [];
          try {
            triggerConfig = JSON.parse(r.trigger_config_json) as AutomationTriggerConfig;
          } catch {
            triggerConfig = {};
          }
          try {
            const parsed = JSON.parse(r.actions_json) as unknown;
            if (Array.isArray(parsed)) actions = parsed as AutomationActionBinding[];
          } catch {
            actions = [];
          }
          const requiresManualApproval = actions.some(
            (a) => a.riskTier === 'destructive' || a.riskTier === 'sensitive'
          );
          return {
            id: r.id,
            name: r.name,
            description: r.description,
            enabled: r.enabled === 1,
            triggerType: r.trigger_type,
            triggerConfig,
            actions,
            requiresManualApproval,
            lastRunAt: r.last_run_at,
            lastStatus: r.last_status,
            nextRunAt: r.next_run_at,
            createdAt: r.created_at,
            updatedAt: r.updated_at,
          };
        });
      },
      getWorkflow(id) {
        return this.listWorkflows().find((w) => w.id === id) ?? null;
      },
      upsertWorkflow(workflow) {
        db.prepare(
          `INSERT INTO automation_workflows (
            id, name, description, enabled, trigger_type, trigger_config_json, actions_json,
            last_run_at, last_status, next_run_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            description = excluded.description,
            enabled = excluded.enabled,
            trigger_type = excluded.trigger_type,
            trigger_config_json = excluded.trigger_config_json,
            actions_json = excluded.actions_json,
            last_run_at = excluded.last_run_at,
            last_status = excluded.last_status,
            next_run_at = excluded.next_run_at,
            updated_at = excluded.updated_at`
        ).run(
          workflow.id,
          workflow.name,
          workflow.description,
          workflow.enabled ? 1 : 0,
          workflow.triggerType,
          JSON.stringify(workflow.triggerConfig ?? {}),
          JSON.stringify(workflow.actions ?? []),
          workflow.lastRunAt,
          workflow.lastStatus,
          workflow.nextRunAt,
          workflow.createdAt,
          workflow.updatedAt
        );
        return workflow;
      },
      deleteWorkflow(id) {
        db.prepare('DELETE FROM automation_workflows WHERE id = ?').run(id);
      },
      appendRun(run) {
        db.prepare(
          `INSERT INTO automation_runs (
            id, workflow_id, workflow_name, trigger_source, status, started_at, completed_at, summary, details_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          run.id,
          run.workflowId,
          run.workflowName,
          run.triggerSource,
          run.status,
          run.startedAt,
          run.completedAt,
          run.summary,
          JSON.stringify(run.stepResults ?? [])
        );
        return run;
      },
      getRun(runId) {
        const row = db
          .prepare(
            `SELECT id, workflow_id, workflow_name, trigger_source, status, started_at, completed_at, summary, details_json
             FROM automation_runs WHERE id = ?`
          )
          .get(runId) as
          | {
              id: string;
              workflow_id: string;
              workflow_name: string;
              trigger_source: AutomationRunRecord['triggerSource'];
              status: AutomationRunRecord['status'];
              started_at: string;
              completed_at: string;
              summary: string;
              details_json: string;
            }
          | undefined;
        if (!row) return null;
        let stepResults: CommandStepExecutionResult[] = [];
        try {
          const parsed = JSON.parse(row.details_json) as unknown;
          if (Array.isArray(parsed)) stepResults = parsed as CommandStepExecutionResult[];
        } catch {
          stepResults = [];
        }
        return {
          id: row.id,
          workflowId: row.workflow_id,
          workflowName: row.workflow_name,
          triggerSource: row.trigger_source,
          status: row.status,
          startedAt: row.started_at,
          completedAt: row.completed_at,
          summary: row.summary,
          stepResults,
        };
      },
      updateRun(run) {
        db.prepare(
          `UPDATE automation_runs
           SET trigger_source = ?, status = ?, completed_at = ?, summary = ?, details_json = ?
           WHERE id = ?`
        ).run(
          run.triggerSource,
          run.status,
          run.completedAt,
          run.summary,
          JSON.stringify(run.stepResults ?? []),
          run.id
        );
        return run;
      },
      listRuns(limit = 60) {
        const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
        const rows = db
          .prepare(
            `SELECT id, workflow_id, workflow_name, trigger_source, status, started_at, completed_at, summary, details_json
             FROM automation_runs ORDER BY started_at DESC LIMIT ?`
          )
          .all(safeLimit) as Array<{
          id: string;
          workflow_id: string;
          workflow_name: string;
          trigger_source: AutomationRunRecord['triggerSource'];
          status: AutomationRunRecord['status'];
          started_at: string;
          completed_at: string;
          summary: string;
          details_json: string;
        }>;
        return rows.map((r) => {
          let stepResults: CommandStepExecutionResult[] = [];
          try {
            const parsed = JSON.parse(r.details_json) as unknown;
            if (Array.isArray(parsed)) stepResults = parsed as CommandStepExecutionResult[];
          } catch {
            stepResults = [];
          }
          return {
            id: r.id,
            workflowId: r.workflow_id,
            workflowName: r.workflow_name,
            triggerSource: r.trigger_source,
            status: r.status,
            startedAt: r.started_at,
            completedAt: r.completed_at,
            summary: r.summary,
            stepResults,
          };
        });
      },
    },
    simulationChamber: {
      saveScenario(scenario) {
        db.prepare(
          `INSERT INTO simulation_scenarios (
            id, title, description, scenario_type, model_version, inputs_json, baseline_json, results_json, is_saved, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            title = excluded.title,
            description = excluded.description,
            scenario_type = excluded.scenario_type,
            model_version = excluded.model_version,
            inputs_json = excluded.inputs_json,
            baseline_json = excluded.baseline_json,
            results_json = excluded.results_json,
            is_saved = excluded.is_saved,
            updated_at = excluded.updated_at`
        ).run(
          scenario.id,
          scenario.title,
          scenario.description,
          scenario.scenarioType,
          scenario.modelVersion,
          JSON.stringify(scenario.inputs),
          JSON.stringify(scenario.baseline),
          JSON.stringify(scenario.results),
          scenario.isSaved ? 1 : 0,
          scenario.createdAt,
          scenario.updatedAt
        );
        return scenario;
      },
      getScenario(id) {
        const row = db
          .prepare(
            `SELECT id, title, description, scenario_type, model_version, inputs_json, baseline_json, results_json, is_saved, created_at, updated_at
             FROM simulation_scenarios WHERE id = ?`
          )
          .get(id) as RawSimulationScenarioRow | undefined;
        return row ? mapSimulationScenarioRow(row) : null;
      },
      listScenarios(limit = 60) {
        const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
        const rows = db
          .prepare(
            `SELECT id, title, description, scenario_type, model_version, inputs_json, baseline_json, results_json, is_saved, created_at, updated_at
             FROM simulation_scenarios ORDER BY updated_at DESC LIMIT ?`
          )
          .all(safeLimit) as RawSimulationScenarioRow[];
        return rows.map(mapSimulationScenarioRow);
      },
      updateScenario(input) {
        const current = this.getScenario(input.id);
        if (!current) {
          throw new Error(`Simulation scenario not found: ${input.id}`);
        }
        const ts = now();
        const nextTitle = input.title !== undefined ? input.title.trim() : current.title;
        const nextDescription =
          input.description !== undefined ? input.description.trim() : current.description;
        db.prepare(
          `UPDATE simulation_scenarios
           SET title = ?, description = ?, updated_at = ?
           WHERE id = ?`
        ).run(nextTitle, nextDescription, ts, input.id);
        return {
          ...current,
          title: nextTitle,
          description: nextDescription,
          updatedAt: ts,
        };
      },
      deleteScenario(id) {
        db.prepare('DELETE FROM simulation_scenarios WHERE id = ?').run(id);
      },
      clearScenarios() {
        db.prepare('DELETE FROM simulation_scenarios').run();
      },
    },
    close() {
      db.close();
    },
  };
}

interface RawEventRow {
  id: string;
  occurred_at: string;
  recorded_at: string | null;
  category: TimeMachineEventCategory;
  event_type: string | null;
  source: string;
  title: string;
  detail: string;
  severity: TimeMachineEventSeverity;
  correlation_id: string | null;
  dedupe_key: string | null;
  data_availability: BlackBoxDataAvailability | null;
  metadata_json: string;
}

function mapEventRow(r: RawEventRow): BlackBoxEventRecord {
  let metadata: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(r.metadata_json) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      metadata = parsed as Record<string, unknown>;
    }
  } catch {
    metadata = {};
  }
  return {
    id: r.id,
    occurredAt: r.occurred_at,
    recordedAt: r.recorded_at ?? r.occurred_at,
    category: r.category,
    eventType: r.event_type ?? 'general',
    source: r.source,
    title: r.title,
    detail: r.detail,
    severity: r.severity,
    correlationId: r.correlation_id ?? null,
    dedupeKey: r.dedupe_key ?? null,
    dataAvailability: r.data_availability ?? 'observed',
    metadata,
  };
}

interface RawSessionRow {
  id: string;
  title: string;
  notes: string;
  start_at: string;
  end_at: string;
  event_ids_json: string;
  filters_json: string;
  created_at: string;
  updated_at: string;
}

function mapSessionRow(r: RawSessionRow): BlackBoxSessionRecord {
  let eventIds: string[] = [];
  let filters: BlackBoxSessionFilters = {};
  try {
    const parsed = JSON.parse(r.event_ids_json) as unknown;
    if (Array.isArray(parsed)) {
      eventIds = parsed.filter((id): id is string => typeof id === 'string');
    }
  } catch {
    eventIds = [];
  }
  try {
    const parsed = JSON.parse(r.filters_json) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      filters = parsed as BlackBoxSessionFilters;
    }
  } catch {
    filters = {};
  }
  return {
    id: r.id,
    title: r.title,
    notes: r.notes,
    startAt: r.start_at,
    endAt: r.end_at,
    eventIds,
    filters,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function collectPinnedEventIds(db: Database.Database): Set<string> {
  const pinned = new Set<string>();
  try {
    const rows = db.prepare('SELECT event_ids_json FROM black_box_sessions').all() as Array<{
      event_ids_json: string;
    }>;
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.event_ids_json) as unknown;
        if (Array.isArray(parsed)) {
          for (const id of parsed) {
            if (typeof id === 'string' && id.length > 0) pinned.add(id);
          }
        }
      } catch {
        // Ignore malformed session row safely
      }
    }
  } catch {
    // Table may not exist on partial setup
  }
  return pinned;
}

interface RawSimulationScenarioRow {
  id: string;
  title: string;
  description: string;
  scenario_type: SimulationScenarioRecord['scenarioType'];
  model_version: string;
  inputs_json: string;
  baseline_json: string;
  results_json: string;
  is_saved: number;
  created_at: string;
  updated_at: string;
}

function mapSimulationScenarioRow(r: RawSimulationScenarioRow): SimulationScenarioRecord {
  let inputs: SimulationScenarioRecord['inputs'] = { scenarioType: r.scenario_type };
  try {
    const parsed = JSON.parse(r.inputs_json) as unknown;
    if (parsed && typeof parsed === 'object') inputs = parsed as SimulationScenarioRecord['inputs'];
  } catch {
    inputs = { scenarioType: r.scenario_type };
  }

  let baseline: SimulationScenarioRecord['baseline'] = {} as SimulationScenarioRecord['baseline'];
  try {
    const parsed = JSON.parse(r.baseline_json) as unknown;
    if (parsed && typeof parsed === 'object') baseline = parsed as SimulationScenarioRecord['baseline'];
  } catch {
    baseline = {} as SimulationScenarioRecord['baseline'];
  }

  let results: SimulationScenarioRecord['results'] = {} as SimulationScenarioRecord['results'];
  try {
    const parsed = JSON.parse(r.results_json) as unknown;
    if (parsed && typeof parsed === 'object') results = parsed as SimulationScenarioRecord['results'];
  } catch {
    results = {} as SimulationScenarioRecord['results'];
  }

  return {
    id: r.id,
    title: r.title,
    description: r.description,
    scenarioType: r.scenario_type,
    modelVersion: r.model_version,
    inputs,
    baseline,
    results,
    isSaved: r.is_saved === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
