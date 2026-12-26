-- Phase 04 simulator columns and preview storage.
-- Apply after 003_ops_ingest.sql. Safe to re-run.
-- Preview points are not samples and do not open incidents.
-- Rollback: db/migrations/004_ops_simulator_rollback.sql

ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS industry_hint text;
ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS code_prefix text;
ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS last_contact_at timestamptz;
ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS last_sample_at timestamptz;
ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS last_error text;
ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS manifest_version text;
ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS manifest_json jsonb;
ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS lifecycle text;

COMMENT ON COLUMN v1.connections.manifest_json IS
    'Versioned demo device manifest. Fictional limits inside it are not approved runtime limits.';

CREATE TABLE IF NOT EXISTS v1.sim_emitters (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    connection_id uuid NOT NULL,
    status text NOT NULL DEFAULT 'idle',
    seed text NOT NULL,
    scenario text NOT NULL DEFAULT 'normal',
    scenario_run_id text NOT NULL,
    scenario_at timestamptz NOT NULL,
    seq integer NOT NULL DEFAULT 0,
    next_observed_at timestamptz,
    clock_mode text NOT NULL DEFAULT 'live',
    virtual_now timestamptz,
    cadence_s integer NOT NULL DEFAULT 5,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_sim_emitters_status CHECK (status IN ('idle', 'preview', 'paused', 'preview_complete')),
    CONSTRAINT ck_sim_emitters_clock CHECK (clock_mode IN ('live', 'virtual')),
    CONSTRAINT ck_sim_emitters_cadence CHECK (cadence_s = 5),
    CONSTRAINT ck_sim_emitters_seq CHECK (seq >= 0),
    CONSTRAINT uq_sim_emitters_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_sim_emitters_connection UNIQUE (connection_id),
    CONSTRAINT fk_sim_emitters_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id)
);

CREATE TABLE IF NOT EXISTS v1.sim_preview_points (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    connection_id uuid NOT NULL,
    emitter_id uuid NOT NULL REFERENCES v1.sim_emitters (id),
    device_key text NOT NULL,
    tag_key text NOT NULL,
    seq integer NOT NULL,
    value_text text NOT NULL,
    unit text,
    quality text NOT NULL,
    mode text NOT NULL,
    observed_at timestamptz NOT NULL,
    scenario text NOT NULL,
    run_id text NOT NULL,
    demo integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_sim_preview_demo CHECK (demo = 1),
    CONSTRAINT uq_sim_preview_seq UNIQUE (connection_id, device_key, tag_key, seq),
    CONSTRAINT fk_sim_preview_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id)
);
