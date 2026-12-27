-- Phase 08 pipeline editor. Adds the optimistic head pointer.
-- Apply after 007_ops_analysis.sql. Safe to re-run.
-- Rollback: db/migrations/008_ops_editor_rollback.sql
-- Rejected revisions use the same table. The status check is widened.

ALTER TABLE v1.pipelines ADD COLUMN IF NOT EXISTS head_revision integer;

ALTER TABLE v1.pipeline_revisions DROP CONSTRAINT IF EXISTS ck_pipeline_revisions_status;

ALTER TABLE v1.pipeline_revisions ADD CONSTRAINT ck_pipeline_revisions_status CHECK (
    status IN ('draft', 'needs_clarification', 'blocked', 'rejected')
);
