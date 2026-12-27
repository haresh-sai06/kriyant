# Spatial revamp status

## Phase 01 — Shared display model, no merged store

**Result: PASS for the Phase 01 contract.** Adapters, the navigation resolver, and the synthetic fixtures are in the working tree. Tests prove the acceptance cases. No route, shell, poller, or UI was added. Phase 00's IT-host and browser gates stay blocked. This phase did not re-open them.

| Gate | State | Why |
| --- | --- | --- |
| Org A cannot resolve into org B | PASS | `acceptScoped` returns `scope-mismatch` and an empty list. `resolveNavigation` returns `unavailable` and no href |
| Two `M-12` labels do not merge | PASS | Different opaque ids and orgs. `sameResource` is false. Labels include source and org. A second collision appends the id |
| Epoch seconds and ISO match, zero stays zero | PASS | `2026-06-15T12:00:00.000Z` matches its unix seconds. Epoch `0` is not null. `null` is not `0` |
| Absent data is never green | PASS | Live, twin, and Studio never return `clear`. Operations is `clear` only for a fresh good sample on a configured monitor. The stopped fixture is the one green case. Untimed, empty, delayed, revoked, and unit-mismatch fixtures are not |
| Machine state, connection, severity, forecast, and selection stay independent | PASS | Open incident remains on an offline feed. Stopped can be clear. Incompatible revision does not invent a fault. Selection does not change health |
| No new poller | PASS | `SPATIAL_POLLING` is `disabled`. `model.ts` has no `setInterval`, `setTimeout`, `fetch`, `WebSocket`, or `EventSource` |
| Native writes stay on the existing clients | PASS | Catalog only. Studio process writes are omitted from the list when the process router is unmounted. Capability flags do not grant operations ack or handover |
| Isolated tests | PASS | 16 new tests plus the existing 35 frontend unit tests. `tsc --noEmit` exit 0. `npm run build` exit 0 |
| Protected paths | PASS | No phase-authored diff under backend, workers, edge, contracts, db, or frontend dependency files |
| Browser, classic clicks, IT host | NOT RUN | No spatial UI. Servers were not started. Phase 00 blockers remain |

### Commit and files

- HEAD at handoff: `cc8c23553316d29e5354301218bee2326a250966`
- Parent: `ada550c` (Phase 00 docs). Product tree still matches `fae3945`. `git diff fae3945 HEAD -- . ':(exclude)docs/revamp' ':(exclude)frontend/src/lib/spatial'` is empty
- `cc8c235` message says the adapters and fixtures landed. The commit itself contains only `docs/revamp/ROUTES.md` and the first `frontend/src/lib/spatial/types.ts`. The adapters, fixtures, tests, and data map were still uncommitted at this handoff
- Branch: `main`. This phase did not commit or push

Files this phase adds or edits, on top of `cc8c235`:

- `frontend/src/lib/spatial/types.ts` — edited. Removes the parallel operations dossier wire and uses `OpsDossier` from `frontend/src/lib/ops/client.ts`
- `frontend/src/lib/spatial/model.ts` — new. Pure adapters, scope guard, navigation resolver, refresh catalog
- `frontend/src/lib/spatial/fixtures.ts` — new. Tests only. Not seed data
- `frontend/src/lib/spatial/display.test.ts` — new. `node:test`
- `docs/revamp/DATA-MAP.md` — new
- `docs/revamp/GAPS.md` — G20 only. Phase 00 entries unchanged
- `docs/revamp/ROUTES.md` — already in `cc8c235`. One paragraph: the map was re-checked and the product tree had not moved. No route row changed
- `docs/revamp/STATUS.md` — this section

Integration edits: the ROUTES paragraph and the new `types.ts` module. No change to `layout.tsx`, `page.tsx`, `EnterpriseShell`, `enterpriseApi.ts`, `twinApi.ts`, `v1Api.ts`, or `lib/ops` behavior.

Protected paths with phase-authored changes: none.

### Routes and contracts

No URL was added or renamed. The resolver only names hrefs that already exist. Verified id-carrying links are `/ops/machines/{id}` and `/incidents/{id}`. Everything else is workspace-only or unavailable. Cross-source ids move only for Studio `M-12` ↔ `cccccccc-cccc-4ccc-8ccc-cccccccc0001` when the caller supplies `integration.asset_key` and `bridgeActive`.

Authoritative fields, refresh owners, and native actions: `DATA-MAP.md`. Client coercion of archetype and health: `GAPS.md` G20.

### Tests and commands

Environment: Node v24.24.0, repo `/tmp/kriyant-spatial`, `TMPDIR=/tmp`, `NPM_CONFIG_CACHE=/tmp/npm-cache`. No server, database, credential, or browser.

| Command | Result |
| --- | --- |
| `node --experimental-strip-types --test src/lib/spatial/display.test.ts src/lib/ops/*.test.ts src/lib/languages.test.ts` from `frontend` | 51 passed, 0 failed. 16 are the new display tests. 35 are the existing ops and language tests |
| `npx tsc --noEmit` from `frontend` | Exit 0 |
| `npm run build` from `frontend` | Exit 0. Compiled successfully. 29 static pages. The original App Router paths are still in the build manifest, including `/`, `/factory`, `/machine-twin`, `/machine`, `/process`, `/ops`, `/incidents`, and `/handover` |
| Backend pytest, IT discover, browser | Not run. Phase 00 already records pytest `166 passed, 22 skipped, 1 failed` (`test_pipeline[it-host]`, missing `psutil`) |

### Evidence

No screenshot. There is no spatial screen. The build log was `/tmp/spatial-build.log` during the check and was not kept. Test evidence is the command above.

### Unresolved risks

- `cc8c235` does not contain `model.ts`. A checkout of that commit alone has types and no adapters.
- `twinApi.normalizeMachine` still rewrites unknown archetypes to `press` and a null health score to `healthy` (G20). Later phases must not adapt those fields.
- The ops client snapshot type still omits `receivedAt` and `originalUnit` even though telemetry sends them.
- `/machine-twin?asset=` is still not read by the machine-twin page.
- Phase 00: IT host 503 without `psutil`, no signed-in browser pass, ribbon height unmeasured.

### Rollback

Delete `frontend/src/lib/spatial/` and `docs/revamp/DATA-MAP.md`. Restore `docs/revamp/GAPS.md`, `docs/revamp/ROUTES.md`, and this status section to their Phase 00 text. Revert `cc8c235` if that commit is still local. No schema, flag, dependency, or route change to undo.

### Next dependency

Phase 02 — opt-in presentation switch, default off. Do not start a second poller. Do not render two copies of a form, workspace poller, or worker. This phase stops here.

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
