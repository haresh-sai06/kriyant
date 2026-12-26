-- Kriyant Member 2 /v1 schema.
-- Tables live in schema v1 so they can share a database with Member 1.
-- Member 1 already owns public.incidents (and the rest of the /api model).
-- Every site-owned row carries site_id. Cross-site links use composite
-- foreign keys on (site_id, id). Users and sites are the only global tables.
-- Shift windows are half-open [starts_at, ends_at): a boundary instant
-- belongs to the window that starts there, never to the one that ends there.

CREATE SCHEMA IF NOT EXISTS v1;

COMMENT ON SCHEMA v1 IS
    'Member 2 /v1 runtime. Kept off public so Member 1 tables are untouched.';

-- Identity -------------------------------------------------------------------

CREATE TABLE v1.sites (
    id uuid PRIMARY KEY,
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    zone text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE v1.users (
    id uuid PRIMARY KEY,
    subject text NOT NULL UNIQUE,
    display_name text NOT NULL,
    locale text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE v1.lines (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    code text NOT NULL,
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_lines_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_lines_site_code UNIQUE (site_id, code)
);

CREATE TABLE v1.memberships (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    user_id uuid NOT NULL REFERENCES v1.users (id),
    role text NOT NULL,
    line_id uuid,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_memberships_role CHECK (role IN ('operator', 'technician', 'supervisor', 'admin')),
    CONSTRAINT uq_memberships_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_memberships_site_user UNIQUE (site_id, user_id),
    CONSTRAINT fk_memberships_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id)
);

-- Plant structure ------------------------------------------------------------

CREATE TABLE v1.queues (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    kind text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_queues_kind CHECK (kind IN ('supervisor', 'maintenance')),
    CONSTRAINT uq_queues_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_queues_site_code UNIQUE (site_id, code),
    CONSTRAINT fk_queues_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id)
);

CREATE TABLE v1.assets (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    code text NOT NULL,
    state text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_assets_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_assets_site_code UNIQUE (site_id, code),
    CONSTRAINT fk_assets_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id)
);

CREATE TABLE v1.signals (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    asset_id uuid NOT NULL,
    code text NOT NULL,
    metric text NOT NULL,
    unit text NOT NULL,
    stale_after_s integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_signals_stale CHECK (stale_after_s > 0),
    CONSTRAINT uq_signals_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_signals_site_code UNIQUE (site_id, code),
    CONSTRAINT fk_signals_asset FOREIGN KEY (site_id, asset_id) REFERENCES v1.assets (site_id, id)
);

CREATE TABLE v1.limits (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    signal_id uuid NOT NULL,
    code text NOT NULL,
    revision integer NOT NULL,
    value numeric NOT NULL,
    approved_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_limits_revision CHECK (revision >= 1),
    CONSTRAINT uq_limits_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_limits_site_code UNIQUE (site_id, code),
    CONSTRAINT uq_limits_signal_revision UNIQUE (site_id, signal_id, revision),
    CONSTRAINT fk_limits_signal FOREIGN KEY (site_id, signal_id) REFERENCES v1.signals (site_id, id),
    CONSTRAINT fk_limits_approver FOREIGN KEY (site_id, approved_by) REFERENCES v1.memberships (site_id, user_id)
);

CREATE TABLE v1.samples (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    signal_id uuid NOT NULL,
    event_id text NOT NULL,
    observed_at timestamptz NOT NULL,
    value numeric NOT NULL,
    quality text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_samples_quality CHECK (quality IN ('good', 'bad', 'uncertain')),
    CONSTRAINT uq_samples_site_event UNIQUE (site_id, event_id),
    CONSTRAINT fk_samples_signal FOREIGN KEY (site_id, signal_id) REFERENCES v1.signals (site_id, id)
);

CREATE INDEX samples_site_signal_observed_idx
    ON v1.samples (site_id, signal_id, observed_at DESC);

CREATE TABLE v1.lessons (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    asset_id uuid NOT NULL,
    author_id uuid NOT NULL,
    consent_at timestamptz,
    revision integer NOT NULL DEFAULT 1,
    body text NOT NULL,
    repair_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
    reviewer_id uuid,
    status text NOT NULL,
    retired_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_lessons_status CHECK (status IN ('draft', 'approved', 'retired')),
    CONSTRAINT ck_lessons_revision CHECK (revision >= 1),
    CONSTRAINT ck_lessons_retired CHECK (status <> 'retired' OR retired_at IS NOT NULL),
    CONSTRAINT ck_lessons_approval CHECK (
        status <> 'approved'
        OR (
            reviewer_id IS NOT NULL
            AND consent_at IS NOT NULL
            AND reviewer_id <> author_id
        )
    ),
    CONSTRAINT uq_lessons_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_lessons_asset FOREIGN KEY (site_id, asset_id) REFERENCES v1.assets (site_id, id),
    CONSTRAINT fk_lessons_author FOREIGN KEY (site_id, author_id) REFERENCES v1.memberships (site_id, user_id),
    CONSTRAINT fk_lessons_reviewer FOREIGN KEY (site_id, reviewer_id) REFERENCES v1.memberships (site_id, user_id)
);

-- Shifts ---------------------------------------------------------------------

CREATE TABLE v1.assignments (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    line_id uuid NOT NULL,
    queue_id uuid NOT NULL,
    owner_id uuid,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_assignments_window CHECK (starts_at < ends_at),
    CONSTRAINT uq_assignments_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_assignments_line FOREIGN KEY (site_id, line_id) REFERENCES v1.lines (site_id, id),
    CONSTRAINT fk_assignments_queue FOREIGN KEY (site_id, queue_id) REFERENCES v1.queues (site_id, id),
    CONSTRAINT fk_assignments_owner FOREIGN KEY (site_id, owner_id) REFERENCES v1.memberships (site_id, user_id)
);

CREATE INDEX assignments_line_window_idx
    ON v1.assignments (site_id, line_id, starts_at, ends_at);

-- Half-open overlap: [a, b) overlaps [c, d) iff a < d AND c < b.
-- Touching at an endpoint is allowed, so the endpoint belongs to one shift.
CREATE OR REPLACE FUNCTION v1.prevent_assignment_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM v1.assignments AS existing
        WHERE existing.site_id = NEW.site_id
          AND existing.line_id = NEW.line_id
          AND existing.id <> NEW.id
          AND existing.starts_at < NEW.ends_at
          AND NEW.starts_at < existing.ends_at
    ) THEN
        RAISE EXCEPTION 'overlapping shift window'
            USING ERRCODE = 'exclusion_violation';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assignments_no_overlap ON v1.assignments;
CREATE TRIGGER trg_assignments_no_overlap
    BEFORE INSERT OR UPDATE ON v1.assignments
    FOR EACH ROW
    EXECUTE FUNCTION v1.prevent_assignment_overlap();

-- Rules ----------------------------------------------------------------------

CREATE TABLE v1.agents (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    asset_id uuid NOT NULL,
    active_version_id uuid,
    status text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_agents_status CHECK (status IN ('active', 'paused', 'retired')),
    CONSTRAINT uq_agents_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_agents_asset FOREIGN KEY (site_id, asset_id) REFERENCES v1.assets (site_id, id)
);

CREATE TABLE v1.versions (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    agent_id uuid NOT NULL,
    number integer NOT NULL,
    author_id uuid NOT NULL,
    limit_id uuid NOT NULL,
    duration_s integer NOT NULL,
    actions jsonb NOT NULL,
    status text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_versions_number CHECK (number >= 1),
    CONSTRAINT ck_versions_duration CHECK (duration_s > 0),
    CONSTRAINT ck_versions_status CHECK (
        status IN ('draft', 'replayed', 'active', 'paused', 'retired', 'rejected')
    ),
    CONSTRAINT ck_versions_actions CHECK (
        jsonb_typeof(actions) = 'array'
        AND jsonb_array_length(actions) >= 1
        AND actions <@ '["ticket", "history", "alert", "inventory", "lessons"]'::jsonb
    ),
    CONSTRAINT uq_versions_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_versions_agent_number UNIQUE (agent_id, number),
    CONSTRAINT fk_versions_agent FOREIGN KEY (site_id, agent_id) REFERENCES v1.agents (site_id, id),
    CONSTRAINT fk_versions_author FOREIGN KEY (site_id, author_id) REFERENCES v1.memberships (site_id, user_id),
    CONSTRAINT fk_versions_limit FOREIGN KEY (site_id, limit_id) REFERENCES v1.limits (site_id, id)
);

-- Added after versions exist so the agent/version cycle is valid.
ALTER TABLE v1.agents
    ADD CONSTRAINT fk_agents_active_version
    FOREIGN KEY (site_id, active_version_id) REFERENCES v1.versions (site_id, id);

CREATE TABLE v1.replays (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    version_id uuid NOT NULL,
    fixture_id text NOT NULL,
    result text NOT NULL,
    evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_replays_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_replays_version FOREIGN KEY (site_id, version_id) REFERENCES v1.versions (site_id, id)
);

CREATE TABLE v1.reviews (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    version_id uuid NOT NULL,
    reviewer_id uuid NOT NULL,
    decision text NOT NULL,
    reason text,
    decided_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_reviews_decision CHECK (decision IN ('approve', 'reject', 'return')),
    CONSTRAINT uq_reviews_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_reviews_version FOREIGN KEY (site_id, version_id) REFERENCES v1.versions (site_id, id),
    CONSTRAINT fk_reviews_reviewer FOREIGN KEY (site_id, reviewer_id) REFERENCES v1.memberships (site_id, user_id)
);

CREATE TABLE v1.rule_state (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    version_id uuid NOT NULL UNIQUE,
    last_event_at timestamptz,
    high_since timestamptz,
    armed boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_rule_state_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_rule_state_version FOREIGN KEY (site_id, version_id) REFERENCES v1.versions (site_id, id)
);

-- Execution ------------------------------------------------------------------

CREATE TABLE v1.incidents (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    asset_id uuid NOT NULL,
    signal_id uuid NOT NULL,
    version_id uuid NOT NULL,
    queue_id uuid NOT NULL,
    owner_id uuid,
    state text NOT NULL,
    opened_at timestamptz NOT NULL,
    findings text,
    ticket_status text,
    closed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_incidents_state CHECK (state IN ('open', 'acknowledged', 'closed')),
    CONSTRAINT ck_incidents_closed CHECK ((state = 'closed') = (closed_at IS NOT NULL)),
    CONSTRAINT uq_incidents_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_incidents_asset FOREIGN KEY (site_id, asset_id) REFERENCES v1.assets (site_id, id),
    CONSTRAINT fk_incidents_signal FOREIGN KEY (site_id, signal_id) REFERENCES v1.signals (site_id, id),
    CONSTRAINT fk_incidents_version FOREIGN KEY (site_id, version_id) REFERENCES v1.versions (site_id, id),
    CONSTRAINT fk_incidents_queue FOREIGN KEY (site_id, queue_id) REFERENCES v1.queues (site_id, id),
    CONSTRAINT fk_incidents_owner FOREIGN KEY (site_id, owner_id) REFERENCES v1.memberships (site_id, user_id)
);

-- At most one incident that is still open for a site, asset and signal.
-- Acknowledged alerts stay open; only state 'closed' leaves the index.
CREATE UNIQUE INDEX uq_incidents_one_open
    ON v1.incidents (site_id, asset_id, signal_id)
    WHERE state <> 'closed';

CREATE TABLE v1.runs (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    version_id uuid NOT NULL,
    incident_id uuid,
    status text NOT NULL,
    correlation_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_runs_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_runs_version FOREIGN KEY (site_id, version_id) REFERENCES v1.versions (site_id, id),
    CONSTRAINT fk_runs_incident FOREIGN KEY (site_id, incident_id) REFERENCES v1.incidents (site_id, id)
);

CREATE TABLE v1.steps (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    run_id uuid NOT NULL,
    name text NOT NULL,
    attempt integer NOT NULL,
    outcome text,
    evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
    finished_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_steps_attempt CHECK (attempt >= 1),
    CONSTRAINT uq_steps_site_id UNIQUE (site_id, id),
    CONSTRAINT uq_steps_run_name_attempt UNIQUE (run_id, name, attempt),
    CONSTRAINT fk_steps_run FOREIGN KEY (site_id, run_id) REFERENCES v1.runs (site_id, id)
);

CREATE TABLE v1.tickets (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    incident_id uuid NOT NULL UNIQUE,
    external_id text,
    state text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_tickets_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_tickets_incident FOREIGN KEY (site_id, incident_id) REFERENCES v1.incidents (site_id, id)
);

CREATE TABLE v1.alerts (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    incident_id uuid NOT NULL,
    queue_id uuid NOT NULL,
    delivered_at timestamptz,
    ack_by uuid,
    ack_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_alerts_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_alerts_incident FOREIGN KEY (site_id, incident_id) REFERENCES v1.incidents (site_id, id),
    CONSTRAINT fk_alerts_queue FOREIGN KEY (site_id, queue_id) REFERENCES v1.queues (site_id, id),
    CONSTRAINT fk_alerts_ack_by FOREIGN KEY (site_id, ack_by) REFERENCES v1.memberships (site_id, user_id)
);

CREATE TABLE v1.handovers (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    shift_end timestamptz NOT NULL,
    snapshot jsonb NOT NULL,
    accepted_by uuid,
    accepted_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_handovers_site_id UNIQUE (site_id, id),
    CONSTRAINT fk_handovers_accepted_by FOREIGN KEY (site_id, accepted_by) REFERENCES v1.memberships (site_id, user_id)
);

-- Delivery and audit ---------------------------------------------------------

CREATE TABLE v1.outbox (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    key text NOT NULL UNIQUE,
    kind text NOT NULL,
    payload jsonb NOT NULL,
    attempts integer NOT NULL DEFAULT 0,
    due_at timestamptz NOT NULL,
    lease_until timestamptz,
    state text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ck_outbox_attempts CHECK (attempts >= 0),
    CONSTRAINT ck_outbox_state CHECK (state IN ('pending', 'leased', 'done', 'dead')),
    CONSTRAINT uq_outbox_site_id UNIQUE (site_id, id)
);

CREATE INDEX outbox_due_pending_idx
    ON v1.outbox (due_at)
    WHERE state = 'pending';

CREATE TABLE v1.audit (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    actor_id uuid NOT NULL,
    action text NOT NULL,
    resource_id text NOT NULL,
    result text NOT NULL,
    trace_id text NOT NULL,
    at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT fk_audit_actor FOREIGN KEY (site_id, actor_id) REFERENCES v1.memberships (site_id, user_id)
);

CREATE INDEX audit_trace_id_idx ON v1.audit (trace_id);
CREATE INDEX audit_site_at_idx ON v1.audit (site_id, at DESC);

CREATE TABLE v1.idempotency_keys (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES v1.sites (id),
    user_id uuid NOT NULL,
    key text NOT NULL,
    method text NOT NULL,
    path text NOT NULL,
    body_sha256 text NOT NULL,
    status_code integer NOT NULL,
    response_json jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    CONSTRAINT fk_idempotency_actor FOREIGN KEY (site_id, user_id) REFERENCES v1.memberships (site_id, user_id),
    CONSTRAINT uq_idempotency_binding UNIQUE (key, method, path, site_id, user_id)
);

CREATE INDEX idempotency_keys_expires_idx ON v1.idempotency_keys (expires_at);
