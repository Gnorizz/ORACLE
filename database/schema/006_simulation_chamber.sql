-- ORACLE Phase 5 Extension: Simulation Chamber Persistence
-- Stores non-executing hypothetical what-if scenarios, baseline references, calculated results, and assumptions.

CREATE TABLE IF NOT EXISTS simulation_scenarios (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  scenario_type TEXT NOT NULL,
  model_version TEXT NOT NULL,
  inputs_json TEXT NOT NULL,
  baseline_json TEXT NOT NULL,
  results_json TEXT NOT NULL,
  is_saved INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_simulation_scenarios_updated
  ON simulation_scenarios(updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_simulation_scenarios_type
  ON simulation_scenarios(scenario_type, updated_at DESC);
