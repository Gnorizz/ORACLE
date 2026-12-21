-- ORACLE Phase 3 PC Management SQLite Schema (Migration v2)
-- Extends oracle.db without altering existing Phase 1 / Phase 2 tables.

CREATE TABLE IF NOT EXISTS quick_action_preferences (
  action_id TEXT PRIMARY KEY,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_used_at TEXT,
  use_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quick_action_prefs_order
  ON quick_action_preferences(is_favorite DESC, sort_order ASC);

CREATE TABLE IF NOT EXISTS maintenance_history (
  id TEXT PRIMARY KEY,
  action_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  items_affected INTEGER NOT NULL DEFAULT 0,
  bytes_before INTEGER NOT NULL DEFAULT 0,
  bytes_after INTEGER NOT NULL DEFAULT 0,
  bytes_reclaimed INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_maintenance_history_created_at
  ON maintenance_history(created_at DESC);

CREATE TABLE IF NOT EXISTS startup_backups (
  entry_id TEXT PRIMARY KEY,
  original_name TEXT NOT NULL,
  original_location TEXT NOT NULL,
  original_value TEXT NOT NULL,
  scope TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  disabled_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_startup_backups_updated_at
  ON startup_backups(updated_at DESC);
