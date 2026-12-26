-- Phase 13 advisory feedback. Apply after 011_ops_advisory.sql. Safe to re-run.
-- Rollback: db/migrations/012_ops_feedback_rollback.sql
-- A row is a review note. It does not change lessons, consent, or model weights.

CREATE TABLE IF NOT EXISTS v1.ops_advisory_feedback (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    prediction_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    actor_id uuid NOT NULL,
    rating text NOT NULL,
    finding_ref text,
    note text,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_advisory_feedback_rating CHECK (rating IN ('useful', 'incorrect', 'unclear')),
    CONSTRAINT uq_ops_advisory_feedback_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_ops_advisory_feedback_prediction FOREIGN KEY (site_id, prediction_id) REFERENCES v1.ops_predictions (site_id, id)
);

CREATE INDEX IF NOT EXISTS ops_advisory_feedback_prediction_idx
    ON v1.ops_advisory_feedback (site_id, prediction_id, created_at);
