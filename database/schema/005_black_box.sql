-- ORACLE Phase 5 Extension: Black Box Investigation Sessions & Enhanced Event Indexing
-- Preserves all Phase 1-5 user data and extends time_machine_events cleanly.

CREATE TABLE IF NOT EXISTS black_box_sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  notes TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  event_ids_json TEXT NOT NULL,
  filters_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_black_box_sessions_updated
  ON black_box_sessions(updated_at DESC);
