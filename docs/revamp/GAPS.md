# Missing contracts and baseline gaps

Phase 00 records these. It does not fix them. Each item is a contract the spatial work cannot invent. Priority is what would make a later screen lie, or merge two sources, if it shipped on today's code.

Provenance labels: **code** means read from this checkout. **runtime** means a command in this session. No item below was inferred from a screenshot.

## P0 — Do not merge these

### G1. Three incident stores

- **Need:** One `IncidentLink` per source, with org or site scope, opaque id, and status. No string match on `M-12` / `M12` / a display label.
- **Enterprise:** `EnterpriseIncident` from `collect` (live rule) or from `evaluate_and_persist_forecast` (drift). Client: home `PATCH /v1/enterprise/incidents/{id}` and `/operations` `patchIncident`. Permission `incidents:manage`.
- **Studio:** public `Incident` from `open_incident_and_ticket_idempotent`. Client: `/process`. Permission: Studio session; resolve uses the supervisor body the workspace sends. Router **absent** when `INTEGRATED` (runtime OpenAPI check).
- **Operations:** v1 `Incident` from `worker.excursion` or `integration.dispatch`. Client: `/incidents`. Permission: v1 membership role. `triage.test.ts` asserts a client flag cannot grant close or assign.
- **Failure if ignored:** Acknowledging one list would be treated as acknowledging another. Home already links `/?view=incidents` to `/operations`, which is a second enterprise list, not `/incidents`.
- **Acceptance:** Org A cannot resolve an incident id from org B. Studio `M-12` does not open or close v1 `M12`. A test loads both and shows two links.

### G2. Three handover stores

- **Enterprise:** `POST /v1/enterprise/handovers` from `/operations`, permission `handovers:create`.
- **Studio:** `POST /api/handovers` from `/process`. Unmounted when integrated.
- **Operations:** `POST /v1/handovers` from `/handover`.
- **Code:** `docs/live-workspaces.md` says the quick enterprise form is for a single-site workspace and that multi-site callers must pass `site_id`. The v1 form uses the persona's membership site.
- **Failure if ignored:** Publishing one handover would be shown as the shift record of another system.
- **Acceptance:** A spatial handover control calls exactly one of these handlers, and the other two stay available at their URLs.

### G3. No shared machine identity

- **Enterprise live asset:** id from `new_id("asset")` at connect. External key is `properties_json.external_id`. Org id is required.
- **Enterprise graph / factory:** `KGNode.id` for `node_type=asset`. Health and RUL may have been overwritten by the predictive function.
- **Studio:** `machines.id` such as `M-12`.
- **Operations:** `assets.id` UUID, `assets.code` `M12` in the seed. Site and line come from membership.
- **Bridge that does exist:** `integration.asset_key` maps only Studio `M-12` to `ops.ASSET_M12_ID`, and only when a Studio job runs integrated. `OPS_STUDIO_BRIDGE` is a second bridge, default off, `liveStudioBridgeConnected` hard-coded false (`backend/app/v1/ops/studio.py`). Runtime this shell: `bridge_mode off`.
- **Failure if ignored:** Factory mesh positions or health would be described as the home live reading.
- **Acceptance:** Adapters refuse to join on label. Cross-links without a stored mapping go to the other workspace with no id attached.

### G4. Tickets are not forecasts and not connections

- **Draft SAP:** `evaluate_and_persist_forecast` inserts `SAPNotification` with `status=draft` and `sync_status=pending`. That is not delivery.
- **Studio demo ticket:** `DemoTicket` from the Studio worker.
- **v1 ticket:** outbox, optionally mock ERP. Advisory `opens_ticket=False`.
- **Browser flush:** integrations page `POST` to the edge gateway `/sync/flush` can push a batch into enterprise ingest, which then runs the forecast function. The edge route has no session check in `edge_gateway/main.py`. The page sends JSON `{enabled}` while `OutageRequest` requires `active`.
- **Failure if ignored:** A connected gateway, a draft notification, or a forecast severity would be shown as an open ticket or a running motor.
- **Acceptance:** Each badge names its source status. Flush and outage stay on the integrations page until a phase owns that client.

## P1 — Truthful display is blocked by these

### G5. Predictive limits are invented when a node has none

- **Code:** `DEFAULT_SIGNAL_LIMITS` in `backend/app/enterprise/predictive.py`. Unknown signals use nominal 50, warning 75, critical 95. The result can change `KGNode.status` to `critical`, `high`, or `warning`, write a draft SAP note, and open an `EnterpriseIncident`.
- **Conflict:** `SAFETY_INVARIANTS` in `enterprise/auth.py` say thresholds must come from approved specifications. The live rule path does ask the user for a threshold. The forecast path does not.
- **Owner:** enterprise predictive module. Permission is whoever can post `/v1/enterprise/ingest/batches` or whoever runs seed.
- **Failure:** A spatial inspector would color a machine in alarm from a fallback number.
- **Acceptance:** Missing limits render as limits unavailable. No severity, no draft, no incident from the fallback table. A test fixture has a signal with no limit document.

### G6. `KGNode.status` means two different things

- **Live `collect`:** `online` if a current sample was seen, else `unknown`. Connector `connected` / `offline` is separate.
- **Forecast:** `status` becomes the severity word, or `nominal`.
- **Failure:** "Online" would be read as running, and "warning" would be read as the connection.
- **Acceptance:** Display model has independent connection, operating mode, monitor state, and severity. A stale sample cannot stay green. An open incident stays visible when the feed drops.

### G7. Positions are not surveyed

- **Code:** `live.connect` sets `pos_x = (count % 5) * 5` and `pos_z = (count // 5) * 5`.
- **Failure:** A factory stage would present that grid as the plant layout, or draw rulers on it.
- **Acceptance:** Unsurveyed slots are marked as layout, or the stage refuses to draw a floor plan. Picture 01's rulers stay out until a survey exists.

### G8. Time bases and refresh disagree

| Source | Timestamp | Client refresh |
| --- | --- | --- |
| Enterprise live | Unix seconds on `feed.latest.ts`. Chart uses the same. `recorded_at` is the source time | Server loop about 2 s. Browser 2500 ms |
| Enterprise batch | ISO timestamp, or server time if parse fails | On each batch, not a poll |
| Studio readings | Aware datetime on `SensorReading` | Workspace load, not the live poll |
| v1 samples | `observed_at` plus `sample_extensions.received_at` | Operations snapshot backoff from 2 s to 30 s |
| Enterprise session | n/a | Provider rechecks session every 60 s |

- **Failure:** A spatial camera or health color would move on telemetry refresh, or treat a receipt time as the sample time.
- **Acceptance:** Adapters keep source time, receipt time, unit, quality, and cadence. Epoch seconds and ISO strings compare equal. Zero and negative values stay. Missing time is not fresh.

### G9. IT host discovery is down in this environment

- **Request:** `GET /v1/enterprise/live/discover/host` with a connector-manager session, workstation or `local_dev`, industry `it`.
- **Response this session:** HTTP 503. Body is the probe error "No fresh readings…". Test `test_live_pipeline.py::test_pipeline[it-host]` then raises `KeyError: 0`.
- **Cause:** `sources._read` imports `psutil`. `/tmp/kriyant-venv` has no `psutil` (`ModuleNotFoundError`). Not a product edit.
- **Owner:** enterprise sources. Permission `connectors:manage`.
- **Failure:** The IT empty state is indistinguishable from a broken dependency unless the 503 is shown as unavailable.
- **Acceptance:** With `psutil` installed, discover returns hostname, CPU, and memory, quality implicit in a successful read. Without it, the UI says the host reader is unavailable and does not fall through to the manufacturing simulator.

### G10. Operations HTTP intake is closed

- **Request:** `POST /v1/ops/telemetry/batches`.
- **Response when `OPS_MACHINE_INTAKE` is unset:** 403 `dependency_offline` (`docs/ops/CONTRACTS.md` and `ingest.intake_enabled`). This shell printed intake false.
- **Owner:** operations ingest. Permission: machine-client bearer, not a persona.
- **Acceptance:** Spatial code does not post this route and does not synthesize samples to replace it.

### G11. Default workstation does not run the evaluators that the UI text names

- **Code:** `run_enterprise.py` does not start `app.worker` or `worker.main`. `embedded_worker` default false. Integrated `worker.main.run_once` skips `evaluate_excursions`.
- **Failure:** Approving a Studio rule, or expecting a v1 incident from the seed sample `EVT-S12-002` (value 8.1 against limit 7.5), does nothing until the matching worker is started. The seed sample is historical, not a live breach by itself.
- **Acceptance:** The UI names which worker is required. It does not show a new incident that the worker did not write.

### G12. v1 client can replace a failed network call with mocks

- **Code:** `v1Api.ts` uses `mockDispatch` when `NEXT_PUBLIC_USE_MOCKS=true` or when `fetch` throws. HTTP 4xx/5xx do not. `ops/client.ts` does not.
- **Failure:** `/incidents` could show fictional incidents while labeled as a network failure only in the banner.
- **Acceptance:** Spatial views do not import `v1Api` mocks. An offline operations page stays empty or explicitly offline, matching the ops client.

### G13. Empty enterprise agent list is replaced

- **Code:** `fetchAgents` returns `AGENT_REGISTRY` with `source: "OFFLINE"` when the request fails or the array is empty.
- **Failure:** Agent Studio would show a full roster that the API did not return.
- **Acceptance:** Offline or empty stays empty, with the source flag visible.

## P2 — Drift, measurement, and access

### G14. Older docs disagree with this tree

- `docs/ops/BOUNDARIES.md`: `/` is Studio; `/ops` does not exist; compose API is the gateway. This tree's `/` is enterprise home, `/ops` exists, and `docker-compose.yml` runs `uvicorn app.main:app`.
- `docs/ops/RUNBOOK.md` worker commands still match `backend/worker` once `PYTHONPATH` is set. Its compose-gateway sentence does not match `docker-compose.yml`.
- `docs/ops/SHYAM-HANDOFF.md` is right about the fixture bridge being off. It does not describe `integration.dispatch`, which is a different, integrated-only path.

### G15. Ribbon height and themed screenshots were not measured

- **Missing:** Expanded and collapsed header height at 1440×900, and screenshots of signed-out, empty org, manufacturing, IT, Operations, incident, handover, and denied.
- **Why:** Nothing was listening on `:3000` or `:8000`. `check_layout.py` and `smoke_live.py` create accounts. They were not run. CSS-only estimates are in `BASELINE.md`.
- **Acceptance for a later UI phase:** Measure the live header. Do not hide primary actions under a dock. Compare the same org, theme, and viewport.

### G16. Theme accent is not the teal token

- **Code:** `--teal: #006e65` exists. `workspace.css` sets `--accent` to `var(--ink)` for light and dark after `enterprise.css`.
- **Failure:** A new layer that copies the suggested mint palette, or that assumes the ribbon is teal, will not match the current chrome.
- **Acceptance:** Use the cascaded variables. Check contrast on the real header, not on an unused token.

### G17. Dual ribbon

- **Code:** Ops and Studio pages mount `Ribbon` inside a page that already has `EnterpriseRibbon`.
- **Failure:** Two navigations, two refresh actions, and the Studio workflow links (`/agent`, `/process#handover`) appear under Operations.
- **Acceptance:** A later phase does not add a third bar. Removing the inner ribbon is out of scope until a phase is told to touch those pages.

### G18. Direct browser calls to the edge gateway

- **Request from** `frontend/src/app/integrations/page.tsx`: `POST http://127.0.0.1:8040/simulate-outage` with `{enabled}` and `POST /sync/flush`.
- **Handler:** `OutageRequest.active` and `sync_worker.flush`, no enterprise session in the handler file.
- **Runtime:** Gateway was not started. The body mismatch was not executed.
- **Acceptance:** Do not add another browser-to-gateway write. A phase that touches integrations should show the 422 or the unauthenticated success honestly rather than treating flush as org-scoped ingest.

### G19. Spatial presentation switch

Phase 02 adds the switch, default classic. Entry is `/factory?spatial=1`. Exit is the Classic view control or `/factory?spatial=0`. The flag is `sessionStorage` key `kriyant.spatial.preview`. Behavior, focus, and shortcuts are in `PREVIEW.md`. The factory page's existing machine, graph, and blast-radius calls stay the only factory reads. The preview chunk is imported only after the flag is on. There is still no server feature flag. A failed `sessionStorage` read or write stays classic. Browser screenshots were not captured in Phase 02.

### G20. `normalizeMachine` invents a press and a healthy status

- **Code:** `frontend/src/lib/twinApi.ts` `normalizeArchetype` turns a missing or unknown archetype into `"press"`. `deriveStatus(null)` returns `"healthy"`. `normalizeMachine` uses that status when `status` is not already one of critical, warning, watch, healthy, or offline. The same helper fills a position from the list index when the payload has none.
- **Owner:** factory client (`fetchMachines` / `fetchKnowledgeGraph`). Permission is the enterprise session that can call `GET /v1/enterprise/twins/machines` and `GET /v1/enterprise/graph` (`twins:read`).
- **Provenance:** response fields before normalization are the graph or machine payload. After normalization, `archetype`, `status`, and `position` may not be the payload.
- **Failure:** A spatial stage would draw an unknown asset as a healthy press at a made-up coordinate. This is stronger than G6, which is the server `status` word. G20 is the client coercion on top of it.
- **Phase 01:** `adaptEnterpriseTwinNodes` reads the wire node and does not call `normalizeMachine`. `adaptEnterpriseMachineAsset` refuses the coerced fields: family `unknown`, health `none`/`missing` when `healthScore` is null, placement `unsurveyed`, signals untimed. Tests cover an unknown archetype and a `MachineAsset` whose status is `healthy` with a null score.
- **Acceptance for a later screen:** Do not adapt `MachineAsset.archetype`, `MachineAsset.status`, or `MachineAsset.position`. Keep using the wire node, or show those three fields as unavailable.

### G21. The factory floor has no survey, and the incident client can invent `open`

Phase 03 draws the preview floor from `fetchMachines` and `fetchKnowledgeGraph`. It does not read `MachineAsset.position`.

- **Request:** the factory page passes `verified: null` on every floor asset. There is no surveyed flag after `normalizeMachine`. A finite `verified` point is honored only if a later caller supplies one.
- **Response:** machines and graph edges already loaded by the factory page. Illustrative coordinates are grouped by line and ordered with `feeds`, `supplies`, `depends_on`, `drives`, and `outputs_to`. `contains` can name a line. It is not drawn as a conveyor. Disconnected assets stay unplaced.
- **Owner:** factory client. Permission is the enterprise session that can call `GET /v1/enterprise/twins/machines` and `GET /v1/enterprise/graph` (`twins:read`).
- **Provenance:** line labels and production edges come from that payload. Positions for unverified assets are computed in `layoutFloor` and labeled illustrative.
- **Failure:** an empty or refused fetch does not add stand-in machines. The normalized list has no demo flag, so the preview passes `demo={false}` and does not show a demo chip.
- **Incidents:** while preview is on, the page calls existing `fetchIncidents` (`GET /v1/enterprise/incidents`). Classic `loadData` does not. Counts use `open` and `acknowledged` rows whose `assetId` is in the current machine list. `loading` and a non-LIVE result stay `Incidents loading` or `Incidents unavailable`, not zero. `fetchIncidents` still does `String(x.status ?? "open")` before the preview sees the row, so a missing status can become `open`. That helper was not changed.
- **Signal:** a mint "Signal on file" mark requires a timestamp accepted by the same rules as `readEvidenceTime` and a finite sample with history. `MachineAsset.status === "healthy"` does not create that mark. The page passes `warning: false`, so coerced status does not paint amber.
- **Acceptance:** do not treat illustrative coordinates as a plant survey. Do not treat the mint mark as a running motor. A later phase that needs a real warning or a surveyed point needs a field the client does not invent.

### G22. The factory client cannot pass a declared equipment class

- **Request:** the spatial floor needs the equipment class from `GET /v1/enterprise/twins/machines` as the payload sent it, before `normalizeArchetype`.
- **Response:** `normalizeMachine` turns a missing or unknown archetype into `"press"`. After that call, `MachineAsset.archetype` is not a declaration. `fetchKnowledgeGraph` does not return an archetype at all.
- **Owner:** `frontend/src/lib/twinApi.ts` `normalizeArchetype`. Permission is the enterprise session that can call `GET /v1/enterprise/twins/machines` (`twins:read`).
- **Provenance:** client coercion. The raw field is not retained.
- **Failure:** treating `MachineAsset.archetype` as declared would draw every unknown asset as the reviewed hydraulic-press family.
- **Phase 04:** `frontend/src/app/factory/page.tsx` passes `declaredClass: null` and `classSource: "unavailable"`. It does not read `MachineAsset.archetype`. A `geometrySpec` can still be drawn as the generated tier after validation. Animation names in that spec are not run. The reviewed press, feeder, and conveyor are used only when a caller passes `classSource: "declared"` with those tokens. Those three classes are the automotive simulator manifest (`PRS-1` hydraulic press, `FDR-1` feeder, `CNV-1` conveyor). `AX2` unclassified stays a schematic block.
- **Acceptance:** do not treat `MachineAsset.archetype` as a class. A later phase that wants the reviewed press on the live floor needs the raw archetype, or another field that is absent when the payload omitted one.

### G23. No verified signal-to-part map

- **Request:** a focus highlight may name a mesh part only when a confirmed component reference ties that part to the selected signal.
- **Response:** `MachineAsset.geometrySpec.sensor_pins` is a schematic pin (`signal_name`, `label`, `position`). `frontend/src/lib/spatial/hero.ts` family recipes name parts and do not attach a signal id. Nothing in the factory payload is a verified component reference.
- **Owner:** factory client and the equipment model. Permission is the enterprise session that can call `GET /v1/enterprise/twins/machines` (`twins:read`).
- **Provenance:** schematic geometry, not a surveyed assembly.
- **Failure:** highlighting a bearing, or any other part, from vibration alone would invent a diagnosis.
- **Phase 05:** a verified pin is accepted only when the caller passes `partName` and `verified: true` for that signal. Schematic pins are labeled illustrative and the whole asset is highlighted. With no pin, the whole asset is highlighted and no part is named.
- **Acceptance:** do not infer a failing part from a sample. A later phase needs a stored component reference before it separates one mesh.

### G24. Factory history and approved limits are not distinguishable after normalizeMachine

- **Request:** `GET /v1/enterprise/twins/machines` should return a sample timestamp and an approved limit that is separate from a proposed limit.
- **Response:** `normalizeMachine` slices history `t` with `.slice(11, 16)`, so an ISO timestamp becomes `HH:MM` and can no longer be parsed as an instant. `warnLimit` falls back to `proposed_limit`. `lastSeen` becomes `"Synced"` when health data exists and the payload omitted a time. `trend` is copied as a word.
- **Owner:** `frontend/src/lib/twinApi.ts` `normalizeMachine`. Permission is the enterprise session that can call `GET /v1/enterprise/twins/machines` (`twins:read`).
- **Provenance:** client coercion. The raw timestamp and the raw limit status are not retained.
- **Failure:** a chart of those points would look like a trend, and a proposed number would look like an approved limit.
- **Phase 05:** `panelFromFactory` drops history, sets `approvedLimit` to null, and does not copy `lastSeen` onto the signal. The inspector says the trend is not substantiated and names the latest number without calling it current when the sample has no time. `"Synced"` is not shown as a sample time.
- **Acceptance:** do not plot factory `history` or compare `warnLimit` until the client keeps a real timestamp and an approved-limit flag.

### G25. No factory question speech contract

- **Request:** A spoken factory question needs the operator’s own transcript, a closed intent over the machines already loaded for this organisation, and optional playback of that grounded caption. It must not compile a workflow or send the enterprise record through Studio.
- **Response:** No such route exists.
  - `POST /api/voice/transcribe-audio` (`backend/app/routes/agent.py`): multipart `language_code` (default `hi-IN`) and `file`. The handler reads at most 10 MB + 1 byte. An empty file is HTTP 400, “Record or upload an audio clip first.” A larger clip is HTTP 413, “Use an audio clip under 10 MB.” The route has no session dependency and no consent field. With audio and no live key, `sarvam.transcribe` returns provider `sarvam_saaras_demo_fallback` and a canned sample transcript. The route then returns HTTP 502 unless the provider is `sarvam_saaras_live` and the transcript is non-empty. A live key would call Sarvam speech-to-text.
  - `POST /api/voice/transcribe`: a sample scenario or an override transcript, not this question.
  - `POST /api/voice/speak`: `SpeakRequest.text` allows 1–2000 characters. After an optional translate, more than 490 characters is HTTP 422. A live key returns provider `sarvam_bulbul_live`. Otherwise `audio_base64` is null and the provider is `browser_tts_fallback`. That path would send the answer text through Studio.
  - `POST /v1/enterprise/ai/voice/command`: an enterprise session (`get_enterprise_context`) proxies to `POST /ai/voice/command` on the agent service (default `http://127.0.0.1:8020`). The body can include `transcript`, `language_code`, `asset_id`, `auto_approve`, and `speak_readback`. `agent_service` runs `orchestrator.run_voice_command`, which compiles a workflow. If that service is down, the proxy returns HTTP 503 JSON with `degraded: true` and `ai_service_online: false`.
  - Languages: the frontend registry has 23 codes. Bulbul is native for 11, including `en-IN` and `ta-IN`. `as-IN` falls back to `bn-IN`. The enterprise ribbon lists Odia as `or-IN`. The registry lists Odia as `od-IN`. Backend `resolve_tts_language` maps an unknown code to `en-IN`.
- **Owner:** Studio voice routes are the agent router. The enterprise voice command is the enterprise proxy into the agent service. Neither is a read-only factory question.
- **Permission:** Studio `transcribe-audio` has no auth dependency. The enterprise proxy requires an enterprise context. This dock calls neither.
- **Provenance:** code in this checkout. Runtime this session: the process environment contains `SARVAM_API_KEY` and the value does not match the placeholder pattern. `DEMO_MOCK_AI` is unset. `Settings.demo_mock_ai` defaults to true, so `has_live_sarvam_key` is false. No speech request was sent. The key was not printed.
- **Failure:** A demo fallback transcript would be treated as the operator’s words, or a factory answer would be sent to the workflow compiler.
- **Phase 06:** The dock is typed first. `transcribeFactoryClip` always returns provider `unavailable` and discards the bytes. Play, if the user presses it and the browser has `speechSynthesis`, is labeled `browser` and uses the registry fallback code. The caption is shown either way. Nothing is uploaded.
- **Phase 07:** The same dock now accepts “What needs your attention?” and “Has a limit been crossed?” as closed phrases. A supplied warning can be the attention target. The factory adapter still sets `warning: false`, drops the sample time, and drops the approved limit. Playback is still not Bulbul. No clip is uploaded.
- **Acceptance:** A later contract returns the operator’s transcript or a typed failure, never a canned demo line, and it does not compile a workflow. Browser-only playback must not be labeled Bulbul.

### G26. The factory payload has no approved-simulation flag

- **Need:** The usability check needs the word Simulation on an approved simulation, and no such word on any other workspace.
- **Request:** a field on `GET /v1/enterprise/twins/machines` or the graph that says this organisation’s factory view is an approved simulation.
- **Response:** `MachineAsset` and the graph payload do not carry a simulation or demo flag. `frontend/src/app/factory/page.tsx` passes `demo={false}`. `demoNote(true)` returns `Simulation` only for a caller that already knows. The live page does not call it with true.
- **Owner:** factory client and the enterprise twin payload. Permission is the enterprise session that can call `GET /v1/enterprise/twins/machines` (`twins:read`).
- **Provenance:** code in this checkout. No workspace was queried and none was mutated.
- **Failure:** Labeling every factory Simulation would mark a real plant as synthetic. Omitting the word on a real simulation would hide the label the check requires.
- **Phase 07:** The internal fixture and the picture fallback are labeled Simulation. The live page stays unlabeled. `docs/revamp/SURVEY.md` tells the moderator not to use a shared workspace.
- **Acceptance:** The chip appears only when a caller passes true. A later stored flag can turn it on. Until then, do not invent one from the organisation name or from `normalizeMachine`.

### G27. Discovery has no sample time, and a workspace asset has no declared class

- **Need:** Home can show a sample time, a tag, a unit, and a reviewed silhouette only from fields the live payload actually carries.
- **Request:** `GET /v1/enterprise/live/discover/{source}` should include a sample time when the probe has one. `GET /v1/enterprise/live/workspace` should include a declared equipment class that is absent when the server omitted one.
- **Response:** Discovery returns a list of `{key, label, signals: [{name, value, unit}]}`. There is no `ts` and no `fresh`. A failed probe is HTTP 503, “No fresh readings. Check source availability, time and signal mapping.” Workspace assets are `{id, label, source, key, line, mode, name, signals, has_model}`. Each signal adds `name` and `fresh` to `{value, unit, ts, available}` from `feed.latest`. The asset has no class field. `has_model` is `bool(node.geometry_spec)`. Connect stores `archetype` as `"machine"` or `"server"` on the node and does not return that field from workspace.
- **Owner:** `backend/app/enterprise/live.py`. Discover and connect require `connectors:manage`. Workspace requires `twins:read`.
- **Provenance:** code in this checkout. This phase did not call the live server.
- **Failure:** A discovery row would be labeled “No recent data” without a timestamp, or a label such as “Hydraulic press” would be drawn as the reviewed press.
- **Phase 08:** Discovery cards say “Sample time is not on this record.” “No recent data” requires a finite `ts` and `fresh === false`. `cardsFromWorkspace` passes `classSource: "unavailable"` and no declared class, so the live silhouette stays generic. A caller can still pass `classSource: "declared"`. The home adapter does not.
- **Acceptance:** Do not invent a timestamp or a class. Do not read `MachineAsset.archetype` (G22) or the connect-time `"machine"` / `"server"` value as a reviewed family.

### G28. The organisation client fills a missing industry

- **Need:** Inspection must not treat a client default as proof of the organisation’s industry, and must not read industry from an asset name.
- **Request:** `GET /v1/enterprise/session` or the organisation record should omit `industry` when the server has none, and should return `it` only when that is the stored industry.
- **Response:** `normalizeOrg` sets `industry` to `String(raw.industry ?? "manufacturing")` in `frontend/src/lib/enterpriseApi.ts`. `normalizeMachine` sets a missing industry to `"automotive"` and a missing archetype to a press. The Operations dossier has no organisation industry. Studio `Asset.industry` is a field on the fleet record.
- **Owner:** enterprise session and organisation payload. The session read uses the signed-in enterprise client. This phase did not call it.
- **Provenance:** code in this checkout. No organisation was queried.
- **Failure:** A blank industry would be shown as manufacturing, or an asset named “Hydraulic press” would be given a machine vocabulary in an IT organisation.
- **Phase 09:** `enterpriseIndustry("manufacturing")` is labeled `client-default`. `"it"` is usable. An empty value is absent. Inspection does not read `MachineAsset.industry` or `MachineAsset.archetype`. Operations leaves industry absent. Studio uses only the fleet asset’s industry field.
- **Acceptance:** Do not infer industry from the asset name. Do not treat the manufacturing fill-in as a server value until the payload distinguishes “missing” from “manufacturing”.

### G29. No authored part hierarchy on a live geometry

- **Need:** Exploded inspection needs a parent, a local transform, a separation direction, an anchor, a rest pose, and reviewed provenance for every part.
- **Request:** a reviewed assembly document on the twin, the studio asset, or the operations dossier. `geometry_spec` would need those fields, or a separate assembly resource.
- **Response:** `GeometrySpec` is a flat list of primitives and sensor pins. `DynamicMeshBuilder` does not parent them. Family recipes in `hero.ts` are silhouettes, not explosion hierarchies. Operations `components` are `{componentId, signalId}` with no transform. None of these records carry `reviewed` on the shape.
- **Owner:** enterprise twin payload for `/machine-twin`, studio asset payload for `/machine`, and the operations dossier for `/ops/machines/{id}`. Permissions stay `twins:read` or the existing studio and operations reads. `twins:write` is the existing synthesize permission and does not create this hierarchy.
- **Provenance:** code in this checkout. No model was generated and no file was uploaded.
- **Failure:** Enabling Exploded from a valid `geometry_spec`, a family name, or a component id would move boxes that were never authored, or would replace a reviewed model with an unconfirmed one.
- **Phase 09:** Live pages pass `assembly: null` and `geometryReviewed: false`. Exploded stays disabled there. `illustrativeAssembly` is used by the unit test and `docs/revamp/evidence/phase-09/fixture.json` only. The pages do not import it. An unconfirmed candidate does not replace a reviewed shape.
- **Acceptance:** Exploded stays off until a caller passes a hierarchy that `readAssembly` accepts. Do not draw an unreviewed spec. Do not generate or upload a model without a person using the existing control.


### G30 — Enterprise `fetchPredictions` omits provenance fields (`computed_at`, `unit`, `trend_slope`, `estimator`)

- **Request / response:** `GET /v1/enterprise/intelligence/predictions` persists `computed_at`, `estimator`, and `trend_slope` on `PredictiveForecast`, but `frontend/src/lib/twinApi.ts` `PredictionRecord` omits `computedAt`, `unit`, `observedValue`, `thresholdValue`, and `trendSlopePerHour`.
- **Owner:** Enterprise intelligence endpoint and `twinApi.ts` client mapper (`twins:read`).
- **Provenance:** Verified from `backend/app/enterprise/predictive.py`, `backend/app/enterprise/router.py`, and `frontend/src/lib/twinApi.ts`.
- **Failure:** Ranking Enterprise RUL rows without `computed_at`, `unit`, or non-heuristic `estimator` would present stale or fallback defaults (`720h` `nominal_baseline`) as verified estimates.
- **Phase 10:** `buildEnterpriseForecastItem` marks records without provenance or unit as `unverified-provenance` / `missing-unit` and excludes them from `valid-warning`. Live polling (`/v1/enterprise/live/workspace`) is explicitly documented as providing no forecasts.
- **Acceptance:** Once `computed_at`, `unit`, `observed_value`, `threshold_value`, `trend_slope`, and `estimator` are returned and mapped, verified non-heuristic rows enter `valid-warning` or `monitoring-normally` without altering the UI contract.

### G31 — Enterprise `wf-*` workflows do not run in `live.py` monitor loop and lack runtime execution trace

- **Request / response:** `backend/app/enterprise/live.py` filters active monitors with `Workflow.status == "active"` and `Workflow.id.startswith("monitor-")`. Workflows created via `POST /v1/enterprise/workflows` (`wf-*`) can be simulated, approved, and activated, but are never evaluated by the live polling loop, and neither `GET /v1/enterprise/workflows` nor `GET /v1/enterprise/live/workspace` exposes connected worker heartbeat or pending excursion timer seconds for `wf-*` records.
- **Owner:** Enterprise workflow and live monitor backends (`workflows:approve`, `twins:read`).
- **Provenance:** Verified from `backend/app/enterprise/live.py` (lines 130–148) and `backend/app/enterprise/router.py` (lines 1932–2110).
- **Failure:** Treating an activated `wf-*` workflow as an active live monitor would fabricate execution confirmation.
- **Phase 12:** `classifyExecutionEvidence` labels `wf-*` active records as `not-in-live-loop` / `configuration-accepted` rather than `execution-confirmed`, and keeps `enterprise-live-monitor`, `enterprise-workflow`, and `ops-pipeline` strictly separated.
- **Acceptance:** Expose runtime evaluation timestamp, worker identity, and pending timer on verified deployments or migrate `wf-*` execution to an explicit worker loop before labeling execution confirmed.

## Not gaps

- Live connect, rules, pause, and members exist under `/v1/enterprise/live` and are what home calls.
- Factory `fetchMachines`, `fetchKnowledgeGraph`, and `fetchBlastRadius` exist under `/v1/enterprise`.
- `/overview`, `/agent`, `/machine`, `/experience`, `/process`, `/ops/**`, `/incidents`, and `/handover` still exist.
- `backend/app/integration.py` is a real bridge. It is not "missing", and it is not "connected" for the default workstation or for `OPS_STUDIO_BRIDGE`.
- Workers resolve to `backend/worker` from the launcher cwd, the runbook cwd, and a backend-only `PYTHONPATH`. Root `worker/` is a package shim.
