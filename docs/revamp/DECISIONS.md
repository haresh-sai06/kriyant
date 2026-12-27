# Plain-Language Decision Log (Phases 00–18)

A concise record of the key product, safety, and architectural choices made during Kriyant's Spatial Workspace Redesign.

1. **Opt-in preview, default OFF everywhere (Phases 02–18):** Every spatial surface requires `?spatial=1` (stored in sessionStorage under `kriyant.spatial.*`). Classic Enterprise, Studio, and Operations views remain the default so no existing operator workflow is disrupted.
2. **Zero backend, worker, database, or dependency changes (Phases 00–18):** All work lives in isolated frontend spatial modules (`src/lib/spatial/`, `src/components/spatial/`), minimal route slot wrappers, and `docs/revamp/`. Rolling back never touches plant data or schemas.
3. **Never silently merge separate stores (Phases 01, 12, 13, 15, 18):** Enterprise live readings (`/v1/enterprise/live`), Enterprise twin APIs (`twinApi.ts`), original Studio (`/api`), and Operations (`/v1/ops`) stay visibly separated with explicit source badges until a verified backend link contract exists.
4. **Never invent health, limits, or forecasts (Phases 01, 05, 10):** Missing timestamps, offline feeds, and `DEFAULT_SIGNAL_LIMITS` are never painted as verified engineering thresholds or live green health.
5. **Server is always the permission authority (Phases 12, 13, 16):** Client UI never claims a permission is granted; two-person review, technician-only closure, and admin membership checks remain enforced server-side.
6. **Voice is read/draft-only and never opens the terminal (Phases 06, 11, 16):** Spoken questions can focus the view or draft a rule sentence for review, but can never self-approve a workflow, actuate equipment, or open `WebTerminalDrawer`.
7. **No automatic SAP or supplier requests on model selection (Phase 16):** Clicking a 3D machine or spare part never fires an automatic SAP stock query or procurement request; operators trigger those explicitly.
8. **Safe classic recovery on every error boundary (Phase 16):** `error.tsx`, `global-error.tsx`, and `not-found.tsx` strip stack traces, preserve trace IDs, clear `kriyant.spatial.*` keys, and route safely to `/?spatial=0`.
9. **Honest reporting of unrun live gates (Phases 00–18):** Every headless limitation (live signed-in browser click-through, GPU frame-time profiling, live Sarvam API calls, missing `psutil` for IT host discovery) is explicitly marked `NOT RUN` or `SKIPPED` rather than claimed green.
