-- Phase 15 Studio fixture imports. Apply after 013_ops_gateway.sql.
-- Rollback: db/migrations/014_ops_studio_rollback.sql
-- Rows record a fictional export only. They do not approve a pipeline.

CREATE TABLE IF NOT EXISTS v1.ops_studio_imports (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    external_revision text NOT NULL,
    contract_version text NOT NULL,
    importer_id uuid NOT NULL,
    issues_json text NOT NULL,
    payload_sha256 text NOT NULL,
    fixture integer NOT NULL,
    live_connected integer NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_studio_imports_fixture CHECK (fixture = 1),
    CONSTRAINT ck_ops_studio_imports_live CHECK (live_connected = 0),
    CONSTRAINT uq_ops_studio_imports_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_ops_studio_imports_revision UNIQUE (site_id, external_revision)
);

CREATE TABLE IF NOT EXISTS v1.ops_studio_proposals (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    import_id uuid NOT NULL,
    pipeline_id uuid,
    pipeline_revision integer,
    status text NOT NULL,
    runtime_authorized integer NOT NULL,
    replay_passed integer NOT NULL,
    local_review text NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_studio_proposals_status CHECK (status = 'inactive'),
    CONSTRAINT ck_ops_studio_proposals_runtime CHECK (runtime_authorized = 0),
    CONSTRAINT ck_ops_studio_proposals_replay CHECK (replay_passed = 0),
    CONSTRAINT ck_ops_studio_proposals_review CHECK (local_review = 'pending'),
    CONSTRAINT uq_ops_studio_proposals_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_ops_studio_proposals_import UNIQUE (site_id, import_id),
    CONSTRAINT fk_ops_studio_proposals_import FOREIGN KEY (site_id, import_id) REFERENCES v1.ops_studio_imports (site_id, id)
);

CREATE TABLE IF NOT EXISTS v1.ops_studio_incident_refs (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    studio_incident_key text NOT NULL,
    incident_id uuid,
    import_id uuid NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT uq_ops_studio_incident_refs_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_ops_studio_incident_refs_key UNIQUE (site_id, studio_incident_key)
);
