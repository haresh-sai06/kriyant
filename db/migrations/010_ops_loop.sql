-- Phase 10 worker claims, heartbeats, and ingest counters.
-- Apply after 009_ops_activation.sql. Safe to re-run.
-- Rollback: db/migrations/010_ops_loop_rollback.sql

CREATE TABLE IF NOT EXISTS v1.ops_eval_claims (
    version_id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    worker_id text NOT NULL,
    lease_until timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS v1.ops_worker_heartbeats (
    worker_id text NOT NULL,
    kind text NOT NULL,
    beat_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_worker_heartbeats_kind CHECK (kind IN ('excursion', 'ops')),
    CONSTRAINT uq_ops_worker_heartbeats PRIMARY KEY (worker_id, kind)
);

CREATE TABLE IF NOT EXISTS v1.ops_ingest_counters (
    connection_id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    processed integer NOT NULL DEFAULT 0,
    duplicate integer NOT NULL DEFAULT 0,
    quarantined integer NOT NULL DEFAULT 0,
    rejected integer NOT NULL DEFAULT 0,
    CONSTRAINT ck_ops_ingest_counters_nonneg CHECK (
        processed >= 0 AND duplicate >= 0 AND quarantined >= 0 AND rejected >= 0
    )
);
