# Member 2 handoff

Member 2 owns the durable monitoring path: PostgreSQL schema `v1`, the `/v1` API, the headless worker, the mock ERP, and the incidents and handover screens. Member 1 owns speech, rule review, consent, replay guardrails, quotation, and UI parity (T01, T02, T03, T07, T10, T11, T13, T14). Those evidence rows stay `Not run`.

Verified on 2026-12-26: `pytest` in `backend/` (32 passed, including T04, T05, T06, T08, T09, T12), plus `npx tsc --noEmit` and `npm run build` in `frontend/`.

## What Member 2 added

### Schema and seed

- `db/migrations/001_init.sql` creates schema `v1` only. It does not alter Member 1 tables.
- `db/seed.sql` is idempotent (`ON CONFLICT DO NOTHING`).
- `backend/app/v1/store.py` applies the same schema and seed on startup through `init_v1()`.

Seeded world:

| Object | Site 1 | Site 2 |
| --- | --- | --- |
| Site | `site-1` | `site-2` |
| Line / asset | `L1` / `M12` | `L2` / `M21` |
| Signal | `S12_VIB`, stale after 15s | `S21_VIB` |
| Limit | `L7` at 7.5 mm/s, duration 300s | `L21` at 7.5 mm/s |
| People | `meena` (operator), `ravi` (technician), `shift-lead-a`, `shift-lead-b` | `site2-user` (supervisor) |

Shifts for line L1 are half-open: `shift-lead-a` owns `[00:00, 08:00)`, `shift-lead-b` owns `[08:00, 16:00)`. Times with no owner stay visible on the supervisor queue.

### `/v1` API

Mounted on `app.main:app` (`backend/app/main.py`). Callers send `Authorization: Bearer <subject>` or `X-Demo-User: <subject>`. The subject is one of the five seeded personas. Site and line come from the active membership. A client-supplied `siteId` the caller does not belong to is rejected.

| Method | Path | Behaviour |
| --- | --- | --- |
| GET | `/v1/health` | Readiness |
| GET | `/v1/queues` | Queues for the caller's site |
| GET | `/v1/assignments` | Shift windows for the caller's site |
| GET | `/v1/assignments/resolve` | Owner at a timestamp; half-open boundary |
| POST | `/v1/assignments` | Create a window. Requires `Idempotency-Key`. Overlap is rejected. |
| GET | `/v1/audit` | Supervisor or admin, caller's site only |
| GET | `/v1/incidents` | Open work. Filters: `owner_id`, `unowned_only` |
| GET | `/v1/incidents/{id}` | Observed facts, evidence, findings, alerts, ERP ticket |
| POST | `/v1/incidents/{id}/ack` | Records receipt. Does not close the incident. |
| POST | `/v1/incidents/{id}/assign` | Supervisor assigns an owner. Does not close. |
| POST | `/v1/incidents/{id}/close` | Technician or supervisor records findings. Operators receive 403. |
| GET | `/v1/runs/{id}` | Step trace and outbox lease |
| GET | `/v1/handovers` | Saved snapshots plus the live open set |
| POST | `/v1/handovers` | Freeze open incident ids and owners at `shiftEnd` |
| POST | `/v1/handovers/{id}/accept` | Incoming supervisor confirms. Does not close incidents. |

Writes that must not double-apply take `Idempotency-Key`. Replaying the same key and body returns the original response. A different body with the same key conflicts.

The Member 1 gateway (`uvicorn app.services:gateway`) still serves `/api/*` and does not mount these routers. Compose service `api` uses that gateway. The image default `CMD` is `app.main:app`, which serves both `/api` and `/v1`.

### Headless worker

Package `worker/` polls independently of the browser.

1. `worker.excursion` reads `v1.samples` for active rules. A value strictly above the limit must hold for `duration_s` (300). Equality, bad quality, or a gap longer than `stale_after_s` (15) clears the timer. A gap also sets the asset state to `unknown`. One open incident and one `evidence_erp` outbox job are created. The rule stays disarmed until the incident is closed and a later in-limit sample arrives.
2. `worker.evidence` collects lessons and repairs. An inventory call that exceeds the timeout is stored as `unavailable`. Quantity and stock are omitted. A label states that unavailable is not zero stock. Retired lessons are excluded. The alert is still delivered.
3. `worker.erp_delivery` posts to the mock ERP. If the ERP commits and the reply is lost, the outbox lease stays held. After the lease expires, a restart looks up the ticket by the incident id and records that same external id. It does not create a second ticket.

`python -m worker.main` loops. Tests call `worker.main.run_once`. Heartbeat file: `WORKER_HEARTBEAT` (compose uses `/tmp/kriyant-worker-heartbeat`).

`backend/app/worker.py` is the older Member 1 demo worker started by `run_local.py`. Leave it in place.

### Mock ERP

`mock-erp/main.py` listens on port 8010.

| Method | Path |
| --- | --- |
| GET | `/erp/health` |
| GET | `/erp/tickets/all` |
| GET | `/erp/tickets?external_key=` |
| POST | `/erp/tickets` |
| POST | `/erp/faults` |

Fault modes used by tests include `drop_after_commit` and HTTP 503. The ticket key is the incident id.

### Frontend

New routes, both client pages that call `src/lib/v1Api.ts`:

- `/incidents` and `/incidents/[id]` list and act on open incidents.
- `/handover` shows the live open set and accepts a frozen snapshot.

The persona switcher stores `kriyant-demo-user` in `localStorage` and sends that subject as the bearer token. `NEXT_PUBLIC_API_BASE_URL` is the API origin (default used by `src/lib/api.ts`). `NEXT_PUBLIC_USE_MOCKS=true` renders fixture data without the API.

Existing pages (`/`, `/agent`, `/machine`, `/experience`, `/process`) are unchanged.

## How to run

### Tests and typecheck

```bash
cd /tmp/kriyant/backend
/tmp/kriyant-venv/bin/pytest -q

cd /tmp/kriyant/frontend
export npm_config_cache=/tmp/npm-cache
npx tsc --noEmit
npm run build
```

Pytest must be started in `backend/` so `pytest.ini` and the `app` package resolve. From the repo root, collection fails with `ModuleNotFoundError: No module named 'app'`.

### API and worker on the machine

Requires `DATABASE_URL` (or `V1_DATABASE_URL`) pointing at Postgres, then:

```bash
psql "$DATABASE_URL" -f db/migrations/001_init.sql
psql "$DATABASE_URL" -f db/seed.sql

cd backend
/tmp/kriyant-venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000
```

In another shell, from the repo root (so `worker` and `backend` are both on the path):

```bash
export V1_DATABASE_URL="$DATABASE_URL"
export MOCK_ERP_URL=http://127.0.0.1:8010
export WORKER_POLL_SECONDS=2
/tmp/kriyant-venv/bin/python -m worker.main
```

Mock ERP (the directory name is not a Python package):

```bash
cd mock-erp
/tmp/kriyant-venv/bin/uvicorn main:app --host 0.0.0.0 --port 8010
```

Frontend:

```bash
cd frontend
export npm_config_cache=/tmp/npm-cache
export NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000
npm run dev
```

Open `http://127.0.0.1:3000/incidents` and `http://127.0.0.1:3000/handover`. Switch among Meena, Ravi, Shift Lead A, Shift Lead B, and Site 2 User.

`backend/run_local.py` starts the Member 1 gateway on port 8000 and domain services on 8011–8014. That process does not serve `/v1`. Use `app.main:app` when the incidents API is required.

### docker compose

From the repo root:

```bash
docker compose up --build
```

| Service | Port | Role |
| --- | --- | --- |
| `postgres` | internal 5432 | User `kriyant`, database `kriyant` |
| `api` | 8000 | Member 1 gateway, `/api/health` |
| `agent`, `machine`, `experience`, `process` | internal | Domain services |
| `worker` | none | Member 1 `python -m app.worker` |
| `mock-erp` | 8010 | Demo ERP |
| `runtime-worker` | none | `python -m worker.main` against `v1` and `mock-erp` |
| `frontend` | 3000 | Next.js, `NEXT_PUBLIC_API_BASE_URL=http://localhost:8000` |

`runtime-worker` applies schema and seed through `init_v1()` using `V1_DATABASE_URL`. The compose `api` command is the Member 1 gateway, so `/v1` is not on port 8000 until that service is pointed at `uvicorn app.main:app`. Do that only in the integration step below. The frontend incidents pages need that mount.

## Integration points for Member 1

No shared table names. Member 2 writes only schema `v1`. Member 1 cookie sessions, `/api/auth`, `/api` domain routes, Sarvam clients, and `app/worker.py` stay as they are.

Safe joins:

1. **Serve both APIs from one process.** `app.main:app` already includes Member 1 routers and the three `/v1` routers. Point the compose `api` command at `uvicorn app.main:app --host 0.0.0.0 --port 8000` when both surfaces must share port 8000. Keep `app.services:gateway` if the microservice split must stay; then publish `app.main:app` on another host port and set `NEXT_PUBLIC_API_BASE_URL` for the incidents UI only.
2. **Do not merge the two workers.** `runtime-worker` (`worker/`) evaluates `v1` excursions and the ERP outbox. `worker` (`app.worker`) is the Member 1 demo loop. They use different tables.
3. **Auth stays separate.** `/v1` uses the bearer persona. `/api` uses the HTTP-only session cookie. The incidents UI does not call `/api/auth/login`. Speech and review screens do not need a persona bearer.
4. **Activation handoff, when Member 1 is ready.** An approved rule can insert a row in `v1.versions` plus `v1.rule_state` for signal `S12_VIB` (limit 7.5, duration 300, gap 15). Samples go in `v1.samples` with a unique `event_id`. The headless worker opens `v1.incidents`. Member 1 does not need to write tickets.
5. **Files to leave alone.** `backend/app/v1/**`, `worker/**`, `mock-erp/**`, `db/migrations/001_init.sql`, `db/seed.sql`, `frontend/src/app/incidents/**`, `frontend/src/app/handover/**`, `frontend/src/lib/v1Api.ts`, `backend/tests/test_v1_*.py`, and the six Member 2 rows in `docs/Test_Evidence.csv`.
6. **Files Member 2 does not take over.** `backend/app/routes/**`, `backend/app/auth.py`, `backend/app/services.py`, `backend/app/worker.py`, `backend/app/sarvam_client.py`, `frontend/src/app/agent/**`, `experience/**`, `machine/**`, `process/**`, `frontend/src/app/page.tsx`, and `frontend/src/lib/api.ts`. `backend/app/main.py` and `docker-compose.yml` are shared: add routers or services beside the existing ones.

## Evidence

`docs/Test_Evidence.csv` marks T04, T05, T06, T08, T09, and T12 as `Passed` at `2026-12-26T12:56:48Z`. The Evidence column is the pytest node id. T09 has two node ids: queue and assignment isolation, and incident, run, and handover isolation.
