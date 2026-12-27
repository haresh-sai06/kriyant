# Ownership diff

Phase 16 adds documentation only. HEAD before this phase was `74b3fed` (`feat(ops): Phase 15 - Shyam integration contract with zero protected edits`). The worktree had no uncommitted code. Protected hashes in `docs/ops/baseline-protected-sha256.txt` still match (**38 OK**).

## This phase

New files:

- `docs/ops/RUNBOOK.md`
- `docs/ops/DEMO.md`
- `docs/ops/QA.md`
- `docs/ops/OWNERSHIP-DIFF.md`

Edited:

- `docs/ops/STATUS.md`

No router, schema, frontend, worker, test, lockfile, or deployment file changed. No process was left running. Disposable SQLite files used for the curl pass were `/tmp/kriyant-phase16-v1.db` and `/tmp/kriyant-phase16-studio.db`.

## Member 2 owns these trees

Paths below are the operations surface. Legacy `/v1` incident and handover routers stay compatible. The operations router is included from `backend/app/v1/routes_handovers.py` (`router.include_router(ops_router)`), which `app.main` already mounts. `app.services:gateway` does not mount it. That gap is documented, not patched, because `backend/app/services.py` and `docker-compose.yml` are protected.

| Area | Path |
| --- | --- |
| Operations HTTP | `backend/app/v1/ops/**` |
| Legacy v1 used by incidents and handover | `backend/app/v1/**` (shared with earlier Member 2 phases; do not retitle public response models) |
| Ops tests | `backend/tests/test_ops_*.py`, `backend/tests/fixtures/**` |
| Migrations | `db/migrations/002_*` through `db/migrations/014_*` and matching rollbacks. `001_init.sql` is untouched. |
| Headless workers | `worker/**` (`worker.main` excursions and outbox, `worker.ops_jobs` operations jobs) |
| Mock ERP | `mock-erp/**` |
| Edge fixtures | `edge/ops/**` (own requirements, no install into the API environment) |
| Operations UI | `frontend/src/app/ops/**`, `frontend/src/components/ops/**`, `frontend/src/lib/ops/**` |
| Incident and handover pages | `frontend/src/app/incidents/**`, `frontend/src/app/handover/**` |
| Notes | `docs/ops/**` |

`frontend/src/lib/v1Api.ts` stays the compatibility boundary. The operations client is `frontend/src/lib/ops/client.ts`.

## Explicitly not owned and not edited

`backend/app/main.py`, `backend/app/routes/**`, `backend/app/auth.py`, `backend/app/services.py`, `backend/app/worker.py`, `backend/app/sarvam_client.py`, public models, `frontend/src/app/page.tsx`, `frontend/src/app/layout.tsx`, `frontend/src/app/globals.css`, `frontend/src/app/machine/**`, `frontend/src/app/agent/**`, `frontend/src/app/process/**`, `frontend/src/app/experience/**`, `frontend/src/lib/api.ts`, package manifests and lockfiles, `docker-compose.yml`, `render.yaml`, `contracts/Kriyant_OpenAPI.yaml`.

Integration still pending for Shyam is [SHYAM-HANDOFF.md](SHYAM-HANDOFF.md). The Studio bridge is off unless `OPS_STUDIO_BRIDGE=fixture`.
