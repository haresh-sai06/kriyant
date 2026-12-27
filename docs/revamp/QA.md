# Spatial Redesign QA & Stress-Test Report (Phase 17)

**Date:** 2026-12-28 (UTC+5:30)  
**Environment:** Linux `6.12.115+` x86_64, 8 vCPU, Node `v24.24.0`, Python `3.13.5` (`/tmp/kriyant-venv`), headless sandbox (no live Chromium session, no live Sarvam API calls, no real plant equipment).  
**Harness:** `frontend/src/lib/spatial/qaStress.ts` + `frontend/src/lib/spatial/qaStress.test.ts` (isolated UI tests; zero shared lockfile/CI/backend edits).

---

## 1. Coverage Matrix

Critical combinations are verified directly via isolated unit tests; original Studio and Operations classic paths are sampled and preserved unchanged; live signed-in browser/touch visual checks are explicitly marked `browser-unrun`.

| ID | Mode | Theme | Viewport | Industry | Role | Freshness | Linkage | Surface Group | Verification | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| M01 | classic | light | desktop | manufacturing | operator | fresh | linked | enterprise | direct-unit | Default OFF Home/Factory; zero spatial server activity |
| M02 | preview | dark | desktop | manufacturing | operator | fresh | linked | enterprise | direct-unit | Spatial floor, focus, evidence inspector, voice dock, rule sentence |
| M03 | preview | light | phone | manufacturing | technician | stale | linked | operations | direct-unit | Compact top row, technician-only Ops closure, stale banner |
| M04 | preview | dark | desktop | it | reviewer | fresh | unlinked | enterprise | direct-unit | Adaptive IT host view, two-person approval gate, unlinked asset honesty |
| M05 | preview | light | phone | it | operator | offline | unlinked | enterprise | direct-unit | Offline inventory/integrations/incidents show cached/unavailable copy |
| M06 | classic | light | desktop | manufacturing | technician | fresh | linked | studio | sampled-unit | Original Studio `/agent`, `/machine`, `/experience`, `/process` unchanged |
| M07 | classic | dark | phone | manufacturing | reviewer | stale | linked | operations | sampled-unit | Original Operations `/ops/**`, `/incidents`, `/handover` unchanged |
| M08 | preview | dark | phone | manufacturing | reviewer | fresh | linked | operations | browser-unrun | Live signed-in touch pinch/scroll & 200% zoom visual check pending browser |

---

## 2. Accessibility & Keyboard-Only Navigation

- **Journey stops verified in unit contract:** `enterprise-ribbon` → `voice-dock` → `spatial-floor` → `evidence-inspector` → `workflow-governance` → `incident-queue` → `shift-handover-replay`.
- **Escape & stacking priority:** `account-dialog` (native top layer) → `command-palette` (90) → `web-terminal` (60) → `spatial-inspector` (2) → `stageContent` (1).
- **No WebGL / no audio / no mouse:** All core actions (focus selection, evidence reading, rule sentence editing, incident triage, shift replay seeking, classic fallback) remain accessible through 2D/text keyboard controls.
- **Unrun live checks:** Live NVDA/VoiceOver screen-reader announcement pacing, real 200% browser zoom screenshot diffing, and hardware touch pinch/scroll remain **NOT RUN** in this headless environment.

---

## 3. Language Registry Stress Audit

Read directly from `frontend/src/lib/languages.ts`:

- **Loaded options:** `23` total languages (`22` scheduled Indian languages + `en-IN`).
- **Native TTS vs fallback TTS:** `11` native Bulbul v3 voices (`en-IN`, `hi-IN`, `ta-IN`, `te-IN`, `kn-IN`, `ml-IN`, `mr-IN`, `gu-IN`, `bn-IN`, `pa-IN`, `od-IN`); `12` fallback voices — all 12 fallback codes resolve to valid entries in `SUPPORTED_LANGUAGES`.
- **Right-to-left (RTL) scripts:** `ur-IN`, `ks-IN`, `sd-IN` (Perso-Arabic) detected by `isRtlLanguage` with `direction: "rtl"` and fallback voice `hi-IN`.
- **Long translated labels & code-switching:** Verified Tamil (`ta-IN`) long operational labels via `formatSurfaceLabel` (preserves full `title`/`aria-label` and `overflowWrap: "anywhere"`).
- **Numeric & unit precision:** `formatNumericTelemetry` preserves negative/positive sign, fixed decimal precision, units, and ASCII chart digits across all scripts.
- **UI selection vs provider verification:** `resolveVoiceProviderState` explicitly separates `uiSelectedOnly: true` from `providerVerified: true`. Live Sarvam STT/TTS/Translate calls were **SKIPPED** (22 backend tests skipped: *"Uses paid Sarvam APIs"*).

---

## 4. Performance Targets & Lifecycle Checks

| Metric / Target | Target | Result in This Run | Method |
| --- | --- | --- | --- |
| Usable text before 3D model | Required | PASS (architecture & unit) | Text/summary panels render synchronously before lazy 3D canvas |
| Active WebGL renderers per visible stage | ≤ 1 | PASS (unit lifecycle) | `simulateMountCycles(10)` peak canvases = 1 |
| Cleanup after 10 mount/unmount cycles | 0 leaked canvases, listeners, audio tracks | PASS (unit lifecycle) | `activeCanvases=0, activeListeners=0, openAudioTracks=0` |
| Sustained animation while tab hidden | 0 loops | PASS (unit lifecycle) | `animationLoopsWhileHidden=0, requestsPerMinuteHidden=0` |
| Preview disabled (`classic`) server activity | 0 requests/timers | PASS (unit) | `preview-disabled-zero-server-activity` = 0 |
| Real GPU frame time (ms) & cold/warm browser load | Measure classic vs preview | NOT RUN | Requires live Chromium + WebGL GPU session |

---

## 5. Fault-Injection Scenarios

All 12 scenarios in `runFaultInjectionScenarios()` passed with `0` unintended server calls:

1. Stale response after org change — dropped cleanly.
2. Permission revocation during speech — speech halted, mutation blocked.
3. Multiple identical machine labels — disambiguated by `(source, id)`.
4. Overlapping drawers — single Escape owner priority preserved.
5. Cache expiry — labeled cached/stale rather than live confirmed.
6. Provider outage — falls back to verified original text.
7. No WebGL — 2D/text fallback retains all core actions.
8. Disconnected stream — explicit `OFFLINE` state, zero fabricated readings.
9. No forecast — honest unavailable state, no synthetic curve.
10. Failed / timed-out ticket — marked failed/uncertain without duplicate write.
11. Unsupported action — rejected cleanly with plain reason.
12. Preview disabled (`classic`) — zero server-side activity.

---

## 6. Exact Regression Command Outcomes (Disposable Environment)

| Suite / Command | Outcome | Notes |
| --- | --- | --- |
| `npx tsc --noEmit` (frontend) | PASS (exit 0) | Zero TypeScript errors |
| `node --experimental-strip-types --test src/**/*.test.ts` (frontend) | PASS (210/210) | Includes Phase 17 `qaStress.test.ts` |
| `/tmp/kriyant-venv/bin/pytest -q` in `backend/` | 166 passed, 22 skipped, 1 failed (17.82s) | Matches Phase 00 baseline exactly (see below) |
| `PYTHONPATH=. pytest -q agent_service/tests/test_agent_service.py` | PASS (16/16 in 0.59s) | Zero regressions |
| `PYTHONPATH=. pytest -q edge_gateway/tests/test_edge_gateway.py` | PASS (8/8 in 0.40s) | Zero regressions |
| `PYTHONPATH=. pytest -q machine_simulator/tests/test_machine_simulator.py` | PASS (4/4 in 0.23s) | Zero regressions |

### Skipped Checks & Pre-existing Baseline Failures (Separated)
- **Skipped (22):** `backend/tests/test_languages.py` — skipped because live Sarvam APIs are paid external services.
- **Pre-existing Baseline Failure (1):** `backend/tests/test_live_pipeline.py::test_pipeline[it-host]` — `GET /v1/enterprise/live/discover/host` returns `503` because `psutil` is not installed in `/tmp/kriyant-venv`. Present since Phase 00; not caused by any UI phase.

---

## 7. Remaining Severity-Ranked Defects & Open Gates

| Severity | Item | Status | Impact on Release |
| --- | --- | --- | --- |
| **P0 (Blocker check)** | Scope leak, incorrect operational claim, dropped critical action, duplicate consequential write | **NONE FOUND** in code/unit verification | No P0 blocker |
| **P2 (Environment gap)** | Live Chromium browser walkthrough, GPU frame-time profiling, 200% zoom & mobile touch screenshots | **NOT RUN** (headless sandbox) | Must run on a workstation with Chrome + running backend before flipping preview default ON |
| **P2 (Environment gap)** | IT host live discovery (`psutil` missing in venv) | **PRE-EXISTING** | Install `psutil` in target Python env before demonstrating IT host discovery |
| **P3 (External service)** | Live Sarvam STT/TTS/Translate verification | **SKIPPED** (paid API) | UI language selection works; live audio provider verification requires authorized Sarvam key |
