# Operations status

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
