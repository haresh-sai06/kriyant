# Operations contracts (Phase 02)

Storage and HTTP for `/v1/ops`. Normalized readings stay in `v1.samples`. Extension tables only reference existing asset and signal ids. Demo personas are not production credentials. `machine_clients` is machine authentication and is not a human membership.

`GET /v1/ops/context` is mounted on `app.main:app` because `routes_handovers.py` includes `app.v1.ops.router`. `backend/app/main.py` is unchanged.

## Entity relationships

```mermaid
erDiagram
  sites ||--o{ connections : owns
  lines ||--o{ connections : scopes
  memberships ||--o{ connections : created_by
  connections ||--o{ machine_clients : authenticates
  connections ||--o{ discovery_runs : scans
  discovery_runs ||--o{ candidates : finds
  connections ||--o{ candidates : identity
  assets ||--o| asset_profiles : describes
  lines ||--o{ asset_profiles : scopes
  connections ||--o{ signal_bindings : maps
  assets ||--o{ signal_bindings : target
  signals ||--o{ signal_bindings : target
  candidates ||--o{ signal_bindings : evidence
  lines ||--o{ topology_edges : scopes
  assets ||--o{ topology_edges : from
  assets ||--o{ topology_edges : to
  sites ||--o{ ops_jobs : queues
  lines ||--o{ ops_jobs : scopes
  signals ||--o{ samples : readings
```

`samples` is the only store for normalized numeric readings. Bindings do not copy values. Later phases may add rejected events, pipeline revisions, replays, deployments, forecasts, and feedback as further extension tables.

Stable external identity is `(connection_id, external_device_key, tag_key)`.

## Tables

All tenant rows carry `site_id`. Composite foreign keys use `(site_id, id)` so a child cannot point at another site's parent. Line scope is the caller's membership line. Triggers `trg_asset_profiles_line`, `trg_topology_edges_line`, and `trg_signal_bindings_scope` reject a line or parent that does not match the asset, signal, or connection. Postgres copies live in `db/migrations/002_ops_foundations.sql`. SQLite tests install the same tables through that file (schema prefix removed) or through `create_all` after `app.v1.ops.models` is imported.

| Table | Columns | Uniqueness and checks |
| --- | --- | --- |
| `schema_migrations` | `version text pk`, `applied_at timestamptz` | Version `002` is recorded once. |
| `connections` | `id`, `site_id`, `line_id`, `name`, `kind`, `status`, `transport_state`, `created_by`, `created_at`, `updated_at` | `kind` is `simulator` or `external_gateway`. `status` is `draft`, `active`, or `disabled`. `transport_state` is `unknown`, `reachable`, or `offline`. Unique `(site_id, id)` and `(site_id, line_id, name)`. |
| `machine_clients` | `id`, `site_id`, `connection_id`, `client_key`, `secret_hash`, `created_at` | Unique `(site_id, client_key)`. Only the SHA-256 hex digest is stored. |
| `discovery_runs` | `id`, `site_id`, `connection_id`, `scan_key`, `status`, `created_at` | `status` is `queued`, `completed`, or `failed`. Unique `(site_id, connection_id, scan_key)` so a scan is not repeated. |
| `candidates` | `id`, `site_id`, `discovery_run_id`, `connection_id`, `external_device_key`, `tag_key`, `proposed_asset_id`, `proposed_signal_id`, `confidence numeric(5,4)`, `mapping_state`, `created_at` | `mapping_state` is `unmatched`, `proposed`, `confirmed`, or `rejected`. Confidence is null or from 0 to 1. Unique `(discovery_run_id, external_device_key, tag_key)`. |
| `asset_profiles` | `id`, `site_id`, `line_id`, `asset_id`, `label`, `created_at` | One profile per `(site_id, asset_id)`. `line_id` must equal `assets.line_id`. |
| `signal_bindings` | `id`, `site_id`, `connection_id`, `asset_id`, `signal_id`, `candidate_id`, `external_device_key`, `tag_key`, `unit`, `status`, `created_at` | `status` is `draft`, `active`, or `retired`. Partial unique index `uq_signal_bindings_active_identity` on `(site_id, connection_id, external_device_key, tag_key)` where `status = 'active'`. Partial unique index `uq_signal_bindings_active_signal` on `(site_id, signal_id)` where `status = 'active'`. |
| `topology_edges` | `id`, `site_id`, `line_id`, `from_asset_id`, `to_asset_id`, `relation`, `revision`, `created_at` | `relation` is `feeds`, `drives`, `contains`, or `monitors`. `revision >= 1`. Endpoints differ. Unique `(site_id, from_asset_id, to_asset_id, relation, revision)`. Index `(site_id, line_id, relation)`. Both assets must sit on `line_id`. |
| `ops_jobs` | `id`, `site_id`, `line_id`, `kind`, `status`, `dedup_key`, `payload jsonb`, `attempts`, `not_before`, `last_error`, `created_at` | `status` is `queued`, `leased`, `succeeded`, `failed`, or `cancelled`. `attempts >= 0`. Partial unique index `uq_ops_jobs_active_dedup` on `(site_id, dedup_key)` where status is `queued` or `leased`. Index `(site_id, status, not_before)`. |

Ids are UUIDs. Timestamps are UTC (`timestamptz` on Postgres). The API renders them with a `Z` suffix.

## Roles

Membership role is the authority. The body cannot set a role or a site.

| Capability | operator | technician | supervisor | admin |
| --- | --- | --- | --- | --- |
| Read operations data in the membership site and line | yes | yes | yes | yes |
| Curate mappings and draft proposals | no | yes | yes | yes |
| Manage simulator connections | no | no | yes | yes |
| Review another author's revision (capability only in this phase) | no | no | yes | yes |
| Manage external gateway configuration | no | no | no | yes |

No admin is seeded. Tests insert subject `ops-admin` on site 1, line L1. Incident and handover role checks are unchanged.

A revoked membership (`active` false) fails identity with `401 unauthorized`.

## Error codes

Ops handlers raise `V1Error`. The existing `/v1` envelope is `{code, message, traceId}`.

| Code | HTTP | When |
| --- | --- | --- |
| `validation` | 422 | Body, unit, cursor, limit, confidence, or a signal that does not belong to the named asset. |
| `forbidden` | 403 | Role is not allowed. A line on the same site outside the membership is also forbidden when it was named explicitly. |
| `stale_revision` | 409 | `expectedRevision` is not the current topology revision. |
| `conflict` | 409 | Idempotency key reused with another body, repeated scan, duplicate active binding, or duplicate active job. |
| `dependency_offline` | 503 | Stored `transport_state` is not `reachable`. Probe does not open a socket and does not report success. |
| `insufficient_evidence` | 409 | Binding saved without `operatorConfirmed` or an already confirmed candidate. |
| `unauthorized` | 401 | Missing or unknown persona, including a revoked membership. |
| `not_found` | 404 | Cross-site reference. The response does not echo the foreign id. |

`limit` defaults to 50 and must be from 1 to 100. List cursors are opaque and order by `(created_at, id)`.

## Endpoints

Writes that change rows require `Idempotency-Key`. The existing helper scopes the key by user, site, method, path, and body SHA-256. The same body returns the stored response. A different body returns `409 conflict`. A concurrent duplicate is committed once. The loser returns that response or `409` if the first transaction is not visible yet. The connection row count stays one.

Probe is a POST because it is an action, and it does not require an idempotency key because it does not write.

| Method | Path | Who | Result |
| --- | --- | --- | --- |
| GET | `/v1/ops/context` | any reader | Site, lines in scope, role, capabilities, `serverTime`, feature flags, provenance. |
| GET | `/v1/ops/connections` | any reader | Page of connections. Query: `cursor`, `limit`, `siteId` (must be the caller's site). |
| POST | `/v1/ops/connections` | supervisor or admin for `simulator`; admin for `external_gateway` | `201` connection. `identity` is `simulator` or `external_gateway`. `machineClientKey` is returned. The secret is not. |
| GET | `/v1/ops/connections/{connection_id}` | any reader | One connection in scope. |
| POST | `/v1/ops/connections/{connection_id}/probe` | any reader | `200` only when stored transport is `reachable`, with `networkScan: false` and `checked: "stored-state"`. Otherwise `503 dependency_offline`. |
| POST | `/v1/ops/connections/{connection_id}/discovery-runs` | curator | `201` run and candidates. Same `scanKey` conflicts. |
| POST | `/v1/ops/bindings` | curator | `201` active binding and an asset profile when missing. `readings` is `v1.samples`. |
| POST | `/v1/ops/topology-edges` | curator | `201` with `revision = expectedRevision + 1`. |
| GET | `/v1/ops/jobs` | any reader | Page of jobs. Payload secrets are rejected on create and are not stored. |
| POST | `/v1/ops/jobs` | curator | `201` queued job. A second queued or leased job with the same `dedupKey` conflicts. |

Successful responses set `X-Request-Id` and `X-Data-Provenance`. Bodies include `provenance.source`, `provenance.generatedAt`, and `provenance.demoPersona: true`.

Feature flags after Phase 02: `ops.context`, `ops.connections`, `ops.discovery`, and `ops.jobs` are true. Phase 03 sets `ops.ingest` true. `ops.pipelines` and `ops.forecasts` stay false.

### Phase 05

| Method | Path | Role | Result |
| --- | --- | --- | --- |
| GET | `/v1/ops/discoveries/{id}` | reader | Grouped devices, exact/suggested/unresolved bands, completion counts. |
| PATCH | `/v1/ops/candidates/{id}` | curator | Optimistic `expectedRevision`. Unit correction, include, or ignore with reason. |
| POST | `/v1/ops/discoveries/{id}/confirm` | curator | Confirmed mappings only. Partial results. Production ack is separate from bindings. |
| GET, PATCH | `/v1/ops/assets/{id}/profile` | reader / curator | Profile revision, untrusted manual excerpts, no external model. |
| POST | `/v1/ops/assets/analyze` | curator | One `asset.analyze` job per profile revision. Deduplicated. |

Migration `005_ops_discovery.sql` adds review columns and `ops_approvals`. A remap sets pending approvals to `invalidated`. `sim.observe` writes samples for active bindings and does not evaluate rules. Suggested topology stays in `connections.setup_json` with `reviewed: false` until a later review.

## Phase 03 — intake, readings, jobs

External `POST /v1/ops/telemetry/batches` accepts only a machine-client bearer token, and only when `OPS_MACHINE_INTAKE=enabled`. A persona subject is `403 forbidden` and is never a producer. Until that environment variable is set, the route returns `403 dependency_offline`. The local simulator calls `accept_batch` in process and does not use the HTTP gate.

Request limits, tested at the boundary: body at most 65536 bytes, at most 50 events, observation time at most 120 seconds after server time. Values must be finite and fit `Numeric(12, 4)` after conversion. The only documented conversions are `in/s` and `mm/s` with factor 25.4. Unknown tags, unbound devices, unsupported units, and unknown quality or mode are rejected. `bad` and `uncertain` quality can still be stored and stay visible. Missing intervals are not filled with zeros.

Each result is `accepted`, `duplicate`, `quarantined`, or `rejected` with a reason. The sample event id is namespaced by connection (`src:` plus a SHA-256 prefix) because `samples.event_id` is unique per site. The full `connection:event` string is on `sample_extensions`. An identical resend is a duplicate. The same identity with a different payload is `409 conflict`. One accepted sample exists per signal per observation instant. A late or equal-time event is quarantined so the timestamp cursor cannot skip or rewrite it. `observedAt` is event time. `receivedAt` is server receipt. `connections.last_heartbeat_at` is the last authenticated batch receipt, not an observation time.

| Method | Path | Who | Result |
| --- | --- | --- | --- |
| POST | `/v1/ops/telemetry/batches` | machine client when intake is enabled | Per-event results. Persona tokens are rejected. |
| GET | `/v1/ops/assets` | any reader | Line assets with latest value, quality, status, last good time, source, age, and `serverTime`. |
| GET | `/v1/ops/assets/{asset_id}` | any reader | One asset in the membership site and line. |
| GET | `/v1/ops/assets/{asset_id}/series` | any reader | Query `signalId`, `from`, `to`, `maxPoints`. Window at most 7 days. `maxPoints` is 2–1000 (default 500). Long ranges return extrema-preserving buckets and mark gaps. |
| GET | `/v1/ops/snapshot` | any reader | Same asset bundle plus at most 50 open incidents. Query count is fixed: assets, latest samples, last good samples, incidents, heartbeats. |

`db/migrations/003_ops_ingest.sql` adds `sample_extensions`, `telemetry_quarantine`, `ingest_cursors`, `connections.last_heartbeat_at`, and job lease columns. Rollback is `003_ops_ingest_rollback.sql`. Postgres was not applied in this sandbox.

Operations jobs run as `python -m worker.ops_jobs`. That process is not started by a FastAPI import or a browser request. `python -m worker.main` still evaluates excursions and the outbox on its own tick. Claim is a conditional update with a 30 second lease, 5 attempts, backoff `(2, 8, 30, 60, 120)` seconds, cancellation, and a heartbeat file named by `OPS_JOB_HEARTBEAT`. An `evaluate_signal` job calls `worker.excursion.run_once` once per job. A payload with `evaluated: true` is not evaluated again. SQLite returns naive UTC datetimes; comparisons use `as_utc`.

Mounted OpenAPI methods are asserted in `backend/tests/test_ops_foundations.py`. The original `contracts/Kriyant_OpenAPI.yaml` is not modified.

## Migration, disable, repeat startup

`init_schema` imports `app.v1.ops.models` before `create_all`, then calls `ensure_ops_storage`.

- Fresh process: `create_all` builds legacy and extension tables. `ensure_ops_storage` installs triggers and inserts version `002`.
- Upgrade of a populated copy: if `connections` is missing and `sites` exists, the SQL file is applied, then version `002` is inserted. Sample and asset rows stay.
- Repeat: a second call returns `already` and does not insert another version row.
- `create_all` alone does not record the version and is not the upgrade path for a database that only has `001_init.sql`.

Disable without dropping rows: `app.v1.ops.migrate.disable_ops` sets every connection to `disabled` and cancels `queued` or `leased` jobs. Samples stay.

Rollback: `db/migrations/002_ops_foundations_rollback.sql`, invoked by `rollback_ops_foundations`, drops only the extension tables, including `schema_migrations`. It does not drop sites, assets, signals, samples, incidents, tickets, or other `001` tables. Running it twice is safe.

Postgres was not executed in this sandbox. The SQL is the Postgres form. SQLite tests translate `v1.` away and map `uuid`, `timestamptz`, and `jsonb` onto SQLite type names. Foreign keys are on (`PRAGMA foreign_keys=ON` in `create_v1_engine`).

## Frontend client

`frontend/src/lib/ops/types.ts` matches the JSON names above. `frontend/src/lib/ops/client.ts` calls the network with `Authorization: Bearer`, `X-Demo-User`, `X-Request-Id`, and an abort signal. Writes also send `Idempotency-Key`. HTTP failures and network failures throw `OpsClientError`. The module does not import `v1Api` and does not switch to mock incidents when `NEXT_PUBLIC_USE_MOCKS` is set.

## Phase 04 simulator

`004_ops_simulator.sql` adds connection lifecycle columns plus `sim_emitters` and `sim_preview_points`. Preview rows are labelled demo and are not `samples`. They cannot create incidents. Confirmed bindings are required before any later phase writes live samples.

`POST /v1/ops/connections/{id}/test` for `kind=simulator` stays in-process and does not open a socket. For `kind=external_gateway` the same route checks the trusted local adapter registry and stored mapping errors, sets `socketOpened` false, and does not dial a browser-supplied endpoint. See `docs/ops/GATEWAY.md`.

| Method | Path | Who | Result |
| --- | --- | --- | --- |
| POST | `/v1/ops/connections/{id}/test` | supervisor or admin | In-process simulator check. One emitter per connection. |
| POST | `/v1/ops/connections/{id}/discover` | supervisor or admin | Queues `sim.discover`. A second click while that job is queued is deduplicated. |
| POST | `/v1/ops/connections/{id}/pause` | supervisor or admin | Pauses the emitter and cancels queued preview jobs. |
| POST | `/v1/ops/connections/{id}/resume` | supervisor or admin | Continues the same sequence. Does not backfill a gap. |
| POST | `/v1/ops/connections/{id}/scenario` | supervisor or admin | Body `{scenario}`. New run id and transition time. Past preview points stay. |
| POST | `/v1/ops/connections/{id}/replay` | supervisor or admin | Body `{steps}` from 1 to 12. Virtual timestamps are at or before server time. Cadence stays 5 seconds. |

Industry hint on create is `automotive`, `robotics`, or `other`. Manifest versions are `automotive-1`, `robotics-1`, and `other-1`. Each industry manifest includes one optional unclassified tag with a missing unit. Fictional limits are marked `approved: false`.

`python -m worker.ops_jobs` runs `sim.discover` and `sim.preview`. The browser does not emit readings.
