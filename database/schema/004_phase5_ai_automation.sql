-- ORACLE Phase 5: AI & Automation Schema (v4)

CREATE TABLE IF NOT EXISTS time_machine_snapshots (
  id TEXT PRIMARY KEY,
  captured_at TEXT NOT NULL,
  cpu_usage_percent REAL,
  memory_used_bytes REAL,
  memory_total_bytes REAL,
  memory_usage_percent REAL,
  storage_volume TEXT,
  storage_used_bytes REAL,
  storage_total_bytes REAL,
  storage_usage_percent REAL,
  network_rx_bps REAL,
  network_tx_bps REAL,
  uptime_seconds REAL,
  alert_count INTEGER NOT NULL DEFAULT 0,
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_tm_snapshots_captured_at
  ON time_machine_snapshots(captured_at DESC);

CREATE TABLE IF NOT EXISTS time_machine_events (
  id TEXT PRIMARY KEY,
  occurred_at TEXT NOT NULL,
  category TEXT NOT NULL,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  detail TEXT NOT NULL,
  severity TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}'
);

CREATE INDEX IF NOT EXISTS idx_tm_events_occurred_at
  ON time_machine_events(occurred_at DESC);

CREATE TABLE IF NOT EXISTS time_machine_config (
  key TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS command_plans (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  intention TEXT NOT NULL,
  summary TEXT NOT NULL,
  source_mode TEXT NOT NULL,
  status TEXT NOT NULL,
  plan_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  executed_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_command_plans_updated
  ON command_plans(updated_at DESC);

CREATE TABLE IF NOT EXISTS command_executions (
  id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  steps_total INTEGER NOT NULL,
  steps_succeeded INTEGER NOT NULL,
  steps_skipped INTEGER NOT NULL,
  steps_failed INTEGER NOT NULL,
  result_json TEXT NOT NULL,
  FOREIGN KEY (plan_id) REFERENCES command_plans(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_command_executions_started
  ON command_executions(started_at DESC);

CREATE TABLE IF NOT EXISTS automation_workflows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  trigger_type TEXT NOT NULL,
  trigger_config_json TEXT NOT NULL DEFAULT '{}',
  actions_json TEXT NOT NULL DEFAULT '[]',
  last_run_at TEXT,
  last_status TEXT NOT NULL DEFAULT 'never',
  next_run_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_automation_workflows_updated
  ON automation_workflows(updated_at DESC);

CREATE TABLE IF NOT EXISTS automation_runs (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  workflow_name TEXT NOT NULL,
  trigger_source TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL,
  summary TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '[]',
  FOREIGN KEY (workflow_id) REFERENCES automation_workflows(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_automation_runs_started
  ON automation_runs(started_at DESC);
