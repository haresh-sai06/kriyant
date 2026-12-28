# Phase 16 QA record

Date of this run: 2026-12-26. Interpreter: Python 3.13.5. Virtualenv: `/tmp/kriyant-venv`. Host: this checkout at `/tmp/kriyant` on branch `feat/member2-ops-platform` (HEAD `74b3fed` before these docs).

No Playwright. No browser. No PostgreSQL. No secrets recorded.

## Commands and counts

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **87 passed**, 0 failed, 0 skipped, **716 warnings** in 10.24s. Warnings are the Python 3.12 SQLite datetime adapter deprecation from SQLAlchemy. |
| `cd /tmp/kriyant/edge/ops && OPS_EDGE_ENV=local PYTHONPATH=. /tmp/kriyant-venv/bin/pytest -q tests/test_adapters.py` | **7 passed** in 0.07s. |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **34 passed**, 0 failed, 0 skipped, 0 todo. Node warned that `package.json` has no `"type": "module"`. The manifest was not edited. |
| `cd /tmp/kriyant/frontend && npx tsc --noEmit && npm run build` | Exit 0. Next.js 15.5.31. Operations routes listed below. Studio routes `/`, `/agent`, `/experience`, `/machine`, `/process` stay at 128 B. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | **38** listed files **OK**. `git status` showed no modifications under protected paths. |
| `pg_isready -h localhost` | `localhost:5432 - no response`. Migrations `002`–`014` were **not** applied to Postgres. |
| Live API and mock ERP | Started and then stopped. Details in [RUNBOOK.md](RUNBOOK.md). |
| Browser, screenshots, reduced motion, keyboard-only, contrast on glass, WebGL fallback | **Not run.** |

Frontend build routes that Member 2 owns:

| Route | Size | First Load JS |
| --- | --- | --- |
| `/handover` | 6.43 kB | 123 kB |
| `/incidents` | 4.41 kB | 121 kB |
| `/incidents/[id]` | 7.27 kB | 127 kB |
| `/ops` | 3.82 kB | 127 kB |
| `/ops/connections` | 3.88 kB | 120 kB |
| `/ops/connections/[id]` | 2.62 kB | 119 kB |
| `/ops/machines` | 389 B | 124 kB |
| `/ops/machines/[id]` | 6.37 kB | 126 kB |
| `/ops/onboard` | 392 B | 123 kB |
| `/ops/onboard/[connectionId]` | 418 B | 123 kB |
| `/ops/pipelines` | 2.66 kB | 122 kB |
| `/ops/pipelines/[id]` | 7.18 kB | 127 kB |
| `/ops/plant` | 401 B | 124 kB |
| `/ops/predictions` | 4.88 kB | 121 kB |

## Live process checks

API `http://127.0.0.1:8877` using `app.main:app`, `DATABASE_URL` and `V1_DATABASE_URL` on separate SQLite files, `DEMO_MOCK_AI=true`, `EMBEDDED_WORKER=false`, empty `SARVAM_API_KEY`.

- `GET /api/health` **200**, sqlite, `pending_jobs` 0, `sarvam_mode` `demo_fallback`.
- `GET /v1/ops/context` **401** without a token. **200** for `meena` with site-1, line L1, operator, `demoPersona` true. `ops.forecasts` **false**.
- OpenAPI: `/v1/ops/context` method `get`. **60** `/v1/ops` paths, **73** `/v1` paths.
- `GET /v1/ops/studio` as `shift-lead-a`: `mode` `off`, `liveStudioBridgeConnected` false, `importEnabled` false.
- `GET /v1/ops/snapshot` as `meena`: **200** in 0.012 s. Statement count not instrumented on this process.
- Mock ERP `http://127.0.0.1:8878`: missing query **422**, unknown `external_key` **404**. `/erp/health` not called.
- One `worker.main.run_once` and one `worker.ops_jobs.run_once`: both returned 0 on the empty seed. Loops were not left running. A kill-and-recover drill was not performed against this process.

No Member 2 regression appeared in these runs. No application code was changed in Phase 16.

## Acceptance items and how they were judged

| # | Asked for | This phase |
| --- | --- | --- |
| 1 | Start API, workers, mock ERP, frontend. Prove `/v1/ops/context`. No hidden fallback. Document SessionGate. | API and mock ERP started on 8877 and 8878 and then stopped. Workers: one tick each, not long-running. Frontend: typecheck and build only. Context mount proven by curl. Ops client has no `NEXT_PUBLIC_USE_MOCKS` branch. SessionGate remains the Studio gate. See RUNBOOK. |
| 2 | Connect Automotive A, three assets, one ambiguous tag, profiles, samples after the browser closes. | **Not executed live.** Covered by `test_ops_discovery.py` and `test_ops_simulator.py`. Browser was not opened, so “close the browser and recount” was not observed. |
| 3 | Edit a draft, invalidate replay, second supervisor, single activation, no silent change of the active pipeline. | **Not executed live.** Covered by `test_ops_activation.py` and `test_ops_editor.py`. |
| 4 | Learning, advisory, excursion, one incident, one mock ticket, dropout, stale forecast, 300 s rule, prepared timestamps, never call a replay live. | **Not executed live and the 300 s wait was not run.** Logic is in `test_ops_advisory.py` and `test_ops_loop.py`. DEMO.md tells the presenter to use a prepared run and to say it is not live. |
| 5 | Kill the worker on a leased job, no duplicate ticket, handover accept does not close, technician closes. | **Not executed live.** Lease tests exist. Handover tests exist. |
| 6 | Robotics B, per-cycle evidence, two lines without crossing scope, unknown asset asks, press lesson is not robot evidence. | **Not executed live.** `test_ops_planner.py` and scope tests. |
| 7 | Failure matrix and adapter fixtures. Pending gates stated honestly. | Adapter fixtures: 7 passed. Matrix: existing tests, not a new live matrix. Pending gates are listed below and in the DEMO capability table. |
| 8 | Full suites, Postgres, browser, three viewports, protected diff, Phase 00 screenshots. | Suites and hashes: this file. Postgres and browser: not run. Screenshots in `docs/ops/baseline-ui/` and `docs/ops/phase01-ui/` were not compared. |
| 9 | Snapshot rate, 100 nodes, poll recovery, query growth. Stop and delete instructions. | Numbers that were actually measured are in RUNBOOK. 100-node layout is a unit test, not a timed render. Delete only the disposable SQLite files. |

## Protected comparison

`docs/ops/baseline-protected-sha256.txt` matches the worktree (38 OK). Studio page bundles in the production build stayed at 128 B. No file under `backend/app/routes/`, `backend/app/main.py`, `backend/app/auth.py`, `backend/app/worker.py`, `frontend/src/app/page.tsx`, or `frontend/src/lib/api.ts` is dirty.

## Pending gates

- Apply `db/migrations/002` through `014` on PostgreSQL and run the constraint tests there.
- Run `python -m worker.main` and `python -m worker.ops_jobs` for a full demo, including a restart during a leased job.
- Browser pass at 1440×900, 1024×768, and 390×844 for `/ops`, onboarding review, plant graph, pipeline editor, predictions, machine, incident, and handover. Include keyboard-only, reduced motion, and the WebGL fallback.
- Compare those captures with `docs/ops/baseline-ui/` at the same theme, viewport, and identity.
- Point compose at `app.main:app` and add the ops job process before calling the stack operations-ready. That edit is a shared deployment file and was not made.
- A real MQTT, OPC UA, or Modbus server, and any live Studio export, remain out of scope.

## Ownership diff

The cumulative Member 2 tree and the Phase 16 delta are in [OWNERSHIP-DIFF.md](OWNERSHIP-DIFF.md).
