-- Phase 08 rollback. Drops the head pointer only.
-- Pipeline rows and earlier revisions stay.

ALTER TABLE v1.pipelines DROP COLUMN IF EXISTS head_revision;
