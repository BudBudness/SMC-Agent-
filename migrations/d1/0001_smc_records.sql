-- Canonical Henryz SMC persistence on Cloudflare D1.
-- One append/update record envelope preserves source JSON during migration.
CREATE TABLE IF NOT EXISTS smc_records (
  id TEXT PRIMARY KEY NOT NULL,
  resource TEXT NOT NULL CHECK (resource IN ('runs','reports','hypotheses','evidence')),
  run_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  payload_json TEXT NOT NULL CHECK (json_valid(payload_json))
);
CREATE INDEX IF NOT EXISTS idx_smc_records_resource_created
  ON smc_records(resource, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_smc_records_run_id
  ON smc_records(run_id);
