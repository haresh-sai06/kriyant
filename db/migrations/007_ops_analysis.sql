-- Phase 07 analysis runs and immutable pipeline revisions.
-- Apply after 006_ops_topology.sql. Safe to re-run.
-- Rollback: db/migrations/007_ops_analysis_rollback.sql

CREATE TABLE IF NOT EXISTS v1.analysis_runs (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    connection_id uuid,
    status text NOT NULL DEFAULT 'queued',
    requested_by text NOT NULL,
    planner_version text NOT NULL,
    cancel_requested integer NOT NULL DEFAULT 0,
    cost_units integer NOT NULL DEFAULT 0,
    checkpoint_json jsonb,
    created_at timestamptz NOT NULL,
    updated_at timestamptz,
    CONSTRAINT ck_analysis_runs_status CHECK (status IN ('queued', 'running', 'completed', 'partial', 'cancelled')),
    CONSTRAINT uq_analysis_runs_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_analysis_runs_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id)
);

CREATE TABLE IF NOT EXISTS v1.analysis_children (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    origin_run_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    profile_revision integer NOT NULL,
    evidence_cutoff text NOT NULL,
    planner_version text NOT NULL,
    status text NOT NULL DEFAULT 'queued',
    reason text,
    pipeline_id uuid,
    revision integer,
    checkpoint_json jsonb,
    created_at timestamptz NOT NULL,
    updated_at timestamptz,
    CONSTRAINT ck_analysis_children_status CHECK (
        status IN (
            'queued', 'running', 'waiting_baseline', 'draft', 'needs_clarification',
            'blocked', 'failed', 'cancelled', 'reused'
        )
    ),
    CONSTRAINT uq_analysis_children_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_analysis_children_key UNIQUE (site_id, asset_id, profile_revision, evidence_cutoff, planner_version),
    CONSTRAINT fk_analysis_children_run FOREIGN KEY (site_id, origin_run_id) REFERENCES v1.analysis_runs (site_id, id),
    CONSTRAINT fk_analysis_children_asset FOREIGN KEY (site_id, asset_id) REFERENCES v1.assets (site_id, id)
);

CREATE TABLE IF NOT EXISTS v1.analysis_links (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    run_id uuid NOT NULL,
    child_id uuid NOT NULL,
    reused integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL,
    CONSTRAINT uq_analysis_links_pair UNIQUE (run_id, child_id),
    CONSTRAINT fk_analysis_links_run FOREIGN KEY (site_id, run_id) REFERENCES v1.analysis_runs (site_id, id),
    CONSTRAINT fk_analysis_links_child FOREIGN KEY (site_id, child_id) REFERENCES v1.analysis_children (site_id, id)
);

CREATE TABLE IF NOT EXISTS v1.pipelines (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    activated_revision integer,
    created_at timestamptz NOT NULL,
    CONSTRAINT uq_pipelines_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_pipelines_asset UNIQUE (site_id, asset_id),
    CONSTRAINT fk_pipelines_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id),
    CONSTRAINT fk_pipelines_asset FOREIGN KEY (site_id, asset_id) REFERENCES v1.assets (site_id, id)
);

CREATE TABLE IF NOT EXISTS v1.pipeline_revisions (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    pipeline_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    revision integer NOT NULL,
    status text NOT NULL,
    profile_revision integer NOT NULL,
    evidence_cutoff text NOT NULL,
    planner_version text NOT NULL,
    author text NOT NULL,
    content_digest text NOT NULL,
    body_json jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_pipeline_revisions_revision CHECK (revision >= 1),
    CONSTRAINT ck_pipeline_revisions_status CHECK (status IN ('draft', 'needs_clarification', 'blocked')),
    CONSTRAINT uq_pipeline_revisions_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_pipeline_revisions_number UNIQUE (site_id, pipeline_id, revision),
    CONSTRAINT fk_pipeline_revisions_pipeline FOREIGN KEY (site_id, pipeline_id) REFERENCES v1.pipelines (site_id, id),
    CONSTRAINT fk_pipeline_revisions_asset FOREIGN KEY (site_id, asset_id) REFERENCES v1.assets (site_id, id)
);

COMMENT ON TABLE v1.analysis_runs IS 'Fleet analysis parent. Samples are not stored here.';
COMMENT ON TABLE v1.pipeline_revisions IS 'Immutable proposal. Activation is a later phase.';
