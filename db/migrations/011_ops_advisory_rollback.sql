-- Roll back Phase 11 advisory tables. Sample origin stays; it is additive.
DROP TABLE IF EXISTS v1.ops_predictions;
DROP TABLE IF EXISTS v1.ops_advisory_deployments;
