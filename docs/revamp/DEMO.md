# Kriyant Spatial Workspace — 3-Minute Demo Runbook (Phase 18)

**Important Honesty Note:** This runbook was prepared from verified code paths and unit fixtures. A live end-to-end browser rehearsal with running backend/simulator services was **NOT RUN** in this headless sandbox. Run through this checklist once on a workstation with Chrome before presenting live.

---

## Pre-Demo Environment Checklist (Disposable Org Only)

1. **Services to start locally (record exact status before starting):**
   - Backend API: `python run_enterprise.py` (disposable SQLite DB, `http://127.0.0.1:8000/api/health`)
   - Authorized Machine Simulator: `machine_simulator` (never real plant equipment!)
   - Frontend: `npm run dev` or `npm run start` (`http://127.0.0.1:3000`)
   - Optional IT host demo: ensure `psutil` is installed in the Python venv before demonstrating `/discover/host`.
2. **Disposable organization:** Create or sign into a dedicated demo org (e.g. `demo_plant_01`). Never use production credentials or real PLC endpoints.
3. **Store boundary rule:** Do **not** silently jump between Enterprise (`/v1/enterprise`) and Operations (`/v1/ops`). Because no verified cross-store link exists yet (see `GAPS.md` G1–G4), **explicitly announce a separate demonstration** before switching from Enterprise routes to Operations routes (`/incidents`, `/handover`).
4. **Rule duration honesty rule:** Never compress a real five-minute rule window to claim a live three-minute breach. Use a clearly labeled pre-recorded replay or state the real configured window.

---

## Timed 180-Second Script

| Window | Segment | Live Steps | Typed Fallback / Static Evidence |
| --- | --- | --- | --- |
| **0–25 s** | **Line & Provenance** | Cold-start through sign-in (`SessionGate` classic), enter `/?spatial=1` or `/factory?spatial=1`, select the active line, point out source provenance badge and fresh timestamp. | Static fallback: `docs/revamp/evidence/phase-04/after-1440x900.png` and `phase-08/discovered-1440x900.png` (clearly labeled *static snapshot*). |
| **25–55 s** | **Spoken Question** | Ask the Voice Dock *"Which machine needs attention right now?"* (or Tamil equivalent if Sarvam key is live). Show the spatial view responding without executing any mutation. | **Typed fallback:** Type the exact question into the Voice Dock text input (works with zero microphone / zero Sarvam dependency). |
| **55–85 s** | **Camera Focus & Evidence** | Click the highlighted machine to focus camera, open the Evidence Inspector, inspect the live reading, units, and timestamp; toggle deep inspection (`/machine-twin?spatial=1`) to show assembled/exploded view. | Static fallback: `docs/revamp/evidence/phase-05/conditions-1440x900.png` and `phase-09/exploded-1440x900.png`. |
| **85–115 s** | **Draft Rule & Replay** | Open the Spoken Rule Sentence editor on `/?spatial=1`, inspect the active rule as a plain-English sentence, adjust a threshold draft, and show how replay verification is required before independent approval (never claiming a 5-min rule breached in 3 min). | Show unit-verified rule sentence preview; state explicitly that activation requires two-person review. |
| **115–150 s** | **Recorded Incident** | **Announce:** *"Switching to a separate demonstration of recorded Operations incidents."* Open `/incidents?spatial=1` (or `/operations?spatial=1` for Enterprise), show first-line summary (what/where/when/owner), observed vs advisory separation, and technician-only closure guard. | Keep `/incidents` and `/operations` clearly labeled by store; never claim they are merged. |
| **150–180 s** | **Incoming-Shift Review** | Open `/handover?spatial=1`, scrub the **Reconstructed from records** shift timeline, highlight the handover delta (unresolved vs resolved-since-freeze vs new), and show that reviewing does not auto-accept the shift. End by clicking **Return to classic view** to demonstrate instant zero-data-loss rollback. | If live handover data is empty, explain the `frozen-snapshot-only` text recap fallback. |
