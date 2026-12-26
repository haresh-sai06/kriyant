-- Drop Phase 03 ingestion tables. Does not drop samples or Phase 02 tables.
-- Lease and heartbeat columns added to existing tables are left in place.

DROP TABLE IF EXISTS v1.ingest_cursors;
DROP TABLE IF EXISTS v1.telemetry_quarantine;
DROP TABLE IF EXISTS v1.sample_extensions;
