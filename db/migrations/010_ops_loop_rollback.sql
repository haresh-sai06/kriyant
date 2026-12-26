-- Roll back Phase 10 loop tables only.
DROP TABLE IF EXISTS v1.ops_ingest_counters;
DROP TABLE IF EXISTS v1.ops_worker_heartbeats;
DROP TABLE IF EXISTS v1.ops_eval_claims;
