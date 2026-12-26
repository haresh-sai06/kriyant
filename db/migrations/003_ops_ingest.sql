-- Phase 03 ingestion extensions.
-- Apply after 002_ops_foundations.sql. Safe to re-run.
-- Does not rewrite v1.samples. Normalized values stay there.
-- Rollback: db/migrations/003_ops_ingest_rollback.sql

ALTER TABLE v1.connections ADD COLUMN IF NOT EXISTS last_heartbeat_at timestamptz;

ALTER TABLE v1.ops_jobs ADD COLUMN IF NOT EXISTS lease_until timestamptz;
ALTER TABLE v1.ops_jobs ADD COLUMN IF NOT EXISTS leased_by text;

COMMENT ON COLUMN v1.connections.last_heartbeat_at IS
    'Server receipt time of the last authenticated batch. Not an observation timestamp.';

-- Composite foreign keys need a unique key on (site_id, id). id is already the primary key.
CREATE UNIQUE INDEX IF NOT EXISTS uq_samples_site_id ON v1.samples (site_id, id);

CREATE TABLE IF NOT EXISTS v1.sample_extensions (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    sample_id uuid NOT NULL,
    connection_id uuid NOT NULL,
    signal_id uuid NOT NULL,
    source_event_id text NOT NULL,
    namespaced_event_id text NOT NULL,
    observed_at timestamptz NOT NULL,
    received_at timestamptz NOT NULL,
    original_unit text NOT NULL,
    original_value numeric(14, 6) NOT NULL,
    mode text NOT NULL,
    quality text NOT NULL,
    payload_sha256 text NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_sample_extensions_quality CHECK (quality IN ('good', 'bad', 'uncertain')),
    CONSTRAINT ck_sample_extensions_mode CHECK (mode IN ('production', 'idle', 'maintenance', 'unknown')),
    CONSTRAINT uq_sample_extensions_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_sample_extensions_sample UNIQUE (site_id, sample_id),
    CONSTRAINT uq_sample_extensions_event UNIQUE (site_id, namespaced_event_id),
    CONSTRAINT uq_sample_extensions_instant UNIQUE (site_id, signal_id, observed_at),
    CONSTRAINT fk_sample_extensions_sample FOREIGN KEY (site_id, sample_id) REFERENCES v1.samples (site_id, id),
    CONSTRAINT fk_sample_extensions_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id),
    CONSTRAINT fk_sample_extensions_signal FOREIGN KEY (site_id, signal_id) REFERENCES v1.signals (site_id, id)
);

COMMENT ON TABLE v1.sample_extensions IS
    'Producer event id, receipt time, original unit and mode for one accepted sample.';

CREATE TABLE IF NOT EXISTS v1.telemetry_quarantine (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    connection_id uuid NOT NULL,
    signal_id uuid,
    source_event_id text NOT NULL,
    namespaced_event_id text NOT NULL,
    observed_at timestamptz NOT NULL,
    received_at timestamptz NOT NULL,
    reason text NOT NULL,
    payload_sha256 text NOT NULL,
    detail jsonb NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_telemetry_quarantine_reason CHECK (reason IN ('late', 'equal_time')),
    CONSTRAINT uq_telemetry_quarantine_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_telemetry_quarantine_event UNIQUE (site_id, namespaced_event_id),
    CONSTRAINT fk_telemetry_quarantine_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id)
);

COMMENT ON TABLE v1.telemetry_quarantine IS
    'Late and equal-time events. They are not samples, so the excursion cursor cannot skip or rewrite them.';

CREATE TABLE IF NOT EXISTS v1.ingest_cursors (
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    signal_id uuid NOT NULL,
    connection_id uuid NOT NULL,
    last_observed_at timestamptz NOT NULL,
    last_sample_id uuid NOT NULL,
    updated_at timestamptz NOT NULL,
    PRIMARY KEY (site_id, signal_id),
    CONSTRAINT fk_ingest_cursors_signal FOREIGN KEY (site_id, signal_id) REFERENCES v1.signals (site_id, id),
    CONSTRAINT fk_ingest_cursors_connection FOREIGN KEY (site_id, connection_id) REFERENCES v1.connections (site_id, id)
);

COMMENT ON TABLE v1.ingest_cursors IS
    'Newest accepted observation instant per signal. Acceptance of that signal is serialized on this row.';
