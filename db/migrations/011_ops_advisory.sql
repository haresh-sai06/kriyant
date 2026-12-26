-- Phase 11 advisory results. Apply after 010_ops_loop.sql. Safe to re-run.
-- Rollback: db/migrations/011_ops_advisory_rollback.sql

ALTER TABLE v1.sample_extensions ADD COLUMN IF NOT EXISTS origin text NOT NULL DEFAULT 'live';

CREATE TABLE IF NOT EXISTS v1.ops_advisory_deployments (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    pipeline_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    signal_id uuid NOT NULL,
    cycle_signal_id uuid,
    binding_id uuid NOT NULL,
    limit_id uuid,
    revision integer NOT NULL,
    content_digest text NOT NULL,
    mapping_revision integer NOT NULL,
    profile_revision integer NOT NULL,
    mode text NOT NULL,
    status text NOT NULL,
    want_cycle integer NOT NULL DEFAULT 0,
    blocks_json jsonb NOT NULL,
    anomaly_json jsonb NOT NULL,
    actor_id uuid NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_advisory_deployments_status CHECK (status IN ('active', 'disabled', 'superseded', 'invalidated')),
    CONSTRAINT ck_ops_advisory_deployments_mode CHECK (mode IN ('production', 'idle')),
    CONSTRAINT uq_ops_advisory_deployments_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_ops_advisory_deployments_pipeline FOREIGN KEY (site_id, pipeline_id) REFERENCES v1.pipelines (site_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_advisory_one_active
    ON v1.ops_advisory_deployments (site_id, signal_id, mode)
    WHERE status = 'active';

CREATE TABLE IF NOT EXISTS v1.ops_predictions (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    signal_id uuid NOT NULL,
    deployment_id uuid,
    pipeline_id uuid,
    revision integer,
    kind text NOT NULL,
    source text NOT NULL,
    as_of timestamptz NOT NULL,
    valid_until timestamptz,
    validity text NOT NULL,
    mode text NOT NULL,
    connection_id uuid,
    binding_id uuid,
    mapping_revision integer NOT NULL,
    profile_revision integer NOT NULL,
    model_revision text NOT NULL,
    config_version text NOT NULL,
    watermark text NOT NULL,
    dedup_key text NOT NULL,
    baseline_start timestamptz,
    baseline_end timestamptz,
    slope numeric(18, 8),
    fit_r2 numeric(10, 6),
    estimate_seconds numeric(18, 6),
    estimate_at timestamptz,
    limit_value numeric(14, 6),
    unit text NOT NULL,
    quality_json jsonb NOT NULL,
    evidence_json jsonb NOT NULL,
    reason_code text NOT NULL,
    reason_text text NOT NULL,
    opens_ticket integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_predictions_kind CHECK (kind IN ('robust_deviation', 'linear_trend', 'cycle_aggregation')),
    CONSTRAINT ck_ops_predictions_source CHECK (source IN ('live', 'replay')),
    CONSTRAINT ck_ops_predictions_validity CHECK (validity IN ('valid', 'abstain', 'stale', 'invalidated')),
    CONSTRAINT uq_ops_predictions_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_ops_predictions_dedup UNIQUE (site_id, dedup_key)
);

CREATE INDEX IF NOT EXISTS ops_predictions_asset_idx
    ON v1.ops_predictions (site_id, asset_id, as_of);
