-- Phase 05 discovery review columns.
-- Apply after 004_ops_simulator.sql. Safe to re-run.
-- Rollback: db/migrations/005_ops_discovery_rollback.sql

ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS production_confirmed_at timestamptz;
ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS setup_json jsonb;
ALTER TABLE v1.candidates ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
ALTER TABLE v1.candidates ADD COLUMN IF NOT EXISTS detail_json jsonb;
ALTER TABLE v1.asset_profiles ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
ALTER TABLE v1.asset_profiles ADD COLUMN IF NOT EXISTS body_json jsonb;
ALTER TABLE v1.asset_profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE v1.signal_bindings ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS v1.ops_approvals (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    asset_id uuid NOT NULL,
    binding_id uuid,
    status text NOT NULL DEFAULT 'pending',
    reason text,
    revision integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_approvals_status CHECK (status IN ('pending', 'invalidated')),
    CONSTRAINT ck_ops_approvals_revision CHECK (revision >= 1),
    CONSTRAINT uq_ops_approvals_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_ops_approvals_site FOREIGN KEY (site_id) REFERENCES v1.sites (id)
);

COMMENT ON TABLE v1.ops_approvals IS
    'Pending approval linked to a mapping revision. Remap sets status to invalidated. No automatic approval.';
