# Spatial revamp status

## Phase 18 — Final walkthrough, rollback and team handoff

**Result: COMPLETE (Handoff Ready, Conditional Go for Opt-In Preview / No-Go for Default-ON Deploy).** Produced `docs/revamp/RELEASE-REVIEW.md`, `docs/revamp/DEMO.md`, and `docs/revamp/DECISIONS.md`. Verified full `npx tsc --noEmit`, all `210/210` frontend unit tests, and full production `npm run build`. Classic paths remain default OFF; all 30 altered shared files have exact reversal procedures; Shyam and Operations owner review checklists and honest unrun live-environment gates are documented.

| Gate | State | Why |
| --- | --- | --- |
| Altered shared files, owners & zero-data-loss rollback documented | PASS | All 30 shared files since `2b939ab` listed in `RELEASE-REVIEW.md` with instant `/?spatial=0` and full code reversal steps |
| 180-second demo runbook with typed fallback & store honesty | PASS (doc) | `DEMO.md` allocates 0–25s, 25–55s, 55–85s, 85–115s, 115–150s, 150–180s with typed fallback, static evidence, and store-switch announcement |
| Verified capability table & unresolved gap contract | PASS | `RELEASE-REVIEW.md` separates illustrated, simulated, fixture-tested, locally verified, and hardware-verified (none), plus fictional-ID API example |
| Shyam & Operations owner checklists + plain-language decision log | PASS | Both checklists in `RELEASE-REVIEW.md`; 9-point plain-language log in `DECISIONS.md` |
| Full verification (`tsc --noEmit`, 210 unit tests, `npm run build`) | PASS | Verified via `/tmp/verify-phase.sh 1` with zero protected-file modifications |
| Live signed-in browser demo rehearsal & hardware verification | NOT RUN | Headless sandbox; documented honestly as pre-deploy prerequisite in `RELEASE-REVIEW.md` and `DEMO.md` |


## Phase 17 — Stress-test the interface, languages and performance

**Result: PARTIAL.** Created `docs/revamp/QA.md` and the isolated regression harness (`qaStress.ts`, `qaStress.test.ts`). Exercised the coverage matrix, keyboard/a11y invariants, all 23 languages in `languages.ts` (including Tamil, RTL Perso-Arabic `ur-IN`/`ks-IN`/`sd-IN`, fallback voices, missing provider, and numeric precision), 10-cycle lifecycle cleanup, all 12 fault-injection scenarios, and disposable backend/service pytest suites (`backend`, `agent_service`, `edge_gateway`, `machine_simulator`). Zero phase-authored regressions or P0 defects found. Live Chromium GPU profiling, live Sarvam provider calls, and `psutil` IT-host discovery remain honestly recorded as unrun/skipped/pre-existing.

| Gate | State | Why |
| --- | --- | --- |
| Coverage matrix (classic/preview, themes, viewports, mfg/IT, roles, freshness, linkage, Studio & Ops) | PASS as unit | `QA_MATRIX_ENTRIES` covers all required dimensions with explicit `direct-unit`, `sampled-unit`, and `browser-unrun` labels |
| Keyboard-only & accessibility invariants (no WebGL/audio/mouse, 200% zoom, reduced motion, dialog focus) | PASS as unit | `KEYBOARD_JOURNEY_STOPS` and `verifyAccessibilityInvariants` pass; live screen-reader/browser zoom noted as unrun |
| 23-language registry, RTL, Tamil, fallback voice & numeric precision | PASS as unit | Audited real `SUPPORTED_LANGUAGES` (23 total, 11 native TTS, 12 valid fallbacks, 3 RTL Perso-Arabic); UI selection kept distinct from live Sarvam provider verification |
| 10-cycle mount/unmount lifecycle & visibility throttling | PASS as unit | `simulateMountCycles(10)` confirms ≤1 active renderer, 0 leaked canvases/listeners/audio tracks, 0 hidden animation loops; live GPU frame-time noted as unrun |
| 12 fault-injection scenarios & zero preview-off server activity | PASS as unit | `runFaultInjectionScenarios` passes all 12 scenarios with 0 unintended server activity |
| Disposable backend & service regression suites | PASS (baseline parity) | `backend`: 166 passed, 22 skipped (paid Sarvam), 1 pre-existing `it-host` failure (missing `psutil`); `agent_service`: 16/16; `edge_gateway`: 8/8; `machine_simulator`: 4/4 |
| Live browser GPU/screenshot stress run | NOT RUN | Headless sandbox without signed-in browser session |


## Phase 16 — Finish the remaining workspace surfaces

**Result: PARTIAL.** Explicit dispositions for every Phase 00 route are encoded in `workspaceSurfaces.ts`, opt-in `WorkspaceSurfaceSlot` framing is mounted on `/administration`, `/inventory`, `/overview`, `/process-twin`, and `/process`, and safe classic recovery (`/?spatial=0` + clearing `kriyant.spatial.*` session keys without stack traces) is wired into `error.tsx`, `global-error.tsx`, and `not-found.tsx`. Classic remains default OFF. Isolated unit tests and `tsc --noEmit` passed. Live signed-in browser screenshots were not captured in this headless run.

| Gate | State | Why |
| --- | --- | --- |
| Explicit Phase 00 route matrix disposition & task parity | PASS as unit | `PHASE_00_ROUTE_DISPOSITIONS` covers all 34 routes/boundaries (pre-auth, Enterprise, Studio, Operations, CommandPalette/Terminal, error boundaries) with primary task parity |
| Pre-auth boundary & login privacy | PASS as unit | Classic `SessionGate` unchanged before auth; `evaluateAuthBoundary` enforces 0 private asset fetches before authorization, server-gated registration, login rejection copy, and org-switch flash suppression |
| Administration governance & membership safety | PASS as unit | `buildAdministrationSummary` prioritizes org, verbatim role ID, server-enforced effective permissions (`clientIsAuthority: false`), missing-membership alert, and approval/audit consequences |
| Inventory provenance & SAP selection guard | PASS as unit | `normalizeInventoryOverview` distinguishes `confirmed`, `draft`, `cached`, `simulated`, and `unavailable` (disconnected `OFFLINE`); `onModelSelectionInventoryGuard` guarantees no automatic SAP/supplier calls on model selection |
| Integrations security, terminal voice block & native error safety | PASS as unit | `sanitizeIntegrationConnection` keeps endpoints/IPs/credentials server-side; `isTerminalAllowedInVoiceIntent` blocks terminal from voice; `sanitizeNativeError` preserves message + trace ID while stripping stack traces |
| Navigation consolidation, palette scope & safe error recovery | PASS as unit | Single `EnterpriseRibbon` with no extra sidebar; `validatePaletteShortcut` checks org/permission scope; `error.tsx`, `global-error.tsx`, and `not-found.tsx` clear `kriyant.spatial.*` and return to `/?spatial=0` |
| Long translated label safety | PASS as unit | `formatSurfaceLabel` preserves full accessible text (`title`/`aria-label`) and wrap-safe display for long Tamil/translated strings |
| Protected paths & classic default | PASS | No backend/worker/db/contracts/package.json changes; `spatial` flag default OFF |
| Live signed-in browser screenshots | NOT RUN | No live workspace session or browser opened in this headless run (explicit limitation) |


## Phase 15 — Reconstruct a shift from recorded evidence

**Result: PARTIAL.** The opt-in read-only shift replay view (`ShiftReplaySlot`, `ShiftReplayView`, `shiftReplay.ts`) is mounted on `/handover` (and preview-gated for `/operations`). Classic remains the default. Isolated unit tests, `tsc --noEmit`, and full `npm run build` passed. Signed-in browser click-through was not run.

| Gate | State | Why |
| --- | --- | --- |
| Real timestamps, overnight shifts & equal-timestamp order | PASS as unit | `buildShiftTimeline` computes explicit offset minutes across overnight boundaries, sorts equal timestamps deterministically, flags missing windows and delayed observations, and falls back to `frozen-snapshot-only` text recap with no fake playback |
| Reconstructed label, live clock & media honesty | PASS as unit | Every chapter carries `Reconstructed from records` (never implying CCTV); waveform renders only for real audio and telemetry chart only when sampled readings exist; live clock stays visibly distinct from replay cursor |
| Playback, seeking, pause guards & zero mutations | PASS as unit | Play/pause, step, keyboard seeking, chapter focus, auto-pause on missing evidence / user interaction / hidden tab, idempotent repeated exit restoring live selection, mid-play scope switch reset, and `replayMutationsExecuted()` empty |
| Scoped briefing & narration safety | PASS as unit | `canInvokeBriefingNarration` blocks Operations snapshots from Studio-only endpoints and denies unauthorized speakers; every claim links to a chapter; narration failure retains verified text |
| Handover delta & intentional acceptance | PASS as unit | `buildHandoverComparison` separates outgoing snapshot, currently unresolved, resolved-since-freeze, new-since-freeze, explicit no-incoming-lead notice, and `reviewingAcceptsShift: false` |
| Protected paths, classic default & full Next.js build | PASS | No backend/worker/db/contracts/package.json changes; `spatial` flag default OFF; `tsc --noEmit`, unit tests, and `npm run build` passed |
| Signed-in click-through | NOT RUN | No live workspace session opened in this run |


## Phase 14 — Turn recorded experience into contextual knowledge

**Result: PARTIAL.** The opt-in contextual knowledge preview (`KnowledgeSlot`, `KnowledgeOverview`, `knowledge.ts`) is mounted on `/experience-twin` (and preview-gated for `/experience`). Classic remains the default. Isolated unit tests and `tsc --noEmit` passed. Signed-in browser click-through was not run.

| Gate | State | Why |
| --- | --- | --- |
| Authorized "What happened last time?" & exact asset matching | PASS as unit | `queryContextualLessons` requires authorized search, enforces tenant isolation, matches strictly by verified `assetIds` (rejecting similarly named unrelated assets), and cautions that similar symptoms do not confirm the same cause |
| Consent, retirement, translation fallback & revocation purge | PASS as unit | Retired/rejected/revoked and denied-consent records are hidden; consent is never inferred from an uploaded recording; translation failure falls back to original verified text; `purgeKnowledgeCacheOnScopeOrRevocation` clears cached text/audio immediately |
| Intentional lesson creation | PASS as unit | `prepareLessonDraft` prefills only verified machine/incident IDs; `canSubmitLessonDraft` blocks immediate voice-transcript publication without technician review and explicit consent |
| Cycle-safe dependency impact & severity preservation | PASS as unit | `computeDependencyImpact` detects cycles and orphan equipment, includes `confidence` only where supplied, and marks `suspected-downstream-exposure` without overwriting `observedSeverity` |
| Protected paths & classic default | PASS | No backend/worker/db/contracts/package.json changes; `spatial` flag default OFF |
| Signed-in click-through | NOT RUN | No live workspace session opened in this run |


## Phase 13 — Unify incident presentation while preserving records

**Result: PARTIAL.** The opt-in unified incident presentation (`IncidentSlot`, `IncidentOverview`, `incidents.ts`) is mounted on `/incidents` and `/operations` (and preview-gated for `/incidents/[id]`, `/process`, `/process-twin`). Classic remains the default. Isolated unit tests and `tsc --noEmit` passed. Signed-in browser click-through was not run.

| Gate | State | Why |
| --- | --- | --- |
| Capability matrix & strict source separation | PASS as unit | `INCIDENT_CAPABILITY_MATRIX` maps ack, ownership, diagnosis, notes, closure, technician-only closure, ERP, and alert playback per source; Enterprise and Operations records are never merged by title, asset, or timestamp |
| First-line summary & observed vs advisory | PASS as unit | `formatIncidentFirstLine` states what, where, when, owner, and offline asset state; observed facts remain distinct from advisory predictions |
| Queue ordering & zero filter duplication | PASS as unit | `sortIncidentQueue` orders urgent unresolved -> awaiting ack -> unassigned -> recently updated; `filterIncidentQueue` deduplicates strictly by `(source, id)` |
| Role checks, technician-only closure & ERP safety | PASS as unit | Operators cannot close technician-only Ops records; SAP drafts cannot auto-convert to sent ERP tickets; HTTP timeout marks `uncertain-timeout` instead of success |
| Read-only failure snapshot & scope reset | PASS as unit | `handleSourceFailure` retains timestamped read-only snapshot without substituting demo data; `resetSessionOnScopeSwitch` revokes deep links, clears audio, and closes dialogs immediately |
| Protected paths & classic default | PASS | No backend/worker/db/contracts/package.json changes; `spatial` flag default OFF |
| Signed-in click-through | NOT RUN | No live workspace session opened in this run |


## Phase 12 — Preserve both advanced automation systems and approval gates

**Result: PARTIAL.** The opt-in automation governance preview (`AutomationSlot`, `AutomationOverview`, `automation.ts`) is mounted on `/ops/pipelines` and `/agent-studio`. Classic remains the default. Isolated unit tests and `tsc --noEmit` passed. Signed-in browser click-through was not run.

| Gate | State | Why |
| --- | --- | --- |
| Separate Enterprise live monitors, Enterprise workflows & Ops pipelines | PASS as unit | `enterprise-live-monitor` (`monitor-*`), `enterprise-workflow` (`wf-*`), and `ops-pipeline` keep distinct state diagrams, scope badges, and runtime evidence; `wf-*` active records are labeled `not-in-live-loop` rather than `execution-confirmed` (G31) |
| Two-person review & separate approve/activate | PASS as unit | `evaluateActionGate` denies self-approval, requires separate approval before activation, enforces role/session validity, and blocks cross-engine rollback/pause |
| Stale replay invalidation & revision conflict | PASS as unit | `markDraftEdited` invalidates ready-to-approve state and stale replays; simultaneous edits fail with `revision-conflict` |
| Network interruption & ambiguous response recovery | PASS as unit | `AutomationMutationTracker` enforces single-flight idempotency, allows safe retry on clean failure, and requires native record refresh on ambiguous timeout |
| Simulator event trace & proposal-only cross-source import | PASS as unit | `traceSimulatorEvent` matches active `monitor-*` and excludes `wf-*`; `buildCrossSourceImportProposal` is strictly `proposalOnly: true, automated: false` |
| Protected paths & classic default | PASS | No backend/worker/db/contracts/package.json changes; `spatial` flag default OFF; `automationPreviewWrites()` is empty |
| Signed-in click-through | NOT RUN | No live workspace session opened in this run |


## Phase 11 — Make a spoken rule editable as a sentence

**Result: PARTIAL.** The opt-in editable rule sentence layer (`RuleSentenceSlot`, `RuleSentenceEditor`, `ruleSentence.ts`) is mounted on `/ops/pipelines/[id]` (and preview-gated for `/agent-studio` and `/agent`). Classic remains the default. Isolated tests, `tsc --noEmit`, and full `npm run build` passed. Signed-in browser click-through was not run.

| Gate | State | Why |
| --- | --- | --- |
| Lossless round-trip (Ops & Enterprise) | PASS as unit | `parseOpsGraphToSentence` and `applySentenceToOpsGraph` preserve signal ID, inclusive/exclusive operator, exact integer seconds, quality policy, continuity gap policy, operating mode, ordered actions, approval, revision, and untouched node metadata with zero semantic diff |
| Complex graphs never flattened | PASS as unit | Unrecognized nodes, deferred advisory nodes (`linear_trend`), multiple branches, missing operators, or missing thresholds return `supported: false` and show a read-only summary + link to the existing advanced editor |
| Unit mismatch & read-only operator guard | PASS as unit | Edits with a mismatched unit or `readOnly: true` (operator role) are rejected; missing limits are never invented and `>` is never silently assumed |
| Local decimals & Tamil/Tanglish script | PASS as unit | `formatLocalDecimal` / `parseLocalDecimal` handle comma/dot decimals without mutating canonical wire format; long Tamil/Tanglish transcripts are preserved verbatim |
| Voice transcript review & question guard | PASS as unit | Requires explicit `reviewed: true`, reports speech provider usage, highlights unresolved signal/threshold references with targeted questions, and refuses rule creation for question-only utterances |
| Illustration vs Recorded replay timeline | PASS as unit | Pre-replay renders labeled `Illustration` distinguishing 4-minute spike (reset), 5-minute sustained excursion (trigger), and dropped sample > 10s gap (continuity reset); post-replay renders `Recorded replay` |
| Safe view switch & dirty draft | PASS as unit | Switching between sentence and advanced views preserves dirty state without regenerating the graph, submitting, or activating |
| Protected paths & classic default | PASS | No backend/worker/db/contracts/package.json changes; `spatial` flag default OFF |
| Signed-in click-through | NOT RUN | No live workspace session opened in this run |


## Phase 10 — Make forecasts understandable and defensible

**Result: PARTIAL.** The opt-in forecast inspection layer (`ForecastSlot`, `ForecastInspector`, `ForecastChart`, `forecast.ts`) is mounted on `/intelligence` and `/ops/predictions`. Classic remains the default. Isolated tests and `tsc --noEmit` passed. Signed-in browser click-through was not run.

| Gate | State | Why |
| --- | --- | --- |
| Separate quantities & provenance | PASS as unit | Observed readings, active thresholds, anomaly/fit scores, estimated time-to-limit (`neverFailureDate: true`), and modeled RUL are kept separate. Unverified provenance or heuristic defaults (`linear_ewma`, `nominal_baseline`, `proximity_heuristic`, `threshold_breached`) are excluded from priority warnings (G30) |
| Synchronized single-unit chart & table | PASS as unit | Solid observed segments split on gaps, labeled horizontal limit, dashed future segment only when fresh & verified, no confidence ribbon without explicit bounds, mixed/missing units rejected, accessible table alternative included |
| Priority grouping & "Why this warning?" | PASS as unit | Groups valid warnings, monitoring normally, learning, and unavailable; reveals observed values, approved rule, lineage, and explicit no-ticket-claimed notice; advisory drill-down opens `/ops/machines/{id}` |
| Enterprise vs Operations separation & SAP draft | PASS as unit | Separate source boards (`enterprise-predictive` vs `ops-advisory`), separate expiry policies, SAP notifications explicitly marked draft-only (never a dispatched work order), live polling (`/v1/enterprise/live/workspace`) documented as providing no forecasts |
| Required unit fixtures (incl. 6.5 < 7.5) | PASS | 12 unit tests cover rising below limit (6.5 < 7.5, no incident implied), already high, flat, no baseline/learning, stale input (invalidates future headline & suppresses green score), changed version, missing unit, heuristic default, negative slope, gaps, mixed units, and source separation |
| Protected paths & classic default | PASS | No backend/worker/db/contracts/package.json changes; `spatial` flag default OFF; no backend ingestion triggered |
| Signed-in click-through | NOT RUN | No live workspace session opened in this run |

### Calculation lineage recorded
- **Enterprise predictive**: `POST /v1/enterprise/telemetry/ingest` -> `evaluate_and_persist_forecast` (`backend/app/enterprise/predictive.py`) -> `GET /v1/enterprise/intelligence/predictions`.
- **Operations advisory**: `backend/worker/advisory.py` (`advisory-demo-1`, 60 baseline + 24 current good points at 5s cadence) -> `GET /v1/ops/predictions`.
- **Enterprise live polling**: `GET /v1/enterprise/live/workspace` (`backend/app/enterprise/live.py`) does **not** compute or return forecasts.


## Phase 09 — Deep machine inspection and adaptive industry views

**Result: PARTIAL.** The opt-in inspection, the explosion contract, and the industry vocabulary are in the tree. Isolated tests, `tsc --noEmit`, and `npm run build` passed. Classic stays the default. Live records do not explode, because no authored part hierarchy is on those payloads (G29). No signed-in session was opened, no account was created, and no synthesize, upload, or simulator call was made. Those acceptance clicks stay open.

| Gate | State | Why |
| --- | --- | --- |
| Assembled, Transparent, and Exploded | PASS as unit. Live Exploded stays off | Exploded requires a reviewed hierarchy, local transform, separation, anchor, rest pose, and no cycle. Family recipes and `geometry_spec` do not qualify (G29). Assembled and Transparent stay available. A trusted archetype name does not create a position |
| Slider, keyboard steps, and reset | PASS as unit | Steps are integers 0–10. Step 0 copies the rest pose. A child move does not rewrite the parent. Reset uses `resetExplosion`. The Three.js `Object3D` oracle matches a parent yaw of π/2 within 1e-6 |
| Chart, signal row, and part agree | PASS as unit | `selectSignal`, `selectCursor`, and `selectPart` share one verified binding. Back clears the part, then the signal, and keeps the time window. Chart points are buttons only when the inspector is given `onPickPoint` |
| Machine change during a load | PASS as unit | `openLoad` / `acceptLoad` drop a stale generation. The view captures the generation before the scene import and disposes on cleanup. The camera is placed once and `update` does not move it |
| Unknown geometry and unconfirmed shape | PASS as unit | A shape that fails the existing schema is not installed. A reviewed model is not replaced by an unconfirmed candidate, even when the person accepts it. Nothing is drawn from an unreviewed spec |
| WebGL unavailable | PASS as plan and fixture. App canvas NOT RUN | `webgl: false` chooses the flat stage and keeps the signal list. The view probes a canvas only after it has mounted. This session did not open the signed-in WebGL canvas |
| IT host | PASS as unit and fixture | Session industry `it` says Environment, Cluster, Host, and Utilization. An asset named “Hydraulic press” stays IT. Host position stays null. Exploded stays off. No rack is drawn without metadata |
| Empty signal list | PASS | The sentence is “No signals are on this record.” |
| No upload or regeneration without a person | PASS as unit and source scan | A mount is not a gesture. `beginUpload(false)` stays idle. The effect region has no `fetch`, `FormData`, `getUserMedia`, or `setInterval`. `inspectionWrites()` is empty. Studio and Operations do not offer synthesize |
| Classic path and one scene | PASS as code | `shouldMountInspection` is false for classic, `/factory`, and `/ops/machines`. The slot imports `InspectionView` only after `if (!enabled)`, then unmounts the classic children. Overview Press, the Operations history tab, and `simulate` stay |
| Layout | PASS on the static fixture | 1440×900 and 1280×720 keep the model on the left and the evidence on the right. 768×1024 and 390×844 show the signal before the illustration controls. 720×450 stands in for a 1440×900 layout at 200% zoom. It is not a Chrome zoom setting. Ribbon height is still unmeasured (G15) |
| Isolated tests | PASS | 153 passed, 0 failed, from `frontend`. 9 are inspection tests. The previous spatial, ops, and language tests still pass |
| Typecheck | PASS | `./node_modules/.bin/tsc --noEmit` from `frontend`, exit 0 |
| Production build | PASS | `npm run build` from `frontend`, exit 0. Compiled successfully. 29 static pages. `/machine-twin` first-load JS 343 kB. `/machine` first-load JS 231 kB. `/ops/machines/[id]` first-load JS 147 kB. `/ops/machines` first-load JS 129 kB |
| Protected paths | PASS | No phase-authored diff under backend, workers, edge, contracts, db, `frontend/package.json`, `frontend/package-lock.json`, `layout.tsx`, `EnterpriseShell.tsx`, or `twinApi.ts` |
| Signed-in select, reset, mid-load change, and WebGL | NOT RUN | `SessionGate` still requires an account. This phase did not create one and did not call live twin, studio, or operations APIs |

### Commit and files

- Starting commit: `4e91fe98a33d6a16415d5a19c4faa8e8b32bc350` (Phase 08). The Phase 08 section below was written when that commit was still uncommitted and still names `21b8f68` as its starting point
- HEAD at handoff: `4e91fe98a33d6a16415d5a19c4faa8e8b32bc350`. This phase did not commit or push
- Branch: `main`
- Working tree was clean at the start

New files:

- `frontend/src/lib/spatial/inspect.ts` — inspection decisions. No fetch and no Three.js
- `frontend/src/lib/spatial/inspect.test.ts` — `node:test`, including a `THREE.Object3D` oracle
- `frontend/src/lib/spatial/useInspectionPreview.tsx` — reads the existing session flag on `/machine-twin`, `/machine`, and `/ops/machines/{id}`. Renders nothing
- `frontend/src/components/spatial/InspectionSlot.tsx` — loads the view only when preview is on, then unmounts the classic region
- `frontend/src/components/spatial/InspectionView.tsx` — signal, evidence, and illustration. Upload and generate run from their buttons
- `frontend/src/components/spatial/inspectionScene.ts` — one camera, local poses from `inspect.ts`. Loaded only after the view mounts
- `docs/revamp/evidence/phase-09/fixture.json` — illustration poses, IT host, empty signals, refused gesture, and empty writes
- `docs/revamp/evidence/phase-09/assembled.html`, `exploded.html`, and `states.html` — static pages of that fixture
- `docs/revamp/evidence/phase-09/assembled-1440x900.png`, `assembled-1280x720.png`, `assembled-768x1024.png`, `assembled-390x844.png`, `assembled-720x450-200pct-layout.png`, `exploded-1440x900.png`, `states-1440x900.png`

Integration edits:

- `frontend/src/app/machine-twin/page.tsx` — `InspectionRegion` wraps the detail stack only. The fleet list, `SimulatorPanel`, and the one `TwinSynthesizer` stay. Industry comes from `enterpriseIndustry(activeOrg?.industry)`. `geometryReviewed` is false. Assembly is null. The page does not read `machine.archetype` or `machine.industry`
- `frontend/src/components/ops/MachineDesk.tsx` — the region wraps the overview schematic and its sensor list. The telemetry tab, range buttons, history tab, and the existing series fetch stay. Industry is absent. Upload and synthesize are off. A component binding is verified only when both ids exist
- `frontend/src/components/KriyantWorkspace.tsx` — the region wraps the machine-view `Press` only. Overview `Press`, `History`, and `simulate` stay. Industry is the fleet asset’s industry field, or absent
- `frontend/src/components/spatial/EvidenceInspector.tsx` — chart points and history times can be selected when the caller passes `onPickPoint`. Defaults keep the factory inspector as it was
- `frontend/src/components/spatial/spatial.module.css` — 3fr/2fr from 1100 px, one column below that, selection distinct from the warning stroke. No new stacking above 2
- `docs/revamp/PREVIEW.md`, `docs/revamp/GAPS.md` — Phase 09 behavior, G28, and G29

`layout.tsx`, `EnterpriseShell.tsx`, `factory/page.tsx`, and `twinApi.ts` were not edited. `/ops/machines` is not wrapped, so `PlantBoard` stays the only list poller.

Protected paths with phase-authored changes: none.

### Routes and contracts

No route was added or renamed. Preview entry remains `?spatial=1` on the existing URLs. Classic remains the default.

Inspection does not add a poll. `/machine-twin` still uses its existing `fetchMachines` and `fetchMachineDetail`. Operations still uses the dossier interval and the series fetch in `MachineDesk`. Studio still polls `/api/workspace` every 6 seconds. The view change does not call `simulate`, synthesize, or upload.

Enterprise signals from live telemetry keep a null unit and a null sample time, because those client times are sliced. Stored signal units are kept only when the record has a non-empty unit. Studio uses `approved_limits` label and unit, and `recorded_at`. Operations uses the dossier unit, `observedAt`, and series points for the URL signal only.

A factory mesh is not an inspection record. `fetchBlastRadius` is not used. Ops component ids are not treated as 3D transforms. `identifiesSameScope` is not used to join them.

### Tests and commands

Environment: Node v24, repo `/tmp/kriyant-spatial`, `TMPDIR=/tmp`, `NPM_CONFIG_CACHE=/tmp/npm-cache`. No production database and no signed-in session. Backend pytest was not run. No live twin, studio, or operations request was sent.

| Command | Result |
| --- | --- |
| `node --experimental-strip-types --test src/lib/spatial/inspect.test.ts src/lib/spatial/*.test.ts src/lib/ops/*.test.ts src/lib/languages.test.ts` from `frontend` | Exit 0. 153 passed, 0 failed |
| `./node_modules/.bin/tsc --noEmit` from `frontend` | Exit 0 |
| `npm run build` from `frontend` | Exit 0. Compiled successfully. 29 static pages. `/machine-twin` first-load JS 343 kB. `/ops/machines/[id]` first-load JS 147 kB |

Headless Chrome wrote the fixture PNGs above. They are static pages, not `/machine-twin`, `/machine`, or `/ops/machines/{id}`.

### Rollback

Turn preview off with `?spatial=0` or by removing `kriyant.spatial.preview` from session storage. Remove `inspect.ts`, `inspect.test.ts`, `useInspectionPreview.tsx`, `InspectionSlot.tsx`, `InspectionView.tsx`, and `inspectionScene.ts`, and restore the five integration files listed above. No server data is written by the switch.

### Next dependency

Phase 10 — Make forecasts understandable and defensible. Not started. Exploded inspection on a live record waits on an authored part hierarchy (G29). Ribbon height is still G15.

## Phase 08 — Redesign Home, onboarding and connections

**Result: PARTIAL.** The opt-in home stage, the connection labels, and the decision tests are in the tree. Isolated tests, `tsc --noEmit`, and `npm run build` passed. Classic stays the default. An empty fixture workspace draws zero equipment cards. The same connect JSON is used by the preview decision and by the classic Connect control. No signed-in session was opened, no account was created, and the live discover, connect, and onboard handlers were not called. Those acceptance clicks stay open.

| Gate | State | Why |
| --- | --- | --- |
| Workspace identity and the next task | PASS as unit and fixture | An empty organisation is “Create a workspace”. An organisation with lines and no chosen line is “Choose an authorized line”. A workspace that already has assets is “This workspace already has equipment”. Industry is IT only when the session industry is `it` |
| Empty organisation, then line, source, inspect, select, confirm | PASS as the decision order. NOT clicked | `nextHomeTask` follows that order and its `writes` stay empty. Preview does not preselect when several lines or sources exist. Classic still selects the first option |
| No second organisation from navigation | PASS as code | `navigationWrites()` is empty. The organisation page still has one wizard. The spatial frame does not submit it |
| Staging shapes, generic placeholder, source, time, tag, unit | PASS on the fixture | Two discovered rows stay generic crates. Sample time is “Sample time is not on this record.” Tags and units are the probe fields. A “Hydraulic press” label with `classSource: "unavailable"` stays generic (G27) |
| Phrases only when supported | PASS | Needs mapping wins for an unassigned connected asset. No recent data needs a finite `ts` and `fresh === false`. Ready to connect needs a key, a source, a chosen line, and no connection yet. Discovery rows have no `ts`, so they do not say “No recent data” |
| Compact table and hidden addresses | PASS | The fixture table repeats the cards. A signal field named `password` or `address`, a signal named `api_key`, and an IPv4 label are not shown |
| Same discovery and connect handlers, multi-select, returned ids | PASS as payload. NOT sent | Preview JSON equals `JSON.stringify({source, line, keys})`, which is still the classic expression in `page.tsx`. Discover is `GET /v1/enterprise/live/discover/{source}`. Returned ids are accepted only as a non-empty string list |
| Double-click, unknown result, remount | PASS as ledger | A second click while in flight does not post. The same successful body does not post again. AbortError and TypeError stay unknown until `noteReload`. `remountPosts()` is false. The ledger is memory only, so a full reload forgets an in-flight write and a later click can submit |
| Partial registration, stale discovery, cancel, leave | PASS as unit | Landing uses a returned id on the same source. An unresolved id opens nothing and adds no card. A mismatched discovery ticket is dropped. Leaving marks the ledger `left`, and a late success is ignored |
| Illustration is optional and separate | PASS as code | The button requires `twins:write` and a connected asset id. `TwinSynthesizer` is imported inside the click handler. `monitoring` and `connects` are false |
| Operations wizard, mappings, and simulator state | PASS as mount | Each onboard page still renders one `ConnectionWizard`. The frame’s source label is “Operations”. `connectSimulator` is false. Integrations and organisation keep their own forms |
| Returning links | PASS | Automations `/?view=rules`, Incidents `/?view=incidents`, Handover `/handover`, Overview `/overview`. No write |
| No fictional machine in an empty workspace | PASS on the fixture | `cardsFromWorkspace` of `assets: []` is length 0. A payload missing `assets` is a failed read, not an empty plant. The empty screenshot shows “No equipment is in this workspace.” |
| Classic path stays the only poller when preview is off | PASS as code | `shouldMountHomePreview("/", "classic")` is false. `page.tsx` does not import `HomePreview`. The slot imports it only after `if (!enabled)`. Rules, draft, incidents, and members stay classic even when the flag is on |
| Isolated tests | PASS | 144 passed, 0 failed, from `frontend`. 16 are home tests. The previous spatial, ops, and language tests still pass |
| Typecheck | PASS | `./node_modules/.bin/tsc --noEmit` from `frontend`, exit 0 |
| Production build | PASS | `npm run build` from `frontend`, exit 0. Compiled successfully. 29 static pages. `/` first-load JS 137 kB. `/factory` first-load JS 441 kB |
| Protected paths | PASS | No phase-authored diff under backend, workers, edge, contracts, db, `frontend/package.json`, `frontend/package-lock.json`, `layout.tsx`, `EnterpriseShell.tsx`, or `twinApi.ts` |
| Signed-in onboard, discover, retry, and ribbon height | NOT RUN | `SessionGate` still requires an account. This phase did not create one and did not call `/v1/enterprise/live/*` or `/v1/enterprise/orgs/onboard`. `--sp-chrome-offset` is still the Phase 03 estimate (G15). Headless Chrome screenshots are of the static fixture, not of `/` |

### Commit and files

- Starting commit: `21b8f68964d735c4e69ccf1b8f6c4ecc4ba7e3c2` (Phase 07). The Phase 07 section below was written before that commit and still names `e85b58c`
- HEAD at handoff: `21b8f68964d735c4e69ccf1b8f6c4ecc4ba7e3c2`. This phase did not commit or push
- Branch: `main`
- Working tree was clean at the start

New files:

- `frontend/src/lib/spatial/home.ts` — home decisions. No fetch
- `frontend/src/lib/spatial/home.test.ts` — `node:test`
- `frontend/src/lib/spatial/useHomePreview.tsx` — reads the existing session flag on home and connection routes. Renders nothing
- `frontend/src/components/spatial/HomePreview.tsx` — the stage. One workspace poll. Discover, connect, and onboard run from their buttons
- `frontend/src/components/spatial/SpatialHomeSlot.tsx` — loads that stage only when preview is on, then unmounts the classic tree
- `frontend/src/components/spatial/ConnectionFrame.tsx` — source label. No fetch and no form
- `frontend/src/components/spatial/SpatialSurfaceGate.tsx` and `SpatialSurfaceSlot.tsx` — wrap the existing page once
- `docs/revamp/evidence/phase-08/fixture.json` — empty workspace, two discoveries, phrases, and the shared connect body
- `docs/revamp/evidence/phase-08/empty.html` and `discovered.html` — static pages of that fixture
- `docs/revamp/evidence/phase-08/empty-1440x900.png`, `empty-390x844.png`, `discovered-1440x900.png`, `discovered-390x844.png`

Integration edits:

- `frontend/src/app/page.tsx` — `Home()` keeps Setup, Connect, Members, and Operations. Preview replaces the tree only when the flag is on and the view is not rules, draft, incidents, or members. Classic Connect still posts `{source, line, keys}`
- `frontend/src/app/organisation/page.tsx` — one `SpatialSurfaceGate` around the existing wizard
- `frontend/src/app/integrations/page.tsx` — one gate around the existing connector page. Endpoint fields stay in that page
- `frontend/src/app/ops/onboard/page.tsx` and `frontend/src/app/ops/onboard/[connectionId]/page.tsx` — one gate around the existing `ConnectionWizard`
- `frontend/src/app/ops/connections/page.tsx` and `frontend/src/app/ops/connections/[id]/page.tsx` — one gate around the existing connection screens
- `frontend/src/components/spatial/spatial.module.css` — yard, table, and form rules. No new stacking above 2. Below 768 px the yard is hidden until Show shapes. Primary buttons stay in normal flow
- `frontend/src/lib/spatial/hero.ts` — `reviewedFamily` is exported. `declaredFamily` calls it. A label or an archetype is still not a declaration
- `docs/revamp/PREVIEW.md`, `docs/revamp/GAPS.md` — Phase 08 behavior and G27

`layout.tsx`, `EnterpriseShell.tsx`, `factory/page.tsx`, and `twinApi.ts` were not edited.

Protected paths with phase-authored changes: none.

### Routes and contracts

No route was added or renamed. Preview entry remains `?spatial=1` on the existing URLs. Classic remains the default.

Home preview reads `GET /v1/enterprise/live/workspace` on the same 2500 ms cadence as classic `Operations`, and only while `HomePreview` is mounted. Discover is `GET /v1/enterprise/live/discover/{source}` (`connectors:manage`). Connect is `POST /v1/enterprise/live/connect` with `{source, line, keys}` (`connectors:manage`, HTTP 201, a list of new asset ids). Setup is `POST /v1/enterprise/orgs/onboard` with `{organisation:{name, industry, default_language}, factory:{name, lines}}`. Account creation stays `POST /api/auth/register` in `Session.tsx` and is not called here. Operations connection create stays `POST /v1/ops/connections` inside `ConnectionWizard` and is not called by the frame.

A factory mesh is not a home reading. `fetchMachines` is not used. Returned connect ids are not matched to organisation ids or site ids. `identifiesSameScope` is false.

### Tests and commands

Environment: Node v24, repo `/tmp/kriyant-spatial`, `TMPDIR=/tmp`, `NPM_CONFIG_CACHE=/tmp/npm-cache`. No production database and no signed-in session. Backend pytest was not run. No live discover, connect, or onboard request was sent.

| Command | Result |
| --- | --- |
| `node --experimental-strip-types --test src/lib/spatial/home.test.ts src/lib/spatial/hero.test.ts src/lib/spatial/preview.test.ts src/lib/spatial/floor.test.ts src/lib/spatial/focus.test.ts src/lib/spatial/voice.test.ts src/lib/spatial/survey.test.ts src/lib/spatial/display.test.ts src/lib/ops/*.test.ts src/lib/languages.test.ts` from `frontend` | Exit 0. 144 passed, 0 failed |
| `./node_modules/.bin/tsc --noEmit` from `frontend` | Exit 0 |
| `npm run build` from `frontend` | Exit 0. Compiled successfully. 29 static pages. `/` first-load JS 137 kB. `/factory` first-load JS 441 kB |

`npx tsc` from the repository root is not the project compiler. The check above used the installed frontend binary.

### Evidence

`docs/revamp/evidence/phase-08/fixture.json` is the decision fixture. The empty workspace has card count 0 and navigation writes 0. The two discovery cards are Feeder `rate` `m/min` and Conveyor `speed` `m/s`, both “Ready to connect”, both generic, both without a sample time. The private probe fields are not in the file. Preview and classic connect bodies are both `{"source":"src-mill","line":"line-a","keys":["FDR-1","CNV-1"]}`. A second submit of that body posts false. A retry posts false and reloads. An unresolved returned id has `landId` null.

The four PNGs are headless Chrome shots of `empty.html` and `discovered.html` at 1440×900 and 390×844, taken through the DevTools protocol because `google-chrome --screenshot` reached the TensorFlow Lite line and exited 124 without a file. The pages say they are not the signed-in app and that no request was sent. At 390 px the shapes are hidden and the table remains. These shots have no enterprise ribbon and are not `/`. Signed-in screenshots were not taken. 768×1024, 1280×720, and 200% zoom were not captured.

### Unresolved risks

- No person onboarded an empty organisation. The payload and the ledger were checked. The server was not.
- The in-flight ledger is not stored. A refresh does not replay a POST by itself. A later click after a reload can submit the same keys, and the server can answer 409 “Asset already connected.”
- If the workspace read after a successful connect does not list the returned id, the ledger becomes failed with reload already noted, so a manual retry is allowed. That retry is a new POST.
- G15 remains. Ribbon height is the Phase 03 CSS estimate.
- G22 through G26 remain. Home does not close them. G27 is the live discovery time and the missing declared class.
- Preview with several lines or sources waits for a choice. Classic still defaults to the first option. The posted body is the same once both are chosen.
- `getOrgs()` reports `{offline: true}` on failure. That result is not treated as an empty organisation list and does not submit setup again.
- Changing source or Back during a connect POST does not clear the in-flight lock. The POST is not aborted. Discover is cancelled by bumping its revision, and a late list is dropped.

### Rollback

Set `?spatial=0` or use Classic view. That clears the session flag and unmounts the home stage and the connection label. The classic pages stay mounted. To remove the phase, restore the seven integration files and `hero.ts` from `21b8f68`, and delete the new files listed above plus `docs/revamp/evidence/phase-08/`. Restore the Phase 08 paragraphs in `PREVIEW.md` and `GAPS.md`. No server data is written by the flag or the label.

### Next dependency

Phase 09 is not started. Do not treat this fixture as a passed onboard. A later check still needs an isolated account this phase did not create, a discovery sample time and a declared class (G27), and a measured ribbon (G15). The pilot stays opt-in and classic stays the default.

## Phase 07 — Run the first independent usability check

**Result: PARTIAL.** The checklist, picture-only fallback, and moderator sheet are in `docs/revamp/SURVEY.md`. The note table is blank. No participant was present, and none was contacted. An internal fixture rehearsal names the small warning ahead of a large healthy model, separates a rise from a breach, and writes nothing. The signed-in factory was not opened. The 10-second criterion was not observed. **Recommendation: simplify.** Keep the floor as the preview picture. Do not make an answer card the default.

| Gate | State | Why |
| --- | --- | --- |
| Checklist, picture fallback, and moderator sheet | PASS | `docs/revamp/SURVEY.md`. Opening, five-second wait, four follow-ups, and “Do not mention the press” are in the sheet. Pictures 01–03 are the fallback. Pictures 04 and 05 are left out |
| No fabricated participant result | PASS | Note cells for action, seconds, assistance, belief, quote, and fix are empty. The survey test rejects a filled elapsed time and a made-up quote |
| Explicit Simulation label on an approved fixture | PASS as fixture | `demoNote(true)` is `Simulation`. The live factory page still passes `demo={false}` because the payload has no flag (G26). A shared workspace was not labeled and was not mutated |
| Cold entry from login through back | PARTIAL | `/factory?spatial=1` still enables preview on a fresh store, and a store without the flag stays classic. Login was not performed. The line still opens with nothing selected. Evidence is select, then Inspect selection. “Go back” clears the selection. Those clicks were not made in the app |
| Small warning ahead of a large healthy model | PASS as unit | Feeder span 3 is the lead. A healthy model at span 24 is not. Swapping the spans does not change the lead. The live page still passes `warning: false` and `classSource: "unavailable"`, so this scene is not the signed-in floor (G22) |
| Amber meaning | PASS as copy | Amber is the warning mark. It is not selection, not hazard paint, and not a running motor. Reviewed stripes add the sentence “Amber and black stripes are hazard paint, not a warning.” A person was not asked what they thought amber meant |
| Rise versus breach | PASS on the fixture. Live factory stays unknown | 6.5 mm/s against 7.5 mm/s, rising from 4, says the limit has not been crossed. 8.1 mm/s says it has been crossed. Neither names a part. A factory record with no sample time and no approved limit says a crossing is not established (G24) |
| Evidence in two actions | PASS as a path. NOT clicked | Select the machine, then Inspect selection. The count is 2. No one was timed |
| Identify the device within 10 seconds | NOT RUN | No participant. `identifySecondsObserved` is null. One person would not establish general usability anyway |
| Muted audio and a disconnected feed | PASS as unit | Unavailable playback keeps the caption and writes nothing. A disconnected feed still names FDR-1 and does not say a motor is running. Audio was not heard |
| Control ambiguity | PASS as inventory. NOT asked of a person | Stop recording and Stop audio name the microphone and the playback. The dock says the buttons do not start, stop, or connect equipment. No inventory label is only Stop, Start, or Run. Connect a source and Create a workspace are links to existing home flows. They do not write from the floor |
| Speech round trip | NOT RUN | The dock still discards the clip and does not call Studio speech or the workflow compiler (G25). No microphone was opened |
| Classic path stays quiet | PASS as code | `spatial=0` does not import `FactoryPreview`. The factory page does not mention `VoiceDock`. The new lead is inside the preview floor |
| Isolated tests | PASS | 128 passed, 0 failed, from `frontend`. 2 are survey tests. The previous voice, focus, floor, preview, display, hero, ops, and language tests still pass |
| Typecheck | PASS | `npx tsc --noEmit` exit 0 |
| Production build | PASS | `npm run build` exit 0. Compiled successfully. 29 static pages. `/factory` first-load JS 441 kB |
| Protected paths | PASS | No phase-authored diff under backend, workers, edge, contracts, db, `frontend/package.json`, `frontend/package-lock.json`, `layout.tsx`, or `EnterpriseShell.tsx`. `factory/page.tsx` was not edited |
| Signed-in click-through and ribbon height | NOT RUN | `SessionGate` still requires an account. This phase did not create one. `--sp-chrome-offset` is still the Phase 03 estimate (G15). Headless Chrome did write two shots of the static rehearsal page. It did not open `/factory` |

### Commit and files

- Starting commit: `e85b58cd46e5d31c4394e45949f657bcaa5a38d2` (Phase 06). The Phase 06 section below was written before that commit and still names `16de438`
- HEAD at handoff: `e85b58cd46e5d31c4394e45949f657bcaa5a38d2`. This phase did not commit or push
- Branch: `main`
- Working tree was clean at the start

New files:

- `frontend/src/lib/spatial/survey.ts` — internal rehearsal. No fetch, microphone, or workspace write
- `frontend/src/lib/spatial/survey.test.ts` — `node:test`
- `docs/revamp/SURVEY.md` — checklist, picture fallback, moderator sheet, blank notes
- `docs/revamp/evidence/phase-07/rehearsal.json` — the fixture sentences
- `docs/revamp/evidence/phase-07/rehearsal.html` — static page of those sentences
- `docs/revamp/evidence/phase-07/rehearsal-1440x900.png`
- `docs/revamp/evidence/phase-07/rehearsal-390x844.png`

Integration edits:

- `frontend/src/lib/spatial/floor.ts` — `demoNote(true)` returns `Simulation`. `priorityLead` names a warning or open incident and ignores mesh span. The warning marker says what amber means
- `frontend/src/lib/spatial/voice.ts` — “What needs your attention?” is an attention phrase. A supplied warning can be that target. “Has a limit been crossed?” is a closed limit command. The factory adapter still sets `warning: false` and still drops time and approved limit
- `frontend/src/lib/spatial/hero.ts` — a reviewed model that draws stripes adds one caption sentence. The stripes stay. They are not recolored into the warning lamp
- `frontend/src/components/spatial/SpatialFloor.tsx` — renders the lead in the page flow, with Show and Alternative buttons. Those buttons only select
- `frontend/src/components/spatial/FactoryPreview.tsx` — passes the incident feed into the floor so a loading list is not shown as zero. No new fetch
- `frontend/src/components/spatial/VoiceDock.tsx` — one sentence: the buttons do not start, stop, or connect equipment
- `frontend/src/components/spatial/spatial.module.css` — the lead is visible at every width. Below 768 px it is full width. It is not `position: fixed`
- `docs/revamp/PREVIEW.md`, `docs/revamp/GAPS.md` — Phase 07 behavior and G26

`factory/page.tsx`, `layout.tsx`, `EnterpriseShell.tsx`, and `twinApi.ts` were not edited.

Protected paths with phase-authored changes: none.

### Routes and contracts

No route was added or renamed. `/factory?spatial=1` is still the only preview entry. Classic remains the default.

The rehearsal does not call `/v1/enterprise/live/*`, `fetchMachines`, `fetchKnowledgeGraph`, or `fetchBlastRadius`. It does not call speech or the workflow compiler. A Home reading is not a factory mesh. The machine-twin link does not gain an id. Nothing in the rehearsal writes a rule, an incident, a handover, a simulator, or a gateway.

### Tests and commands

Environment: Node v24.24.0, repo `/tmp/kriyant-spatial`, `TMPDIR=/tmp`, `NPM_CONFIG_CACHE=/tmp/npm-cache`. No production database and no signed-in session. No speech HTTP call was made. Backend pytest was not run.

| Command | Result |
| --- | --- |
| `node --experimental-strip-types --test src/lib/spatial/survey.test.ts src/lib/spatial/voice.test.ts src/lib/spatial/focus.test.ts src/lib/spatial/hero.test.ts src/lib/spatial/floor.test.ts src/lib/spatial/preview.test.ts src/lib/spatial/display.test.ts src/lib/ops/*.test.ts src/lib/languages.test.ts` from `frontend` | Exit 0. 128 passed, 0 failed |
| `npx tsc --noEmit` from `frontend` | Exit 0 |
| `npm run build` from `frontend` | Exit 0. Compiled successfully. 29 static pages. `/factory` first-load JS 441 kB |

### Evidence

`docs/revamp/evidence/phase-07/rehearsal.json` is the internal fixture. The rise sentence is “The approved limit has not been crossed. FDR-1 is below its 7.5 mm/s limit at 6.5 mm/s. The recorded points rise. This does not name a part.” The breach sentence uses 8.1 mm/s and says the limit has been crossed. The dependency sentence is “PRS-1 (feeds) depends on FDR-1 in the factory graph already loaded.” Writes are empty. Blank note rows are empty strings.

`rehearsal-1440x900.png` and `rehearsal-390x844.png` are headless Chrome shots of `rehearsal.html`. The page says Simulation, names the feeder, and says it is not the signed-in app. It has no enterprise ribbon and no 3D stage. Signed-in `/factory` screenshots were not taken.

### Unresolved risks

- No person walked the script. The 10-second, amber-belief, and “which control felt like equipment” questions are unanswered. The blank table is the record.
- G22, G23, G24, G25, and G26 remain. A signed-in factory cannot show the reviewed press, a verified part, a current approved limit, a real transcript, or a Simulation label.
- The live lead can only name an open or acknowledged incident. `warning: false` is still hardcoded on the factory page, on purpose.
- Ribbon height is still the Phase 03 CSS estimate (G15).
- A large reviewed model can still dominate the stage. The lead is text above it. That is the simplify change, not a claim that the picture no longer biases a glance.
- Hazard paint remains amber and black. It is a different colour from the warning lamp, and the caption says it is paint. A person was not asked if they still confuse them.

### Rollback

Restore `floor.ts`, `floor.test.ts`, `hero.ts`, `hero.test.ts`, `voice.ts`, `voice.test.ts`, `SpatialFloor.tsx`, `FactoryPreview.tsx`, `VoiceDock.tsx`, and `spatial.module.css` from `e85b58c`. Delete `frontend/src/lib/spatial/survey.ts`, `frontend/src/lib/spatial/survey.test.ts`, `docs/revamp/SURVEY.md`, and `docs/revamp/evidence/phase-07/`. Restore the Phase 07 paragraphs in `PREVIEW.md` and `GAPS.md`. `spatial=0` or Classic view leaves the original factory page and does not load the lead or the dock. No server data is written by the rehearsal.

### Next dependency

Phase 08 is not started. Do not treat this check as a passed friend test. A later person still needs an approved simulation flag (G26), a declared class that is not `MachineAsset.archetype` (G22), a factory sample time and an approved limit that is not `proposed_limit` (G24), and a speech contract that is not Studio transcribe or the workflow compiler (G25). Ribbon measurement remains G15. The pilot stays opt-in and classic stays the default.

## Phase 06 — Let a spoken question control the view

**Result: PARTIAL.** The opt-in factory preview has a typed question dock with a closed command list, grounded answers, and an optional browser playback button. Isolated tests, `tsc --noEmit`, and `npm run build` passed. Speech-to-text is not connected (G25). A live factory machine still cannot claim a current reading or a part (G23, G24). Headless Chrome did not write viewport screenshots. The signed-in `/factory` page was not opened.

| Gate | State | Why |
| --- | --- | --- |
| Typed input, mic, cancel, transcript, Ask, stop, keyboard | PASS as code and unit | The field submits on Enter. Escape during recording cancels the clip and does not close the inspector. The microphone button is the only `getUserMedia({ audio: true })` call. Not clicked in the signed-in app |
| Mic only after a gesture; tracks stop on cancel, unmount, language, and identity | PASS as code | `beginMic` is the click handler. Effects and unmount stop tracks and cancel `speechSynthesis`. The dock key is organisation, user, role, and dev role, so those changes remount it. A browser denial was not exercised |
| One turn, not a continuous listener | PASS | A second `beginRecording` is busy. Stopping a clip does not start another. The recording line says it is one clip |
| Transcription, intent, evidence, and playback stay distinct | PASS | Microphone denial, a discarded clip, an organisation change, and missing browser speech use those four error kinds. Intent misses are answers, not a fake transcript |
| Closed intents only | PASS | Eight intents. Raw routes, shell text, ticket acknowledgement, handover, simulator, gateway, approval, and workflow or rule saves are refused. `writes` is always empty. The dock label says it is a fixed list, not a conversation |
| “Which machine needs me?”, “Show me why”, “What changed?”, “Which machines depend on it?”, “Go back” | PASS as unit | Attention is an open or acknowledged incident. Several matches ask for a choice and do not focus. “It” is the current selection. Go back clears it. Dependencies use loaded production links and do not call blast radius |
| Ambiguous “press” | PASS | Hydraulic press and Press 2 stay unfocused until a later name. “pressure” is not that word match |
| Scope loss drops pronouns and old audio | PASS as unit for `changeScope` and a stale organisation | A late transcript cannot answer. The same id in another organisation is not “it”. Rapid workspace change was not clicked |
| Grounded value and time | PASS for the fixture; factory stays unknown | A supplied fresh sample says “M-12 is at 6.5 mm/s, below its 7.5 mm/s limit.” A rise needs two timestamped points. `voiceWorldFromFactory` drops time, approved limit, and history, so a live machine is not called current (G24). No part is named (G23) |
| Camera starts when the target is resolved | PASS as code | `ask` calls `applyEffect` before any playback. Play is a separate button. Asset intents set presentation `floor`, so the 3D stage stays mounted. Not watched in WebGL |
| Interrupt playback | PASS as unit | A new question bumps the playback token. An old end does not stop the new token. The dock also calls `speechSynthesis.cancel` before the next question or recording |
| Tamil, English, code switching, fallback speech, captions | PASS as unit | `en-IN` and `ta-IN` stay native codes. The code-switched attention phrases match. `as-IN` plans `bn-IN` and says Studio translate was not called. `or-IN` is outside the registry and plans `en-IN`. The caption is the English answer. Browser speech was not heard |
| No persisted audio and no autoplay | PASS as code | Chunks are cleared. Nothing is written to storage. Play does not run by itself |
| Unauthorized operation writes nothing | PASS | “Create a rule” and the other refusal phrases leave `writes` empty and do not set a link. “Prepare a draft” only links to `/overview#quick-voice-input` |
| Real speech round trip | NOT RUN | `has_live_sarvam_key` is false: a key is present in the process environment and is not a placeholder, but `DEMO_MOCK_AI` is unset and `demo_mock_ai` defaults to true. No request was sent. The dock does not call Studio speech or `POST /v1/enterprise/ai/voice/command`. Voice stays partial (G25) |
| Empty, loading, unavailable, offline, stale | PASS as unit | An empty asset list names the connect link and says the question did not connect a source. A loading or unavailable incident list is not zero and does not name a machine. An offline graph is not an empty dependency set. A mismatched organisation drops the answer |
| Classic path stays quiet | PASS as code | `spatial=0` does not import `FactoryPreview`. `factory/page.tsx` does not mention `VoiceDock`. The dock does not fetch. Existing preview, floor, and focus scans still pass |
| Isolated tests | PASS | 123 passed, 0 failed, from `frontend`. 15 are voice tests. The previous focus, floor, preview, display, hero, ops, and language tests still pass |
| Typecheck | PASS | `npx tsc --noEmit` exit 0 |
| Production build | PASS | `npm run build` exit 0. Compiled successfully. 29 static pages. `/factory` first-load JS 440 kB |
| Protected paths | PASS | No phase-authored diff under backend, workers, edge, contracts, db, `frontend/package.json`, `frontend/package-lock.json`, `layout.tsx`, or `EnterpriseShell.tsx` |
| Signed-in click-through, ribbon height, and viewport screenshots | NOT RUN | `SessionGate` still requires an account. This phase did not create one. `--sp-chrome-offset` is still the Phase 03 estimate (G15). Headless Chrome reached “Created TensorFlow Lite XNNPACK delegate for CPU” and did not write a PNG within 40 seconds |

### Commit and files

- Starting commit: `16de438584f1f1786fe382f42bc072ad5594c7ef` (Phase 05). The Phase 05 section below was written before that commit and still names `4dbbb9a`
- HEAD at handoff: `16de438584f1f1786fe382f42bc072ad5594c7ef`. This phase did not commit or push
- Branch: `main`
- Working tree was clean at the start

New files:

- `frontend/src/lib/spatial/voice.ts` — phrase matcher, session, and factory adapter. No fetch, microphone, or speech synthesis
- `frontend/src/lib/spatial/voice.test.ts` — `node:test`
- `frontend/src/components/spatial/VoiceDock.tsx` — typed dock. Microphone only from the button. Clip discarded
- `docs/revamp/evidence/phase-06/answers.html` — composer fixture, not the signed-in page
- `docs/revamp/evidence/phase-06/answers.json` — the same sentences

Integration edits:

- `frontend/src/components/spatial/FactoryPreview.tsx` — builds the voice world from machines already loaded, remounts the dock on organisation, user, and role, and renders it under the stage. `choosePresentation` leaves Advanced so a focus can show the floor. No new fetch and no second keydown listener
- `frontend/src/components/spatial/spatial.module.css` — in-flow dock, 680 px max width, safe-area inset, warning border on the recording line. No new stacking value
- `docs/revamp/PREVIEW.md`, `docs/revamp/GAPS.md` — Phase 06 behavior and G25

`factory/page.tsx`, `layout.tsx`, `EnterpriseShell.tsx`, and `twinApi.ts` were not edited.

Protected paths with phase-authored changes: none.

### Routes and contracts

No route was added or renamed. `/factory?spatial=1` is still the only preview entry. Classic remains the default.

The dock reads the factory list the page already loaded. It does not call `/v1/enterprise/live/*`, `fetchMachines`, `fetchKnowledgeGraph`, or `fetchBlastRadius`. It does not call `POST /api/voice/transcribe-audio`, `POST /api/voice/speak`, or `POST /v1/enterprise/ai/voice/command`. A Home reading is not a factory mesh. The machine-twin link does not gain an id. “Prepare a draft” navigates to the existing overview voice field and does not post.

Transcription provider for this dock is `unavailable`. Optional playback provider is `browser` or `unavailable`. It is not `sarvam_bulbul_live` and not `browser_tts_fallback` from Studio, because Studio speak was not called.

### Tests and commands

Environment: Node v24.24.0, repo `/tmp/kriyant-spatial`, `TMPDIR=/tmp`, `NPM_CONFIG_CACHE=/tmp/npm-cache`. No production database and no signed-in session. The Sarvam key was not printed and no speech HTTP call was made. Backend pytest was not run.

| Command | Result |
| --- | --- |
| `node --experimental-strip-types --test src/lib/spatial/voice.test.ts src/lib/spatial/focus.test.ts src/lib/spatial/hero.test.ts src/lib/spatial/floor.test.ts src/lib/spatial/preview.test.ts src/lib/spatial/display.test.ts src/lib/ops/*.test.ts src/lib/languages.test.ts` from `frontend` | Exit 0. 123 passed, 0 failed |
| `npx tsc --noEmit` from `frontend` | Exit 0 |
| `npm run build` from `frontend` | Exit 0. Compiled successfully. 29 static pages. `/factory` first-load JS 440 kB |

### Evidence

`docs/revamp/evidence/phase-06/answers.json` is the composer output for this fixture. The current-sample sentence is “M-12 is at 6.5 mm/s, below its 7.5 mm/s limit. Sample time 2026-06-15T12:00:00.000Z.” The factory-adapter sentence says the 6.5 mm/s value is on record, with no sample time and no approved limit. Ambiguous “press” names M-12 · Hydraulic press and PRS-2 · Press 2 and does not focus. “Create a rule” writes nothing. Assamese playback is planned as `bn-IN`. Tamil stays `ta-IN`. `answers.html` is that fixture in a dark page. It is not the Next app and it has no enterprise ribbon.

Headless Chrome was started three times for 1440×900, 1280×720, 768×1024, 390×844, and a 720×450 scale-2 stand-in. Each run logged the TensorFlow Lite delegate line and did not write a PNG. The last attempt exited 124 after 40 seconds. Those screenshots are not in the tree.

### Unresolved risks

- G23, G24, and G25 remain. A signed-in factory answer cannot state a current reading, an approved limit, a part, or a real transcript.
- The dock’s playback was not heard. A browser without `speechSynthesis` keeps the caption and reports playback unavailable. That branch was unit-tested, not clicked.
- Ribbon height is still the Phase 03 CSS estimate (G15).
- List and Dependencies still unmount the floor stage. A question sets presentation to `floor` so the camera can mount. The dependencies themselves are named in the answer, not drawn as a blast-radius score.
- Phase 05 said not to start this phase until G23 and G24 existed. This run was ordered explicitly. Those gaps were not invented around.

### Rollback

Restore `FactoryPreview.tsx` and `spatial.module.css` from `16de438` and delete `frontend/src/lib/spatial/voice.ts`, `frontend/src/lib/spatial/voice.test.ts`, `frontend/src/components/spatial/VoiceDock.tsx`, and `docs/revamp/evidence/phase-06/`. `spatial=0` or Classic view leaves the original factory page and does not load the dock. No server data is written by a question.

### Next dependency

Do not start Phase 07 from this handoff. A later spoken or replay surface still needs a verified part map (G23), a factory sample time plus an approved limit that is not `proposed_limit` (G24), and a factory speech contract that is not Studio transcribe or the workflow compiler (G25). Ribbon measurement remains G15.


## Phase 05 — Focus a machine and explain its evidence

**Result: PARTIAL.** The opt-in floor can frame a selected asset, move the camera along a cleared arc, and open a read-only evidence sheet. Isolated tests, `tsc --noEmit`, and `npm run build` passed. Headless Chrome captured the four evidence conditions from the composer. The signed-in `/factory` page was not opened. A live factory machine still cannot show a fresh normal reading or a verified part (G23, G24).

| Gate | State | Why |
| --- | --- | --- |
| Line, selected, inspecting, line | PASS as unit and code | `syncFocus` stores the prior pose, filters, and focus id. 600 ms transition. Reduced motion snaps. Drag, Escape, and a second selection cancel the in-flight pose and keep the asset. The stage restarts the same flight without putting the camera back at the start. Not clicked in the signed-in app |
| Frame the asset beside the sheet | PASS as code | The sheet is a 340–400 px column, or a following block below 1100 px. The stage measures that remaining rect and frames the asset there. `frameSelectedPose` still offsets when a caller passes an overlay size. The CSS column is not an overlay, so the floor passes edge `none` |
| Quiet x-ray on the selected mesh only | PASS as code | Inspection clones `MeshStandardMaterial` per mesh, stores `baseMaterial`, and assigns it back on leave. Neighbours fade. Lamps stay shared. Reduced detail uses the existing outline and does not clone. No WebGL screenshot of the treatment in this phase |
| Evidence order and the four conditions | PASS as unit and fixture | Normal, warning, disconnected, and unknown are distinct. 6.5 against a 7.5 limit stays normal. Disconnected and untimed numbers are last known. An open incident does not name a part. Shots: `docs/revamp/evidence/phase-05/`. These shots are the composer, not the signed-in page |
| Factory record stays unknown | PASS | `panelFromFactory` ignores coerced status, `warnLimit`, `trend`, and `HH:MM` history. It does not copy `lastSeen` onto the signal. See G24 |
| Pin policy | PASS | A verified part is highlighted only when the caller supplies one. Schematic `sensor_pins` say illustrative and the whole asset stays highlighted. No such verified map exists. See G23 |
| Dependency impact is independent | PASS as unit and wiring | The page calls existing `fetchBlastRadius` only after the sheet asks. It does not set `blastAssetId`. Non-live or error is unavailable. Downstream rows are possible impact. Severity, exposure, and hours are not shown. A stale ticket is dropped. Not called against a live workspace |
| Rapid A, B, then A | PASS as unit | One listener. Delayed A and B responses are dropped. The applied body is the last A. The sheet's machine text comes from the current selection, not from that response |
| Return restores camera and focus | PASS for the mounted floor. List and Dependencies drop the pose | Clearing the selection restores the stored line pose while the floor stage stays mounted, and focuses the stored control or `#spatial-floor-stage`. List and Dependencies unmount the stage, so that exact pose is gone until the next fit. Presentation is still restored |
| Detail destination unchanged | PASS | The action href is `/machine-twin` with no asset query. The page does not read an id |
| Classic path stays quiet | PASS as code | `spatial=0` does not mount `FactoryPreview`. No spatial impact fetch, no focus animation, no extra keydown listener. The classic blast button still owns `blastAssetId`. The existing preview tests cover the import boundary |
| Isolated tests | PASS | 108 passed, 0 failed, from `frontend`. 12 are focus tests. The previous floor, preview, display, hero, ops, and language tests still pass |
| Typecheck | PASS | `npx tsc --noEmit` exit 0. `allowImportingTsExtensions` was added because `focus.ts` imports `.ts` files for `node --experimental-strip-types` |
| Production build | PASS | `npm run build` exit 0. Compiled successfully. 29 static pages. `/factory` first-load JS 440 kB |
| Protected paths | PASS | No phase-authored diff under backend, workers, edge, contracts, db, `frontend/package.json`, `frontend/package-lock.json`, `layout.tsx`, or `EnterpriseShell.tsx` |
| Signed-in click-through and ribbon height | NOT RUN | `SessionGate` still requires an account. This phase did not create one. `--sp-chrome-offset` is still the Phase 03 estimate, not a measurement of `.kr-header` (G15) |

### Commit and files

- Starting commit: `4dbbb9aafdbc2438ef767a4dad1ee1ce5607813e` (`feat(spatial): Phase 04…`). The Phase 04 section below was written before that commit and still names `6d4b0a17`
- HEAD at handoff: `4dbbb9aafdbc2438ef767a4dad1ee1ce5607813e`. This phase did not commit or push
- Branch: `main`
- Working tree was clean at the start

New files:

- `frontend/src/lib/spatial/focus.ts` — pose, pin, treatment plan, evidence panel, impact race. No fetch and no Three.js
- `frontend/src/lib/spatial/focus.test.ts` — `node:test`
- `frontend/src/components/spatial/EvidenceInspector.tsx` — read-only sheet body
- `docs/revamp/evidence/phase-05/conditions.html`
- `docs/revamp/evidence/phase-05/warning-mobile.html`
- `docs/revamp/evidence/phase-05/conditions-1440x900.png`
- `docs/revamp/evidence/phase-05/conditions-1440-full.png`
- `docs/revamp/evidence/phase-05/conditions-1280x720.png`
- `docs/revamp/evidence/phase-05/conditions-768x1024.png`
- `docs/revamp/evidence/phase-05/warning-390x844.png`
- `docs/revamp/evidence/phase-05/conditions-720x450-zoom-standin.png`

Integration edits:

- `frontend/src/app/factory/page.tsx` — passes a slim machine record (no archetype, status, or position) and a generation-guarded `fetchBlastRadius` that does not set `blastAssetId`. Incident rows also carry `title` when the fetch included one
- `frontend/src/components/spatial/SpatialPreviewSlot.tsx` — forwards those props. The preview chunk is still imported only after the flag is on
- `frontend/src/components/spatial/FactoryPreview.tsx` — sheet body is the evidence inspector. One `keydown` listener, and only while the sheet is open
- `frontend/src/components/spatial/SpatialFloor.tsx` — samples the focus pose. Stage Escape cancels a move without a second window listener
- `frontend/src/components/spatial/stageScene.ts` — per-mesh material clones for inspection. Shared materials are assigned back, not edited
- `frontend/src/components/spatial/spatial.module.css` — evidence type and a scrolling sheet. No new stacking value above 2
- `frontend/src/lib/spatial/floor.ts` — optional incident `text`
- `frontend/tsconfig.json` — `allowImportingTsExtensions` with the existing `noEmit`
- `docs/revamp/PREVIEW.md`, `docs/revamp/GAPS.md` — Phase 05 behavior, G23, and G24

`layout.tsx`, `EnterpriseShell.tsx`, `twinApi.ts`, and `Factory3DCanvas.tsx` were not edited.

Protected paths with phase-authored changes: none.

### Routes and contracts

No route was added or renamed. `/factory?spatial=1` is still the only preview entry. Classic remains the default.

The evidence sheet reads machines the factory page already loaded. It does not call `/v1/enterprise/live/*`. Impact uses the existing `GET /v1/enterprise/graph/impact/{id}` client. A Home reading is not a factory mesh. The machine-twin link does not gain an id.

### Tests and commands

Environment: Node v24.24.0, repo `/tmp/kriyant-spatial`, `TMPDIR=/tmp`, `NPM_CONFIG_CACHE=/tmp/npm-cache`. No production database, credential, or signed-in session. Headless Chrome wrote the fixture shots from `conditions.html`. That file is not the Next app.

| Command | Result |
| --- | --- |
| `node --experimental-strip-types --test src/lib/spatial/focus.test.ts src/lib/spatial/hero.test.ts src/lib/spatial/floor.test.ts src/lib/spatial/preview.test.ts src/lib/spatial/display.test.ts src/lib/ops/*.test.ts src/lib/languages.test.ts` from `frontend` | Exit 0. 108 passed, 0 failed |
| `npx tsc --noEmit` from `frontend` | Exit 0 |
| `npm run build` from `frontend` | Exit 0. Compiled successfully. 29 static pages. `/factory` first-load JS 440 kB |

Backend pytest was not run.

### Evidence

`docs/revamp/evidence/phase-05/conditions-1440x900.png` shows normal, warning, disconnected, and unknown from the same composer the sheet uses. `conditions-1440-full.png` is the same fixture at 1440×1680 so the detail link and the illustrative pin are in frame. `warning-390x844.png` is the warning card alone. `conditions-768x1024.png` and `conditions-1280x720.png` reflow the same HTML. `conditions-720x450-zoom-standin.png` is a 720×450 viewport at device scale 2, not a 200% zoom of the Next page. The page has no enterprise ribbon.

### Unresolved risks

- G23 and G24 remain. A signed-in factory asset is inspected as unknown, with the whole mesh highlighted, unless an open incident makes it a warning or the fetch is offline.
- The camera pose is kept only while the floor stage stays mounted. List, Dependencies, and Advanced unmount it.
- Ribbon height is still the Phase 03 CSS estimate (G15).
- The x-ray treatment was not rendered in WebGL in this phase. The unit test checks that the stage clones materials and that the mount effect does not depend on `selectedId`.

### Rollback

Restore the integration files listed above from `4dbbb9aa` and delete `frontend/src/lib/spatial/focus.ts`, `frontend/src/lib/spatial/focus.test.ts`, `frontend/src/components/spatial/EvidenceInspector.tsx`, and `docs/revamp/evidence/phase-05/`. `spatial=0` or Classic view leaves the original factory page. No server data is written by selecting an asset or opening the sheet.

### Next dependency

Do not start Phase 06 from this handoff. A later spoken or replay surface still needs a verified part map (G23) and a factory sample time plus an approved limit that is not `proposed_limit` (G24). Ribbon measurement remains G15.

## Phase 04 — Make one production line visually convincing

**Result: PARTIAL.** The reviewed hydraulic-press silhouette, feeder, and conveyor render in the opt-in floor, with the Phase 03 block kept when no class is declared. Isolated tests, `tsc --noEmit`, and `npm run build` passed on the final tree. Headless Chrome exercised the stage module, including 10 create/dispose cycles. The signed-in `/factory` page was not opened, and the live factory client still cannot declare a class (G22), so a signed-in plant does not show this press.

| Gate | State | Why |
| --- | --- | --- |
| Pilot class is a real fixture class | PASS | Automotive simulator manifest: `PRS-1` hydraulic press, `FDR-1` feeder, `CNV-1` conveyor. `AX2` unclassified stays a schematic block. The press recipe does not add a robot, reel, feeder, or conveyor. No Blender binary and no downloaded GLB |
| Live factory does not invent a press | PASS | `factory/page.tsx` passes `classSource: "unavailable"` and `declaredClass: null`. It does not read `MachineAsset.archetype`. See G22. A valid `geometrySpec` can still draw as Generated |
| Geometry identity is separate from signals | PASS | The stage effect depends on placement, theme, detail, model stamp, and WebGL failure. It does not depend on `selectedId`. `renderChange` tests cover rebuild, material, and none. The lamp color changes in the existing frame |
| Cache, disposal, and 10 transitions | PASS | Shared geometries are keyed by model, revision, and part size. `kriyant.generated` and any other id are not stored. Ten `mountStage` calls in headless Chrome left `canvases=0` and ledger `0`. See `docs/revamp/evidence/phase-04/cycles.txt` |
| Triangle and byte budgets | PASS as measured for buffers. Compressed file not measured | Three r188 index counts: schematic block 26 triangles; full press 742 triangles and 46,820 uncompressed buffer bytes; reduced press 362; declared feeder+press+conveyor line 1,058 triangles and 67,148 bytes. Design caps are 150,000 triangles and 3 MB compressed. There is no GLB, so the 3 MB figure is not a file measurement |
| Same asset id across schematic and family | PASS | Tests keep `PRS-1` on both tiers. The before/after fixture shots label the same Feeder, Hydraulic press, and Conveyor, with the press selected |
| Camera, pause, and pixel cap | PASS as code and unit | `cameraClipping` stays finite with near below far. Pixel ratio caps at 1.5, or 1 in reduced detail. `shouldDraw` is false when hidden, off screen, or after context loss. The shots are not sliced through the machines |
| Disconnected equipment is not shown as running | PASS | An unplaced asset is not drawn. `runningAppearance` is always false. Family and generated motion stay `static`. The press lamp is attention, not a running motor |
| List stays usable without WebGL | PASS as code | Context loss or a failed renderer sets the stage failed, shows the asset list (including on desktop), and offers retry without a factory refetch. Not clicked in the signed-in app |
| Fixed-camera comparisons | PASS as a fixture, not the app | `docs/revamp/evidence/phase-04/`. Headless Chrome SwiftShader called the transpiled `mountStage`. The page has no enterprise ribbon. `after-720x450-zoom-standin.png` is a 720×450 viewport, not a 200% zoom of the Next page |
| Isolated tests | PASS | 96 passed, 0 failed, from `frontend`. 18 are new hero tests. The previous floor, preview, display, ops, and language tests still pass |
| Typecheck | PASS | `npx tsc --noEmit` exit 0 |
| Production build | PASS | `npm run build` exit 0. `/factory` stays static. First-load JS for `/factory` is 432 kB |
| Protected paths | PASS | No phase-authored diff under backend, workers, edge, contracts, db, `frontend/package.json`, `frontend/package-lock.json`, `layout.tsx`, or `EnterpriseShell.tsx` |
| Signed-in click-through and ribbon height | NOT RUN | `SessionGate` still requires an account. This phase did not create one. `--sp-chrome-offset` is still the Phase 03 estimate, not a measurement of `.kr-header` (G15) |

### Commit and files

- Starting commit: `6d4b0a17c2f4ceba38955e3976122e54507f5ded` (`feat(spatial): Phase 03 - spatial factory floor workspace on /factory preview`)
- HEAD at handoff: `6d4b0a17c2f4ceba38955e3976122e54507f5ded`. This phase did not commit or push
- Branch: `main`
- Working tree was clean at the start

New files:

- `frontend/src/lib/spatial/hero.ts` — tier policy, family recipes, generated-spec validation, geometry cache, canvas ledger. No Three.js and no fetch
- `frontend/src/lib/spatial/hero.test.ts` — `node:test`
- `frontend/src/components/spatial/stageScene.ts` — one WebGL renderer. No texture loader, no glTF loader, no animation clock
- `docs/revamp/evidence/phase-04/measurements.json`
- `docs/revamp/evidence/phase-04/cycles.txt`
- `docs/revamp/evidence/phase-04/before-1440x900.png`
- `docs/revamp/evidence/phase-04/after-1440x900.png`
- `docs/revamp/evidence/phase-04/after-1440x900-light.png`
- `docs/revamp/evidence/phase-04/after-390x844.png`
- `docs/revamp/evidence/phase-04/after-768x1024.png`
- `docs/revamp/evidence/phase-04/after-1280x720.png`
- `docs/revamp/evidence/phase-04/after-720x450-zoom-standin.png`

Integration edits:

- `frontend/src/app/factory/page.tsx` — adds `declaredClass: null`, `classSource: "unavailable"`, and `generatedSpec: machine.geometrySpec ?? null` on the floor asset. Does not read `archetype`. No new fetch
- `frontend/src/lib/spatial/floor.ts` — optional `declaredClass`, `classSource`, and `generatedSpec` on `FloorAssetInput`. Layout behavior is unchanged
- `frontend/src/components/spatial/SpatialFloor.tsx` — the inline box renderer moved to `mountStage`. Detail toggle, WebGL retry, and tier caption were added. The list is shown when the stage fails
- `frontend/src/components/spatial/spatial.module.css` — tool row, stage fallback, and desktop list when the stage has failed
- `docs/revamp/PREVIEW.md`, `docs/revamp/GAPS.md` — Phase 04 behavior and G22

`Factory3DCanvas`, `DynamicMeshBuilder`, `press.ts`, `twinApi.ts`, `layout.tsx`, and `EnterpriseShell.tsx` were not edited.

Protected paths with phase-authored changes: none.

### Routes and contracts

No route was added or renamed. `/factory?spatial=1` is still the only preview entry. Classic remains the default.

The stage does not call `fetchMachines`, `fetchKnowledgeGraph`, `fetchBlastRadius`, or `/v1/enterprise/live/*`. It draws assets the factory page already loaded. A Home reading is not a factory mesh.

Tier order is verified asset, reviewed family, validated generated geometry, schematic, then list. There is no verified asset file in this checkout, so that tier is never selected. The reviewed silhouette id is `kriyant.family.hydraulic-press.m12`, revision 1, metres, Y-up, base-center origin. Feeder and conveyor have their own family ids. The same asset id is used for hits on every tier.

### Tests and commands

Environment: Node v24.24.0, repo `/tmp/kriyant-spatial`, `TMPDIR=/tmp`, `NPM_CONFIG_CACHE=/tmp/npm-cache`. No production database, credential, or signed-in session. Headless Chrome used SwiftShader against `http://127.0.0.1:8891/`, a fixture server of the transpiled stage. That server is not the Next app. `command -v blender` found nothing.

| Command | Result |
| --- | --- |
| `node --experimental-strip-types --test src/lib/spatial/hero.test.ts src/lib/spatial/floor.test.ts src/lib/spatial/preview.test.ts src/lib/spatial/display.test.ts src/lib/ops/*.test.ts src/lib/languages.test.ts` from `frontend` | Exit 0. 96 passed, 0 failed |
| `npx tsc --noEmit` from `frontend` | Exit 0 |
| `npm run build` from `frontend` | Exit 0. Compiled successfully. 29 static pages. `/factory` first-load JS 432 kB |

Backend pytest was not run.

### Evidence

Fixture screenshots, not the signed-in product and not a GPU timing of the React tree:

- `before-1440x900.png` — three schematic blocks at the same illustrative positions. The press block is selected. The caption says they are not presses
- `after-1440x900.png` and `after-1440x900-light.png` — declared feeder, hydraulic press, and conveyor. Teal selection cage. Hazard paint on the plinth. Fit and Reduced detail are on screen
- `after-390x844.png`, `after-768x1024.png`, `after-1280x720.png`, `after-720x450-zoom-standin.png` — the same declared line at the other requested viewports
- `measurements.json` — triangle counts and uncompressed buffer bytes
- `cycles.txt` — `canvases=0 ledger=0` after 10 mounted stages

Picture 01 remains a quality target. These shots do not copy its ribbon, ruler, voice dock, running count, or coil reel. The real ribbon stays in `EnterpriseRibbon`. Its pixel height is still unmeasured (G15).

### Unresolved risks

- G15 ribbon height and G16 terracotta `--accent` remain. The 3D selection cage uses `#006e65`
- G20 and G21 remain. Illustrative coordinates are still not a survey. A signal on file is still not a running motor
- G22: the live floor cannot show the reviewed press until a raw class exists. A stored `geometry_spec` may show a generated assembly instead, labeled Generated
- `fetchIncidents` can still coerce a missing status to `open`. That client was not changed
- `loadData` can still apply a slower response after a fast organisation change. That race was already in the factory page
- The family meshes are procedural primitives. They are not a surveyed CAD model. Reduced detail drops the full-only parts, including the hazard stripes
- No compressed hero file was produced, so the 3 MB design target is unmet as a measurement and unused as a download

### Rollback

Restore `frontend/src/app/factory/page.tsx`, `SpatialFloor.tsx`, `spatial.module.css`, and `floor.ts` from `6d4b0a17`. Remove `hero.ts`, `hero.test.ts`, `stageScene.ts`, and `docs/revamp/evidence/phase-04/`. Set `spatial=0` or use Classic view. No server data is written by the stage.

### Next dependency

Phase 05 is not started. It must not infer a failing part from vibration, and it must not treat this illustrative press as a surveyed machine or as a connected motor. A live reviewed press still depends on a class field the factory client does not invent (G22).

## Phase 03 — Factory graph as a spatial workspace

**Result: PARTIAL.** The preview floor, list, and dependency presentations are in the working tree. Isolated tests, `tsc --noEmit`, and `npm run build` passed. Classic stays the default. No signed-in browser session was available, so ribbon pixels, keyboard click-through, and live `/factory` screenshots were not run. Those gates stay open.

| Gate | State | Why |
| --- | --- | --- |
| Floor is the default preview presentation | PASS as code | `FactoryPreview` starts on `floor`. Floor, List, and Dependencies are the upper-right selector. Advanced remounts the existing factory canvases and hides the spatial floor, so two floor scenes are not mounted together. Not clicked in a browser |
| Title, source, and updated time | PASS as code | Upper left uses the organisation name, `lineHeading` from line labels, `SourceLabel`, and `EvidenceTime` from the latest parsed `lastSeen`. A placeholder such as `Synced` is not an evidence time |
| Active incidents and unavailable machines are derived | PASS | `floorCensus` counts assets whose signal is not `present`, and counts only `open` or `acknowledged` incident rows whose `assetId` is in the current list. `loading` and `unavailable` are not rendered as zero. The copy does not say running. Fixture inputs produced `5 assets · 3 no signal · 1 active incident` |
| Verified coordinates, otherwise illustrative placement | PASS | `layoutFloor` keeps a finite surveyed point and does not draw `contains` or `requires_part` as flow lines. Disconnected assets stay unplaced. Cycles, parallel lanes, and 1, 4, 25, and 100 assets are tested. The factory page passes `verified: null` for every asset (G21) |
| Camera fits on first entry or Fit only | PASS as code | `cameraDecision` fits when the scope key changes or Fit is pressed. The scene effect depends on the position signature, theme, and WebGL failure, not on a telemetry render. A later pass with the same positions does not write a new pose. Not observed against a live socket |
| One selection, including back and forward | PASS as code and unit | Mesh, label, list row, and machine graph node call `selectMachine`. While preview is on, a user change pushes `?asset=` and leaves other query parameters and the hash. Popstate and an unchanged id do not write history. A missing id uses `replaceState` and returns to the line. Not exercised with browser back/forward |
| Labels, collision, and keyboard order | PASS as code and unit | `placeLabels` keeps the selected label, hides the overlapping one, and still returns every id. Arrow keys use `selectionStep` on the same id order as the list. The full list is the List presentation, and below 768 px the floor also shows that list. Not pressed on a keyboard in the app |
| Empty, failed, and demo states | PASS as code and unit | No assets and a live fetch link to `/?view=connect`, or `/?view=new` when there is no organisation. A failed fetch offers retry and does not add machines. `demo={false}` because the normalized twin list has no demo flag (G21) |
| A site with no geometry stays usable | PASS as code | Zero placed assets skip WebGL and keep the list. One disconnected asset is unplaced. WebGL context loss leaves the list |
| Picture 01 screenshots | PARTIAL | Signed-in `/factory` was not opened. `SessionGate` requires an account, and this phase did not create one. Headless Chrome captured a local fixture that runs `layoutFloor`, `cameraOffset`, and the same block/outline drawing. Files are under `docs/revamp/evidence/phase-03/`. The fixture is not the app, has no enterprise ribbon, and does not run label collision |
| Isolated tests | PASS | 78 passed, 0 failed. 15 are floor tests, including evidence-time parity with `readEvidenceTime`. 12 are the Phase 02 preview tests. 16 are the Phase 01 display tests. 35 are the existing ops and language tests |
| Typecheck | PASS | `npx tsc --noEmit` exit 0 after `npm run build` |
| Production build | PASS | `npm run build` exit 0. Compiled successfully. 29 static pages. `/factory` remains static. First-load JS for `/factory` is 432 kB. The preview chunk is `9186.71cc322c859f0a04.js` plus `static/css/465d4fa7b03666b5.css` |
| Protected paths | PASS | No phase-authored diff under backend, workers, edge, contracts, db, `frontend/package.json`, `frontend/package-lock.json`, `layout.tsx`, or `EnterpriseShell.tsx` |
| Browser click-through and ribbon height | NOT RUN | Phase 00 blockers remain. `--sp-chrome-offset` is 240 px, 280 px below 1100 px, and 360 px below 768 px. That is a CSS estimate, not a measurement of `.kr-header` |

### Commit and files

- Starting commit: `64f6e8ee6020ae610f14baee0a67981531ff8bf5` (`feat(spatial): Phase 02`)
- HEAD at handoff: `64f6e8ee6020ae610f14baee0a67981531ff8bf5`. This phase did not commit or push
- Branch: `main`

New files:

- `frontend/src/lib/spatial/floor.ts` — placement, selection history, camera pose, labels, census. No fetch and no Three.js
- `frontend/src/lib/spatial/floor.test.ts` — `node:test`
- `frontend/src/components/spatial/SpatialFloor.tsx` — floor, list, and dependency presentations
- `docs/revamp/evidence/phase-03/fixture-1440x900.png`
- `docs/revamp/evidence/phase-03/fixture-390x844.png`
- `docs/revamp/evidence/phase-03/fixture-1280x720.png`
- `docs/revamp/evidence/phase-03/fixture-768x1024.png`
- `docs/revamp/evidence/phase-03/fixture-720x450-zoom-standin.png` — CSS viewport 720×450, a stand-in for 200% zoom of 1440×900. Not a zoom of the signed-in app

Integration edits:

- `frontend/src/app/factory/page.tsx` — passes the machines and graph already loaded by `loadData` into the preview slot. `verified` is null. `warning` is false. `demo` is false. While preview is on, one `fetchIncidents` runs when preview turns on and again when `loadData` finishes. Classic mode does not call it. `selectMachine` is the only history writer, and only while preview is on. Classic still assigns the first machine when the previous id is absent and preview is off.
- `frontend/src/components/spatial/FactoryPreview.tsx` — floor header and presentation switch. Advanced renders the existing page children. The spatial floor is unmounted in that mode.
- `frontend/src/components/spatial/SpatialPreviewSlot.tsx` — passes the floor props. `if (!enabled)` still returns the classic children before the preview chunk is used.
- `frontend/src/components/spatial/spatial.module.css` — floor layout. New stacking values are 0 and 1. Breakpoints stay 1099 px and 767 px.
- `docs/revamp/PREVIEW.md`, `docs/revamp/ROUTES.md`, `docs/revamp/GAPS.md` — Phase 03 behavior, the `asset` query, and G21.

`Factory3DCanvas`, `KnowledgeGraphCanvas`, `DynamicMeshBuilder`, and `twinApi.ts` were not edited. The classic canvas API is unchanged.

Protected paths with phase-authored changes: none.

### Routes and contracts

No route was added or renamed. `/factory?spatial=1` still only enables the session preview. While that preview is on, `?asset=<id>` records the selected machine. Details are in `PREVIEW.md` and `ROUTES.md`.

Factory reads stay `fetchMachines`, `fetchKnowledgeGraph`, and `fetchBlastRadius`. The preview adds `fetchIncidents` (`GET /v1/enterprise/incidents`) only while it is on. There is no interval. A thrown request is shown as incidents unavailable. The floor does not read `/v1/enterprise/live/*` and does not treat a Home reading as a factory mesh.

`MachineAsset.position`, `status`, and `archetype` are not placement or health. A mint mark means a timestamped sample with history is on file. It does not mean the motor is running. An incident mark comes only from an open or acknowledged incident row for that asset id.

The camera eye is `cameraOffset`: yaw 0 and pitch 0 sit on +z, and `lookAt` faces the target. Drag and Fit change that same pose. The animation loop does not call `onSelect`.

### Tests and commands

Environment: Node v24.24.0, repo `/tmp/kriyant-spatial`, `TMPDIR=/tmp`, `NPM_CONFIG_CACHE=/tmp/npm-cache`. No production database, credential, or signed-in session. Headless Chrome was used only against `http://127.0.0.1:8877/`, a fixture server in `/tmp/phase03-fixture`. That server is not the Next app.

| Command | Result |
| --- | --- |
| `node --experimental-strip-types --test src/lib/spatial/floor.test.ts src/lib/spatial/preview.test.ts src/lib/spatial/display.test.ts src/lib/ops/*.test.ts src/lib/languages.test.ts` from `frontend` | Exit 0. 78 passed, 0 failed. Duration about 357 ms |
| `npx tsc --noEmit` from `frontend`, after `npm run build` | Exit 0 |
| `npm run build` from `frontend` | Exit 0. Compiled successfully in about 4.3 s. 29/29 static pages. `/factory` first-load JS 432 kB |

Backend pytest, IT discover, and signed-in browser checks were not run.

### Evidence

Fixture screenshots, not the signed-in product:

- `docs/revamp/evidence/phase-03/fixture-1440x900.png` — four illustrative blocks, teal outline on Press only, flow line along `feeds`, labels for signal and incident, Fit and the illustrative caption. Loose crate is not drawn.
- `docs/revamp/evidence/phase-03/fixture-390x844.png` — same line, with the asset list under the stage and Press selected.
- `docs/revamp/evidence/phase-03/fixture-1280x720.png`, `fixture-768x1024.png`, and `fixture-720x450-zoom-standin.png` — the other requested viewports of that same fixture.

Picture 01 still shows a concept ribbon, a metre ruler, a voice dock, glow on the press, and a "running" count. This phase does not copy those. The real ribbon stays in `EnterpriseRibbon`. Its pixel height is still unmeasured (G15).

### Unresolved risks

- G15 ribbon height and G16 terracotta `--accent` remain. Selection uses `#006e65`, not `--accent`.
- G20 and G21: there is still no surveyed coordinate on the normalized machine, so a live plant is illustrative until a survey exists.
- `fetchIncidents` can coerce a missing status to `open` before this phase sees the row. That client was not changed.
- Label collision, focus, and 200% zoom were not measured inside the Next page.
- `loadData` can still apply a slower response after a fast organisation change. That race was already in the factory page. The incident effect drops a cancelled response. Organisation changes still remount `main` from the shell.

### Rollback

Restore `frontend/src/app/factory/page.tsx`, `FactoryPreview.tsx`, `SpatialPreviewSlot.tsx`, and `spatial.module.css` from `64f6e8ee`. Remove `SpatialFloor.tsx`, `floor.ts`, `floor.test.ts`, and `docs/revamp/evidence/phase-03/`. Set `spatial=0` or use Classic view. No server data is written by the floor.

### Next dependency

Phase 04 is not started. It can use the scoped `asset` selection from this floor. It must not treat an illustrative block as a surveyed part, and it must not infer a failing component from vibration alone.

## Phase 02 — Reversible design layer inside EnterpriseShell

**Result: PARTIAL.** The opt-in preview switch, scoped frame, and factory mount are in the working tree. Unit tests, `tsc --noEmit`, and `npm run build` passed. Classic stays the default. No browser session was available, so overflow, focus, ribbon height, and click-through were not measured. Those gates stay open. Phase 03 is recorded above. This section is the Phase 02 handoff and was not rewritten.

| Gate | State | Why |
| --- | --- | --- |
| Classic `/factory` after a reload with no stored flag | PASS as code | Fresh `sessionStorage` and any value other than `"1"` stay classic. `shouldMountFactoryPreview` is true only for pathname `/factory` and preference `preview`. A browser reload was not performed |
| Enter and exit without data loss | PASS as code | `/factory?spatial=1` and `spatial=0` update the flag and strip only that parameter with `history.replaceState`, keeping `history.state`, other query parameters, and the hash. The factory page does not remount, so its machines, selection, and open forms stay. Not clicked in a browser |
| One header, one main, one account control | PASS as source | `layout.tsx` and `EnterpriseShell` are unchanged. There is one `main` with `key={orgId}`. The frame is a `section`, not a header or a second `main`. The account control is still `AccountMenu`. Not counted in a rendered page |
| No horizontal overflow or focus loss at small sizes | NOT RUN | No browser tool in this session. The CSS uses `min-width: 0`, wrapping, a 44 px control height, and breakpoints at 1099 px and 767 px. That is not a measurement at 390×844, 768×1024, 1280×720, 1440×900, or 200% zoom |
| Switching organisation clears selection immediately | PASS as code and unit | `EnterpriseShell` remounts `main` when `orgId` changes, so factory state starts with an empty `selectedId`. The frame closes the inspector and hides the asset id that was current at the change, including when the id string matches. Not clicked in a browser |
| No second provider, poller, theme control, or factory fetch | PASS | The frame reads `orgId`, `commandOpen`, and `terminalOpen` from the existing provider. It does not call `fetchMachines`, `fetchKnowledgeGraph`, or `fetchBlastRadius`. `loadData` is unchanged. No microphone API |
| Preview chunk stays unloaded while classic | PASS as source and build | `SpatialPreviewSlot` imports `./FactoryPreview` only after `enabled` is true. The production build emits that import as loadable chunk `2000.7be706b5fe0e4d67.js` plus `static/css/9811dd1ff78d6a84.css`. A network trace was not captured |
| Palette, terminal, and microphone do not share a shortcut | PASS | Palette owns Ctrl/Cmd+K. Terminal owns Ctrl/Cmd+`. The microphone chord is null. Spatial registers no global chord. The Escape listener exists only while the inspector is open and does not handle Escape when the account dialog, palette, or terminal is open |
| Isolated tests | PASS | 63 passed, 0 failed. 12 are new preview tests. 16 are the Phase 01 display tests. 35 are the existing ops and language tests |
| Typecheck | PASS | `npx tsc --noEmit` exit 0 after the production build. A run started in parallel with `next build` failed with TS6053 because `.next/types` was missing mid-rebuild. That race is not a product type error |
| Production build | PASS | `npm run build` exit 0. Compiled successfully. 29 static pages. `/factory` is still static. Original App Router paths remain, including `/`, `/factory`, `/machine-twin`, `/overview`, `/ops`, `/incidents`, and `/handover` |
| Protected paths | PASS | No phase-authored diff under backend, workers, edge, contracts, db, `frontend/package.json`, `frontend/package-lock.json`, `layout.tsx`, or `EnterpriseShell.tsx` |
| Browser click-through, ribbon height, IT host | NOT RUN | Phase 00 blockers remain. Ribbon pixel height is still unmeasured |

### Commit and files

- Starting commit: `0605fb0b2e0b052728cbc894fa89b944c2b69038`
- HEAD at handoff: `0605fb0b2e0b052728cbc894fa89b944c2b69038`. This phase did not commit or push
- Branch: `main`

New files:

- `frontend/src/lib/spatial/preview.ts` — session flag, query parsing, focus, escape ownership, evidence time, withheld asset fields
- `frontend/src/lib/spatial/usePreview.tsx` — `PreviewSearchSync`. Renders nothing. No router replace and no shortcut listener
- `frontend/src/lib/spatial/preview.test.ts` — `node:test`
- `frontend/src/components/spatial/StageFrame.tsx`
- `frontend/src/components/spatial/SourceLabel.tsx`
- `frontend/src/components/spatial/StateMarker.tsx`
- `frontend/src/components/spatial/EvidenceTime.tsx`
- `frontend/src/components/spatial/InspectorSheet.tsx`
- `frontend/src/components/spatial/StatusMessage.tsx`
- `frontend/src/components/spatial/InlineRecovery.tsx`
- `frontend/src/components/spatial/FactoryPreview.tsx`
- `frontend/src/components/spatial/SpatialPreviewSlot.tsx`
- `frontend/src/components/spatial/spatial.module.css`
- `docs/revamp/PREVIEW.md`

Integration edits:

- `frontend/src/app/factory/page.tsx` — mounts `PreviewSearchSync` and one `SpatialPreviewSlot` around the existing page. The slot is off until the session flag is on. An empty `selectedId` no longer falls back to `machines[0]` for the aside; `loadData` still assigns the first id when the previous id is absent. Chunk retry only reimports the preview module. `subscribeOrgChanged` still clears blast radius and reloads. It does not clear `selectedId`, because that event also fires for a role change. Organisation changes clear selection through the shell remount.
- `frontend/src/components/Session.tsx` — `clearPreviewStorage` runs on the existing `session-ended` event and after a successful logout, before the existing organisation-key removal. A failed logout does not clear the flag. Theme and language keys are not touched.
- `docs/revamp/ROUTES.md` — factory preview query is documented as a presentation parameter, not a new route. The ownership row for the shell now says the preview mounts inside the existing factory page.
- `docs/revamp/GAPS.md` — G19 records the switch. No server flag was added.
- `docs/revamp/STATUS.md` — this section

Protected paths with phase-authored changes: none.

### Routes and contracts

No URL was added or renamed. Enable, disable, focus, Escape, and stacking are in `PREVIEW.md`.

The preview shows the asset already selected by the factory page: id, code, name, and a parsed `lastSeen` only. Status, archetype, and position stay withheld because `normalizeMachine` can invent them (G20). Fetch mode `LIVE`, `OFFLINE`, or `LOADING` is labeled as the enterprise-twin fetch, not as a motor state. `LOADING` is used only while the first machine list is empty.

Stacking inside the stage is 1–2. The ribbon stays at 30, the terminal at 60, the palette at 90, and the account dialog on the native top layer. There is no second theme control and no fixed bottom dock.

### Tests and commands

Environment: Node v24.24.0, repo `/tmp/kriyant-spatial`, `TMPDIR=/tmp`, `NPM_CONFIG_CACHE=/tmp/npm-cache`. No server, database, credential, or browser.

| Command | Result |
| --- | --- |
| `node --experimental-strip-types --test src/lib/spatial/preview.test.ts src/lib/spatial/display.test.ts src/lib/ops/*.test.ts src/lib/languages.test.ts` from `frontend` | Exit 0. 63 passed, 0 failed. Duration about 370 ms |
| `npx tsc --noEmit` from `frontend`, after `npm run build` | Exit 0 |
| `npx tsc --noEmit` started while `next build` was deleting `.next` | Exit 2. TS6053, missing `.next/types/**`. Not a source error. The later run is the one that counts |
| `npm run build` from `frontend` | Exit 0. Compiled successfully in about 5.4 s. 29/29 static pages. `/factory` first-load JS is 428 kB because the existing twin page already loads Three.js and the graph canvas. The preview frame is a separate async chunk |

Backend pytest, IT discover, and browser checks were not run.

### Evidence

No screenshot. No browser tool was connected. The build log for this run is the terminal record of `npm run build` (exit 0, route table includes `/factory`). Test evidence is the command above. The dynamic preview chunk is `frontend/.next/react-loadable-manifest.json` entry `components/spatial/SpatialPreviewSlot.tsx -> ./FactoryPreview`.

### Unresolved risks

- Overflow, focus return, and the one-header count were not checked in a rendered viewport.
- Ribbon height is still unmeasured (G15). Phase 00 IT-host and signed-in browser gates stay blocked.
- Same-tab reload keeps preview because `sessionStorage` survives reload. A new tab is classic. Logout and `session-ended` clear `kriyant.spatial.*` only.
- If `orgId` changes without the shell remount, the frame hides the asset id that was current in that render until a different id is selected. The remount path starts with no dropped id, so the first asset loaded for the new organisation can be shown.
- A role change dispatches `kriyant-org-changed` and does not clear `selectedId`. Clearing it there would wipe a selection that the page then restores.
- Org switch already fetches twice: the old page's subscription and the new page's mount. This phase does not add a third fetch.
- A failed preview import leaves the classic page visible and shows `PREVIEW_CHUNK_FAILURE`. Try again reimports. It does not call `loadData`. The notice can remain after Classic view until an import succeeds.
- `PreviewSearchSync` is mounted on classic `/factory`. It renders null, does not fetch, and does not register a shortcut.
- G20 is unchanged. The preview does not display the coerced fields.

### Rollback

Remove `frontend/src/components/spatial/`, `frontend/src/lib/spatial/preview.ts`, `frontend/src/lib/spatial/usePreview.tsx`, and `frontend/src/lib/spatial/preview.test.ts`. Restore `frontend/src/app/factory/page.tsx` and `frontend/src/components/Session.tsx`. Restore the Phase 02 edits in `docs/revamp/ROUTES.md`, `docs/revamp/GAPS.md`, and this section. Sign out or open `/factory?spatial=0` to drop a stored flag. No schema, dependency, or route change to undo. Details are in `PREVIEW.md`.

### Next dependency

Phase 03 — turn the factory graph into a spatial workspace. Keep this switch default off. Do not start a second poller or a second copy of the factory fetch. This phase stops here.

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
