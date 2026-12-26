-- Non-destructive rollback for Phase 02 extension tables.
-- Drops operations tables only. Does not delete v1.sites, assets, signals,
-- samples, limits, incidents, tickets, handovers, audit, or other 001 tables.
-- Disable without dropping data: set connections.status = 'disabled' and
-- cancel queued ops_jobs (app.v1.ops.migrate.disable_ops).

DROP TABLE IF EXISTS v1.signal_bindings;
DROP TABLE IF EXISTS v1.candidates;
DROP TABLE IF EXISTS v1.discovery_runs;
DROP TABLE IF EXISTS v1.machine_clients;
DROP TABLE IF EXISTS v1.asset_profiles;
DROP TABLE IF EXISTS v1.topology_edges;
DROP TABLE IF EXISTS v1.ops_jobs;
DROP TABLE IF EXISTS v1.connections;
DROP TABLE IF EXISTS v1.schema_migrations;
