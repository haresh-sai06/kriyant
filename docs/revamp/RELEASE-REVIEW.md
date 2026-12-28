# Kriyant Spatial Workspace Redesign — Release Review & Team Handoff (Phase 18)

**Date:** 2026-12-28 (UTC+5:30)  
**Baseline commit:** `2b939ab` (tree identical to `fae3945`)  
**Target branch:** `main` on `haresh-sai06/kriyant` (`origin`); `upstream` (`ishyamprasath/kriyant`) untouched.  
**Collaborator changes since Phase 00:** None on this fork branch; all commits from `ada550c` through Phase 18 are phase-authored spatial redesign commits. Zero protected backend/worker/db/contracts/package.json files were modified.

---

## 1. Go / No-Go Recommendation

- **Opt-in Preview (`?spatial=1`, default OFF): CONDITIONAL GO**
  - All classic Enterprise, Studio, and Operations routes remain the default (`spatial` flag default OFF).
  - `npx tsc --noEmit`, `210/210` isolated frontend unit tests, full `npm run build`, and disposable backend/service regression suites (`backend`, `agent_service`, `edge_gateway`, `machine_simulator`) pass with zero phase-authored regressions.
  - Zero P0 defects (no scope leaks, no fabricated operational claims, no dropped critical actions, no duplicate consequential writes).
- **Flipping Default ON or Production Deployment: NO-GO (Hold for Team Sign-Off)**
  - Live signed-in Chromium walkthrough, real GPU frame-time profiling, 200% zoom/touch visual verification, and human-participant usability testing were **NOT RUN** in this headless environment.
  - Live Sarvam STT/TTS/Translate verification was **SKIPPED** (paid external API).
  - IT host live discovery remains blocked in the sandbox venv by pre-existing missing `psutil`.
  - Deployment, default-on changes, and shared-ownership changes remain an explicit team decision.

---

## 2. Altered Shared Files & Reversal Procedure

Every altered shared file below only mounts an opt-in spatial preview slot/gate (default OFF) or adds safe return-to-classic recovery (`/?spatial=0`). No schema, migration, dependency, or backend contract was changed.

| File | Owner | Reason | Surface Area | Reversal Procedure |
| --- | --- | --- | --- | --- |
| `frontend/src/app/page.tsx` | Shyam | Mount opt-in `SpatialHomeSlot` & `RuleSentenceSlot` | Enterprise Home | Remove slot wrapper & import; classic JSX unchanged |
| `frontend/src/app/factory/page.tsx` | Shyam | Mount opt-in `SpatialPreviewSlot` | Enterprise Factory | Remove slot wrapper & import; classic 3D/Graph unchanged |
| `frontend/src/app/machine-twin/page.tsx` | Shyam | Mount opt-in `InspectionRegion` | Machine Twin | Remove `InspectionRegion` & import |
| `frontend/src/app/intelligence/page.tsx` | Shyam | Mount opt-in `ForecastSlot` | Intelligence | Remove `ForecastSlot` wrapper & import |
| `frontend/src/app/agent-studio/page.tsx` | Shyam | Mount opt-in `AutomationSlot` | Agent Studio | Remove `AutomationSlot` wrapper & import |
| `frontend/src/app/operations/page.tsx` | Shyam | Mount opt-in `IncidentSlot` | Enterprise Ops | Remove `IncidentSlot` wrapper & import |
| `frontend/src/app/experience-twin/page.tsx` | Shyam | Mount opt-in `KnowledgeSlot` | Experience Twin | Remove `KnowledgeSlot` wrapper & import |
| `frontend/src/app/organisation/page.tsx` | Shyam | Mount opt-in `SpatialSurfaceGate` | Organisation | Remove `SpatialSurfaceGate` wrapper |
| `frontend/src/app/integrations/page.tsx` | Shyam | Mount opt-in `SpatialSurfaceGate` | Integrations | Remove `SpatialSurfaceGate` wrapper |
| `frontend/src/app/administration/page.tsx` | Shyam | Mount opt-in `WorkspaceSurfaceSlot` | Administration | Remove `WorkspaceSurfaceSlot` wrapper |
| `frontend/src/app/inventory/page.tsx` | Shyam | Mount opt-in `WorkspaceSurfaceSlot` | Inventory | Remove `WorkspaceSurfaceSlot` wrapper |
| `frontend/src/app/overview/page.tsx` | Shyam | Mount opt-in `WorkspaceSurfaceSlot` | Overview | Remove `WorkspaceSurfaceSlot` wrapper |
| `frontend/src/app/process-twin/page.tsx` | Shyam | Mount opt-in `WorkspaceSurfaceSlot` | Process Twin | Remove `WorkspaceSurfaceSlot` wrapper |
| `frontend/src/app/process/page.tsx` | Shared | Mount opt-in `WorkspaceSurfaceSlot` | Studio Process | Restore direct `<KriyantWorkspace view="process" />` |
| `frontend/src/app/error.tsx`, `global-error.tsx`, `not-found.tsx` | Shyam | Safe return to classic (`/?spatial=0`) & stack stripping | Error boundaries | Revert to classic error/404 links |
| `frontend/src/components/Session.tsx` | Shyam | Clear `kriyant.spatial.*` on session end/logout | Session gate | Remove spatial key clear call |
| `frontend/src/components/KriyantWorkspace.tsx` | Shared | Preserve classic Studio boundary | Studio shell | `git checkout 2b939ab -- frontend/src/components/KriyantWorkspace.tsx` |
| `frontend/src/app/ops/connections/**`, `ops/onboard/**` | Operations | Mount opt-in `SpatialSurfaceGate` | Ops Connections/Onboard | Remove `SpatialSurfaceGate` wrapper |
| `frontend/src/components/ops/MachineDesk.tsx` | Operations | Mount opt-in `InspectionRegion` | Ops Machine Detail | Remove `InspectionRegion` wrapper |
| `frontend/src/components/ops/PredictionsBoard.tsx` | Operations | Mount opt-in `ForecastSlot` | Ops Predictions | Remove `ForecastSlot` wrapper |
| `frontend/src/components/ops/PipelineBoard.tsx`, `PipelineEditor.tsx` | Operations | Mount opt-in `AutomationSlot` | Ops Pipelines | Remove `AutomationSlot` wrapper |
| `frontend/src/components/ops/IncidentQueue.tsx` | Operations | Mount opt-in `IncidentSlot` | Ops Incidents | Remove `IncidentSlot` wrapper |
| `frontend/src/components/ops/HandoverDesk.tsx` | Operations | Mount opt-in `ShiftReplaySlot` | Ops Handover | Remove `ShiftReplaySlot` wrapper |
| `frontend/tsconfig.json` | Shared | TypeScript config compatibility for isolated spatial tests | Frontend build | `git checkout 2b939ab -- frontend/tsconfig.json` |

### Instant Presentation Rollback (Zero Data Loss)
1. **New session:** Navigate to `/?spatial=0` (or omit `?spatial=1`, since default is `classic`).
2. **Mid-session:** Click **Return to classic view** in any spatial slot or error boundary. This clears only `kriyant.spatial.*` keys in `sessionStorage` and restores the classic view immediately.
3. **Full code rollback:** Revert the shared file wrappers above and delete `frontend/src/lib/spatial/`, `frontend/src/components/spatial/`, and `docs/revamp/`.
4. **Data safety guarantee:** Turning preview off never deletes or mutates assets, rules, approvals, events, lessons, handovers, or tickets.

---

## 3. Verified Capability Matrix

Evidence levels are strictly separated: **illustrated** (static design/HTML), **simulated** (fixture/unit simulation), **fixture-tested** (unit tests over deterministic fixtures), **locally verified** (real `tsc`, `npm run build`, or disposable `pytest`), **hardware-verified** (real PLC/equipment — **NONE** in this project).

| Original Route | Preview Entry | Owner | Source of Truth | Working Interactions | Evidence / Verification Level | Limitations | Rollback |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | `/?spatial=1` | Shyam | `/v1/enterprise/live/*` | Home twin overview, onboarding, connect, spoken rule sentence | Fixture-tested + locally verified build; Phase 08 PNGs (`evidence/phase-08/`) | Live browser sign-in not run | `/?spatial=0` |
| `/factory` | `/factory?spatial=1` | Shyam | `lib/twinApi.ts` (`/v1/enterprise`) | 3D floor, machine focus, evidence inspector, voice dock | Fixture-tested + locally verified build; Phase 04–07 PNGs/HTML | Live WebGL GPU frame-time not measured | `/factory?spatial=0` |
| `/machine-twin`, `/ops/machines/[id]` | `?spatial=1` | Shyam / Ops | Enterprise / `/v1/ops` (separate) | Deep inspection, assembled/exploded, adaptive industry views | Fixture-tested + Phase 09 PNGs (`evidence/phase-09/`) | Hardware PLC telemetry not verified | `?spatial=0` |
| `/intelligence`, `/ops/predictions` | `?spatial=1` | Shyam / Ops | Enterprise / `/v1/ops` (separate) | Forecast bands, provenance, honest empty states | Fixture-tested + locally verified build | Live browser not run | `?spatial=0` |
| `/agent-studio`, `/ops/pipelines` | `?spatial=1` | Shyam / Ops | Enterprise monitors/workflows & Ops pipelines (separate) | Two-person approval gates, replay invalidation, idempotency | Fixture-tested + locally verified build | `wf-*` not in live loop (G31) | `?spatial=0` |
| `/operations`, `/incidents` | `?spatial=1` | Shyam / Ops | Enterprise / `/v1/ops` (separate) | Unified presentation, role-gated closure, SAP draft safety | Fixture-tested + locally verified build | Stores never merged | `?spatial=0` |
| `/experience-twin` | `/experience-twin?spatial=1` | Shyam | Enterprise experience store | Authorized search, consent/retirement, cycle-safe dependency impact | Fixture-tested + locally verified build | Live Sarvam translation skipped | `?spatial=0` |
| `/handover` | `/handover?spatial=1` | Operations | `/v1/ops` handover records | Reconstructed shift timeline, overnight offsets, handover delta, intentional accept | Fixture-tested + locally verified build | Live browser not run | `?spatial=0` |
| `/administration`, `/inventory`, `/overview`, `/process-twin`, `/process` | `?spatial=1` | Shyam / Shared | Native route APIs | Governance summary, inventory provenance & SAP guard, consolidated links | Fixture-tested + locally verified build | Live browser screenshots not captured | `?spatial=0` |
| `/integrations`, `/organisation`, `/ops/connections/**`, `/ops/onboard/**` | `?spatial=1` | Shyam / Ops | Native route APIs | Server-side credential boundary, terminal voice block, org-switch reset | Fixture-tested + locally verified build | Live browser not run | `?spatial=0` |
| `/agent`, `/machine`, `/experience`, `/ops`, `/ops/plant`, `/ops/machines`, `/ops/pipelines/[id]`, `/incidents/[id]` | Classic only | Shared / Ops | Native Studio/Ops APIs | All original classic workflows preserved unchanged | Locally verified build + backend pytest | Classic preserved | N/A (classic) |

---

## 4. Unresolved Integration Gaps (Example Contract)

Full gap inventory lives in `docs/revamp/GAPS.md` (G1–G5, G31). Example contract required before linking Enterprise Home live readings to Factory/Operations meshes:

- **Endpoint (proposed, not implemented):** `GET /v1/enterprise/twins/asset-link?org_id=org_demo_001&asset_id=asset_press_04`
- **Authorization:** Valid session cookie + `X-Org-Id: org_demo_001` + server-verified `twins:read` membership permission.
- **Example Response (fictional IDs):**
  ```json
  {
    "org_id": "org_demo_001",
    "enterprise_asset_id": "asset_press_04",
    "ops_machine_id": "ops_mach_004",
    "mesh_node_id": "mesh_press_line1_04",
    "unit_verified": true,
    "time_base": "utc-iso8601",
    "verified_at": "2026-12-28T04:00:00Z"
  }
  ```
- **Acceptance Criteria:** Cross-org requests return `403`; unlinked assets return `ops_machine_id: null` (never guessed by name); UI displays verified link provenance only when `unit_verified === true`.

---

## 5. Review Checklists

### Shyam's Review Checklist (Enterprise Shell & AI)
- [ ] **Shell:** Confirm single `SessionGate` → `EnterpriseShell` (`EnterpriseProvider`, `EnterpriseRibbon`, org-keyed `main`, `CommandPalette`, `WebTerminalDrawer`), zero nested `<main>`, preserved `Mod+K` / `Mod+``.
- [ ] **Enterprise contracts:** Confirm `/v1/enterprise/live/*` and `lib/twinApi.ts` payloads remain untouched and no second poller starts when preview is OFF or ON.
- [ ] **Membership & auth:** Confirm `SessionGate` runs zero private fetches before auth, client never claims permission authority, and org switch clears spatial state.
- [ ] **AI & voice:** Confirm voice dock never approves rules, never opens WebTerminalDrawer, and never invents operating limits.
- [ ] **Locale:** Confirm all 23 languages in `languages.ts` (including Tamil and RTL Perso-Arabic `ur-IN`/`ks-IN`/`sd-IN`) wrap cleanly and distinguish UI selection from live Sarvam verification.
- [ ] **Generated geometry:** Confirm `TwinSynthesizer` remains classic-gated and WebGL fallback works without a GPU.

### Operations Owner's Review Checklist (`/v1/ops`)
- [ ] **Signal continuity:** Confirm `/v1/ops` polling, scope generation aborts, and offline honesty remain intact.
- [ ] **Pipeline replay:** Confirm two-person review, separate approve/activate, and stale-replay invalidation on draft edit.
- [ ] **Outbox & idempotency:** Confirm `Idempotency-Key` headers and single-flight mutation tracking prevent duplicate consequential writes on timeout.
- [ ] **Evidence:** Confirm observed telemetry stays visually and semantically distinct from advisory forecasts/predictions.
- [ ] **Advisory semantics:** Confirm no Enterprise forecast or `DEFAULT_SIGNAL_LIMITS` value is shown as verified engineering limits.
- [ ] **ERP reconciliation:** Confirm SAP drafts never auto-convert to sent ERP tickets and selecting a 3D model never triggers an automatic SAP stock query.
- [ ] **Handovers:** Confirm shift replay is strictly read-only (`Reconstructed from records`), preserves overnight timestamps, and requires explicit incoming-lead acceptance.
