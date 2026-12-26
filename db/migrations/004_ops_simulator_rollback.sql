-- Drops Phase 04 simulator tables. Legacy rows stay.
-- Connection columns are removed with v1.connections by 002_ops_foundations_rollback.sql.

DROP TABLE IF EXISTS v1.sim_preview_points;
DROP TABLE IF EXISTS v1.sim_emitters;
