-- Phase 09 replay, approval, and activation.
-- Apply after 008_ops_editor.sql. Safe to re-run.
-- Rollback: db/migrations/009_ops_activation_rollback.sql

ALTER TABLE v1.pipelines ADD COLUMN IF NOT EXISTS activation_cas integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS v1.ops_limit_reviews (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    signal_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    revision integer NOT NULL,
    value numeric(12, 4) NOT NULL,
    unit text NOT NULL,
    citation text NOT NULL,
    duration_s integer NOT NULL,
    proposer_id uuid NOT NULL,
    reviewer_id uuid,
    status text NOT NULL DEFAULT 'pending',
    demo_reference integer NOT NULL DEFAULT 0,
    limit_id uuid,
    reason text,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_limit_reviews_revision CHECK (revision >= 1),
    CONSTRAINT ck_ops_limit_reviews_duration CHECK (duration_s > 0),
    CONSTRAINT ck_ops_limit_reviews_status CHECK (status IN ('pending', 'approved', 'rejected')),
    CONSTRAINT uq_ops_limit_reviews_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_ops_limit_reviews_signal UNIQUE (site_id, signal_id, revision),
    CONSTRAINT fk_ops_limit_reviews_signal FOREIGN KEY (site_id, signal_id) REFERENCES v1.signals (site_id, id),
    CONSTRAINT fk_ops_limit_reviews_proposer FOREIGN KEY (site_id, proposer_id) REFERENCES v1.memberships (site_id, user_id)
);

CREATE TABLE IF NOT EXISTS v1.ops_replays (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    pipeline_id uuid NOT NULL,
    revision integer NOT NULL,
    content_digest text NOT NULL,
    plan_digest text NOT NULL,
    compiler_version text NOT NULL,
    mapping_revision integer NOT NULL,
    limit_id uuid NOT NULL,
    limit_revision integer NOT NULL,
    source text NOT NULL,
    result_json jsonb NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_replays_source CHECK (source IN ('historical', 'fixture')),
    CONSTRAINT uq_ops_replays_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_ops_replays_pipeline FOREIGN KEY (site_id, pipeline_id) REFERENCES v1.pipelines (site_id, id)
);

CREATE TABLE IF NOT EXISTS v1.ops_review_decisions (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    pipeline_id uuid NOT NULL,
    revision integer NOT NULL,
    content_digest text NOT NULL,
    plan_digest text NOT NULL,
    replay_id uuid NOT NULL,
    decision text NOT NULL,
    actor_id uuid NOT NULL,
    reason text NOT NULL,
    compiler_version text NOT NULL,
    mapping_revision integer NOT NULL,
    limit_revision integer NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_review_decisions_decision CHECK (decision IN ('submit', 'approve', 'reject')),
    CONSTRAINT uq_ops_review_decisions_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_ops_review_decisions_pipeline FOREIGN KEY (site_id, pipeline_id) REFERENCES v1.pipelines (site_id, id),
    CONSTRAINT fk_ops_review_decisions_actor FOREIGN KEY (site_id, actor_id) REFERENCES v1.memberships (site_id, user_id)
);

CREATE TABLE IF NOT EXISTS v1.ops_deployments (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    pipeline_id uuid NOT NULL,
    revision integer NOT NULL,
    content_digest text NOT NULL,
    signal_id uuid NOT NULL,
    agent_id uuid NOT NULL,
    version_id uuid NOT NULL,
    limit_id uuid NOT NULL,
    rule_state_id uuid NOT NULL,
    binding_id uuid NOT NULL,
    status text NOT NULL,
    watermark_at timestamptz NOT NULL,
    actor_id uuid NOT NULL,
    prior_deployment_id uuid,
    summary_json jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_deployments_status CHECK (status IN ('active', 'disabled', 'superseded')),
    CONSTRAINT uq_ops_deployments_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_ops_deployments_pipeline FOREIGN KEY (site_id, pipeline_id) REFERENCES v1.pipelines (site_id, id),
    CONSTRAINT fk_ops_deployments_version FOREIGN KEY (site_id, version_id) REFERENCES v1.versions (site_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_deployments_one_active_signal
    ON v1.ops_deployments (site_id, signal_id)
    WHERE status = 'active';
