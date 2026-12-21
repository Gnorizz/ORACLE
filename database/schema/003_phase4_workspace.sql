-- ORACLE Phase 4 Workspace SQLite Schema (Migration v3)
-- Note: Existing notes/tasks columns are safely extended by migrations/index.ts via PRAGMA table_info checks.
-- Existing conversations and conversation_messages tables are reused without duplication.

CREATE TABLE IF NOT EXISTS focus_sessions (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  target_duration_sec INTEGER NOT NULL,
  actual_duration_sec INTEGER NOT NULL,
  status TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_focus_sessions_started_at
  ON focus_sessions(started_at DESC);

CREATE INDEX IF NOT EXISTS idx_focus_sessions_status_mode
  ON focus_sessions(status, mode);

CREATE TABLE IF NOT EXISTS workspace_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  config_json TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_workspace_presets_default_updated
  ON workspace_presets(is_default DESC, updated_at DESC);
