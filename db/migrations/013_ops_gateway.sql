-- Phase 14 gateway identity and recovery reports. Apply after 012_ops_feedback.sql.
-- Rollback: db/migrations/013_ops_gateway_rollback.sql
-- Secrets are argon2 hashes. This table does not store the bearer token.

CREATE TABLE IF NOT EXISTS v1.ops_gateway_identities (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    connection_id uuid NOT NULL,
    key_id text NOT NULL,
    secret_hash text NOT NULL,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    rotated_from_id uuid,
    created_at timestamptz NOT NULL,
    CONSTRAINT uq_ops_gateway_identities_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_ops_gateway_identities_key UNIQUE (key_id),
    CONSTRAINT fk_ops_gateway_identities_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id)
);

CREATE INDEX IF NOT EXISTS ops_gateway_identities_connection_idx
    ON v1.ops_gateway_identities (site_id, connection_id, created_at);

CREATE TABLE IF NOT EXISTS v1.ops_gateway_reports (
    connection_id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    live_count integer,
    delayed_count integer,
    gap_count integer,
    overflow_count integer,
    dead_letter_count integer,
    state text NOT NULL,
    preview_json text,
    reported_at timestamptz NOT NULL,
    fixture integer NOT NULL,
    CONSTRAINT ck_ops_gateway_reports_state CHECK (state IN ('unknown', 'up', 'reconnecting', 'offline')),
    CONSTRAINT fk_ops_gateway_reports_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id)
);
