# Operations status

## Phase 16 — Release verification and judge-ready demonstration

Status: **verification recorded**. No Member 2 code defect turned up in the suites or the short API pass, so no product code changed. Postgres was **not** applied. No browser pass. Playwright was not run. The 300-second excursion was **not** waited out. Servers started for curl were stopped. Simulated connectivity is not a customer installation.

### What shipped

- `docs/ops/RUNBOOK.md` lists environment names, the `app.main:app` command that actually served `/v1/ops/context`, worker and mock ERP commands, health results, and how to stop simulators without deleting incidents.
- `docs/ops/DEMO.md` has the three-minute script and the capability table (implemented and verified, implemented but unverified, fixture-only, blocked, future work).
- `docs/ops/QA.md` records pass counts and the acceptance rows that were not executed live.
- `docs/ops/OWNERSHIP-DIFF.md` is the ownership summary. Phase 16 itself is documentation only.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **87 passed**, 0 failed, 0 skipped, 716 warnings, 10.24s. |
| `cd /tmp/kriyant/edge/ops && OPS_EDGE_ENV=local PYTHONPATH=. /tmp/kriyant-venv/bin/pytest -q tests/test_adapters.py` | **7 passed** in 0.07s. |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **34 passed**, 0 failed. |
| `npx tsc --noEmit` && `npm run build` | exit 0. Next.js 15.5.31. `/ops` and the incident and handover routes are in the build. Studio routes stay at 128 B. Frontend dev server was not started. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | **38 OK**. |
| API `app.main:app` on `127.0.0.1:8877`, isolated SQLite | `/api/health` 200 sqlite. `/v1/ops/context` 401 anonymous, 200 for `meena`. OpenAPI has the context path and **60** `/v1/ops` paths. `/v1/ops/studio` mode `off`. Snapshot 200 in 0.012 s. |
| Mock ERP on `127.0.0.1:8878` | Ticket list 422 without `external_key`, 404 for an unknown key. `/erp/health` not called. |
| `worker.main.run_once` and `worker.ops_jobs.run_once` | Both returned 0 on the empty seed. Loops were not left running. |
| `pg_isready -h localhost` | no response on 5432. |
| Browser, Playwright, 300-second clock, Phase 00 screenshot compare | **not run**. |

### Files in this phase

New: `docs/ops/RUNBOOK.md`, `docs/ops/DEMO.md`, `docs/ops/QA.md`, `docs/ops/OWNERSHIP-DIFF.md`.

Edited: this file.

### Routes

No new routes. Live check confirmed existing `GET /v1/ops/context` on `app.main:app`. Compose `app.services:gateway` still does not mount `/v1`.

### Pending gates

- Apply `002` through `014` on Postgres.
- Leave both workers running for a demo, including a restart during a lease.
- Browser session at 1440 × 900, 1024 × 768, and 390 × 844. Keyboard, contrast, reduced motion, and WebGL fallback are unverified.
- `ops.forecasts` remains false in `FEATURE_FLAGS` while prediction routes exist.
- `python -m worker.ops_jobs` is not the compose `runtime-worker` command.
- Studio bridge stays off. Fixture import is not a connected Studio.
- Do not describe the prepared excursion as live.

### Next phase

None in the member brief. Release notes for a judge are `docs/ops/DEMO.md` and `docs/ops/RUNBOOK.md`.

## Phase 15 — Studio integration contract

Status: **fixture import verified** on isolated SQLite. **Live Studio bridge connected: no.** This checkout has no Studio export producer. The operations demo still loads `/v1/ops/context` with `OPS_STUDIO_BRIDGE` unset. Postgres was **not** applied. No browser pass. Playwright was not run. No protected Studio file was edited.

### What shipped

- `docs/ops/STUDIO-BRIDGE.md` maps Studio rule, machine, consent, and review fields onto `/v1` without treating a display name as authorization. Studio cookie sessions and `/v1` demo memberships stay separate.
- `OPS_STUDIO_BRIDGE` defaults to off. `fixture` accepts `kriyant.studio.export` version `0` only. `live` is refused. There is no network client.
- A reviewed mapping is required. Unknown signals, wrong units, missing consent, duplicate revisions, and conflicting identities are returned on `issues`. Private lesson, audio, and contact fields are dropped. A Studio `approved` field does not activate a pipeline.
- The import writes an inactive proposal and a `needs_clarification` pipeline revision. `activated_revision` stays unset. Replay and local review remain required. A repeated Studio incident key does not insert a second incident or a lesson.
- `GET /v1/ops/incidents/{id}/summary` returns observed facts, source ids, timestamps, and ownership. Findings and lesson text are omitted. `published` is false.
- `docs/ops/SHYAM-HANDOFF.md` lists future integration points, the optional `/ops` link Studio would add, event ownership, the flag, revocation, and rollback. No patch was applied to Studio files.
- `db/migrations/014_ops_studio.sql` and rollback. `ensure_ops_storage` records version `014`.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **87 passed** in 10.51s (83 previous + 4 in `test_ops_studio.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (716 warnings). |
| `cd /tmp/kriyant/frontend && node --test src/lib/ops/*.test.ts` | **34 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` && `npm run build` | exit 0. Next.js 15.5.31. No new page route. Studio routes stay at 128 B. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `014_ops_studio.sql` | **not run**. |
| Browser, Playwright, live Studio | **not run**. Fixture import is not a live bridge. |

### Files in this phase

New: `backend/app/v1/ops/studio.py`, `backend/tests/test_ops_studio.py`, `backend/tests/fixtures/studio/*.json`, `db/migrations/014_ops_studio.sql`, `db/migrations/014_ops_studio_rollback.sql`, `docs/ops/STUDIO-BRIDGE.md`, `docs/ops/SHYAM-HANDOFF.md`, `frontend/src/lib/ops/studioBridge.ts`, `frontend/src/lib/ops/studioBridge.test.ts`.

Edited: `backend/app/v1/ops/{models,migrate,router}.py`, `backend/tests/test_ops_foundations.py`, this file.

### Routes

`GET /v1/ops/studio`. `POST /v1/ops/studio/imports`. `GET /v1/ops/incidents/{incident_id}/summary`.

### Pending gates

- Apply `002` through `014` on Postgres.
- Live uvicorn and a browser session.
- An authenticated service identity does not exist, so no live inter-service call is possible.
- Compose `api` still does not serve `/v1`.
- Studio has not emitted `kriyant.studio.export`.

### Next phase

Phase 16 per the member brief. Keep the Studio bridge off unless a fixture test sets it. Do not describe the fixture as a connected Studio.

## Phase 14 — Read-only gateway adapters and offline recovery

Status: **fixture-tested** for the isolated `edge/ops` package, gateway identity, mapping import, and recovery counts on SQLite. **Not hardware-validated.** MQTT, OPC UA, and Modbus TCP were exercised only against loopback fixture servers in this repository. `paho-mqtt`, `asyncua`, and `pymodbus` are not installed. RS-485 is disabled. The simulator still runs without the edge package. Postgres was **not** applied. No browser pass. Playwright was not run.

### What shipped

- `edge/ops` has its own `requirements.txt` and `requirements.lock` (no third-party pins), `config/gateway.env.example` placeholders, and `config/registry.local.example.json`.
- Adapter surface: `test_connection`, `list_declared_devices`, `list_tags`, `subscribe_or_poll`, `health`, `close`. Envelopes carry source identity, timestamps when the fixture supplied them, quality, units, and stable event ids. Missing quality or scale is left unset.
- MQTT fixture: configured topic filters, JSON mapping, duplicate PUBLISH suppression, unauthorized login, refused port. OPC UA fixture session: certificate pin, allowlisted browse, no write method, good and bad quality, scale. Modbus TCP fixture: function 3, float32 big-endian, scale, declared quality, no source clock, poll interval under 5 seconds refused, function 6 rejected. Documented in `docs/ops/GATEWAY.md`.
- Spool: capacity, stable event id, overflow counter, dead letters for missing time or quality, exponential backoff, reboot reload, stop on expired credential. Delayed samples keep `observedAt`.
- `db/migrations/013_ops_gateway.sql` stores argon2 gateway identities and the latest recovery report. `ensure_ops_storage` records version `013`.
- `GET /v1/ops/adapters` lists installed loopback registry rows only when `OPS_EDGE_ENV=local`. `POST /v1/ops/connections` accepts `adapterId` and `sourceRef` for `external_gateway` and rejects an `endpoint` field. Mapping import creates discovery candidates. Test again does not open a socket. `POST /v1/ops/gateway/reports` requires a gateway token. Issue, rotate, and revoke are admin routes. The secret is returned once and is absent from connection reads.
- `/ops/onboard` shows the simulator plus installed fixtures, mapping import, validation errors, and Test again. `/ops/connections/[id]` shows live, delayed, gaps, overflow, dead letters, and connection recovery when a report exists.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/edge/ops && OPS_EDGE_ENV=local PYTHONPATH=. /tmp/kriyant-venv/bin/pytest -q tests/test_adapters.py` | **7 passed** in 0.07s. Python 3.13.5. `argon2-cffi` 25.1.0 in the API venv. `paho-mqtt`, `asyncua`, and `pymodbus` are not installed. |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **83 passed** in 9.63s (80 previous + 3 in `test_ops_gateway.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (613 warnings). |
| `cd /tmp/kriyant/frontend && node --test src/lib/ops/*.test.ts` | **33 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` && `npm run build` | exit 0. Next.js 15.5.31. Existing operations routes stay. No new page route. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `013_ops_gateway.sql` | **not run**. |
| Browser, Playwright, hardware | **not run**. Fixture results are not hardware validation. |

### Files in this phase

New: `edge/ops/**`, `backend/app/v1/ops/gateway.py`, `backend/tests/test_ops_gateway.py`, `db/migrations/013_ops_gateway.sql`, `db/migrations/013_ops_gateway_rollback.sql`, `docs/ops/GATEWAY.md`.

Edited: `backend/app/v1/ops/{models,schema,service,router,diagnostics,migrate}.py`, `backend/tests/test_ops_foundations.py`, `frontend/src/lib/ops/{onboard,onboard.test,client,types,diagnostics,diagnostics.test}.ts`, `frontend/src/components/ops/ConnectionWizard.tsx`, `frontend/src/app/ops/connections/page.tsx`, `frontend/src/app/ops/connections/[id]/page.tsx`, `docs/ops/CONTRACTS.md`, this file.

### Routes

`GET /v1/ops/adapters`. `POST /v1/ops/connections/{id}/mapping`. `POST /v1/ops/connections/{id}/gateway-identity`. `POST .../rotate`. `POST .../revoke`. `POST /v1/ops/gateway/reports`. Simulator test, discover, pause, and resume are unchanged.

### Pending gates

- Apply `002` through `013` on Postgres.
- Live uvicorn and a browser session at 1440, 1024, and 390.
- A real MQTT, OPC UA, or Modbus test server was not used. Serial hardware was not used.
- Compose `api` still does not serve `/v1`.
- Gateway batch intake still requires `OPS_MACHINE_INTAKE=enabled`. Reports use that same gate.

### Next phase

Phase 15 per the member brief. Keep the Studio bridge off by default. Do not treat a gateway fixture as plant data.

## Phase 13 — Incidents, handover, and the operations overview

Status: **complete** for `/incidents`, `/incidents/[id]`, `/handover`, `/ops`, `GET /v1/ops/attention`, and advisory feedback on isolated SQLite. Public incident and handover response shapes are unchanged. Feedback does not edit lessons or retrain a model. Postgres was **not** applied. No browser pass. Playwright was not run. Screenshots were not compared with Phase 00.

### Controls carried forward

Incident queue: status filter (all, open, acknowledged, closed), unowned work (now **Unassigned**), incident id link, asset and signal, observed value, owner, ERP ticket, acknowledgement receipt. Added line, machine, owner, age, **Mine**, and **Clear filters**. The return link keeps the query string.

Incident detail: observed samples, threshold, owner, approved lessons, repairs, inventory wording, Tamil and English text, play Tamil, play English, pause speech, mock ERP label, acknowledgement receipt, run steps and outbox attempts, acknowledge, assign (supervisor), findings plus optional explanation, close (technician or supervisor). Assign and close ask for confirmation. A failed mutation keeps its idempotency key for retry. A timeout shows **Status unknown** and reloads before that retry.

Handover: live groups with unowned first, shift-end field, freeze, frozen ids and owners, accept. Acceptance does not close incidents. Added still open, new since snapshot, reassigned, and closed since snapshot against the latest freeze. No current assignment is labelled as no incoming lead. Studio voice links to `/agent` and states that Studio does not read this handover.

### What shipped

- Queue and detail use live `/v1` reads and writes. **Demo fixture mode** is an explicit checkbox (forced when `NEXT_PUBLIC_USE_MOCKS=true`). Fixture ids start with `demo-fixture-` and are dropped from live lists.
- `GET /v1/ops/attention` orders open incidents, then unavailable telemetry, then live forecasts. Operators receive an empty approval list. Supervisors see pending limit reviews and submitted pipeline revisions. Connections keep simulator versus transport.
- `/ops` shows that queue, a machine list with the same status words, approvals, connections, the existing context, and the plant snapshot. An empty line links to **Connect gateway**.
- `POST /v1/ops/predictions/{id}/feedback` stores useful, incorrect, or unclear, plus an optional finding reference. `retrains` and `editsLessons` are false. Closure still posts `findings` and optional `rootCause` on the existing contract. The field is labelled as a suggested explanation.
- `db/migrations/012_ops_feedback.sql` and rollback. `ensure_ops_storage` records version `012`.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **80 passed** in 8.93s (78 previous + 2 in `test_ops_triage.py`, including the Phase 5 file in the full run). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (529 warnings). |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **32 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` && `npm run build` | exit 0. Next.js 15.5.31. Routes `/`, `/incidents`, `/incidents/[id]`, `/handover`, and `/ops` are present. Studio routes stay at 128 B. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `012_ops_feedback.sql` | **not run**. |
| Browser, Playwright, Phase 00 screenshots | **not run**. The orchestrator forbids Playwright. Keyboard, contrast, and viewport behavior were not exercised in a browser. |

An operator `POST /v1/incidents/{id}/close` returns 403. Client `permittedActions` does not grant assign or close to an operator. Switching the visible button does not change the server role.

### Files in this phase

New: `backend/app/v1/ops/attention.py`, `backend/tests/test_ops_triage.py`, `db/migrations/012_ops_feedback.sql`, `db/migrations/012_ops_feedback_rollback.sql`, `frontend/src/lib/ops/triage.ts`, `frontend/src/lib/ops/triage.test.ts`, `frontend/src/components/ops/{IncidentQueue,IncidentDesk,HandoverDesk,AttentionBoard}.tsx`.

Edited: `backend/app/v1/ops/{models,migrate,router}.py`, `backend/tests/test_ops_foundations.py` (migration versions `002` through `012`), `frontend/src/lib/ops/client.ts`, `frontend/src/components/ops/ops.module.css`, `frontend/src/app/{incidents/page.tsx,incidents/[id]/page.tsx,handover/page.tsx,ops/page.tsx}`, this file.

### Routes

`GET /v1/ops/attention`. `GET` and `POST /v1/ops/predictions/{prediction_id}/feedback`. Existing `/v1/incidents`, `/v1/handovers`, and run routes are unchanged. App routes `/incidents`, `/incidents/[id]`, `/handover`, `/ops`.

### Pending gates

- Apply `002` through `012` on Postgres.
- Live uvicorn and a browser session at 1440, 1024, and 390, including Tamil overflow, focus return, and a timeout.
- Compose `api` still does not serve `/v1`.
- The queue re-reads every 15 seconds. The detail and handover pages load on entry and after a successful mutation. They do not keep the previous 5 second poll.

### Next phase

Phase 14 per the member brief, if one remains. Do not treat advisory feedback as a lesson edit or a ticket.

## Phase 12 — Machine detail, telemetry and prediction UX

Status: **complete** for `/ops/machines/[id]`, `/ops/predictions`, and `GET /v1/ops/assets/{id}/dossier` on isolated SQLite. Advisories stay trend and deviation estimates. No failure probability and no ticket from a statistical row. Postgres was **not** applied. No browser pass. Playwright was not run.

### What shipped

- Machine page header keeps the latest reading, source badge, freshness, open incident, and View pipeline while the chart uses the selected window. Tabs, signal, range, live-follow, and a same-app return path stay in the URL. An asset outside the signed-in line is not found.
- Overview uses an original SVG press or articulated-arm drawing when the profile class says so, otherwise a labelled outline. The caption is “Illustrative model”. Hotspots are signal codes. A confirmed `components` entry may name a component id. The drawing does not assign physical sensor locations. Optional Three.js loads only after “3D view”, renders once, and falls back when WebGL is missing or the context is lost.
- Telemetry offers 15 min, 1 h, 8 h, and custom ranges, a live-follow switch, cursor text, quality gaps, mode bands, and the approved threshold. Solid segments stop at gaps and bad quality. A dashed forecast starts at the last good point only when the advisory stores a finite slope and estimate. The table is the text alternative. Units are not mixed.
- Predictions lists valid near-term rows, then learning or blocked targets. The inspector answers what changed, which stored evidence points support it, what to open, and when the estimate expires. A baseline count renders as “42 of 60 baseline readings collected” when those counts exist. R² stays a fit statistic.
- History is chronological deployments, incidents, mock ticket states, findings, approved or retired lessons, and stored advisories. Configuration lists bindings, limits, and profile notes. Operators see the notes form disabled in the client. The server still authorizes the patch.
- `GET /v1/ops/assets/{id}/series` adds `mode` from the sample extension. Missing extensions stay null.
- Plant and machine lists link to `/ops/machines/[id]` and keep a return path.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **78 passed** in 8.66s (77 previous + 1 in `test_ops_machine.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (461 warnings). |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **27 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` && `npm run build` | exit 0. Next.js 15.5.31. Routes `/ops/machines/[id]` and `/ops/predictions` are present. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres | **not run** |
| Browser, Playwright | **not run**. The orchestrator forbids Playwright. Chart geometry, the India date boundary, gap breaks, and advisory order are covered by `machine.test.ts`. Viewport, no-WebGL, and repeated navigation were not exercised in a browser. |

### Files in this phase

New: `backend/app/v1/ops/machine_view.py`, `backend/tests/test_ops_machine.py`, `frontend/src/lib/ops/machine.ts`, `frontend/src/lib/ops/machine.test.ts`, `frontend/src/components/ops/{MachineDesk,MachineSchematic,TelemetryChart,PredictionsBoard}.tsx`, `frontend/src/app/ops/machines/[id]/page.tsx`, `frontend/src/app/ops/predictions/page.tsx`.

Edited: `backend/app/v1/ops/{telemetry,router}.py`, `frontend/src/lib/ops/{client,nav}.ts`, `frontend/src/lib/ops/scope.test.ts`, `frontend/src/components/ops/{PlantBoard.tsx,ops.module.css}`, this file.

### Routes

`GET /v1/ops/assets/{asset_id}/dossier`. Series responses now include `mode`. App routes `/ops/machines/[id]` and `/ops/predictions`.

### Pending gates

- Apply `002` through `011` on Postgres. No new migration in this phase.
- Live uvicorn and a browser session at 1440, 1024, and 390, including no-WebGL and a timezone boundary on the chart.
- Compose `api` still does not serve `/v1`.
- Walk-forward numbers remain synthetic fixtures.

### Next phase

Phase 13 per the member brief. Keep illustrative drawings off the sensor map, and do not treat an advisory as a ticket.

## Phase 11 — Explainable anomaly detection and forecasting

Status: **complete** for the advisory worker on isolated SQLite. Results are trend-to-limit estimates and robust-deviation advisories. They are not failure probabilities or remaining-life estimates. No ticket is opened from a statistical deviation. Postgres was **not** applied. No browser pass. Playwright was not run. The machine and prediction screens stay in Phase 12.

### What shipped

- `worker.advisory` uses demo configuration `advisory-demo-1`: 60-point baseline at 90% coverage, then a separate 24-point window at a five-second cadence. Gaps over 10 seconds break the window. Production and idle stay separate. Future samples and `origin=replay` rows stay out of live statistics. The rules are in `docs/ops/ADVISORY.md`.
- Robust score is `0.6745 * (value - median) / MAD`. Zero MAD returns `insufficient_variation`. A demo advisory needs three consecutive absolute scores over 3.5, then hysteresis at 2 and a 60-second cooldown. Evidence, reason, configuration, and clear time are stored. The baseline freezes while that advisory is active.
- Linear trend uses elapsed seconds. A crossing is returned only when the latest value is below the approved limit, the slope is positive, R² is at least 0.7, and the estimate is inside the observed window. The 24-point fixture ending at 6.5 mm/s and rising at 0.02 mm/s per second toward 7.5 mm/s estimates about 50 seconds. R² is not labelled as confidence. `Already above limit` is a separate reason. Stale samples drop the estimate from the live list.
- `robust_deviation`, `linear_trend`, and `cycle_aggregation` are executable on the advisory worker. The descriptive `advisory` note, incident, mock ERP, and sustained-above blocks stay unavailable to that worker. Cycle aggregation without a marker returns `Needs cycle signal`.
- `db/migrations/011_ops_advisory.sql` adds `ops_advisory_deployments`, `ops_predictions`, and `sample_extensions.origin`. `ensure_ops_storage` records version `011`.
- Advisory revisions use the existing submit and independent-approval flow, with a confirmation that activation does not open an incident, enqueue a ticket, or write to a machine. Disconnect, mapping revision, and profile revision invalidate live estimates.
- `GET /v1/ops/predictions` and `GET /v1/ops/assets/{id}/predictions` return line-scoped `latest`, `history`, and `live`.
- Walk-forward evaluation is synthetic. Match tolerance is 15 seconds. `realValidation` is false.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **77 passed** in 8.22s (73 previous + 4 in `test_ops_advisory.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (451 warnings). |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **24 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` && `npm run build` | exit 0. Next.js 15.5.31. No new page route. Prediction screens stay in Phase 12. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `011_ops_advisory.sql` | **not run**. Postgres is not listening. |
| Browser, Playwright | **not run**. The orchestrator forbids Playwright. |

### Files in this phase

New: `worker/advisory.py`, `backend/app/v1/ops/forecast.py`, `backend/tests/test_ops_advisory.py`, `db/migrations/011_ops_advisory.sql`, `db/migrations/011_ops_advisory_rollback.sql`, `docs/ops/ADVISORY.md`.

Edited: `backend/app/v1/ops/{models,migrate,registry,compile,activation,editor,router,schema}.py`, `worker/ops_jobs.py`, `backend/tests/test_ops_{foundations,planner}.py`, `frontend/src/lib/ops/client.ts`, this file.

### Routes

`GET /v1/ops/predictions`. `GET /v1/ops/assets/{asset_id}/predictions`. Advisory replay and approval stay on the Phase 09 revision routes. Durable job kind `advisory.evaluate`.

### Pending gates

- Apply `002` through `011` on Postgres.
- Live uvicorn and a browser session at 1440, 1024, and 390.
- Phase 12 owns `/ops/machines/[id]` and `/ops/predictions`.
- Compose `api` still does not serve `/v1`.
- Walk-forward numbers are synthetic fixtures, not plant validation.

### Next phase

Phase 12 per the member brief. Read predictions from the live list. Do not treat R² as confidence or a deviation as a ticket.

## Phase 10 — Close the automation loop and remove press assumptions

Status: **complete** for the native excursion path on isolated SQLite, including a newly confirmed conveyor current signal. The mock ERP was an in-process ASGI stub (`mock-erp/main.py` via `ErpClient` and `TestClient`), not a separate local process. Postgres was **not** applied. No browser pass. Playwright was not run.

### What shipped

- Evidence text uses the signal metric, unit, duration, site, line, asset, and observation time. Seeded vibration (`metric=vibration`, `unit=mm/s`) keeps the existing English and Tamil vibration sentences. The drive-end locknut is returned only for that seeded press relationship. Other assets get an empty spare list.
- The 15-second excursion gap is unchanged and is not a display setting. Snapshot status becomes `stale` when a good reading is older than `signals.stale_after_s`. A non-good sample still clears `high_since`. Custom gap handling is not offered (`customGap: false`).
- `worker.main.run_once` records an excursion heartbeat, claims each active version for 30 seconds in `ops_eval_claims`, reads at most 240 samples per target, and skips inactive agents and versions. A second worker does not take a live lease. Outbox idempotency is unchanged. Advisory jobs stay on `worker.ops_jobs`.
- `GET /v1/ops/connections/{id}/diagnostics` returns last contact, processed/duplicate/quarantined/rejected totals, active mappings, the latest worker heartbeat, the latest analysis child, actionable errors, and an authorized asset trace. Credentials and stack traces are withheld.
- `/ops/connections/[id]` shows those diagnostics. Connection names link there.
- `db/migrations/010_ops_loop.sql` and rollback. `ensure_ops_storage` records version `010`.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **73 passed** in 8.77s (69 previous + 4 in `test_ops_loop.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (397 warnings). |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **24 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` && `npm run build` | exit 0. Next.js 15.5.31. Route `/ops/connections/[id]` is present. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `010_ops_loop.sql` | **not run**. Postgres is not listening. |
| Browser, Playwright | **not run**. The orchestrator forbids Playwright. |
| Mock ERP | **HTTP stub inside the test process**. No standalone mock-erp process. |

The integration test links one incident, one outbox job, one mock ticket, and the live handover snapshot for conveyor tag `CNV_I` (current, A). A paused pipeline does not open another incident or delete the ticket.

### Files in this phase

New: `backend/app/v1/ops/diagnostics.py`, `backend/tests/test_ops_loop.py`, `db/migrations/010_ops_loop.sql`, `db/migrations/010_ops_loop_rollback.sql`, `frontend/src/lib/ops/diagnostics.ts`, `frontend/src/lib/ops/diagnostics.test.ts`, `frontend/src/app/ops/connections/[id]/page.tsx`.

Edited: `worker/{main,excursion,evidence,outbox,ops_jobs}.py`, `backend/app/v1/ops/{models,migrate,ingest,router}.py`, `backend/tests/test_ops_foundations.py` (migration versions `002` through `010`), `frontend/src/lib/ops/{client,nav}.ts`, `frontend/src/app/ops/connections/page.tsx`, this file.

### Routes

`GET /v1/ops/connections/{connection_id}/diagnostics` with optional `assetId`. App route `/ops/connections/[id]`.

### Pending gates

- Apply `002` through `010` on Postgres.
- Live uvicorn and a browser session at 1440, 1024, and 390.
- A separately started mock ERP process was not exercised.
- Compose `api` still does not serve `/v1`.

### Next phase

Phase 11 per the member brief. Keep advisory outputs off the excursion and ERP path.

## Phase 09 — Replay, independent approval and activation

Status: **complete** for the native excursion path on isolated SQLite. Replay does not write samples, incidents, rule state, or the outbox. Advisory steps are not executed. Postgres was **not** applied. No browser pass. Playwright was not run.

### What shipped

- Compiler `compiler-1` accepts one good-quality, single-signal, strictly-above branch with duration, an incident step, and a mock ticket after it. The gap rule is fixed: reset only when the gap is greater than 15 seconds. Mode filters, extra transforms, a second sustained branch, and a changed gap are rejected. Advisory steps are deferred with `executes: null`.
- `POST /v1/ops/pipelines/{id}/revisions/{rev}/replay` and `GET /v1/ops/replays/{id}` evaluate ordered historical samples or a labeled fixture on a virtual clock. The result includes the window, exclusions, time above threshold, resets, would-open events, and a comparison with the active version when one exists. An empty would-open list is labeled as not proof.
- Limit reviews record value, unit, signal, citation, duration, and revision. Simulator sources are marked demo references. The reviewer must be a different supervisor or admin on the same line. Approval creates a real `limits` row. Nothing invents a value.
- Submit, review-reject, and approve record an audit row, require the head revision and the replay digest, and use compare-and-swap on `pipelines.activation_cas`. A repeated idempotency key does not create a second version. Self-approval, a lost role, a stale binding, and an old revision are refused. Approval requires an explicit confirmation that a later incident can enqueue a mock ERP ticket and that no machine write occurs.
- Activation creates or reuses the agent, writes a new `versions` row and a clean `rule_state`, and sets the watermark to the later of now and the newest stored sample. Older samples do not open an incident. An already active rule on that signal conflicts. Rollback inserts a new deployment and moves the watermark; it does not rewrite the revision body. Disable pauses the agent and version after confirmation. Open incidents, owners, and outbox rows stay.
- `GET /v1/ops/pipelines/{id}/activation` and `GET /v1/ops/deployments/{id}` show revision, native ids, evaluation state, and incidents. The pipeline editor page hosts the limit form, replay timeline, submit, approve, reject, disable, and rollback controls.
- `db/migrations/009_ops_activation.sql` and rollback. `ensure_ops_storage` records version `009`. Boundary notes are in `docs/ops/ACTIVATION.md`.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **69 passed** in 7.18s (66 previous + 3 in `test_ops_activation.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (329 warnings). |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **22 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` && `npm run build` | exit 0. Next.js 15.5.31. `/ops/pipelines/[id]` remains the editor route. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `009_ops_activation.sql` | **not run**. Postgres is not listening. |
| Browser, Playwright | **not run**. The orchestrator forbids Playwright. |

### Files in this phase

New: `backend/app/v1/ops/{evaluate,compile,activation}.py`, `backend/tests/test_ops_activation.py`, `db/migrations/009_ops_activation.sql`, `db/migrations/009_ops_activation_rollback.sql`, `frontend/src/lib/ops/activation.ts`, `frontend/src/lib/ops/activation.test.ts`, `frontend/src/components/ops/ActivationDesk.tsx`, `docs/ops/ACTIVATION.md`.

Edited: `backend/app/v1/ops/{models,schema,router,migrate,editor}.py` (action steps no longer fail the velocity check), `backend/tests/test_ops_foundations.py` (migration versions `002` through `009`), `frontend/src/lib/ops/client.ts`, `frontend/src/components/ops/{PipelineEditor.tsx,ops.module.css}`, `frontend/src/app/ops/pipelines/[id]/page.tsx`, this file.

### Routes

`POST /v1/ops/limit-reviews`. `POST /v1/ops/limit-reviews/{id}/decision`. `GET /v1/ops/pipelines/{id}/activation`. `POST .../revisions/{rev}/replay`. `GET /v1/ops/replays/{id}`. `POST .../submit`, `.../approve`, `.../review-reject`. `POST /v1/ops/pipelines/{id}/disable` and `.../rollback`. `GET /v1/ops/deployments/{id}`. The editor `POST .../reject` still copies a rejected draft and does not activate.

### Pending gates

- Apply `002` through `009` on Postgres.
- Live uvicorn and a browser session at 1440, 1024, and 390.
- Phase 10 owns the closed loop on a non-press signal, worker coordination, and connection diagnostics.
- Compose `api` still does not serve `/v1`.

### Next phase

Phase 10 per the member brief. Do not treat advisory blocks as executed.

## Phase 08 — Agent Studio and visual pipeline editor

Status: **complete** for immutable draft edits, server graph checks, and the pipeline editor on isolated SQLite. No revision is activated. Postgres was **not** applied. No browser pass. Playwright was not run. Editor calls do not write samples, incidents, or rule state.

### What shipped

- `POST /v1/ops/pipelines/{id}/revisions` stores a new immutable draft. `expectedRevision` must match `pipelines.head_revision` or the call is `409 stale_revision`. `reapply` merges a stale edit only when the same step was not changed on both sides. Overlap is `409 conflict`. `duplicate` copies the base revision.
- `POST .../revisions/{revision}/reject` records a new revision with status `rejected` and a reason. `activated_revision` stays null.
- Hard failures stay off the row: cycles, duplicate ids, graphs over 40 steps or 80 connections, missing references, inconsistent units, unauthorized fields, impossible order, orphan actions, and unsupported combinations. The `422` body lists `details.fieldErrors`. Drafts may keep a missing quality gate or an unreviewed limit. `deployable` is false.
- Execution preview marks `sustained_above` as a worker candidate and every other block as advisory, descriptive, or unsupported. Every step has `runs: false`.
- `GET /v1/ops/analyses` lists fleet jobs. `GET /v1/ops/pipelines` filters by asset, status, and connection and labels draft, active, or rejected. `GET /v1/ops/pipelines/{id}` lists revisions and the block registry.
- `db/migrations/008_ops_editor.sql` adds `head_revision` and widens the revision status check. `ensure_ops_storage` records version `008`.
- `/ops/pipelines` shows analysis jobs, connection, machine, and status filters, and Review next. `/ops/pipelines/[id]` is the editor: block rail, left-to-right canvas, step configuration, validation panel, ordered list, undo, redo, zoom, fit, delete confirmation, unsaved warning, compare, reject, and reapply. Operators are read only in the UI. The server still returns 403.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **66 passed** in 6.70s (65 previous + 1 in `test_ops_editor.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (274 warnings). |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **19 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` && `npm run build` | exit 0. Next.js 15.5.31. Routes include `/ops/pipelines` and `/ops/pipelines/[id]`. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `008_ops_editor.sql` | **not run**. Postgres is not listening. |
| Browser, Playwright | **not run**. The orchestrator forbids Playwright. |

### Files in this phase

New: `backend/app/v1/ops/editor.py`, `backend/tests/test_ops_editor.py`, `db/migrations/008_ops_editor.sql`, `db/migrations/008_ops_editor_rollback.sql`, `frontend/src/components/ops/PipelineEditor.tsx`, `frontend/src/app/ops/pipelines/[id]/page.tsx`.

Edited: `backend/app/v1/errors.py` (optional `details` on the v1 envelope), `backend/app/v1/ops/{models,schema,router,migrate,analysis}.py`, `backend/tests/test_ops_foundations.py` (migration versions `002` through `008`), `frontend/src/lib/ops/{pipeline,pipeline.test,client,types,nav,scope.test}.ts`, `frontend/src/components/ops/{PipelineBoard.tsx,ops.module.css}`, this file.

### Routes

`GET /v1/ops/analyses`. `GET /v1/ops/pipelines` with `assetId`, `status`, `connectionId`. `GET /v1/ops/pipelines/{pipeline_id}`. `GET /v1/ops/pipelines/{pipeline_id}/revisions/{revision}` with optional `compare`. `POST /v1/ops/pipelines/{pipeline_id}/revisions`. `POST /v1/ops/pipelines/{pipeline_id}/revisions/{revision}/reject`. App routes `/ops/pipelines` and `/ops/pipelines/[id]`.

### Pending gates

- Apply `002` through `008` on Postgres.
- Live uvicorn and a browser session at 1440, 1024, and 390.
- No revision is deployable. Phase 09 owns replay, approval, and activation.
- Compose `api` still does not serve `/v1`.

### Next phase

Phase 09 per the member brief. Do not activate a pipeline from the editor.

## Phase 07 — Adaptive profiling and pipeline architect

Status: **complete** for the deterministic planner, durable analysis runs, and read-only proposal records on isolated SQLite. No pipeline is activated or executed. Postgres was **not** applied. No browser pass. Playwright was not run. The optional model provider stays off unless `OPS_PLANNER_PROVIDER=enabled`. With no approved provider configured, the deterministic planner is the result and is labelled as such.

### What shipped

- `POST /v1/ops/analyses`, `GET /v1/ops/analyses/{id}`, `POST .../cancel`, `POST .../retry`, `GET /v1/ops/pipelines`, `GET /v1/ops/pipelines/{id}/revisions/{revision}` on the mounted `/v1/ops` router. Operators can read. Curators start, cancel, and retry. A caller cannot read another site’s revision.
- Parent `analysis_runs` and children keyed by asset, profile revision, evidence cutoff, and `planner-1`. A repeated run against the same key reuses the stored revision. `fleet.analyze` plans two assets at a time, checkpoints, and continues. One asset exception is `failed` and the run is `partial`. Cancel stops queued work. Cost is capped at 24 planned assets.
- Discovery confirmation, a material profile revision, and the first usable baseline after `waiting_baseline` enqueue analysis. Sample ticks do not replan. `asset.analyze` no longer stops at `planner: deferred`.
- Observation report by mode: duration, expected versus actual, missing fraction, median, dispersion, extrema, cycle coverage, quality counts, and evidence ids. `failureProbability` is null and `limitsCertified` is false. An observed maximum is not stored as a limit.
- Block registry revision 1. Side-effect blocks (`sustained_above`, `incident`, `mock_erp`, and the other runtime blocks) are `execution: unavailable`. No code, shell, URL, or SQL parameters.
- Press evidence with an approved `limits` row proposes `vibHigh` (`sustained_above`, `input: vibGood`, `durationS: 300`) plus `linear_trend`. Without that row the status is `needs_clarification` and the message is “Needs limit review”. A robot with two good production cycle samples gets `cycle_aggregation`. Otherwise it gets a mode advisory and “Request more data”. Unknown equipment gets quality checks and a question. Industry and equipment class are hints only. Technician notes are not executed.
- `db/migrations/007_ops_analysis.sql` and rollback. `ensure_ops_storage` records version `007`. `activated_revision` stays null.
- `/ops/pipelines` lists stored proposals and the selected revision. It does not edit or activate.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **65 passed** in 7.16s (57 previous + 8 in `test_ops_planner.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (229 warnings). |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **17 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` && `npm run build` | exit 0. Next.js 15.5.31. Route `/ops/pipelines` is present. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `007_ops_analysis.sql` | **not run**. Postgres is not listening. |
| Browser, Playwright | **not run**. The orchestrator forbids Playwright. |

### Files in this phase

New: `backend/app/v1/ops/{registry,planner,analysis}.py`, `backend/tests/test_ops_planner.py`, `backend/tests/fixtures/planner/*.json`, `db/migrations/007_ops_analysis.sql`, `db/migrations/007_ops_analysis_rollback.sql`, `frontend/src/lib/ops/pipeline.ts`, `frontend/src/lib/ops/pipeline.test.ts`, `frontend/src/components/ops/PipelineBoard.tsx`, `frontend/src/app/ops/pipelines/page.tsx`.

Edited: `backend/app/v1/ops/{models,schema,router,migrate,service,discovery}.py`, `backend/tests/test_ops_foundations.py` (migration versions `002` through `007`), `frontend/src/lib/ops/{nav,client}.ts`, `frontend/src/lib/ops/scope.test.ts`, `frontend/src/components/ops/ops.module.css`, this file.

### Routes

`POST /v1/ops/analyses`. `GET /v1/ops/analyses/{analysis_id}`. `POST /v1/ops/analyses/{analysis_id}/cancel`. `POST /v1/ops/analyses/{analysis_id}/retry`. `GET /v1/ops/pipelines`. `GET /v1/ops/pipelines/{pipeline_id}/revisions/{revision}`. App route `/ops/pipelines`.

### Pending gates

- Apply `002` through `007` on Postgres.
- Live uvicorn and a browser session at 1440, 1024, and 390.
- `OPS_PLANNER_PROVIDER` is unset. There is no approved external model in this checkout.
- No revision is deployable. Phase 08 owns the editor and server-side graph edits.
- Compose `api` still does not serve `/v1`.

### Next phase

Phase 08 per the member brief. Proposals are drafts. Do not activate a pipeline from the editor.

## Phase 06 — Live plant graph, fleet and overview

Status: **complete** for topology reads, version-checked placement, the plant graph, the machine list, and the overview on isolated SQLite. Postgres was **not** applied. No browser pass and no screenshots. Playwright was not run. `monitor` on the snapshot is derived from readings and open incidents. It does not join `rule_state`.

### What shipped

- `GET /v1/ops/topology` returns the caller’s line, the latest edge revision for each pair, unlinked asset ids, profile class and revision, and placements for the current structural revision. `suggested` is false. Discovery manifest edges are not copied in.
- `PATCH /v1/ops/topology` is curator-only. `expectedRevision` must match `topology_heads`. A mismatch is `409 stale_revision`. Positions are stored on `topology_placements` for the new revision. Samples are not written. `POST /v1/ops/topology-edges` still checks the per-edge revision and now also bumps the line structural revision.
- `db/migrations/006_ops_topology.sql` and rollback. `ensure_ops_storage` records version `006`.
- Snapshot assets gain `monitor` (`primary`, `label`, `stale`, `transportDown`, `advisory`, `pendingExcursion`). Precedence is in `docs/ops/HEALTH.md` and is tested for all 64 input combinations in Python and in `plant.test.ts`. Normal is not inferred from an empty incident list. The snapshot query count stays within 8 selects. Pending excursions are accepted by the pure function and are not loaded by an extra snapshot query.
- `/ops/plant` is the equipment graph: HTML nodes, SVG orthogonal arrows, line and health filters, search, zoom, fit, reset, list toggle, and `?line=&asset=&status=&view=`. Curators can place a node. `/ops/machines` is the same filter and selection as a list. `/ops` lists assets that are not Normal, compact line counts, and open incidents. The empty state links to onboarding. One poll per mounted board, 2 seconds, backoff to 30 seconds, hidden tabs pause, persona or line changes drop the previous payload. Below 768 px the graph is replaced by the list.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **57 passed** in 5.20s (54 previous + 3 in `test_ops_plant.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (181 warnings). |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **15 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0. Next.js 15.5.31. Routes include `/ops`, `/ops/plant`, and `/ops/machines`. Repeated after changing `align-items` to `flex-end`. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `006_ops_topology.sql` | **not run**. Postgres is not listening. |
| Browser, Playwright, graph and mobile screenshots | **not run**. The orchestrator forbids Playwright. Layout of 100 nodes is covered by `plant.test.ts`, not by a screenshot. |

### Files in this phase

New: `backend/app/v1/ops/health.py`, `backend/app/v1/ops/topology.py`, `backend/tests/test_ops_plant.py`, `db/migrations/006_ops_topology.sql`, `db/migrations/006_ops_topology_rollback.sql`, `frontend/src/lib/ops/plant.ts`, `frontend/src/lib/ops/plant.test.ts`, `frontend/src/components/ops/PlantBoard.tsx`, `frontend/src/app/ops/machines/page.tsx`, `docs/ops/HEALTH.md`.

Edited: `backend/app/v1/ops/{models,schema,router,service,telemetry,migrate}.py`, `backend/tests/test_ops_foundations.py` (migration versions `002` through `006`), `frontend/src/lib/ops/{client,nav,scope.test}.ts`, `frontend/src/app/ops/page.tsx`, `frontend/src/app/ops/plant/page.tsx`, `frontend/src/components/ops/ops.module.css`, this file.

### Routes

`GET /v1/ops/topology`. `PATCH /v1/ops/topology`. Existing `POST /v1/ops/topology-edges` and `GET /v1/ops/snapshot` remain. App routes `/ops`, `/ops/plant`, `/ops/machines`.

### Pending gates

- Apply `002` through `006` on Postgres.
- Live uvicorn and a browser session at 1440, 1024, and 390. No graph or mobile screenshot was captured.
- Snapshot `pendingExcursion` stays false until a later phase can record it without a ninth snapshot read.
- Pipeline planning remains Phase 07. Forecast readiness is false. Time above limit is not recorded.
- Compose `api` still does not serve `/v1`.

### Next phase

Phase 07 per the member brief. Do not treat an unreviewed manifest edge as plant topology. Do not activate a pipeline from this graph.

## Phase 05 — Discovery, machine profiles and onboarding completion

Status: **complete** for mapping review, confirmation, profiles, and the filtered plant list on isolated SQLite. Postgres was **not** applied. No browser pass. `sim.observe` is the first writer of `samples` from confirmed bindings. Preview points stay non-incident. Rules are not activated by confirmation.

### What shipped

- Versioned dictionary `cap-1`. Exact, suggested, and unresolved bands. Opaque tags stay unresolved. `AX2_I` asks whether the unit is A or mA. Collisions, missing units, wrong dimensions, and unsupported types are explicit.
- `GET /v1/ops/discoveries/{id}`, `PATCH /v1/ops/candidates/{id}` (`expectedRevision`), `POST /v1/ops/discoveries/{id}/confirm`, `GET`/`PATCH /v1/ops/assets/{id}/profile`, `POST /v1/ops/assets/analyze`.
- Confirm upserts assets, signals, active bindings, and profiles in one transaction. Unresolved devices stay actionable. A live tag whose declared unit changes needs `acknowledgeRemap`, retires the old binding, and invalidates pending `ops_approvals`. History is not deleted.
- One `asset.analyze` job per asset and profile revision, plus one `sim.observe` job per connection. The observe handler writes samples only for active bindings and does not call the excursion evaluator. Analyze does not call an external model.
- `/ops/onboard/[connectionId]` steps 4 and 5: review table, correction panel, confirm exact matches, ignore, manual device, production connection ack, Analyze machines, and a completion report. `/ops/plant?discovery=&bucket=` is the filtered list. Suggested topology is stored with `reviewed: false`.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **54 passed** in 5.30s (50 previous + 4 in `test_ops_discovery.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (141 warnings). |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **12 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0. Next.js 15.5.31. New route `/ops/plant`. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `005_ops_discovery.sql` | **not run**. Postgres is not listening. |
| Browser, live uvicorn | **not run**. |

### Files in this phase

New: `backend/app/v1/ops/dictionary.py`, `backend/app/v1/ops/discovery.py`, `backend/tests/test_ops_discovery.py`, `db/migrations/005_ops_discovery.sql`, `db/migrations/005_ops_discovery_rollback.sql`, `frontend/src/lib/ops/discovery.ts`, `frontend/src/lib/ops/discovery.test.ts`, `frontend/src/components/ops/DiscoveryReview.tsx`, `frontend/src/app/ops/plant/page.tsx`.

Edited: `backend/app/v1/ops/{models,schema,router,service,simulator,migrate,ingest}.py`, `frontend/src/lib/ops/{client,types,nav,onboard,scope.test,onboard.test}.ts`, `frontend/src/components/ops/{ConnectionWizard.tsx,ops.module.css}`, `docs/ops/CONTRACTS.md`, this file.

`test_ops_foundations.py` now expects migration versions `002` through `005`.

### Routes

`GET /v1/ops/discoveries/{discovery_id}`. `PATCH /v1/ops/candidates/{candidate_id}`. `POST /v1/ops/discoveries/{discovery_id}/confirm`. `GET` and `PATCH /v1/ops/assets/{asset_id}/profile`. `POST /v1/ops/assets/analyze`. App routes `/ops/plant` and the existing onboard wizard.

### Pending gates

- Apply `002` through `005` on Postgres.
- Live uvicorn and a browser session at 1440, 1024, and 390.
- Compose `api` still does not serve `/v1`.
- Pipeline planning remains Phase 07. `asset.analyze` only records a deferred job.

### Next phase

Phase 06 per the member brief. The plant list can be replaced by the topology graph. Do not treat suggested manifest edges as reviewed topology.

## Phase 04 — Multi-industry simulator and connections

Status: **complete** for the in-process demo simulator, connection lifecycle, and `/ops/connections` plus `/ops/onboard`. Postgres was **not** applied. No browser pass. Preview rows are not samples and do not create incidents. Durable emission for confirmed bindings stays in Phase 05.

### What shipped

- Automotive (`automotive-1`), robotics (`robotics-1`), and other (`other-1`) manifests. Each includes OEM-like aliases, declared units, mode, and a 5 second cadence. Each demo includes one optional unclassified tag with a missing unit. Fictional limits are stored with `approved: false`.
- `POST /v1/ops/connections` accepts `industryHint` of `automotive`, `robotics`, or `other` and assigns a stable `codePrefix`. `POST .../test`, `/discover`, `/pause`, `/resume`, `/scenario`, and `/replay` are on the mounted `/v1/ops` router. Only `simulator` can be tested. Other kinds return 422: `Unsupported transport. Only Simulation is selectable until a later phase.` No socket is opened.
- One `sim_emitters` row per connection. Repeated test, discover, and resume calls do not create a second emitter or a second queued job with the same dedup key. Scenarios: normal, gradual_rise, sustained_high, bad_quality, dropout, recovery, mode_change. Seeded values and an injectable clock. A late restart emits one checkpoint and does not backfill the gap. Replay writes past timestamps on a separate sequence band and does not move the live checkpoint or the 5 second cadence.
- `python -m worker.ops_jobs` runs `sim.discover` and `sim.preview`. The browser only reads stored jobs. Preview is capped at 6 observations per signal.
- `/ops/connections` lists sources, Resume setup, Connect another source, and a supervisor-only scenario control. `/ops/onboard` and `/ops/onboard/[connectionId]` are the three-step wizard. The draft URL is the connection id. The wizard does not use browser storage.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **50 passed** in 4.90s (48 previous + 2 in `test_ops_simulator.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (97 warnings). |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/*.test.ts` | **9 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0. Next.js 15.5.31. New routes `/ops/connections`, `/ops/onboard`, `/ops/onboard/[connectionId]`. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Postgres `004_ops_simulator.sql` | **not run**. Postgres is not listening. |
| Browser, live uvicorn, two-process worker | **not run**. Coexistence, dedupe, distinct manifests, and restart-without-catch-up are covered by the SQLite suite. |

### Files in this phase

New: `backend/app/v1/ops/simulator.py`, `backend/tests/test_ops_simulator.py`, `db/migrations/004_ops_simulator.sql`, `db/migrations/004_ops_simulator_rollback.sql`, `frontend/src/app/ops/connections/page.tsx`, `frontend/src/app/ops/onboard/page.tsx`, `frontend/src/app/ops/onboard/[connectionId]/page.tsx`, `frontend/src/components/ops/ConnectionWizard.tsx`, `frontend/src/lib/ops/onboard.ts`, `frontend/src/lib/ops/onboard.test.ts`.

Edited: `backend/app/v1/ops/{models,schema,service,router,migrate}.py`, `worker/ops_jobs.py` (handler registration only), `frontend/src/lib/ops/{nav,types,client,scope.test}.ts`, `frontend/src/components/ops/ops.module.css`, `frontend/src/app/ops/page.tsx` (link to connections), `docs/ops/CONTRACTS.md`, this file. `backend/app/main.py` and `backend/app/worker.py` were not edited.

`test_ops_foundations.py` now expects migration versions `002`, `003`, and `004`.

### Routes

`POST /v1/ops/connections/{id}/test`, `/discover`, `/pause`, `/resume`, `/scenario`, `/replay`. Existing connection, probe, and discovery-run routes remain. App routes `/ops/connections`, `/ops/onboard`, `/ops/onboard/[connectionId]`.

### Pending gates

- Apply `004_ops_simulator.sql` on Postgres.
- Live uvicorn and a browser session at 1440, 1024, and 390. This pass did not run Playwright.
- Phase 05 must be the first writer of `samples` from confirmed bindings. Preview must stay non-incident.
- Compose `api` still does not serve `/v1`.

### Next phase

Phase 05 per the member brief. Confirm mappings before any live emitter writes samples.

## Phase 03 — Reliable sample ingestion and worker execution

Status: **complete** for batch intake, asset reads, snapshot, quarantine, and the operations job loop on isolated SQLite. Postgres was **not** applied. No browser pass. No new operations page. External HTTP intake stays disabled unless `OPS_MACHINE_INTAKE=enabled`.

### What shipped

- `POST /v1/ops/telemetry/batches` on the mounted `/v1/ops` router. Persona subjects cannot submit readings. External intake returns `403 dependency_offline` until `OPS_MACHINE_INTAKE=enabled`, then only a machine-client credential is accepted. The simulator calls `accept_batch` in process.
- Limits: 65536 body bytes, 50 events, 120 seconds of future skew, finite values, `Numeric(12, 4)` after conversion. Documented conversion is `in/s` ↔ `mm/s` by 25.4. Unknown tags and unsupported units are rejected. Per-event results are `accepted`, `duplicate`, `quarantined`, or `rejected`. Identical resend is a duplicate. A conflicting payload for the same identity is `409 conflict`.
- Normalized values stay in `samples`. Source event id, receipt time, original unit, and mode are on `sample_extensions`. One sample per signal per observation instant. Late and equal-time events go to `telemetry_quarantine` so the excursion cursor cannot skip or rewrite them. Heartbeat is `connections.last_heartbeat_at` (receipt), distinct from `observedAt`. Gaps are not filled with zeros.
- `GET /v1/ops/assets`, `/assets/{id}`, `/assets/{id}/series`, and `/snapshot`. Series window is at most 7 days. `maxPoints` is 2–1000. Long ranges use extrema-preserving buckets and keep gaps. Snapshot includes at most 50 open incidents and uses a fixed query set.
- `python -m worker.ops_jobs` leases jobs (30s lease, 5 attempts, backoff, cancel, heartbeat via `OPS_JOB_HEARTBEAT`). It is not started by FastAPI import or a browser request. `worker.main` still runs excursions and the outbox on its own tick. `evaluate_signal` calls `worker.excursion.run_once` once and sets `payload.evaluated`.
- `db/migrations/003_ops_ingest.sql` and rollback. `ensure_ops_storage` applies it after version `002`.

The fixture event `run7:press1:vib:041` is stored, appears in the snapshot, and advances `rule_state.last_event_at` once. A second excursion pass and a later `evaluate_signal` job do not move that timestamp. SQLite reloads that column as a naive UTC datetime; the test compares it with `as_utc`.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **48 passed** in 4.24s (40 previous + 8 in `test_ops_ingest.py`). SQLAlchemy warned that Python 3.12+ deprecates the default SQLite datetime adapter (63 warnings). |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| `npx tsc --noEmit` and `npm run build` | **not run**. This phase did not change frontend sources. |
| Postgres `003_ops_ingest.sql` | **not run**. Postgres is not listening. |
| Browser, live uvicorn, two-process lease against Postgres | **not run**. Lease expiry, two consumers, dropped connection, and browser closure are covered by the SQLite suite (`test_two_consumers_lease_expiry_retry_and_cancel` and batch tests), not by a live browser. |

### Files in this phase

New: `backend/app/v1/ops/{ingest.py,telemetry.py}`, `backend/tests/test_ops_ingest.py`, `worker/{__init__.py,main.py,excursion.py,ops_jobs.py}`, `db/migrations/003_ops_ingest.sql`, `db/migrations/003_ops_ingest_rollback.sql`.

Edited: `backend/app/v1/ops/{models.py,schema.py,router.py,service.py,migrate.py}`, `docs/ops/CONTRACTS.md`, this file. `backend/app/main.py` and `backend/app/worker.py` were not edited.

### Routes

`POST /v1/ops/telemetry/batches`. `GET /v1/ops/assets`, `/v1/ops/assets/{asset_id}`, `/v1/ops/assets/{asset_id}/series`, `/v1/ops/snapshot`. Phase 02 routes remain. No new Next.js page.

### Pending gates

- Apply `003_ops_ingest.sql` on Postgres and repeat the worker against that server.
- Live uvicorn and a browser session. Phase 03 has no new screen.
- External intake remains off until `OPS_MACHINE_INTAKE=enabled` and a machine client exists. Do not treat a persona demo token as a producer.
- Compose `api` still does not serve `/v1`.

### Next phase

Phase 04 per the member brief. Keep samples as the normalized reading store. Do not edit `backend/app/main.py` or `backend/app/worker.py`.

## Phase 02 — Data contracts, permissions and storage

Status: **complete** for schema, `/v1/ops` contracts, permissions, idempotency, and the network client. Postgres was **not** applied. No browser pass. No new operations page.

### What shipped

- Extension tables: `connections`, `machine_clients`, `discovery_runs`, `candidates`, `asset_profiles`, `signal_bindings`, `topology_edges`, `ops_jobs`, plus `schema_migrations`. Normalized readings stay in `samples`. Models register before `create_all` via `init_schema`.
- `db/migrations/002_ops_foundations.sql` and `002_ops_foundations_rollback.sql`. `ensure_ops_storage` upgrades a populated SQLite copy, records version `002` once, and is a no-op on repeat. `disable_ops` disables connections and cancels queued jobs without deleting legacy rows. Rollback drops only the extension tables.
- `GET /v1/ops/context` and the connection, discovery, binding, topology, and job routes. Cursor pages use limit 1–100 (default 50). Error codes: `validation`, `forbidden`, `stale_revision`, `conflict`, `dependency_offline`, `insufficient_evidence`.
- Router prefix `/ops` is included from `backend/app/v1/routes_handovers.py` (already mounted at `/v1`). `backend/app/main.py` was not edited. The same router answers an isolated FastAPI harness.
- No seeded admin. Tests insert subject `ops-admin`. Machine clients store a secret hash and are not users. Audit rows and idempotent responses do not contain the secret.
- `frontend/src/lib/ops/client.ts` is network-only. It does not import `v1Api`.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **40 passed** in 3.81s (32 previous + 8 in `test_ops_foundations.py`) |
| `cd /tmp/kriyant/frontend && node --experimental-strip-types --test src/lib/ops/scope.test.ts src/lib/ops/client.test.ts` | **7 passed**. Node warned that `package.json` has no `"type": "module"`. Manifest was not edited. |
| `export npm_config_cache=/tmp/npm-cache && npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0. Next.js 15.5.31. Routes unchanged from Phase 01, including `/ops`. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Authenticated `GET /v1/ops/context` as `meena` through `TestClient(app.main:app)` | **200**. Site `site-1`, line `L1`, role `operator`, `readOperations` true, gateway and simulator capabilities false, `demoPersona` true. |
| Postgres `002_ops_foundations.sql` | **not run**. Postgres is not listening. |
| Browser | **not run**. This phase did not change a page. |

`/v1/ops` integration is **mounted** through the handovers router. A second app was not started. The compose gateway still does not serve `/v1`.

### Files in this phase

New: `backend/app/v1/ops/{__init__.py,models.py,schema.py,service.py,router.py,migrate.py}`, `backend/tests/test_ops_foundations.py`, `db/migrations/002_ops_foundations.sql`, `db/migrations/002_ops_foundations_rollback.sql`, `frontend/src/lib/ops/{types.ts,client.ts,client.test.ts}`, `docs/ops/CONTRACTS.md`.

Edited: `backend/app/v1/store.py` (`init_schema` imports ops models and calls `ensure_ops_storage`), `backend/app/v1/routes_handovers.py` (include only), `docs/ops/BOUNDARIES.md` (mount note), this file.

### Routes

`GET /v1/ops/context`. `GET` and `POST /v1/ops/connections`. `GET /v1/ops/connections/{connection_id}`. `POST .../probe` and `.../discovery-runs`. `POST /v1/ops/bindings`. `POST /v1/ops/topology-edges`. `GET` and `POST /v1/ops/jobs`. OpenAPI on the mounted app exposes those methods only. Existing `/v1/health`, incidents, and handovers remain.

### Pending gates

- Apply `002_ops_foundations.sql` on Postgres and repeat startup against that server.
- Live uvicorn (not `TestClient`) and a browser session. Phase 02 has no new screen.
- Compose `api` (`app.services:gateway`) still does not expose `/v1`.
- `v1Api.ts` mock fallback is unchanged and is not used by the ops client.
- Job rows are durable records. No worker leases them yet.
- Review of another author's revision is a capability flag only. There is no revision table in this phase.

### Next phase

Phase 03 per the member brief (batch ingest and snapshot). Keep `samples` as the normalized reading store. Do not edit `backend/app/main.py` unless the handovers include is removed.

## Phase 01 — Operations shell and navigation

Status: **complete** for the shell, navigation, and contrast fix in this checkout. `/v1/ops` is still unmounted. Browser pixel comparison was **not** re-run in this pass (instruction: do not run Playwright). Existing captures under `docs/ops/phase01-ui/` predate the button-contrast CSS change.

### What shipped

- `OpsShell` wraps `/ops`, `/incidents`, `/incidents/[id]`, and `/handover` through `OpsChrome`. One header, one title. Account menu stays in the context bar. Demo persona select is labelled separately from Studio sign-in.
- Rail shows only routes that exist: Overview, Incidents, Handover. Plant, Machines, Predictions, Connections, and Pipelines stay `ready: false`. Footer link “Open Studio” goes to `/`.
- Breadcrumbs use `aria-current="page"` and real hrefs. Persona change calls `discardOpsScope()` (abort in-flight controllers, bump generation) before the new subject is stored. Incident lists ignore a response whose subject or generation is stale.
- `/ops` shows signed-in site, role, source/transport/severity labels, and an empty work queue. No invented counts.
- Filled actions (module `.primary`, legacy `.ops-button.primary`, primary links) now beat `.root button` and global `.ops a`, so the label stays `--ops-accent-ink` on `--ops-accent` in light (`#FFFFFF` on `#006E65`) and dark (`#10221F` on `#63D7C6`). Secondary and legacy `.ops-button` keep surface background with accent or ink text.

### Commands and results

| Command | Result |
| --- | --- |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **32 passed** in 2.79s |
| `cd /tmp/kriyant/frontend && node --test src/lib/ops/scope.test.ts` | **3 passed** (nav visibility, breadcrumbs, persona abort). Node warned that `package.json` has no `"type": "module"`; package manifests were not edited. |
| `export npm_config_cache=/tmp/npm-cache && npx tsc --noEmit` | exit 0 |
| `npm run build` | exit 0. Next.js 15.5.31. Routes include `/ops` plus existing `/`, `/agent`, `/experience`, `/handover`, `/incidents`, `/incidents/[id]`, `/machine`, `/process`. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | all listed protected files **OK** |
| Playwright / live 1440, 1024, 390 light and dark | **not run** this pass |
| Postgres | **not run**. Not listening. No `002_*` migration in this phase. |

`frontend/tsconfig.json` excludes `**/*.test.ts` in the working tree so the ops node test is not typechecked by `tsc`. That edit was already present; this phase did not touch the manifest.

### Files in this phase

New: `frontend/src/app/ops/page.tsx`, `frontend/src/components/ops/{OpsShell,OpsNav,SiteContext,SourceBadge,StatusLabel,TimeLabel,EmptyState,ErrorState,Inspector,ResponsiveTable,ConfirmDialog}.tsx`, `ops.module.css`, `frontend/src/lib/ops/{nav,scope,scope.test}.ts`, `docs/ops/phase01-ui/*.png`.

Edited: `OpsChrome.tsx` (adapter over `OpsShell`), `frontend/src/app/incidents/page.tsx`, `frontend/src/app/incidents/[id]/page.tsx`, `frontend/src/app/handover/page.tsx` (shell + generation guard; acknowledge, assign, close, and handover actions still call the existing v1 client). Contrast-only edit this pass: `ops.module.css`.

### Routes

App routes above. `/v1/ops` is **not** mounted. Integration remains the Phase 00 proposal in `BOUNDARIES.md`. Mark **pending**. No second app.

### Pending gates

- Authenticated browser pass at 1440×900, 1024×768, and 390×844, light and dark, including Studio pages for layout shift. `docs/ops/phase01-ui/` is earlier capture evidence, not proof of the contrast rule.
- Legacy acknowledge, assign, close, and handover were not exercised against a live API in this pass. Server role tests remain the Phase 00/v1 suite (32 passed). UI controls are still wired to `v1Api`.
- Postgres and `/v1/ops` include in `main.py`.
- Mock fallback in `v1Api.ts` is unchanged.

### Next phase

Phase 02 per the member brief (contracts, membership, durable jobs). Do not mount `/v1/ops` by editing `backend/app/main.py` unless that file is explicitly released. Keep Studio files on the baseline hash list.

## Phase 00 — baseline and ownership map

Status: **complete** (documentation only). No application code, tests, migrations, or protected files were edited. Stop here. Next implementation phase is **Phase 01 — Operations shell and navigation**.

### Commands and results

| Command | Result |
| --- | --- |
| `git status` / `git rev-parse HEAD` at start | clean tree, `9346e987189ab52535551e06f290e40b1f507272`, branch `feat/member2-ops-platform` |
| `cd /tmp/kriyant/backend && /tmp/kriyant-venv/bin/pytest -q` | **32 passed** in 2.93s. No failures to inherit. |
| `cd /tmp/kriyant/frontend && export npm_config_cache=/tmp/npm-cache && npx tsc --noEmit` | exit 0 |
| `npm run build` in `frontend/` | exit 0. Next.js 15.5.31. Routes: `/`, `/agent`, `/experience`, `/handover`, `/incidents`, `/incidents/[id]`, `/machine`, `/process`. No `/ops`. |
| Postgres `001_init.sql` | **not run**. Postgres is not listening in this sandbox. |
| `sha256sum -c docs/ops/baseline-protected-sha256.txt` | create the file in this phase, then re-check before later phases |

Pre-existing product gaps are listed in `docs/ops/BOUNDARIES.md`. They are baseline, not Phase 00 defects.

### Files written

- `docs/ops/BOUNDARIES.md` — ownership, sample-path difference, mount plan, startup, acceptance matrix
- `docs/ops/STATUS.md` — this handoff
- `docs/ops/baseline-protected-sha256.txt` — protected SHA-256 list
- `docs/ops/baseline-ui/*.png` — blocked-login captures

### Routes observed

Build output only. No new routes.

Mounted today on `app.main:app`: `/api/auth`, workspace, `/v1` health/queues/assignments/audit, `/v1/incidents` and actions, `/v1/runs/{id}`, `/v1/handovers` and accept, plus Studio domain routes under `/api` with session auth.

`/v1/ops` is **not mounted**. Proposed include is in BOUNDARIES. Integration gate: **pending**. Do not add a second app.

### UI capture

Frontend was started only for capture: `npm run start` bound `http://127.0.0.1:3456` after the production build. API on port 8000 was **down**. Login was not bypassed. `SessionGate` calls `/api/auth/me` at `http://localhost:8000` (build had no `NEXT_PUBLIC_API_BASE_URL`). The DOM contained “Sign in” and “Unable to connect”.

| File | Path requested | Viewport | Theme | What is visible |
| --- | --- | --- | --- | --- |
| `docs/ops/baseline-ui/incidents.png` | `/incidents` | 1440×900 | browser default (`prefers-color-scheme` via the layout script; headless, not toggled) | sign-in wall |
| `incident-detail.png` | `/incidents/not-loaded` | same | same | sign-in wall |
| `handover.png` | `/handover` | same | same | sign-in wall |
| `studio.png` | `/` | same | same | sign-in wall |
| `machine.png` | `/machine` | same | same | sign-in wall |
| `agent.png` | `/agent` | same | same | sign-in wall |
| `experience.png` | `/experience` | same | same | sign-in wall |
| `process.png` | `/process` | same | same | sign-in wall |

Authenticated Studio and operations pages were **not** verified in a browser. Do not treat these PNGs as feature evidence.

### Protected review

Compare with:

```bash
cd /tmp/kriyant && sha256sum -c docs/ops/baseline-protected-sha256.txt
```

Any later diff under `frontend/src/app/{page,layout,globals}`, machine/agent/process/experience, `Session.tsx`, `KriyantWorkspace.tsx`, `Ribbon.tsx`, `PressView.tsx`, `press.ts`, `lib/api.ts`, `backend/app/{main,worker,auth,services,sarvam_client,models,engine,schemas,briefing,mcp_server}.py`, `backend/app/routes/**`, `contracts/Kriyant_OpenAPI.yaml`, compose, Render, `001_init.sql`, `db/seed.sql`, or package manifests needs an explicit exception. OpsChrome is owned and may change in Phase 01.

### Pending gates

- Postgres unavailable for migration apply.
- `/v1` not on the compose gateway port.
- No browser session, so light/dark and mobile layout of real pages are unverified.
- Router include in `main.py` not done.
- Silent mock fallback in `v1Api.ts` remains for legacy incident pages.

### Next phase

Phase 01: operations shell on `/ops` and the three existing pages. Keep `OpsChrome` exports working. Do not edit the root layout. Reveal nav links only when the route exists. Prove acknowledge, assign, close, and handover still follow server roles.
