-- Roll back Phase 09 activation tables. Legacy limits, agents, and incidents stay.

DROP INDEX IF EXISTS v1.uq_ops_deployments_one_active_signal;
DROP TABLE IF EXISTS v1.ops_deployments;
DROP TABLE IF EXISTS v1.ops_review_decisions;
DROP TABLE IF EXISTS v1.ops_replays;
DROP TABLE IF EXISTS v1.ops_limit_reviews;
ALTER TABLE v1.pipelines DROP COLUMN IF EXISTS activation_cas;
