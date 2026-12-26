-- Operations extension tables (Phase 02).
-- Apply after 001_init.sql. Safe to re-run: every create uses IF NOT EXISTS.
-- Does not alter seeded assets, signals, samples, rules, queues, or tickets.
-- Normalized readings stay in v1.samples. Bindings only point at signal ids.
-- Rollback: db/migrations/002_ops_foundations_rollback.sql

CREATE TABLE IF NOT EXISTS v1.schema_migrations (
    version text PRIMARY KEY,
    applied_at timestamptz NOT NULL
);

CREATE TABLE IF NOT EXISTS v1.connections (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    status text NOT NULL,
    transport_state text NOT NULL,
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    CONSTRAINT ck_connections_kind CHECK (kind IN ('simulator', 'external_gateway')),
    CONSTRAINT ck_connections_status CHECK (status IN ('draft', 'active', 'disabled')),
    CONSTRAINT ck_connections_transport CHECK (transport_state IN ('unknown', 'reachable', 'offline')),
    CONSTRAINT uq_connections_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_connections_line_name UNIQUE (site_id, line_id, name),
    CONSTRAINT fk_connections_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id),
    CONSTRAINT fk_connections_author FOREIGN KEY (site_id, created_by) REFERENCES v1.memberships (site_id, user_id)
);

COMMENT ON TABLE v1.connections IS
    'Source registration. kind is source type. transport_state is reachability. status is administrative state.';

CREATE TABLE IF NOT EXISTS v1.machine_clients (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    connection_id uuid NOT NULL,
    client_key text NOT NULL,
    secret_hash text NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT uq_machine_clients_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_machine_clients_key UNIQUE (site_id, client_key),
    CONSTRAINT fk_machine_clients_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id)
);

COMMENT ON TABLE v1.machine_clients IS
    'Machine authentication material. Not a human user and not a demo persona. Store only the secret hash.';

CREATE TABLE IF NOT EXISTS v1.discovery_runs (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    connection_id uuid NOT NULL,
    scan_key text NOT NULL,
    status text NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_discovery_runs_status CHECK (status IN ('queued', 'completed', 'failed')),
    CONSTRAINT uq_discovery_runs_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_discovery_scan UNIQUE (site_id, connection_id, scan_key),
    CONSTRAINT fk_discovery_runs_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id)
);

CREATE TABLE IF NOT EXISTS v1.candidates (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    discovery_run_id uuid NOT NULL,
    connection_id uuid NOT NULL,
    external_device_key text NOT NULL,
    tag_key text NOT NULL,
    proposed_asset_id uuid,
    proposed_signal_id uuid,
    confidence numeric(5, 4),
    mapping_state text NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_candidates_state CHECK (mapping_state IN ('unmatched', 'proposed', 'confirmed', 'rejected')),
    CONSTRAINT ck_candidates_confidence CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
    CONSTRAINT uq_candidates_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_candidates_scan_identity UNIQUE (discovery_run_id, external_device_key, tag_key),
    CONSTRAINT fk_candidates_run FOREIGN KEY (site_id, discovery_run_id) REFERENCES v1.discovery_runs (site_id, id),
    CONSTRAINT fk_candidates_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id),
    CONSTRAINT fk_candidates_asset FOREIGN KEY (site_id, proposed_asset_id) REFERENCES v1.assets (site_id, id),
    CONSTRAINT fk_candidates_signal FOREIGN KEY (site_id, proposed_signal_id) REFERENCES v1.signals (site_id, id)
);

COMMENT ON TABLE v1.candidates IS
    'Stable external identity is connection_id + external_device_key + tag_key. A scan cannot repeat that pair.';

CREATE TABLE IF NOT EXISTS v1.asset_profiles (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    label text NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT uq_asset_profiles_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_asset_profiles_asset UNIQUE (site_id, asset_id),
    CONSTRAINT fk_asset_profiles_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id),
    CONSTRAINT fk_asset_profiles_asset FOREIGN KEY (site_id, asset_id) REFERENCES v1.assets (site_id, id)
);

COMMENT ON TABLE v1.asset_profiles IS
    'One profile per asset. line_id must match assets.line_id (trigger trg_asset_profiles_line).';

CREATE TABLE IF NOT EXISTS v1.signal_bindings (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    connection_id uuid NOT NULL,
    asset_id uuid NOT NULL,
    signal_id uuid NOT NULL,
    candidate_id uuid,
    external_device_key text NOT NULL,
    tag_key text NOT NULL,
    unit text NOT NULL,
    status text NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_signal_bindings_status CHECK (status IN ('draft', 'active', 'retired')),
    CONSTRAINT uq_signal_bindings_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_signal_bindings_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id),
    CONSTRAINT fk_signal_bindings_asset FOREIGN KEY (site_id, asset_id) REFERENCES v1.assets (site_id, id),
    CONSTRAINT fk_signal_bindings_signal FOREIGN KEY (site_id, signal_id) REFERENCES v1.signals (site_id, id),
    CONSTRAINT fk_signal_bindings_candidate FOREIGN KEY (site_id, candidate_id) REFERENCES v1.candidates (site_id, id)
);

COMMENT ON TABLE v1.signal_bindings IS
    'Points an external tag at one v1.signals row. Normalized readings are only v1.samples.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_signal_bindings_active_identity
    ON v1.signal_bindings (site_id, connection_id, external_device_key, tag_key)
    WHERE status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS uq_signal_bindings_active_signal
    ON v1.signal_bindings (site_id, signal_id)
    WHERE status = 'active';

CREATE TABLE IF NOT EXISTS v1.topology_edges (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    from_asset_id uuid NOT NULL,
    to_asset_id uuid NOT NULL,
    relation text NOT NULL,
    revision integer NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_topology_edges_relation CHECK (relation IN ('feeds', 'drives', 'contains', 'monitors')),
    CONSTRAINT ck_topology_edges_revision CHECK (revision >= 1),
    CONSTRAINT ck_topology_edges_loop CHECK (from_asset_id <> to_asset_id),
    CONSTRAINT uq_topology_edges_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_topology_edges_revision UNIQUE (site_id, from_asset_id, to_asset_id, relation, revision),
    CONSTRAINT fk_topology_edges_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id),
    CONSTRAINT fk_topology_edges_from FOREIGN KEY (site_id, from_asset_id) REFERENCES v1.assets (site_id, id),
    CONSTRAINT fk_topology_edges_to FOREIGN KEY (site_id, to_asset_id) REFERENCES v1.assets (site_id, id)
);

CREATE INDEX IF NOT EXISTS topology_edges_line_idx
    ON v1.topology_edges (site_id, line_id, relation);

CREATE TABLE IF NOT EXISTS v1.ops_jobs (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid,
    kind text NOT NULL,
    status text NOT NULL,
    dedup_key text NOT NULL,
    payload jsonb NOT NULL,
    attempts integer NOT NULL,
    not_before timestamptz NOT NULL,
    last_error text,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_ops_jobs_status CHECK (status IN ('queued', 'leased', 'succeeded', 'failed', 'cancelled')),
    CONSTRAINT ck_ops_jobs_attempts CHECK (attempts >= 0),
    CONSTRAINT uq_ops_jobs_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_ops_jobs_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ops_jobs_active_dedup
    ON v1.ops_jobs (site_id, dedup_key)
    WHERE status IN ('queued', 'leased');

CREATE INDEX IF NOT EXISTS ops_jobs_status_idx
    ON v1.ops_jobs (site_id, status, not_before);
