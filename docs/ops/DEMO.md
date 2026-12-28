# Three-minute operations demonstration

Exact URL exercised for the API in Phase 16: `http://127.0.0.1:8877` (`GET /v1/ops/context` mounted, OpenAPI, 60 operations paths). The page to open when the frontend is running against that API is `http://127.0.0.1:3000/ops`. The frontend process was **not** started in Phase 16. Startup is in [RUNBOOK.md](RUNBOOK.md).

This is a simulated connectivity demo. It is not a customer installation and it does not attach to plant equipment.

## Before you speak

1. Start `app.main:app`, `python -m worker.main`, `python -m worker.ops_jobs`, and the mock ERP. Set `NEXT_PUBLIC_API_BASE_URL` to that API.
2. Sign in through the existing SessionGate. Then choose a demo persona on the operations chrome. Use `meena` to watch, `ravi` to curate, and `shift-lead-a` then `shift-lead-b` for the two-person review. Say out loud that these subjects are demo impersonations.
3. Prefer a **prepared** isolated database for the five-minute excursion and the ticket. Show the stored timestamps. Say that the screen is a completed run, not a live breach.
4. Keep `OPS_STUDIO_BRIDGE` unset. If a Studio fixture was imported in a test database, say that it is a file import and that replay is still required.

## Script

| Time | Show | Say |
| --- | --- | --- |
| 0:00–0:25 | Connect the simulated Automotive A gateway and run discovery. Leave one tag unresolved. | One connection gives us several machines and a question about one unclear tag. The catalog says this source is a simulator. |
| 0:25–0:50 | Confirm the mappings that match the dictionary. Select the press on the line graph. | These readings are arriving through the backend. The graph shows the equipment relationships we confirmed. The pipeline canvas, when we open it, is the computation, not the plant. |
| 0:50–1:20 | Open the press proposal and a Robotics B proposal side by side, or switch connections. | The planner chose different steps from the signals and the operating context. Here is the evidence for each choice. A press lesson is not robot evidence. |
| 1:20–1:45 | Replay the draft. Change one parameter so the previous replay is stale. Sign in as the other supervisor and approve that revision once. | A second person approves the precise version that was tested. Repeating approval does not create a second active deployment. |
| 1:45–2:10 | Open a prepared forecast row on `/ops/predictions`. | This estimates when a measured value could cross a limit. It does not predict when the machine will fail. The context flag `ops.forecasts` stays false. Stale or gapped samples suppress the line. |
| 2:10–2:40 | Open the earlier incident and its mock ERP id. Read the trace id on both. | The worker kept monitoring after the browser closed. The incident and the mock ERP record share a trace. The ticket book is the local mock, not a customer ERP. The clock for that excursion was five minutes in the prepared run. This replay is not live. |
| 2:40–3:00 | Freeze a handover, accept it as the incoming lead, then show an unknown asset still asking for a limit. | The next shift inherits open work. Acceptance does not close it. A technician closes it later. An unfamiliar machine stays in review until the missing limit is supplied. We do not invent one from the peak we happened to see. |

## Capability table

Evidence links are repository paths. “Verified” means an automated test or the Phase 16 curl pass, not a judge click-through.

| Capability | State | Evidence |
| --- | --- | --- |
| `/v1` mounted on `app.main:app`, `GET /v1/ops/context` requires a demo identity | Implemented and verified | Phase 16 curl on port 8877. `backend/tests/test_ops_foundations.py` (`test_context_on_mounted_app`, `test_openapi_methods_on_mounted_app`). |
| Demo persona membership, idempotency, audit, line scope | Implemented and verified | `backend/tests/test_ops_foundations.py`. Live context for `meena` showed line L1 and `demoPersona: true`. |
| One simulated source, several assets, one ambiguous tag left open | Implemented and verified in pytest | `backend/tests/test_ops_discovery.py`, `backend/tests/test_ops_simulator.py`. Not re-clicked in a browser this phase. |
| Samples continue after the client is gone | Implemented and verified in pytest | Worker loops are headless (`worker/main.py`, `worker/ops_jobs.py`). `test_ops_ingest.py` covers leases without a browser. Phase 16 ran one empty tick of each. A rising sample count with the browser closed was **not** timed in this phase. |
| Draft edit invalidates the old replay. One approval, one active deployment. A generation cannot edit the active graph without review | Implemented and verified in pytest | `backend/tests/test_ops_activation.py`, `backend/tests/test_ops_editor.py`. |
| Trend advisory, dropout stops the sustained clock, stale data suppresses the forecast, separate uninterrupted incident, one mock ticket | Implemented and verified in pytest | `backend/tests/test_ops_advisory.py`, `backend/tests/test_ops_loop.py`, `backend/tests/test_v1_phase4_erp.py`. The 300-second demonstration was **not** executed live in Phase 16. |
| Worker restart, lease recovery, no duplicate ticket | Implemented and verified in pytest | `backend/tests/test_ops_loop.py` (`test_second_worker_cannot_claim_a_live_lease`), `backend/tests/test_ops_ingest.py`. Phase 16 did not kill a running worker mid-lease. |
| Acknowledge, assign, inspect, freeze handover, accept without closing, technician close | Implemented and verified in pytest | `backend/tests/test_v1_phase5_incidents_handover.py`, `backend/tests/test_ops_triage.py`. |
| Robotics B proposal differs from the press. Unknown asset asks instead of inventing a limit. Press lesson is not robot evidence | Implemented and verified in pytest | `backend/tests/test_ops_planner.py`. |
| Two connections stay inside membership | Implemented and verified in pytest | `test_ops_simulator.py`, `test_ops_foundations.py` cross-scope cases. |
| API down, offline gateway, delayed packet, invalid unit, wrong role, other line, persona switch, two reviewers, stale revision, missing provider, bad model output, rollback | Implemented and verified in pytest or frontend unit tests | `test_ops_planner.py`, `test_ops_discovery.py`, `test_ops_activation.py`, `frontend/src/lib/ops/plant.test.ts`, `frontend/src/lib/ops/scope.test.ts`. Browser refresh was **not** exercised. |
| Read-only MQTT, OPC UA, and Modbus fixtures | Fixture-only | `edge/ops/tests/test_adapters.py` (7 passed). Libraries `paho-mqtt`, `asyncua`, and `pymodbus` are not installed. No hardware. `docs/ops/GATEWAY.md`. |
| Studio file import | Fixture-only | `backend/tests/test_ops_studio.py`. Live bridge flag off on the Phase 16 process. `docs/ops/STUDIO-BRIDGE.md`. |
| Operations UI: keyboard, contrast, reduced motion, 1440 / 1024 / 390, WebGL fallback | Implemented but unverified | Code and CSS under `frontend/src/app/ops`, `frontend/src/components/ops`, and the incident and handover pages. `npm run build` lists the routes. No browser session and no Playwright. Phase 00 screenshots were not re-captured. |
| `ops.forecasts` feature flag | Implemented but unverified as a product switch | The flag is hard-coded `false` in `backend/app/v1/ops/service.py`. Prediction HTTP routes still respond in tests. The UI does not read the flag to hide the page. |
| Postgres migrations `002` through `014` | Blocked | `pg_isready` on `localhost:5432` did not answer. SQL files exist with rollbacks. SQLite `ensure_ops_storage` is what tests apply. |
| Compose stack as the operations API | Blocked | `docker-compose.yml` starts `app.services:gateway`, which does not include `/v1`. Do not send judges to that process for `/ops` data. |
| Ops job runner inside compose `runtime-worker` | Blocked | That service runs `python -m worker.main` only. Start `python -m worker.ops_jobs` yourself. |
| External intake and real gateway credentials | Blocked | `OPS_MACHINE_INTAKE` is off unless explicitly enabled. No plant certificate material is in this repo. |
| Live Studio producer and shared login | Blocked | No export producer in this checkout. SessionGate and demo personas stay separate. `docs/ops/SHYAM-HANDOFF.md`. |
| Browser-closed sample counter, 300-second stage clock, screenshots at three viewports | Blocked for this phase | Orchestrator forbade Playwright and a long interactive session. Do not invent those results. |
| Machine control, network scan, PLC write, automatic approval | Future work, intentionally absent | Registry blocks those side effects. `backend/tests/test_ops_planner.py` (`test_registry_has_no_runnable_side_effects`). |
| Production forecast or remaining-life claim | Future work, intentionally absent | Advisories are trend-to-limit and robust deviation only. `docs/ops/ADVISORY.md`. |
| Customer ERP and customer historian | Future work | Mock ERP only. |

## Judge path if the clock is short

Use the prepared database. Narrate the script. Point at timestamps already stored. If a worker is not running, say so and do not imply that new samples are arriving.
