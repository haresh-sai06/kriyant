# Spatial revamp status

## Phase 00 — Establish a reproducible baseline

**Result: PARTIAL.** The ownership map, startup trace, and isolated checks are recorded. Browser evidence and the IT host discovery check are not. No product code was changed. Stop here.

| Gate | State | Why |
| --- | --- | --- |
| Checkout inventoried against `fae3945` before writing docs | PASS | Clean tree. HEAD `2b939ab`. Same tree as `fae3945` |
| Required docs and startup sources read | PASS | Listed in `BASELINE.md` |
| Route, shell, client, and ownership map | PASS | `ROUTES.md`. Explains the post-login screen, org switch, shared chrome, and separate writes |
| One live, one batch, and one Operations reading traced | PASS as code. PARTIAL as runtime | Paths are in `BASELINE.md`. No simulator sample was collected. IT discover returned 503 in pytest |
| Forecast, incident, ticket, and handover producers named | PASS | Same file. Producers are different tables |
| Worker import from the documented working directory | PASS | Resolves to `backend/worker` in all four launch shapes that were executed |
| Signed-out, empty, connected, IT, Operations, incident, handover, denied views | BLOCKED | `:3000` and `:8000` refused connections. Account-creating scripts were not run |
| Isolated tests | PARTIAL | Frontend unit tests and `tsc --noEmit` passed. Backend pytest has one existing failure. `npm run build` was not run |
| Protected trees untouched | PASS | Diff is only `docs/revamp/` |
| Fixes implemented | PASS (none required) | This phase forbids fixes |

Failed and blocked gates stay open. Phase 01 can start from the map. It cannot claim the IT host path or any screenshot.

## Commit and files

- Starting commit: `2b939ab35f1f9f6a33532089d032246b8bf20433`
- Comparison commit: `fae394530e7d78463cc9154399211a1607b22f4d`
- Tree: `70ce66aa47e6de6862f2e47509cc8d9690d1a76c` (both)
- Branch: `main` tracking `origin/main`
- Untracked and unstaged product files before this phase: none
- Files this phase adds:
  - `docs/revamp/BASELINE.md`
  - `docs/revamp/ROUTES.md`
  - `docs/revamp/GAPS.md`
  - `docs/revamp/STATUS.md`
- Integration edits: none. No shell, route, client, or backend mount was changed.
- Protected paths with phase-authored changes: none.

`docs/ops/STATUS.md` remains the Operations pack record. It was not rewritten.

## Routes and contracts

Authoritative map: `ROUTES.md`. Missing contracts: `GAPS.md`.

After login the user sees `/` inside `SessionGate` → `EnterpriseShell`. No org leads to workspace setup. An org leads to the live twin poll. Org switch remounts enterprise page state and does not retarget Studio or the Operations persona.

Shared: one shell, one ribbon, one palette, one terminal, one theme, one org select. Separate: enterprise live readings, enterprise batch forecasts, Studio `/api` incidents and tickets, v1 excursions, and the three handover writes.

`/api/handovers` is mounted only when `INTEGRATED` is false. This session confirmed that with OpenAPI.

## Tests and commands

Environment: Python 3.13.5 at `/tmp/kriyant-venv/bin/python`, Node v24.24.0, repo `/tmp/kriyant-spatial`. `TMPDIR=/tmp`. No production database. No Sarvam call. Servers were not started. Playwright was not launched. `psutil` is not installed in the venv.

| Command | Result |
| --- | --- |
| Worker imports, four `PYTHONPATH` / cwd shapes | All implementation files under `backend/worker/` |
| Import `app.main`, disposable SQLite, no lifespan | 152 OpenAPI paths. Bridge mode `off`. Intake disabled. Embedded worker false |
| Import with `KRIYANT_SUBJECTS` set | Integrated. Process handover routes absent |
| `node --experimental-strip-types --test src/lib/ops/*.test.ts src/lib/languages.test.ts` | 35 passed, 0 failed |
| `npx tsc --noEmit` in `frontend` | Exit 0 |
| `pytest -q` in `backend` | 166 passed, 22 skipped, 1 failed, 729 warnings, ~20s |
| Failed test | `tests/test_live_pipeline.py::test_pipeline[it-host]`. Discover `/host` returned 503 because `psutil` is missing. Pre-existing. Not introduced by these docs |
| Skipped tests | 22 in `tests/test_languages.py`, reason "Uses paid Sarvam APIs" |
| `npm run build` | Not run |
| `frontend/check_layout.py`, `frontend/smoke_live.py` | Not run. They create accounts and need Chrome plus a workstation API |
| `http://127.0.0.1:8000/api/health`, `http://127.0.0.1:3000/` | Connection refused |

Listeners on `:8765` and `:8766` are unrelated static file servers. They were not used.

## Evidence

No screenshot directory. UI before/after does not exist because no UI was changed and no browser was opened.

Code and command evidence is in `BASELINE.md`. Gap priorities are in `GAPS.md`.

## Unresolved risks

- IT connect cannot be demonstrated here until `psutil` is present. Do not substitute the manufacturing simulator.
- Default `run_enterprise.py` does not run Studio or v1 excursion workers. Approving a rule in the UI does not by itself open an incident.
- Integrated deployments skip the excursion scan inside `worker.main` and unmount Studio process routes.
- Enterprise forecasts can invent limits and open incidents (`GAPS.md` G5). A spatial view must not treat that as verified engineering.
- `v1Api.ts` can show mock incidents after a network failure. Operations pages that use `lib/ops` do not.
- Org switch does not clear the Operations persona.
- Studio and Operations pages render a second ribbon.
- Edge flush and outage buttons in the integrations page call loopback `:8040` with a body field the handler does not name.
- Ribbon pixel height is not measured.

## Rollback

Delete `docs/revamp/`. There is no schema, flag, or dependency change to undo.

## Next dependency

Phase 01 — shared display model, no UI. Read `ROUTES.md`, `enterpriseApi.ts`, `twinApi.ts`, `v1Api.ts`, `lib/ops`, `backend/app/enterprise/live.py`, `router.py`, `predictive.py`, `backend/app/v1/ops`, and `integration.py`. Do not merge the stores in G1–G4. Do not paint health from `DEFAULT_SIGNAL_LIMITS`. Do not start a second poller.

The IT host runtime check stays blocked until the dependency is available. That does not block the pure TypeScript adapters.
