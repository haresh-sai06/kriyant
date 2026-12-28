-- Kriyant Enterprise Architecture Platform Migration (015)
-- PostgreSQL 16 + optional TimescaleDB hypertable + optional pgvector + Row-Level Security (RLS)
-- Safe to re-run (idempotent).

CREATE SCHEMA IF NOT EXISTS enterprise;

-- Optional extension checks (never fail on vanilla Postgres 16)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'timescaledb') THEN
        CREATE EXTENSION IF NOT EXISTS timescaledb;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
        CREATE EXTENSION IF NOT EXISTS vector;
    END IF;
END $$;

-- =====================================================================
-- 1. Organisation Hierarchy & Governance
-- =====================================================================

CREATE TABLE IF NOT EXISTS organisations (
    id              VARCHAR(64) PRIMARY KEY,
    slug            VARCHAR(80) NOT NULL UNIQUE,
    name            VARCHAR(200) NOT NULL,
    industry        VARCHAR(80) NOT NULL DEFAULT 'automotive',
    region          VARCHAR(80) NOT NULL DEFAULT 'IN',
    default_language VARCHAR(16) NOT NULL DEFAULT 'en-IN',
    operating_mode  VARCHAR(32) NOT NULL DEFAULT 'enterprise',
    settings_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS departments (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    site_id         VARCHAR(64) NOT NULL,
    name            VARCHAR(160) NOT NULL,
    code            VARCHAR(40) NOT NULL,
    head_name       VARCHAR(120) DEFAULT '',
    metadata_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_departments_org ON departments(org_id);

CREATE TABLE IF NOT EXISTS workstations (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    site_id         VARCHAR(64) NOT NULL,
    department_id   VARCHAR(64) REFERENCES departments(id) ON DELETE SET NULL,
    line_id         VARCHAR(64) NOT NULL,
    name            VARCHAR(160) NOT NULL,
    workstation_type VARCHAR(64) NOT NULL DEFAULT 'assembly',
    status          VARCHAR(32) NOT NULL DEFAULT 'active',
    metadata_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_workstations_org ON workstations(org_id);

CREATE TABLE IF NOT EXISTS warehouses (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    site_id         VARCHAR(64) NOT NULL,
    code            VARCHAR(40) NOT NULL,
    name            VARCHAR(160) NOT NULL,
    warehouse_type  VARCHAR(64) NOT NULL DEFAULT 'spares',
    sap_plant_code  VARCHAR(32) DEFAULT '1000',
    sap_sloc        VARCHAR(32) DEFAULT '0001',
    metadata_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_warehouses_org ON warehouses(org_id);

CREATE TABLE IF NOT EXISTS org_roles (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    role_key        VARCHAR(64) NOT NULL,
    display_name    VARCHAR(120) NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    permissions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_system       BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by      VARCHAR(120) DEFAULT 'system',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, role_key)
);
CREATE INDEX IF NOT EXISTS ix_org_roles_org ON org_roles(org_id);

CREATE TABLE IF NOT EXISTS approval_policies (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    policy_key      VARCHAR(64) NOT NULL,
    name            VARCHAR(160) NOT NULL,
    resource_type   VARCHAR(64) NOT NULL,
    required_roles_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    min_approvers   INTEGER NOT NULL DEFAULT 1,
    prevent_self_approval BOOLEAN NOT NULL DEFAULT TRUE,
    require_simulation BOOLEAN NOT NULL DEFAULT TRUE,
    auto_escalate_minutes INTEGER NOT NULL DEFAULT 60,
    enabled         BOOLEAN NOT NULL DEFAULT TRUE,
    updated_by      VARCHAR(120) DEFAULT 'system',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, policy_key)
);
CREATE INDEX IF NOT EXISTS ix_approval_policies_org ON approval_policies(org_id);

-- =====================================================================
-- 2. Factory Knowledge Graph
-- =====================================================================

CREATE TABLE IF NOT EXISTS kg_nodes (
    id              VARCHAR(96) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    node_type       VARCHAR(48) NOT NULL,
    label           VARCHAR(200) NOT NULL,
    parent_id       VARCHAR(96),
    site_id         VARCHAR(64),
    line_id         VARCHAR(64),
    archetype       VARCHAR(48),
    status          VARCHAR(32) NOT NULL DEFAULT 'nominal',
    health_score    DOUBLE PRECISION DEFAULT 95.0,
    rul_hours       DOUBLE PRECISION,
    pos_x           DOUBLE PRECISION NOT NULL DEFAULT 0,
    pos_y           DOUBLE PRECISION NOT NULL DEFAULT 0,
    pos_z           DOUBLE PRECISION NOT NULL DEFAULT 0,
    geometry_spec   JSONB,
    properties_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_kg_nodes_org_type ON kg_nodes(org_id, node_type);

CREATE TABLE IF NOT EXISTS kg_edges (
    id              VARCHAR(96) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    source_id       VARCHAR(96) NOT NULL REFERENCES kg_nodes(id) ON DELETE CASCADE,
    target_id       VARCHAR(96) NOT NULL REFERENCES kg_nodes(id) ON DELETE CASCADE,
    relation        VARCHAR(64) NOT NULL,
    weight          DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    properties_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, source_id, target_id, relation)
);
CREATE INDEX IF NOT EXISTS ix_kg_edges_org_src ON kg_edges(org_id, source_id);
CREATE INDEX IF NOT EXISTS ix_kg_edges_org_tgt ON kg_edges(org_id, target_id);

-- =====================================================================
-- 3. Edge Gateways, Universal Connectors & Telemetry
-- =====================================================================

CREATE TABLE IF NOT EXISTS edge_gateways (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    site_id         VARCHAR(64) NOT NULL,
    name            VARCHAR(160) NOT NULL,
    endpoint_url    VARCHAR(255) NOT NULL DEFAULT 'http://127.0.0.1:8040',
    zone            VARCHAR(80) NOT NULL DEFAULT 'OT-LAN-A',
    status          VARCHAR(32) NOT NULL DEFAULT 'online',
    software_version VARCHAR(40) NOT NULL DEFAULT '2.4.0',
    buffer_depth    INTEGER NOT NULL DEFAULT 0,
    buffer_capacity INTEGER NOT NULL DEFAULT 50000,
    outage_simulated BOOLEAN NOT NULL DEFAULT FALSE,
    last_heartbeat_at TIMESTAMPTZ,
    metadata_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_edge_gateways_org ON edge_gateways(org_id);

CREATE TABLE IF NOT EXISTS universal_connectors (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    gateway_id      VARCHAR(64) REFERENCES edge_gateways(id) ON DELETE SET NULL,
    name            VARCHAR(160) NOT NULL,
    protocol        VARCHAR(40) NOT NULL,
    endpoint        VARCHAR(255) NOT NULL,
    mode            VARCHAR(24) NOT NULL DEFAULT 'simulated',
    status          VARCHAR(32) NOT NULL DEFAULT 'connected',
    read_only       BOOLEAN NOT NULL DEFAULT TRUE,
    polling_ms      INTEGER NOT NULL DEFAULT 1000,
    asset_bindings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    signal_map_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    last_tested_at  TIMESTAMPTZ,
    last_error      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_universal_connectors_org ON universal_connectors(org_id);

CREATE TABLE IF NOT EXISTS enterprise_ingest_batches (
    batch_id        VARCHAR(128) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    gateway_id      VARCHAR(64) NOT NULL,
    reading_count   INTEGER NOT NULL DEFAULT 0,
    received_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS enterprise_telemetry (
    id              BIGSERIAL,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    asset_id        VARCHAR(96) NOT NULL,
    signal_name     VARCHAR(80) NOT NULL,
    value           DOUBLE PRECISION NOT NULL,
    unit            VARCHAR(32) NOT NULL DEFAULT '',
    quality         VARCHAR(24) NOT NULL DEFAULT 'good',
    protocol        VARCHAR(40) NOT NULL DEFAULT 'modbus_tcp',
    connector_id    VARCHAR(64),
    gateway_id      VARCHAR(64),
    batch_id        VARCHAR(128),
    recorded_at     TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (id, recorded_at)
);
CREATE INDEX IF NOT EXISTS ix_ent_telemetry_org_asset_time
    ON enterprise_telemetry(org_id, asset_id, signal_name, recorded_at DESC);

-- Convert enterprise_telemetry into a TimescaleDB hypertable if extension is loaded
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'timescaledb') THEN
        PERFORM create_hypertable(
            'enterprise_telemetry',
            'recorded_at',
            if_not_exists => TRUE,
            migrate_data => TRUE
        );
    END IF;
END $$;

-- =====================================================================
-- 4. Predictive Maintenance, Inventory & Process Twin
-- =====================================================================

CREATE TABLE IF NOT EXISTS predictive_forecasts (
    id              VARCHAR(96) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    asset_id        VARCHAR(96) NOT NULL,
    signal_name     VARCHAR(80) NOT NULL,
    health_score    DOUBLE PRECISION NOT NULL,
    rul_hours       DOUBLE PRECISION NOT NULL,
    rul_low_hours   DOUBLE PRECISION NOT NULL,
    rul_high_hours  DOUBLE PRECISION NOT NULL,
    drift_score     DOUBLE PRECISION NOT NULL DEFAULT 0,
    ewma_value      DOUBLE PRECISION,
    z_score         DOUBLE PRECISION,
    cusum_pos       DOUBLE PRECISION,
    trend_slope     DOUBLE PRECISION DEFAULT 0,
    confidence      DOUBLE PRECISION NOT NULL DEFAULT 0.75,
    estimator       VARCHAR(40) NOT NULL DEFAULT 'linear_ewma',
    severity        VARCHAR(24) NOT NULL DEFAULT 'nominal',
    excursion_state VARCHAR(32) NOT NULL DEFAULT 'normal',
    recommended_action TEXT NOT NULL DEFAULT '',
    draft_sap_notification_id VARCHAR(96),
    computed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_predictive_org_asset ON predictive_forecasts(org_id, asset_id);

CREATE TABLE IF NOT EXISTS spare_parts (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    sku             VARCHAR(64) NOT NULL,
    name            VARCHAR(200) NOT NULL,
    category        VARCHAR(80) NOT NULL DEFAULT 'mechanical',
    warehouse_id    VARCHAR(64) REFERENCES warehouses(id) ON DELETE SET NULL,
    quantity_on_hand INTEGER NOT NULL DEFAULT 0,
    reorder_point   INTEGER NOT NULL DEFAULT 2,
    lead_time_days  INTEGER NOT NULL DEFAULT 5,
    unit_cost_inr   DOUBLE PRECISION NOT NULL DEFAULT 0,
    sap_material_no VARCHAR(64),
    compatible_assets_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    last_sap_sync_at TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, sku)
);
CREATE INDEX IF NOT EXISTS ix_spare_parts_org ON spare_parts(org_id);

CREATE TABLE IF NOT EXISTS production_orders (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    order_no        VARCHAR(64) NOT NULL,
    line_id         VARCHAR(64) NOT NULL,
    product_name    VARCHAR(200) NOT NULL,
    target_qty      INTEGER NOT NULL DEFAULT 100,
    completed_qty   INTEGER NOT NULL DEFAULT 0,
    downtime_cost_per_hour DOUBLE PRECISION NOT NULL DEFAULT 120000.0,
    due_at          TIMESTAMPTZ,
    status          VARCHAR(32) NOT NULL DEFAULT 'in_progress',
    priority        VARCHAR(24) NOT NULL DEFAULT 'high',
    asset_ids_json  JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (org_id, order_no)
);
CREATE INDEX IF NOT EXISTS ix_production_orders_org ON production_orders(org_id);

CREATE TABLE IF NOT EXISTS shift_schedules (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    site_id         VARCHAR(64) NOT NULL,
    line_id         VARCHAR(64) NOT NULL,
    shift_name      VARCHAR(48) NOT NULL,
    start_time      VARCHAR(16) NOT NULL,
    end_time        VARCHAR(16) NOT NULL,
    lead_name       VARCHAR(120) NOT NULL,
    on_shift_technicians_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    qualifications_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    active_workflow_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_current      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_shift_schedules_org ON shift_schedules(org_id);

-- =====================================================================
-- 5. Agent Studio Workflows & Experience Twin
-- =====================================================================

CREATE TABLE IF NOT EXISTS enterprise_workflows (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    name            VARCHAR(200) NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    asset_id        VARCHAR(96),
    language_code   VARCHAR(16) NOT NULL DEFAULT 'en-IN',
    status          VARCHAR(32) NOT NULL DEFAULT 'draft',
    current_version INTEGER NOT NULL DEFAULT 1,
    active_version  INTEGER,
    created_by      VARCHAR(120) NOT NULL,
    approved_by     VARCHAR(120),
    approved_at     TIMESTAMPTZ,
    graph_json      JSONB NOT NULL DEFAULT '{}'::jsonb,
    rule_spec_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_simulation_json JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_ent_workflows_org ON enterprise_workflows(org_id);

CREATE TABLE IF NOT EXISTS workflow_versions (
    id              VARCHAR(96) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    workflow_id     VARCHAR(64) NOT NULL REFERENCES enterprise_workflows(id) ON DELETE CASCADE,
    version         INTEGER NOT NULL,
    status          VARCHAR(32) NOT NULL DEFAULT 'draft',
    graph_json      JSONB NOT NULL DEFAULT '{}'::jsonb,
    rule_spec_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    simulation_json JSONB,
    created_by      VARCHAR(120) NOT NULL,
    approved_by     VARCHAR(120),
    change_note     TEXT NOT NULL DEFAULT '',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workflow_id, version)
);
CREATE INDEX IF NOT EXISTS ix_workflow_versions_wf ON workflow_versions(workflow_id);

CREATE TABLE IF NOT EXISTS experience_documents (
    id              VARCHAR(64) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    asset_id        VARCHAR(96),
    doc_type        VARCHAR(40) NOT NULL DEFAULT 'lesson',
    title           VARCHAR(240) NOT NULL,
    content         TEXT NOT NULL,
    summary         TEXT NOT NULL DEFAULT '',
    language_code   VARCHAR(16) NOT NULL DEFAULT 'en-IN',
    translations_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    extracted_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
    tags_json       JSONB NOT NULL DEFAULT '[]'::jsonb,
    embedding_json  JSONB,
    consent_granted BOOLEAN NOT NULL DEFAULT TRUE,
    status          VARCHAR(32) NOT NULL DEFAULT 'pending_review',
    author_name     VARCHAR(120) NOT NULL,
    reviewed_by     VARCHAR(120),
    reviewed_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_experience_docs_org ON experience_documents(org_id);

-- Add pgvector column cleanly if pgvector extension is available
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') THEN
        IF NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_name = 'experience_documents' AND column_name = 'embedding_vec'
        ) THEN
            ALTER TABLE experience_documents ADD COLUMN embedding_vec vector(384);
        END IF;
    END IF;
END $$;

-- =====================================================================
-- 6. SAP Outbox, Incidents, Handovers & Audit Log
-- =====================================================================

CREATE TABLE IF NOT EXISTS sap_notifications (
    id              VARCHAR(96) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    idempotency_key VARCHAR(160) NOT NULL UNIQUE,
    external_id     VARCHAR(96),
    asset_id        VARCHAR(96) NOT NULL,
    notification_type VARCHAR(24) NOT NULL DEFAULT 'M2',
    priority        VARCHAR(24) NOT NULL DEFAULT '2',
    title           VARCHAR(240) NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    source          VARCHAR(48) NOT NULL DEFAULT 'predictive_engine',
    status          VARCHAR(32) NOT NULL DEFAULT 'draft',
    sync_status     VARCHAR(32) NOT NULL DEFAULT 'pending',
    payload_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    response_json   JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_sap_notifications_org ON sap_notifications(org_id);

CREATE TABLE IF NOT EXISTS enterprise_incidents (
    id              VARCHAR(96) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    asset_id        VARCHAR(96) NOT NULL,
    title           VARCHAR(240) NOT NULL,
    description     TEXT NOT NULL DEFAULT '',
    severity        VARCHAR(24) NOT NULL DEFAULT 'high',
    status          VARCHAR(32) NOT NULL DEFAULT 'open',
    signal_name     VARCHAR(80),
    peak_value      DOUBLE PRECISION,
    assigned_to     VARCHAR(120) DEFAULT 'Unassigned',
    shift_name      VARCHAR(48) DEFAULT 'Shift A',
    sap_notification_id VARCHAR(96),
    evidence_json   JSONB NOT NULL DEFAULT '[]'::jsonb,
    blast_radius_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    acknowledged_by VARCHAR(120),
    resolved_by     VARCHAR(120),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_ent_incidents_org ON enterprise_incidents(org_id);

CREATE TABLE IF NOT EXISTS enterprise_handovers (
    id              VARCHAR(96) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    site_id         VARCHAR(64) NOT NULL DEFAULT 'chennai-auto',
    line_id         VARCHAR(64),
    from_shift      VARCHAR(48) NOT NULL,
    to_shift        VARCHAR(48) NOT NULL,
    outgoing_lead   VARCHAR(120) NOT NULL,
    incoming_lead   VARCHAR(120) NOT NULL,
    language_code   VARCHAR(16) NOT NULL DEFAULT 'en-IN',
    summary         TEXT NOT NULL,
    audio_base64    TEXT,
    incident_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    citations_json  JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_ent_handovers_org ON enterprise_handovers(org_id);

CREATE TABLE IF NOT EXISTS enterprise_audit_log (
    id              VARCHAR(96) PRIMARY KEY,
    org_id          VARCHAR(64) NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
    actor           VARCHAR(120) NOT NULL,
    role            VARCHAR(64) NOT NULL,
    action          VARCHAR(96) NOT NULL,
    resource_type   VARCHAR(64) NOT NULL,
    resource_id     VARCHAR(96) NOT NULL,
    outcome         VARCHAR(32) NOT NULL DEFAULT 'allowed',
    details_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS ix_ent_audit_org_time ON enterprise_audit_log(org_id, created_at DESC);

-- =====================================================================
-- 7. Multi-Tenant Row-Level Security (RLS)
-- =====================================================================

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'departments', 'workstations', 'warehouses', 'org_roles', 'approval_policies',
        'kg_nodes', 'kg_edges', 'edge_gateways', 'universal_connectors',
        'enterprise_ingest_batches', 'enterprise_telemetry', 'predictive_forecasts',
        'spare_parts', 'production_orders', 'shift_schedules',
        'enterprise_workflows', 'workflow_versions', 'experience_documents',
        'sap_notifications', 'enterprise_incidents', 'enterprise_handovers',
        'enterprise_audit_log'
    ]
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
        EXECUTE format('DROP POLICY IF EXISTS org_isolation_%I ON %I;', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY org_isolation_%I ON %I USING (org_id = current_setting(''app.current_org_id'', true)) WITH CHECK (org_id = current_setting(''app.current_org_id'', true));',
            tbl, tbl
        );
    END LOOP;
END $$;
