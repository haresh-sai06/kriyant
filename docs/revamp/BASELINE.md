# Phase 00 baseline

Documentation only. No application code was changed. Recorded from checkout `2b939ab35f1f9f6a33532089d032246b8bf20433` on 2026-12-27. The tree object is identical to `fae3945` (`70ce66aa47e6de6862f2e47509cc8d9690d1a76c`). Claims below are either source citations or commands run in this session. Runtime UI was not opened.

## Checkout

| Item | Evidence |
| --- | --- |
| Branch | `main`, tracking `origin/main` |
| `git rev-parse HEAD` | `2b939ab35f1f9f6a33532089d032246b8bf20433` |
| `fae3945` | `fae394530e7d78463cc9154399211a1607b22f4d`, tag-like ref `upstream/dev` |
| Tree vs `fae3945` | Same tree. `git diff fae3945 HEAD` is empty |
| Why HEAD differs | `2b939ab` is a merge of `d3b2f62` and `fae3945`. The merge result matches the `fae3945` tree |
| Working tree before these docs | Clean. No tracked or untracked source changes. Ignored: `frontend/node_modules/`, `frontend/tsconfig.tsbuildinfo` |
| Pull | Not performed |

`docs/ops/STATUS.md` is the older Operations continuity record (Phase 16 of that pack). It is not this redesign's handoff. `docs/revamp/` did not exist before this phase.

`docs/ops/BOUNDARIES.md` and parts of `docs/ops/RUNBOOK.md` describe an earlier tree. Where they disagree with this checkout, this file follows the code. The disagreements are listed in `GAPS.md`.

## What was read

- `docs/live-workspaces.md`
- `docs/ops/BOUNDARIES.md`, `CONTRACTS.md`, `RUNBOOK.md`, `STUDIO-BRIDGE.md`, `SHYAM-HANDOFF.md`
- Startup: `run_enterprise.py`, `backend/app/main.py`, `backend/app/auth.py`, `backend/app/config.py`, `backend/app/database.py`, `backend/app/provision.py`, `backend/app/enterprise/auth.py`, `backend/app/v1/auth.py`, `backend/app/v1/store.py` (`init_v1` / `seed_demo`)
- Bridge: `backend/app/integration.py`, `backend/app/queue.py`, `backend/app/v1/ops/studio.py`
- Workers: `backend/worker/main.py`, `backend/worker/excursion.py`, `backend/worker/ops_jobs.py`, `backend/worker/outbox.py`, `backend/worker/advisory.py`, root `worker/__init__.py`, `worker/Dockerfile`, `docker-compose.yml`, `render.yaml`
- Clients and shells cited in `ROUTES.md`

## Three operating modes

`INTEGRATED` is true when `RENDER=true` or `KRIYANT_SUBJECTS` is a non-empty JSON object (`backend/app/auth.py`). Hosted Render with no subject map and no `INITIAL_ACCOUNTS` raises `RuntimeError` at import. This session had `RENDER` and `KRIYANT_SUBJECTS` unset, so an import of `app.main` reported `INTEGRATED False` and `LOCAL_OPEN False`.

| Mode | How it is selected | Auth | What the API process starts |
| --- | --- | --- | --- |
| Local workstation | `python run_enterprise.py` sets `KRIYANT_WORKSTATION=1`. `KRIYANT_LOCAL_OPEN` defaults to `0` in that launcher | Session cookie `kriyant_session`. `GET /api/auth/options` allows registration only for a loopback request when workstation is on and the process is not integrated | `run_live` every 2 seconds. Studio worker and operations worker threads start only when `embedded_worker` is true. The launcher does not set `EMBEDDED_WORKER`. Default in `Settings` is false |
| Local open fixture | `KRIYANT_LOCAL_OPEN=1` and not integrated | `current_user` returns a synthetic local account for loopback only. The `/api/auth` router is not mounted | Same lifespan rules. `docs/live-workspaces.md` says this switch is for API fixtures, not the web app |
| Hosted / integrated | `RENDER=true`, or any `KRIYANT_SUBJECTS` map | Cookie name `kriyant_dev_session`. Email maps to a v1 subject. Public demo cookie is read-only for mutating `/api` paths when `PUBLIC_DEMO` is on | `run_live` still runs. `EMBEDDED_WORKER=true` on `render.yaml` also starts `app.worker.run_worker_loop`. The operations thread (`outbox` + `ops_jobs`) starts only when embedded worker and `INTEGRATED` are both true |

`render.yaml` defines one web service, `kriyant-api`, branch `prod`, `rootDir: backend`, start `uvicorn app.main:app`, `DEMO_MOCK_AI=false`, `EMBEDDED_WORKER=true`. It does not define the simulator, edge gateway, mock ERP, or a separate worker service. `DEMO_MOCK_AI=false` with a real `SARVAM_API_KEY` is a paid-speech configuration. This phase did not call it.

Compose (`docker-compose.yml`) is the integrated local stack: Postgres, Redis, MinIO, `api` (`uvicorn app.main:app` on 8000), mock ERP 8010, agent 8020, simulator 8030, edge 8040, `worker` (`python -m app.worker`), `runtime-worker` (`python -m worker.main` from `worker/Dockerfile`), frontend. `docs/ops/RUNBOOK.md` says the compose API is `app.services:gateway` and does not serve `/v1`. That sentence does not match this `docker-compose.yml`.

## Databases and seed

| Store | Setting | What startup writes |
| --- | --- | --- |
| Studio + enterprise tables | `DATABASE_URL`. Code default is local Postgres. `run_enterprise.py` overrides to `sqlite:///<repo>/.enterprise_data/enterprise.db` when unset | `init_db()` creates tables. `seed_demo_data` (hydraulic press world) runs only when not local-open and `KRIYANT_WORKSTATION` is not `1`. `bootstrap_accounts` inserts `INITIAL_ACCOUNTS` only when the account table is empty. `KRIYANT_SEED_DEMO=1` also calls `seed_enterprise_data` |
| v1 operations tables | `V1_DATABASE_URL`, else `DATABASE_URL`. Launcher default `sqlite:///<repo>/.enterprise_data/ops.db` | `init_v1()` calls `seed_demo` when site `11111111-1111-4111-8111-111111111111` is absent. That seed inserts sites `site-1` and `site-2`, personas, asset code `M12`, signal `S12_VIB`, limit 7.5 mm/s, historical samples `EVT-S12-001` and `EVT-S12-002`, an armed rule, and shift assignments. Those rows are demo seed, not a live feed |

Tests use `sqlite://` in `backend/tests/conftest.py`. This phase's pytest used that in-memory database. No Postgres, no `.enterprise_data`, and no production database was opened.

`KRIYANT_SEED_DEMO` was unset in this shell. The documented workstation preview sets it to `0`.

## Processes that do not start together

`run_enterprise.py` starts, when the files exist: mock ERP `:8010`, API `:8000` with cwd `backend`, agent `:8020`, simulator `:8030`, edge `:8040`. Child `PYTHONPATH` is `<repo>` then `<repo>/backend`. It does not start `python -m app.worker`, `python -m worker.main`, or `python -m worker.ops_jobs`.

Inside the API lifespan (`backend/app/main.py`):

1. `run_live` always. Enterprise live polling. Interval is `stop.wait(2)` in `run_live`.
2. `run_worker_loop` (`backend/app/worker.py`) only if `embedded_worker`.
3. `run_operations` only if `embedded_worker` and `INTEGRATED`. That thread calls `worker.outbox.process_available` and `worker.ops_jobs.run_once`. It does not call `worker.excursion.run_once`.

`backend/worker/main.py` `run_once` evaluates excursions only when `INTEGRATED` is false. When integrated, that function returns immediately to outbox processing. A hosted Render process therefore does not scan `v1.samples` for new excursions inside `worker.main`. Studio jobs that reach `app.integration.dispatch` call `worker.excursion._apply_sample` directly.

`python -m worker.ops_jobs` is a separate loop (`OPS_JOB_HEARTBEAT`). Advisory forecasts are jobs in that loop. They are not computed by the enterprise live poller.

## Worker module resolution

Root `worker/__init__.py` appends `backend/worker` onto the package path. `worker/Dockerfile` sets `PYTHONPATH=/opt/kriyant/backend:/opt/kriyant` and copies `backend/worker` only. Checked with `/tmp/kriyant-venv/bin/python` (3.13.5):

| Launch shape | `worker.__file__` | `worker.main`, `excursion`, `ops_jobs` |
| --- | --- | --- |
| cwd `backend`, `PYTHONPATH=<repo>:<repo>/backend` (the API child of `run_enterprise.py`) | `backend/worker/__init__.py` | all under `backend/worker/` |
| cwd repo root, `PYTHONPATH=<repo>/backend:<repo>` (runbook worker command) | root `worker/__init__.py` | still `backend/worker/*.py` via the path append |
| cwd repo root, `PYTHONPATH=<repo>:<repo>/backend` | root `worker/__init__.py` (`__path__` lists root `worker` then `backend/worker`) | still `backend/worker/*.py` |
| cwd `/tmp`, `PYTHONPATH=<repo>/backend` only (image-like) | `backend/worker/__init__.py` | `backend/worker/*.py` |

There is no root `worker/main.py`. Importing `worker.main` did not load a second implementation. The old pack's root worker entry is a shim, not the implementation.

## Service dependencies

| Dependency | Used by | This session |
| --- | --- | --- |
| Loopback API `:8000` and web `:3000` | Documented preview | Connection refused. Not started |
| `:8765` and `:8766` | Unrelated `python3 -m http.server` processes with cwd `/workspace/leetcode/2026-12-25` | Not Kriyant. Left untouched |
| Postgres, Redis, MinIO | Compose, not the SQLite launcher | Not contacted |
| Machine simulator `:8030` | Enterprise source key `sim` when workstation or `local_dev` | Not started |
| `psutil` | IT source `host` in `backend/app/enterprise/sources.py` | Missing from `/tmp/kriyant-venv`. Import raises `ModuleNotFoundError` |
| Edge gateway `:8040` | Optional. Browser integrations page also calls it directly | Not started |
| Mock ERP `:8010` | v1 ticket delivery when `MOCK_ERP_URL` is set | Not started |
| Sarvam | Speech and 3D text routes when `DEMO_MOCK_AI` is false and a key is present | Not called. Language tests that need the paid API were skipped by the suite |

Workstation source registry (`sources.registry`) adds `host` (CPU and memory on the API machine) and `sim` (`SIMULATOR_URL` default `http://127.0.0.1:8030/telemetry/latest`) only when `operating_mode()` is `local_dev` or `KRIYANT_WORKSTATION=1` and `RENDER` is not `true`. Other sources come from `KRIYANT_SOURCES_FILE`, filtered by exact `org_id` and industry. A failed read does not switch to the simulator (`sources.py` and `docs/live-workspaces.md`).

## Screen after sign-in

`frontend/src/app/layout.tsx` always wraps children in `SessionGate` then `EnterpriseShell`. `SessionGate` calls `GET /api/auth/options` and `GET /api/auth/me`. Until `me` succeeds it renders the sign-in form (`main.kr-login`) and does not mount the shell. Code in `frontend/check_layout.py` asserts `header` count is 0 on that screen. This session did not open a browser, so that assertion was not re-run.

After a session exists, `/` (`frontend/src/app/page.tsx`) is the first page:

1. Session still loading: "Opening workspace…".
2. Enterprise session or org list failed: "Workspace service unavailable" and Retry. Retry calls `refreshSession`.
3. `onboarding_required` or `?view=new`: "Create a workspace". Submit is `POST /v1/enterprise/orgs/onboard`, then `selectOrg` and `router.replace("/")`.
4. Otherwise the live twin view. It polls `GET /v1/enterprise/live/workspace` every 2.5 seconds. Empty assets, or `?view=connect`, show connect when the caller has `connectors:manage`, otherwise a message to ask an administrator.

`onboarding_required` is true when the enterprise session says so or the org list is empty (`EnterpriseProvider`). A brand-new account with no membership lands on workspace setup, not on Studio and not on `/ops`.

## Organization switch

The ribbon select calls `selectOrg` and `router.push("/")`. `selectOrg` writes `kriyant-active-org-id` and dispatches `kriyant-org-changed`. `refreshSession` reloads `GET /v1/enterprise/session` and `GET /v1/enterprise/orgs`. An explicit org id that is not in the returned list is replaced by the first real org. An empty list clears the stored id.

`EnterpriseShell` renders `<main className="ent-main" key={orgId}>`. Home's live panel also uses `key={orgId}`. Changing org remounts page state and restarts the 2.5 second poll for the new id. The poll passes `orgId` into `enterpriseFetch`. Server side, a cookie caller with `X-Org-Id` and no matching `enterprise_workspace_members` row gets HTTP 403 "Workspace membership required" (`backend/app/enterprise/auth.py`). There is no silent fallback to another org when the header is set.

The terminal drawer sits outside that keyed `main`. While it is open, its connect callback depends on `orgId`, `devRole`, and `terminal:exec`. A change closes the socket, clears the transcript, and reconnects or shows a denial. Logout removes `kriyant-active-org-id` and does `window.location.replace("/")`, which drops the shell.

These do not follow the enterprise org:

- Studio `/api/workspace` data. It is the signed-in Studio machine world. Remounting the page refetches it, but the org id is not a Studio key.
- Operations persona `kriyant-demo-user` in `localStorage`, and `/v1` site and line from that persona's membership. `discardOpsScope` runs when the persona changes, not when the enterprise org changes.
- v1 demo seed `M12` is not the enterprise asset id created by live connect, and not Studio machine id `M-12`.

## Shared actions and actions that stay separate

Shared across every signed-in route:

- One session cookie gate.
- One `EnterpriseProvider`, one `EnterpriseRibbon`, one command palette (`Ctrl/Cmd+K`), one terminal drawer (`Ctrl/Cmd+`` `), one theme key `kriyant-theme`, one language select, one org select.
- Ribbon collapse key `kriyant-ribbon-collapsed`.

Not shared. A view change must not call these on the wrong client:

| Action | Enterprise | Studio `/api` | Operations `/v1` |
| --- | --- | --- | --- |
| Read a live number | `Reading` rows via live poll (`EnterpriseTelemetry`) | `SensorReading` via `/api/workspace` | `v1.samples` via `/v1/ops` snapshot and series |
| Open an incident from a sustained breach | `collect` in `enterprise/live.py` writes `EnterpriseIncident` for an active `monitor-*` workflow | Non-integrated `app.worker` calls `open_incident_and_ticket_idempotent` on public `Incident` | `worker.excursion` writes v1 `Incident` when a separate non-integrated worker is running |
| Ticket | Predictive path can insert a draft `SAPNotification`. Not a delivered ticket | Public `DemoTicket` from the Studio worker | v1 `Ticket` from the outbox. Mock ERP only when `MOCK_ERP_URL` resolves. Advisory rows set `opens_ticket=False` |
| Handover | `POST /v1/enterprise/handovers` from `/operations` | `POST /api/handovers` from `/process`, and that route is omitted when `INTEGRATED` | `POST /v1/handovers` from `/handover` |
| Approve a rule | Enterprise workflow approve, or live rule pending review | `POST /api/rules/{id}/approval` | `/v1/ops` revision approve. `OPS_STUDIO_BRIDGE` fixture import does not approve |

`/overview` simulator control (`POST /v1/enterprise/simulator/control`) and Studio `POST /api/simulator/telemetry` are different writes.

## Three readings

Code path only, except the IT discovery status from pytest below. No live simulator sample was collected in this session.

### 1. Enterprise live poll

`run_live` → `poll_once` → `sources.read` for each `(org_id, source)` on `live_feeds`. `collect` skips a sample whose unit changed or whose timestamp moved backwards. A newer sample inserts `EnterpriseTelemetry` (`Reading` alias) with `recorded_at` from the source clock. `feed.latest[signal]` stores `value`, `unit`, `ts` (Unix seconds), and `available`. `KGNode.status` becomes `online` if any current sample was seen, otherwise `unknown`. That status is presence of a reading, not a motor running.

Active workflows whose id starts with `monitor-` use `advance`. `MAX_GAP` is 15 seconds (`sources.py`). A gap larger than that, a missing sample, a unit mismatch, or a version mismatch does not fire. A fire inserts one `EnterpriseIncident` if none is open or acknowledged for that org, asset, and signal. This path does not call `evaluate_and_persist_forecast`, does not write `v1.samples`, and does not write Studio `sensor_readings`.

The browser reads the result with `GET /v1/enterprise/live/workspace?asset&signal`, permission `twins:read`. The chart uses the same Unix-second timestamps. The client waits 2500 ms between polls. The server loop waits 2 seconds plus collection time. Those clocks are not the same schedule as Factory or Operations.

Connect (`POST /v1/enterprise/live/connect`) assigns `pos_x` and `pos_z` on a 5-by-5 grid from the asset count. Those coordinates are layout slots, not a survey.

### 2. Enterprise batch ingest

`edge_gateway/sync.py` posts to `{CORE_API_URL}/v1/enterprise/ingest/batches`. `POST /v1/enterprise/ingest/batches` deduplicates on `batch_id`, inserts `EnterpriseTelemetry` (timestamp parsed from the reading or else server `utcnow`), then calls `evaluate_and_persist_forecast` for each asset and signal pair.

`evaluate_and_persist_forecast` reads up to 40 `EnterpriseTelemetry` rows. Limits come from the KG node `properties_json.limits` for that signal, else `DEFAULT_SIGNAL_LIMITS`, else nominal 50, warning 75, critical 95. It upserts `PredictiveForecast` and may set `KGNode.health_score`, `rul_hours`, and `status` to a severity word. High severity with drift score ≥ 0.45 or a breach state inserts a draft `SAPNotification` (`status=draft`) and, if none is open, an `EnterpriseIncident`. That incident is a predictive alert, not a live-rule breach and not a v1 excursion.

This is not the Operations batch. Operations intake is `POST /v1/ops/telemetry/batches` in `backend/app/v1/ops/ingest.py`. It stays closed unless `OPS_MACHINE_INTAKE=enabled` (confirmed `intake_enabled()` is false in this shell). A persona token is not a producer. Accepted rows go to `v1.samples` plus `sample_extensions` (source event id, receipt time, original unit, mode). The HTTP handler does not open an incident. The in-process simulator calls `accept_batch` and also does not, by itself, open an incident.

### 3. Operations excursion

Normalized `v1.samples` are evaluated by `worker.excursion.run_once` when a non-integrated `python -m worker.main` (or an `evaluate_signal` ops job) is running. A point counts when quality is `good` and the value is above the approved limit. A gap greater than the worker gap clears `high_since`. Duration comes from the approved version (`duration_s`; the seed uses 300). One open v1 incident and one `evidence_erp` outbox job are created. The outbox writes evidence and, if a ticket action is on the version, a v1 ticket or a mock-ERP delivery. Advisory evaluation in `worker/advisory.py` records predictions with `opens_ticket=False`. A deviation advisory is not a ticket and not an incident.

Studio's sibling path, for comparison: `POST /api/twins/{machine_id}/machine/readings` inserts `SensorReading` and a `durable_jobs` row `evaluate_rule`. If not integrated, the Studio worker evaluates Studio samples and may open a public incident plus `DemoTicket`. If integrated, `queue.py` calls `integration.dispatch`, which copies the approved rule into v1 tables and applies those events through `_apply_sample`. `integration.py` maps Studio machine `M-12` onto the seeded v1 asset id. Any other machine id becomes `uuid5` of `kriyant/asset/{id}`. That bridge does not run in the default workstation, because workstation is not integrated and the Studio worker thread is off unless `EMBEDDED_WORKER` is set.

`GET /v1/ops/studio` reports `liveStudioBridgeConnected: false` in code (`bridge_status`). `OPS_STUDIO_BRIDGE` defaults to off. This shell printed `bridge_mode off`. Fixture mode is a separate, inactive import. It does not replace `integration.dispatch`.

## Forecast, incident, ticket, handover producers

| Outcome | Who actually produces it | Who does not |
| --- | --- | --- |
| Enterprise health, RUL, drift | `evaluate_and_persist_forecast` from enterprise batch ingest and from `seed_enterprise_data` | Live poll. Operations advisory |
| Operations advisory | `worker.advisory` via ops jobs. UI flag `ops.forecasts` is described as false in `docs/ops/RUNBOOK.md` even though prediction routes exist | Enterprise `PredictiveForecast` rows |
| Enterprise incident from a live rule | `collect` after an approved active monitor | A reading near a limit, by itself |
| Enterprise incident from drift | Predictive function, using the default limits when the node has none | Operations excursion |
| Studio public incident and demo ticket | Studio durable worker, non-integrated | Enterprise home |
| v1 incident and v1 ticket | Excursion plus outbox, and `integration.dispatch` on the integrated Studio path | Enterprise live poll. Advisory module |
| Enterprise handover | `/v1/enterprise/handovers` | `/handover` and `/api/handovers` |
| v1 handover | `/v1/handovers` | Enterprise handover table |
| Studio handover | `/api/handovers` when the process router is mounted | Mounted in the non-integrated import. Absent when `KRIYANT_SUBJECTS` forced `INTEGRATED` (OpenAPI check in this session) |

## Shell measurements from CSS only

No viewport was opened, so these are not measured ribbon heights.

`frontend/src/styles/workspace.css` (loaded after `enterprise.css`):

- `.kr-bar` `min-height: 48px` with `padding: 6px`. Global `box-sizing: border-box`.
- Tab links `padding: 11px 0 10px` on a header font of `14px/1.5`.
- Expanded commands add `.kr-commands` padding `7px` / `6px`, an 18px icon, and a 10px group caption.
- `--ribbon-titlebar-h: 40px` in `enterprise.css` is not the rule that sizes `.kr-bar`.

Theme tokens that actually cascade:

- Light enterprise: paper `#f6f6f3`, tile `#ffffff`, ink `#191d20`, crit `#a12424`, `--teal: #006e65`.
- Dark: paper `#0f1215`, tile `#181c20`, ink `#f2f4f3`, crit `#ff7b7b`.
- `workspace.css` then sets `--accent` to `var(--ink)` for both themes. The terracotta accent in `enterprise.css` does not survive that rule. Teal remains a named token, not the ribbon accent.

## Checks run

| Check | Result |
| --- | --- |
| `GET http://127.0.0.1:8000/api/health` and `http://127.0.0.1:3000/` | Connection refused |
| Import `app.main` with disposable SQLite URLs, no lifespan | OpenAPI 152 paths: `/api` 31, `/v1` 13, `/v1/enterprise` 42, `/v1/enterprise/live` 6, `/v1/ops` 60. `bridge_mode off`. Intake disabled. `embedded_worker` false |
| Same import with `KRIYANT_SUBJECTS` set | `INTEGRATED True`. `/api/handovers` and the process acknowledge route absent. `/api/rules/draft` and `/api/workspace` still present. `/v1/ops/studio/imports` is POST |
| `node --experimental-strip-types --test src/lib/ops/*.test.ts src/lib/languages.test.ts` | 35 passed, 0 failed |
| `npx tsc --noEmit` in `frontend` | Exit 0 |
| `pytest -q` in `backend` with the venv, in-memory SQLite, `DEMO_MOCK_AI=true`, empty Sarvam key | 166 passed, 22 skipped, 1 failed, 729 warnings, about 20s. Skips are `tests/test_languages.py` "Uses paid Sarvam APIs" |
| Failure | `tests/test_live_pipeline.py::test_pipeline[it-host]`. `GET /v1/enterprise/live/discover/host` returned 503. The test indexes an empty error body. Cause in this environment: `psutil` is not installed, and the host reader imports it. Manufacturing case of the same test was not the failure. This is an existing environment gap. This phase did not edit the test or the reader |
| `frontend/check_layout.py`, `frontend/smoke_live.py` | Not run. Both require the web app, the API, registration on a disposable workstation database, and Playwright Chrome. They create accounts. No accounts were created and no login gate was changed |
| `npm run build` | Not run. This phase did not change frontend source. Typecheck was the compile check that was run |
| Browser screenshots | Not captured. Signed-out, empty org, manufacturing, IT, Operations, incident, handover, and denied views were not accessible without starting the stack |

Playwright the Python package imports. It was not launched.

## Protected paths

No phase edits under `backend/app/**`, `backend/worker/**`, `worker/**`, `agent_service/**`, `edge/**`, `edge_gateway/**`, `machine_simulator/**`, `mock-erp/**`, `db/**`, `contracts/**`, tests, deployment, environment, or dependency files. Frontend product files were not edited.
