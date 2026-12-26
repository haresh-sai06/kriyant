-- Phase 06 structural topology. Samples stay in v1.samples.
-- Apply after 005_ops_discovery.sql. Safe to re-run.
-- Rollback: db/migrations/006_ops_topology_rollback.sql

CREATE TABLE IF NOT EXISTS v1.topology_heads (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL,
    line_id uuid NOT NULL,
    revision integer NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL,
    CONSTRAINT ck_topology_heads_revision CHECK (revision >= 0),
    CONSTRAINT uq_topology_heads_line UNIQUE (site_id, line_id),
    CONSTRAINT fk_topology_heads_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id)
);

CREATE TABLE IF NOT EXISTS v1.topology_placements (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    revision integer NOT NULL,
    asset_id uuid NOT NULL,
    x numeric(12, 2) NOT NULL,
    y numeric(12, 2) NOT NULL,
    created_at timestamptz NOT NULL,
    CONSTRAINT ck_topology_placements_revision CHECK (revision >= 1),
    CONSTRAINT uq_topology_placements_node UNIQUE (site_id, line_id, revision, asset_id),
    CONSTRAINT fk_topology_placements_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id),
    CONSTRAINT fk_topology_placements_asset FOREIGN KEY (site_id, asset_id) REFERENCES v1.assets (site_id, id)
);

COMMENT ON TABLE v1.topology_heads IS
    'Structural revision for one line. Independent of sample time and incident state.';
COMMENT ON TABLE v1.topology_placements IS
    'Curator placement for one structural revision. Readings are not stored here.';
