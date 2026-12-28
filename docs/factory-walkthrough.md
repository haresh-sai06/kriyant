# Factory walkthrough

Factory opens directly on the walkthrough. **Advanced · Graph** opens the existing knowledge graph at /factory#graph. Choose **3D walkthrough** there to return. Machine twins also provides a full-screen dialog. Each viewer releases its scene and microphone on exit. Use **Reload floor** after onboarding machines or changing relationships.

## Data boundaries

Workspace loads the active organisation's enterprise graph, filters production edges using the existing floor layout and arranges disconnected machines without inferring connections. Positions and equipment models are illustrative. Machine indices are local to a layout. Use the enterprise asset ID for persistent references.

The selected machine refreshes from the machine-detail API every three seconds. The API returns the latest 80 samples across signals and any saved forecasts. A short linear estimate uses five to eight recent good samples with consistent units, distinct timestamps and gaps of at most 15 seconds. It is an extrapolation one average sample interval beyond the latest observation. A stored remaining-life forecast is a separate estimate with its own computation time. Neither is a machine control or a confirmed failure. Graph status is a snapshot at floor load.

The separate **100-machine simulation** uses the packaged beverage plant and simulated warning. It does not fetch customer readings, save assets or change the workspace selection.

## Voice

Set WALKTHROUGH_LIVE_AI=true in the local Compose environment and supply SARVAM_API_KEY to the API service to enable this viewer independently of DEMO_MOCK_AI. When the viewer override is off, it follows the normal Sarvam settings. Keep credentials server-side. Recreate the API container after environment changes.

Only users with twins:read can use the three voice endpoints. Public demo read-only restrictions still apply. The API shares the existing hourly AI request limit. Clicking the microphone sends a recording to Saaras after the second click or 12 seconds. Typed or transcribed questions go to Sarvam 105B for a restricted query plan. The viewer computes answers from the selected readings and graph. Answers play automatically through Bulbul. Replay repeats the most recent answer. Factory speech uses the first 480 characters and translates when requested. Use localhost or HTTPS for microphone access.

## Validation

From frontend run `node --test "src/lib/spatial/*.test.ts" src/components/walkthrough/walkthrough.test.ts`. Run the backend tests in the repository Python environment with the sibling simulator, CLI, agent service and mock ERP available. No model credentials are needed for unit tests.

The four studio assemblies and edge data under frontend/public/walkthrough come from assets/flow-lab/export_studio.py. The other GLBs come from assets/equipment and assets/scale-study. Update the simulator ID mapping in plant.ts when the catalog changes.

## Workflow review

Connecting machines or creating new twins opens review. Reopen **Plan workflow** from the workspace. Graph editors can add, reverse, edit or remove proposed feeds. Sarvam sees machine and line labels, industries, types, anonymous site and line groups and numbered connections. Proposals are temporary. Large inventories use sorted groups of 48 with four prior machines for context. Check links between groups manually. Existing graph connections are preserved. Approval saves the additions and audit entry together and reloads the illustrative 3D layout. A stale review must be reopened. Single chains of two to eight machines on one line get illustrative roller transfers. Other flows use animated paths.

## Failure exercise

Select a station and use **Simulate failure**. The red station is the simulated stop. Amber stations are assumed to wait once their buffers drain and all recorded feeds are blocked. Violet stations remain uncertain because of another input or a cycle. Neither buffer duration nor actual downtime is predicted. **Reset simulation** restores flow. Telemetry continues independently.

The simulation computes the explanation from the dependency graph, then calls Sarvam Bulbul for spoken narration in the selected language. If audio is unavailable the explanation remains on screen. Use **Replay** to retry. No fault, incident or change to an asset is written to the backend.


## Workspace voice assistant

Use the sparkle button in the ribbon, then tap the orb to speak. A pause, a second tap or the 20-second limit ends recording. Keyboard input uses the same planner. Spoken results play automatically. Controls & pairing contains the existing approval and phone settings. Review controls and active workflow steps stay visible. Voice services require the server-side Sarvam key and live AI enabled globally or through WALKTHROUGH_LIVE_AI. The optional three-twin scenario and phone relay use KRIYANT_DEMO_SCENARIO=1 in a development environment.

History starts collapsed. The workspace and factory each keep up to 40 text exchanges per user, role and workspace in browser local storage. The simulation is separate from the workspace floor. History is a transcript, not a prompt sent with future commands. No recording files are kept by the browser UI. Use Clear history on shared devices because browser storage persists after logout. Recordings go to Sarvam for transcription, and responses including workspace results go to Sarvam for speech.
