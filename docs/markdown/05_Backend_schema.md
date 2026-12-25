# Backend schema

Kriyant • Design 1.0 • 25 December 2026

## PostgreSQL data dictionary

Logical schema for one or more sites. Each row uses a UUID id, created_at timestamptz and a non-null site_id except the global identity and site tables. Human-readable codes are display fields.

### Identity and digital twins

**sites / users**  
sites(code text unique, zone text). users(subject text unique, display_name text, locale text). memberships(user_id, role, line_id nullable, active bool). Check site and assigned line on every object request.

**lines / assets**  
lines(code, name). assets(line_id, code, state). Unique asset code within site. signals(asset_id, metric, unit, stale_after_s int). limits(signal_id, revision int, value numeric, approved_by). Never edit a referenced limit.

**samples**  
signal_id, event_id text, observed_at timestamptz, value numeric, quality enum. Unique (site_id, event_id). Index (site_id, signal_id, observed_at DESC). Store the newest valid observation separately from late history.

**lessons**  
asset_id, author_id, consent_at, revision, body text, repair_refs jsonb, reviewer_id, status, retired_at. Require source and separate reviewer before approval. Retire without exposing withdrawn content to new searches.

**assignments**  
line_id, queue_id, owner_id nullable, starts_at, ends_at. Reference queues(site_id, code). Require starts_at before ends_at. Disallow overlapping active windows per line using half-open time intervals.

**Integrity boundary**

Use composite foreign keys on (site_id, id) for site-owned records. Link user actions to active memberships. Store UTC timestamps and render site time only at the presentation layer.

## Execution and audit records

The relationship is one agent to many versions, one version to many runs and one incident to at most one ERP ticket. Assign stable IDs before issuing any external request.

### Runtime tables

**agents / versions**  
agents(asset_id, active_version_id, status). versions(agent_id, number, author_id, limit_id, duration_s, actions jsonb, status). Unique (agent_id, number). Check positive duration and validate actions against a closed schema.

**replays / reviews**  
replays(version_id, fixture_id, result, evidence jsonb). reviews(version_id, reviewer_id, decision, reason, decided_at). A passing replay must refer to the exact immutable version approved.

**rule_state / runs**  
rule_state(version_id unique, last_event_at, high_since, armed). runs(version_id, incident_id, status, correlation_id). steps(run_id, name, attempt, outcome, evidence_refs, finished_at). Unique (run_id, name, attempt).

**incidents / tickets**  
incidents(asset_id, signal_id, version_id, queue_id, owner_id, state, opened_at, findings, closed_at). Partial unique (site_id, asset_id, signal_id) while open. tickets(incident_id unique, external_id, state).

**alerts / handovers**  
alerts(incident_id, queue_id, delivered_at, ack_by, ack_at). handovers(shift_end, snapshot jsonb, accepted_by, accepted_at). Snapshot contains references and owner state, never full voice recordings.

**outbox / audit**  
outbox(key unique, kind, payload, attempts, due_at, lease_until, state). audit(actor_id, action, resource_id, result, trace_id, at). Index pending jobs by due_at and audit by trace_id. Restrict routine users to audit reads.

**Migration plan**

Create identity and assets first, then versions and incidents, then delivery tables. Add the active-version foreign key after versions exist. Test unique constraints and rollback on synthetic data.

