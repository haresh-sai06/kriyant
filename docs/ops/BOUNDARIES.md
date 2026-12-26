# Operations boundaries (Phase 00)

Recorded on branch `feat/member2-ops-platform` at `9346e987189ab52535551e06f290e40b1f507272`. Working tree was clean before this phase. No application code was changed.

This document is the ownership map. Later phases implement against it. `docs/ops/STATUS.md` is the running handoff.

## Checkout

| Item | Value |
| --- | --- |
| Branch | `feat/member2-ops-platform` (no upstream) |
| Parent history | `feat/member2-runtime-incidents-handover` is merged to `main` at `f17da8f` |
| This branch tip before Phase 00 docs | `9346e98` prompt pack plus `001_init` ticket status |
| Untracked before this phase | none |
| Modified before this phase | none |

Protected-file review method: `docs/ops/baseline-protected-sha256.txt` lists SHA-256 of source bytes. Re-check with `sha256sum -c docs/ops/baseline-protected-sha256.txt` from the repo root. The file excludes credentials, `node_modules`, `.next`, and `__pycache__`. `frontend/src/components/ops/OpsChrome.tsx` is Member 2 owned and is not in that list. A mismatch on a listed path is a protected-file regression unless the orchestrator recorded an approved exception.

## Who owns what

Member 2 (this work) may add or edit:

- `frontend/src/app/ops/**`, `frontend/src/components/ops/**`, `frontend/src/lib/ops/**`
- existing `frontend/src/app/incidents/**`, `frontend/src/app/handover/**`
- `backend/app/v1/**` (additive), `worker/**`
- `backend/tests/test_ops_*`
- `db/migrations/002_*` and later, next free number is **002**
- `docs/ops/**`
- standalone ops test and connector directories

Leave in place: `db/migrations/001_init.sql`, `db/seed.sql`, `backend/tests/test_v1_*.py`, mock ERP behavior, and every current `/v1` and `/api` handler.

Do not edit: `frontend/src/app/{page.tsx,layout.tsx,globals.css}`, `/machine`, `/agent`, `/process`, `/experience`, `KriyantWorkspace`, `Ribbon`, `Session`, `PressView`, `press.ts`, `frontend/src/lib/api.ts`, `backend/app/main.py`, `backend/app/worker.py`, `backend/app/routes/**`, public models, speech, consent, Studio review and replay, `backend/app/auth.py`, `backend/app/services.py`, `backend/app/sarvam_client.py`, `contracts/Kriyant_OpenAPI.yaml`, compose and Render files, package manifests and lockfiles. `frontend/src/lib/v1Api.ts` stays a compatibility boundary. New UI calls a new operations client and may import existing types and persona helpers. Do not change its exported contracts.

`SessionGate` in the root layout stays. Operations pages remain behind it. Leave room for the account button. Do not claim the Studio cookie session as `/v1` authorization.

## How URLs stay without editing the root layout

Next.js App Router maps a folder to a URL. These files already exist and must keep their paths:

| URL | File |
| --- | --- |
| `/` | `frontend/src/app/page.tsx` (Studio) |
| `/machine`, `/agent`, `/experience`, `/process` | matching `page.tsx` under `frontend/src/app/` |
| `/incidents` | `frontend/src/app/incidents/page.tsx` |
| `/incidents/[id]` | `frontend/src/app/incidents/[id]/page.tsx` |
| `/handover` | `frontend/src/app/handover/page.tsx` |

`frontend/src/app/layout.tsx` wraps every page in `SessionGate` and sets `html[data-theme]` from `localStorage` key `kriyant-theme`. New routes are new folders, for example `frontend/src/app/ops/page.tsx` becomes `/ops`. That does not require a layout edit. Operations CSS variables stay under a module root and read the inherited `data-theme`.

`npm run build` (Next 15.5.31) already emits `/incidents`, dynamic `/incidents/[id]`, and `/handover`. There is no `/ops` route yet.

## Where `/v1/ops` can mount

`backend/app/main.py` builds `app` and, after CORS and the v1 error handlers, includes routers in this order:

1. `auth.router` at `/api/auth`
2. `workspace.router`
3. `v1_access_shifts_router` prefix `/v1`
4. `v1_incidents_router` prefix `/v1`
5. `v1_handovers_router` prefix `/v1`
6. domain routers `agent`, `machine`, `experience`, `process`, each with `auth.current_user`

Startup (`lifespan`) calls `init_db()`, `init_v1()`, Member 1 seed, account bootstrap, then optionally the embedded Member 1 worker (`EMBEDDED_WORKER`, default off).

The dedicated operations router should be an `APIRouter` with `prefix="/v1/ops"` registered with one `include_router` **after** the three existing `/v1` routers and **before** the domain loop. The include stays outside handlers. The router module must not import `app.main`.

That include is a protected-file edit, so it is **not applied** in Phase 00. Until an approved one-line integration lands, ship the router unmounted, test it on an isolated FastAPI app, and keep the proposed diff here:

```diff
--- a/backend/app/main.py
+++ b/backend/app/main.py
@@
 from app.v1.routes_incidents import router as v1_incidents_router
 from app.v1.store import init_v1
+from app.v1.ops.router import router as v1_ops_router
@@
 app.include_router(v1_handovers_router)
+app.include_router(v1_ops_router)
 for domain in (agent, machine, experience, process):
```

Integration status: **pending**. Do not start a second FastAPI process as a silent substitute. `app.services:gateway` proxies only `/api/*` and does not mount `/v1`. Compose service `api` runs that gateway. `uvicorn app.main:app` is the process that serves both `/api` and `/v1`.

`contracts/Kriyant_OpenAPI.yaml` has no `/v1` paths. It is the original Studio contract and stays unchanged. Operations OpenAPI is whatever FastAPI generates from the mounted router, checked in tests when the router exists.

## Two sample paths

There is no HTTP writer for `v1.samples`.

**Studio telemetry.** `POST /api/twins/{machine_id}/machine/readings` (`backend/app/routes/machine.py`) requires the Studio session (`current_user` on the domain router). It locks public `Machine`, checks the metric and unit against `approved_limits_json`, rejects timestamps more than 5 seconds ahead, inserts `SensorReading`, and enqueues a `durable_jobs` row `evaluate_rule` deduped by `reading:{machine_id}:{event_id}`. `backend/app/worker.py` (`python -m app.worker`) polls `durable_jobs` with the Member 1 engine. A second route, `POST /api/simulator/telemetry`, writes simulated readings for the same public tables. Nothing in this path reads or writes schema `v1`.

**Member 2 samples.** `v1.samples` is created by `db/migrations/001_init.sql` and by `init_v1()` / `create_all`. Columns include `site_id`, `signal_id`, `event_id` (unique per site), `observed_at`, numeric `value`, and `quality` in `good|bad|uncertain`. Seed inserts three historical rows (`EVT-S12-001`, `EVT-S12-002`, `EVT-S21-001`). Tests insert more. `worker/main.py` (`python -m worker.main`) calls `worker.excursion.run_once` then `worker.outbox.process_available`. Excursion reads `v1.samples` for active `Version` / `RuleState` / `Limit` / `Signal` / `Asset`. A point counts only when quality is `good` and the value is strictly above the approved limit. Equality, other quality, or a gap **greater than hardcoded `GAP_S = 15`** clears `high_since`. The gap constant is not read from `signals.stale_after_s` (seeded to 15). Duration comes from `version.duration_s` (seeded 300). One open incident and one `evidence_erp` outbox job are created. The rule stays disarmed until the incident is closed and a later in-limit good sample arrives. Evidence, alerts, and mock ERP delivery follow in the same worker process. They never write public `sensor_readings` or `incidents`.

PostgreSQL tables live in schema `v1` via `schema_translate_map`. SQLite tests use the same table names in the default schema, with `PRAGMA foreign_keys=ON` and SQL triggers for assignment overlap. `V1_DATABASE_URL` overrides `DATABASE_URL` for the v1 engine only.

## Identity and fallback

| Surface | Identity | Scope |
| --- | --- | --- |
| `/api/*` | HTTP-only session cookie from `/api/auth/login` | Studio user `operator` or `supervisor` |
| `/v1/*` | `Authorization: Bearer <subject>` or `X-Demo-User` | Seeded persona. Site and line come from active membership. `X-Site-Id` may select only a site the caller already belongs to. |

Personas: `meena` (operator, site-1), `ravi` (technician), `shift-lead-a`, `shift-lead-b` (supervisors on L1 half-open shifts), `site2-user` (supervisor, site-2). These are demo impersonations. They are not production credentials.

`SessionGate` blocks every page, including `/incidents`, until `/api/auth/me` succeeds. The operations persona switcher (`kriyant-demo-user` in `localStorage`) is a second, separate control inside `OpsChrome`. It does not sign the user into Studio.

`v1Api.ts` sends the persona as both bearer and `X-Demo-User`. If `NEXT_PUBLIC_USE_MOCKS=true`, it never calls the API. If the fetch throws a network error, it **silently switches to in-browser mock incidents** and labels the banner as an offline demo. HTTP error statuses throw `V1Error` and do not fall back. New operations actions must not use that silent fallback.

## Allowlist, names, language, parts

Studio allowlist (`backend/app/engine.py` plus `seed.py` on machine `M-12`):

- Allowed: `notify_maintenance`, `open_demo_erp_ticket`, `escalate_shift_handover`
- Rejected control words: `stop_machine`, `shutdown`, `override_plc`, `cut_power`, `change_setpoint`
- Approved metrics on that one machine: `vibration_mm_s` (mm/s, default 7.5, envelope 1–12) and `temperature_c` (°C, default 78, envelope 30–95)
- Duration for a Studio rule draft: 60–3600 seconds. Gap reset in the Studio evaluator uses `worker_max_gap_seconds` (default 90), which is a different rule from v1 `GAP_S`

v1 seed world (see `docs/MEMBER2_HANDOFF.md`): sites `site-1` / `site-2`, lines `L1` / `L2`, assets `M12` / `M21`, signals `S12_VIB` / `S21_VIB`, limits `L7` and `L21` at 7.5 mm/s.

Press-only assumptions still in the Member 2 path:

- `worker/evidence.py` `summaries_for` always says the asset stayed above its **vibration** limit, in English and Tamil, regardless of metric or unit.
- `default_inventory_fetcher` always returns SKU `BRG-LOCKNUT` (“Drive-end bearing locknut”) and ignores site and signal.
- Lessons and repairs are loaded for the incident asset, not for a machine class. The same bearing story is what the frontend mock shows for M12.
- Excursion gap is fixed at 15 seconds. The module docstring also states a 300 second clock; the code uses `version.duration_s`.
- Studio UI, seed, and the sign-in panel describe a single hydraulic spindle press, machine id `M-12` (hyphen). v1 uses code `M12` (no hyphen). Those identifiers are different rows in different schemas.

No plant network, PLC write, or live ERP exists in this checkout. Mock ERP is `mock-erp/main.py` on port 8010. A failed write must stay a failure. Compose already runs both workers as separate services (`worker` vs `runtime-worker`).

## Environment names (values omitted)

| Name | Used by |
| --- | --- |
| `DATABASE_URL` | Member 1 settings and, if `V1_DATABASE_URL` is unset, v1 |
| `V1_DATABASE_URL` | v1 engine and `runtime-worker` |
| `EMBEDDED_WORKER` | start Member 1 loop inside `app.main` |
| `WORKER_POLL_INTERVAL_SECONDS`, `WORKER_MAX_GAP_SECONDS` | Member 1 worker |
| `WORKER_POLL_SECONDS`, `WORKER_HEARTBEAT` | root `worker/main.py` |
| `MOCK_ERP_URL` | outbox ERP delivery |
| `CORS_ORIGINS` | `app.main` and the gateway |
| `DEMO_MOCK_AI`, `SARVAM_*` | Studio speech. Operations must not require them |
| `NEXT_PUBLIC_API_BASE_URL` | frontend origin for both clients (build-time) |
| `NEXT_PUBLIC_USE_MOCKS` | force v1 client fixtures |
| `AGENT_SERVICE_URL`, `MACHINE_SERVICE_URL`, `EXPERIENCE_SERVICE_URL`, `PROCESS_SERVICE_URL` | compose gateway proxy |

Postgres is not running in this sandbox. Tests use SQLite. Do not point tests at a shared database.

## Local startup (current)

Postgres is required for a full API. It is not available here.

```bash
# schema, when Postgres exists
psql "$DATABASE_URL" -f db/migrations/001_init.sql
psql "$DATABASE_URL" -f db/seed.sql

# API that serves /api and /v1 (not the compose gateway)
cd backend && /tmp/kriyant-venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000

# Member 2 worker, from repo root
export V1_DATABASE_URL="$DATABASE_URL"
export MOCK_ERP_URL=http://127.0.0.1:8010
export WORKER_POLL_SECONDS=2
/tmp/kriyant-venv/bin/python -m worker.main

# mock ERP
cd mock-erp && /tmp/kriyant-venv/bin/uvicorn main:app --host 0.0.0.0 --port 8010

# frontend
cd frontend && export npm_config_cache=/tmp/npm-cache
export NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
npm run dev
```

`backend/run_local.py` starts the Member 1 gateway on 8000 and domain services on 8011–8014. That process does not serve `/v1`.

Checks used in this sandbox:

```bash
cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q
cd /tmp/kriyant/frontend && export npm_config_cache=/tmp/npm-cache
npx tsc --noEmit && npm run build
```

## Acceptance matrix

Owner is the phase that delivers the journey. Storage names are the planned system of record. Tests are the intended proof, not files that exist today except the Phase 5 suite.

| Journey | Phase | Route | Storage | Test |
| --- | --- | --- | --- | --- |
| Shell, nav, persona isolation, legacy incident actions | 01 | `/ops`, `/incidents`, `/incidents/[id]`, `/handover` | none new; existing v1 incidents | UI states plus `test_v1_phase5_incidents_handover.py` |
| Contracts, RBAC, jobs schema | 02 | `GET /v1/ops/context` | new ops tables, migration `002+` | `test_ops_*` auth, idempotency, SQLite constraints |
| Batch ingest and snapshot | 03 | `POST /v1/ops/telemetry/batches`, asset series | `v1.samples` plus extension | batch, quarantine, worker lease |
| Simulator connections | 04 | `/ops/connections`, `/ops/onboard` | connections, manifests | two connections, no duplicate emitters |
| Discovery and profiles | 05 | onboard steps, profiles | candidates, profiles, bindings | rescan, wrong unit, one gateway to many assets |
| Plant graph and fleet | 06 | `/ops`, `/ops/plant`, `/ops/machines` | topology revisions; live data from snapshot | status precedence, persona switch |
| Proposals | 07 | pipeline read APIs | pipeline revisions | golden block fixtures, no execution |
| Editor | 08 | `/ops/pipelines`, `/ops/pipelines/[id]` | immutable drafts | conflict, operator read-only, no activation |
| Replay and approval | 09 | replay and approve APIs | `v1.versions`, `rule_state`, limits | parity with excursion; no self-approval |
| Non-press activation | 10 | `/ops/connections/[id]` | existing excursion, evidence, outbox | one incident and one mock ticket on a non-vibration signal |
| Forecast | 11 | prediction APIs | advisory results | walk-forward fixtures; no ticket from deviation alone |
| Machine and prediction UI | 12 | `/ops/machines/[id]`, `/ops/predictions` | reads snapshot and advisories | graph to machine to pipeline return path |
| Incident and handover redesign | 13 | existing three URLs | existing incident and handover tables | Phase 5 suite still green; role journey |
| Gateway adapters | 14 | onboard adapter step | isolated edge package | local fixtures only; no hardware claim |
| Studio bridge | 15 | off by default | fixture import into an inactive proposal | contract tests; no Studio file edits |
| Release demo | 16 | full local stack | isolated stores | original plus new suites; screenshot compare to Phase 00 |

## Known baseline gaps (not new regressions)

- Postgres is down, so `001_init.sql` was not applied to a server in this phase.
- `/v1` is absent from the compose `api` process (`app.services:gateway`).
- No ingest API for `v1.samples`.
- Evidence copy and spare parts assume a press vibration bearing.
- v1 client falls back to browser mocks on network failure.
- Screenshots show SessionGate, not the operations pages. See STATUS.
