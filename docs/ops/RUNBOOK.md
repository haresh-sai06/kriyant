# Operations runbook

This runbook is for a local Member 2 demonstration. It is not a customer installation and it does not reach a plant network. Simulated gateways identify themselves as simulators. Demo personas are impersonable and are only for this isolated demo.

Phase 16 started the API and the mock ERP on spare loopback ports because 8000, 8010, 8765, and 8766 were not used for this check. The commands below are the repository-compatible ones. The checked ports are called out where they differ.

## What was started in Phase 16

| Process | Command actually used | Port | Health |
| --- | --- | --- | --- |
| API (`app.main:app`) | See below | `127.0.0.1:8877` | `GET /api/health` **200**. Body included `"status":"ok"`, `"database_engine":"sqlite"`, `"sarvam_mode":"demo_fallback"`. |
| Mock ERP | `python -m uvicorn mock-erp.main:app --host 127.0.0.1 --port 8878` from the repo root | `127.0.0.1:8878` | `GET /erp/tickets` without `external_key` **422**. `GET /erp/tickets?external_key=none` **404**. `GET /erp/health` was **not** called. |
| Excursion worker | One in-process tick of `worker.main.run_once` against the same SQLite file | none | Returned `excursion_opened 0` on an empty seed. The process was not left running. |
| Ops job runner | One in-process tick of `worker.ops_jobs.run_once` | none | Returned `ops_jobs_claimed 0`. `python -m worker.ops_jobs` was **not** left running. |
| Frontend | Not started | `3000` is the app default | `npx tsc --noEmit` and `npm run build` exited 0. `/ops` is in the build output. No browser session. |

Both servers were stopped before this note was finished. Postgres on `localhost:5432` did not answer `pg_isready`.

### API command that was verified

```sh
cd /tmp/kriyant/backend
DATABASE_URL='sqlite:////tmp/kriyant-phase16-studio.db' \
V1_DATABASE_URL='sqlite:////tmp/kriyant-phase16-v1.db' \
DEMO_MOCK_AI=true \
EMBEDDED_WORKER=false \
SARVAM_API_KEY='' \
/tmp/kriyant-venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8877
```

`GET /v1/ops/context` with no identity returned **401** `unauthorized`. With `Authorization: Bearer meena` and `X-Demo-User: meena` it returned **200**, site `site-1`, line `L1`, role `operator`, `provenance.demoPersona: true`, and `provenance.source: v1.membership`. OpenAPI on that process listed **60** `/v1/ops` paths and **73** `/v1` paths. `GET /v1/ops/context` is present and allows `get` only. `GET /v1/ops/studio` reported `mode: off` and `liveStudioBridgeConnected: false` because `OPS_STUDIO_BRIDGE` was unset.

`frontend/src/lib/ops/client.ts` reads `NEXT_PUBLIC_API_BASE_URL` and does not branch on `NEXT_PUBLIC_USE_MOCKS`. Incident pages still have an explicit demo-fixture checkbox. That checkbox is not a hidden fallback for `/ops`.

## Environment names

Set these in the shell. Do not commit values. Do not put tokens in URLs.

| Name | Role |
| --- | --- |
| `DATABASE_URL` | Studio / Member 1 tables. Phase 16 used a file SQLite URL. The default in code points at local Postgres. |
| `V1_DATABASE_URL` | Member 2 `/v1` tables. Required so ops data is not mixed into an unexpected database. Phase 16 used a separate file. |
| `DEMO_MOCK_AI` | `true` keeps Sarvam in demo fallback. Phase 16 saw `sarvam_mode: demo_fallback`. |
| `EMBEDDED_WORKER` | `false` so the API process does not run the Studio thread. Excursions stay on `python -m worker.main`. |
| `SARVAM_API_KEY` | Leave empty for this demo. A live key is not required and must not be written into docs or logs. |
| `WORKER_POLL_SECONDS` | Excursion loop interval. Compose example uses `2`. |
| `WORKER_ID` | Optional worker identity stamped on leases. |
| `WORKER_HEARTBEAT` | Optional file the excursion loop rewrites. |
| `OPS_JOB_HEARTBEAT` | Optional file for `python -m worker.ops_jobs`. |
| `MOCK_ERP_URL` | Base URL of the mock ERP. Compose uses `http://mock-erp:8010`. |
| `OPS_MACHINE_INTAKE` | External batch intake stays closed unless this is `enabled`. A persona token cannot post readings. |
| `OPS_EDGE_ENV` | `local` plus `OPS_ADAPTER_REGISTRY` exposes loopback adapter rows. Anything else hides them. |
| `OPS_STUDIO_BRIDGE` | Unset or any value other than `fixture` keeps the Studio bridge off. `live` is refused. |
| `NEXT_PUBLIC_API_BASE_URL` | Browser origin for the operations client, for example `http://127.0.0.1:8877`. No path suffix. |
| `CORS_ORIGINS` | Defaults include `http://localhost:3000`. |

Python for the API is `/tmp/kriyant-venv`. Keep `PIP_CACHE_DIR`, `TMPDIR`, and `npm_config_cache` under `/tmp`.

## Repository-compatible startup

Compose `api` runs `uvicorn app.services:gateway` and does **not** include the `/v1` routers. Use `app.main:app` for Operations. Compose `runtime-worker` runs only `python -m worker.main`. Start the ops job runner as a second process when discovery, replay, or advisory jobs must drain.

```sh
# 1. API. Prefer a disposable V1_DATABASE_URL.
cd /tmp/kriyant/backend
EMBEDDED_WORKER=false DEMO_MOCK_AI=true \
  /tmp/kriyant-venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 2. Excursion and outbox worker. Same V1_DATABASE_URL as the API.
cd /tmp/kriyant
PYTHONPATH=/tmp/kriyant/backend:/tmp/kriyant \
  /tmp/kriyant-venv/bin/python -m worker.main

# 3. Operations jobs. Separate loop so a slow job does not stall excursions.
PYTHONPATH=/tmp/kriyant/backend:/tmp/kriyant \
  /tmp/kriyant-venv/bin/python -m worker.ops_jobs

# 4. Mock ERP. Compose publishes 8010.
cd /tmp/kriyant
/tmp/kriyant-venv/bin/python -m uvicorn mock-erp.main:app --host 127.0.0.1 --port 8010

# 5. Frontend. Point it at the API you actually started.
cd /tmp/kriyant/frontend
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000 npx next dev -p 3000
```

Checked URL for the API in this phase: `http://127.0.0.1:8877`. The operations home that the frontend build emits is `/ops` (`http://127.0.0.1:3000/ops` when the frontend is on port 3000). That page was not opened in a browser in this phase.

### Route checks

```sh
curl -sS http://127.0.0.1:8877/api/health
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8877/v1/ops/context
curl -sS -H 'Authorization: Bearer meena' -H 'X-Demo-User: meena' http://127.0.0.1:8877/v1/ops/context
curl -sS -H 'Authorization: Bearer meena' http://127.0.0.1:8877/v1/ops/studio
curl -sS http://127.0.0.1:8877/openapi.json | python -c 'import json,sys; p=json.load(sys.stdin)["paths"]; print("/v1/ops/context" in p, len([k for k in p if k.startswith("/v1/ops")]))'
```

## Sign-in and persona

Studio still uses SessionGate. Operations does not replace it and does not share that cookie as authorization. On an operations page, pick a demo persona after the account gate. The operations client sends `Authorization: Bearer <subject>` and `X-Demo-User`. Subjects in the seed are `meena` (operator, line L1), `ravi` (technician), `shift-lead-a` and `shift-lead-b` (supervisors on line L1), and a site-2 identity that must not see line L1. Switching persona aborts in-flight requests and drops the previous line from the client. The server still enforces membership. Payload site ids and role labels are not trusted.

`featureFlags["ops.forecasts"]` was **false** on the live context response. Prediction routes still exist and are covered by tests. Do not describe that flag as a production forecast service.

## Acceptance story, and where it was proven

Items 2 through 7 of the Phase 16 script were **not** clicked through in a browser and were **not** replayed as a 300-second live clock in this phase. They are covered by the existing pytest modules on isolated SQLite. See `docs/ops/QA.md` for the map. A short presentation must use a prepared run and must label it as a replay or a fixture, never as live.

The five-minute excursion rule remains the product rule in `docs/ops/ADVISORY.md` and the loop tests. This phase did not wait 300 seconds.

## Performance notes from this machine

Host Python **3.13.5**. Dataset: freshly migrated SQLite seed, about **1.0 MB** for `/tmp/kriyant-phase16-v1.db`, no extra samples inserted by the curl pass.

- One `GET /v1/ops/snapshot` as `meena` returned **200** in **0.012 s**. SQL statement count was **not** measured on that process. `test_snapshot_query_count_is_bounded` asserts at most **8** `SELECT` statements for one snapshot after a single sample.
- Plant layout of **100** nodes is a unit test in `frontend/src/lib/ops/plant.test.ts` (`layout keeps cycles, branches, long labels, and a 100 node field finite`). It checks a finite layout and 100 distinct positions. It does not record frame time.
- Snapshot poll delay in `nextDelay` starts at **2000 ms** and doubles, capped at **30000 ms**. Incident queue and machine desk intervals in source are **15000 ms**. No browser tab was counted.

## Stop, disable, and delete

- Stop a simulator from the API with pause on that connection (`POST /v1/ops/connections/{id}/pause`) or stop the API and both worker processes. Closing the browser does not stop them.
- Disable an active pipeline with `POST /v1/ops/pipelines/{id}/disable` using the activation compare-and-swap token and `confirm: true`. Rollback uses `POST /v1/ops/pipelines/{id}/rollback`. Neither call writes to a machine.
- Leave incident rows in place. Delete only the disposable SQLite files named in `V1_DATABASE_URL` and `DATABASE_URL` for this run, for example `/tmp/kriyant-phase16-v1.db` and `/tmp/kriyant-phase16-studio.db`. Do not drop a shared Postgres database to tidy a demo.
- Gateway fixtures: stop the loopback process. `OPS_EDGE_ENV` unset hides the adapter catalog. Tokens issued for a gateway are revoked with the revoke route. This phase did not issue a token.
- Studio bridge: unset `OPS_STUDIO_BRIDGE`.
