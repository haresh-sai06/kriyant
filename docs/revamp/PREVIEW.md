# Spatial preview switch

Phase 02 adds a presentation layer. It is off until this browser tab opts in. It does not add a route, a provider, a poller, or a second theme control.

## Enable and disable

| Action | Result |
| --- | --- |
| Open `/factory` with no stored flag | Classic factory page. The preview chunk is not imported. |
| Open `/factory?spatial=1` | After hydration, `sessionStorage["kriyant.spatial.preview"]` becomes `"1"`. The `spatial` parameter is removed with `history.replaceState`. Other query parameters and the hash stay. The factory page does not remount, so its existing fetch state stays. |
| Reload `/factory` in the same tab after that | Preview comes back from `sessionStorage`. A new tab has empty `sessionStorage`, so it stays classic. |
| Classic view button, or `/factory?spatial=0` | The flag and every `kriyant.spatial.*` key are removed. The parameter is stripped. Factory machines, the selected id, and the open forms stay in the page state. Focus moves to the factory title. |
| Storage read or write throws | Classic. `spatial=1` or `spatial=0` is still stripped so the address bar does not claim a mode the browser could not store. |
| Unrecognized `spatial` value | Ignored. It is left in the query. A stored `"1"` still means preview. |
| Both `spatial=1` and `spatial=0` | The last one wins. |
| Sign out, or the existing `session-ended` event | `clearPreviewStorage` removes `kriyant.spatial.*` only. Theme, language, and the active organisation key stay. A failed sign-out does not clear the flag. |
| Change organisation | The shell remounts `main` because its key is `orgId`. Factory state, including the inspector, starts empty. The session flag is not cleared, so preview can return for the new organisation with no asset selected. The frame also closes the inspector when `orgId` changes without that remount, and it hides the asset id that was current at the change. |

The stored value is the string `"1"` only. Any other stored value is classic. The preference is `sessionStorage`, not `localStorage`.

While classic, `/factory` still renders its own header, canvases, blast radius, and model tool. The only added mount is `PreviewSearchSync`, which renders nothing and reads the query. It does not fetch, and it does not register a shortcut.

## What the frame shows

The frame wraps the existing factory page. It does not call `fetchMachines`, `fetchKnowledgeGraph`, or `fetchBlastRadius`.

The bar shows the enterprise-twin fetch mode, the selection mark, and the evidence time from the asset already selected by `selectedId`. An empty `selectedId` is no selection. The factory client placeholders `Synced` and `Awaiting telemetry` are not timestamps.

The inspector is closed until Inspect selection is used. It shows the asset name, code, and id. It does not show status, archetype, or position, because `normalizeMachine` can rewrite those (GAPS G20). A live fetch is labeled as a fetch, not as a running motor.

Classic view, Inspect selection, and Close are in the page flow. Below 1100 px the inspector stacks under the factory content. Below 768 px the selected name and Classic view take the full bar width. Nothing in this phase is a fixed bottom dock, so those controls are not covered by one.

## Focus, Escape, and drawers

| Layer | Owner | Shortcut | Escape | Stack |
| --- | --- | --- | --- | --- |
| Account dialog | `AccountMenu` in `Session.tsx` | none | Browser closes the native dialog | Native top layer |
| Command palette | `EnterpriseProvider` and `CommandPalette` | Ctrl/Cmd+K | Provider closes it | `.ent-cmdk-backdrop` 90 |
| Web terminal | `EnterpriseProvider` and `WebTerminalDrawer` | Ctrl/Cmd+` | Not handled. The drawer's close button owns it. Spatial does not take Escape while it is open. | `.ent-term-dock` 60 |
| Ribbon and account button | `EnterpriseRibbon` | none added | none | `.kr-header` 30 |
| Spatial inspector | `FactoryPreview`, only while the sheet is open | none | Closes the sheet and focuses Inspect selection | 2, inside the stage |
| Factory page | existing factory controls | none added | none | 1 |

Spatial registers no global chord. `SPATIAL_GLOBAL_CHORDS` is empty. The microphone has no chord. The ribbon voice action still navigates to `/overview#quick-voice-input`. Phase 06 calls `getUserMedia` only from the Microphone button in `VoiceDock`, and only after preview has mounted that dock. Classic mode does not load the dock. Escape during a recording cancels the clip and stops the tracks. It does not close the inspector. There is still no microphone shortcut.

The keydown listener is added only while the inspector is open and is removed when it closes or the frame unmounts. If the account dialog, palette, or terminal is open, the listener does not call `preventDefault`.

Closing the inspector focuses `#spatial-inspect-selection`. Classic view focuses `#factory-floor-title` and draws a two-pixel outline until that title blurs.

## Phase 03 floor

While preview is on, the frame replaces the classic canvases with one spatial floor. Floor is the initial presentation. List and Dependencies keep the same selected id. Advanced mounts the existing factory page, including its split view and graph controls, and unmounts the spatial floor.

The upper left shows the organisation name, a line title from the loaded line labels, the factory fetch mode, and the latest parsed evidence time. The upper right is Floor, List, Dependencies, Advanced, Classic view, and Inspect selection. Counts are derived: assets with no timestamped sample, and open or acknowledged incidents linked to those asset ids. Loading and a failed incident fetch are not shown as zero.

The floor uses surveyed coordinates only when the caller passes a finite `verified` point. The factory page does not. Other connected assets get a stable illustrative line, labeled as such. Assets with no production link stay in an unplaced list and are not joined by a conveyor. The camera fits when the organisation scope is first ready, or when Fit is pressed. A telemetry update that does not change positions does not move it.

Selection is one id. The preview stores it in `?asset=`. Empty selection is the line, not the first machine. Classic mode still selects the first machine when the previous id is gone, and it does not write `asset`.

No second machine poller is started. The preview does not call `getUserMedia`, and it does not download a model.

## Phase 04 line

The floor still has one WebGL stage, and only while preview is on. Classic mode does not import it.

A placed asset uses a reviewed family model only when the caller sets `classSource` to `declared` and the class token is press, hydraulic press, feeder, or conveyor. The factory page sets `classSource` to `unavailable` and does not read `MachineAsset.archetype` (G22). With no declared class, the stage keeps the Phase 03 block unless `geometrySpec` validates. A valid spec is labeled Generated. External texture URLs, denied keys, and over-budget segment requests are rejected and the block is shown instead. Animation fields are ignored. Nothing in this stage moves.

Reviewed geometry is cached by model and revision, not by asset or organisation. Generated geometry is not put in that cache. Selection and the signal lamp recolor in the existing frame. They do not rebuild meshes. The stage pauses when the document is hidden or the canvas is off screen. Pixel ratio is capped at 1.5, and at 1 while Reduced detail is on. Save-Data switches to Reduced detail after hydration. Fit and that detail control stay in the stage tools. If WebGL fails, the asset list is shown and "Try the 3D stage again" remounts the canvas without a factory refetch.

There is still no model download, no microphone, and no second machine poller.

## Phase 05 focus

Inspect selection opens a read-only evidence sheet. The floor camera moves from the line, to the selected asset, to a closer inspection pose, and back to the stored line pose. The move lasts 600 ms. Reduced motion snaps. Pointer drag, Escape, or another selection cancels the in-flight move and keeps the current asset. Escape while the sheet is open still closes only the sheet. Show the line clears the selection and restores the presentation and the focused control from before the selection.

The sheet order is condition, machine, operating state, source and sample age, the selected signal, observation, value and unit, approved limit, trend, evidence, and actions. The same signal is used in the text and on the mesh. A factory machine has no sample time and no approved limit after `normalizeMachine` (G24), so the sheet says the trend is not substantiated and does not call the number current. An open or acknowledged incident is a warning and does not name a part. Offline fetch is disconnected and the number is last known.

Inspection clones materials on the selected asset and fades the others. Leaving inspection assigns the original material back. Reduced detail keeps the selection outline and does not clone transparent materials. A schematic sensor pin is labeled illustrative. Without a verified part, the whole asset is outlined (G23). The sheet says this is a model inspection, not a camera view.

While the sheet is open, the factory page calls the existing `fetchBlastRadius` for that asset. That call does not set `blastAssetId` and does not change the classic blast toggle. A non-live result is unavailable. Downstream rows are possible impact, not observed incidents. Severity, exposure, and estimated hours are not shown. A failed impact query leaves the machine panel as it was.

The detail link is still `/machine-twin` with no asset id. Phase 05 does not add a poller or a model download.

## Phase 06 questions

While preview is on, a question dock sits in the page flow under the stage. It is not `position: fixed`. Its width is at most 680 px, with a safe-area inset at the bottom. Classic view, Inspect selection, and Fit stay in the stage tools above it.

The field is typed first. Microphone, Cancel recording, Stop recording, Ask, and Stop audio are separate buttons. The microphone starts only on that button. One clip is recorded. Stopping it discards the bytes: factory speech-to-text is not connected (G25). The transcript field is what Ask submits. Play answer is optional and does not start by itself. Captions stay on screen when speech is unavailable.

The matcher is a fixed phrase list, including Tamil and code-switched lines. It is not a conversation. Supported commands are listed in the dock. “Which machine needs me?” uses open or acknowledged incidents already loaded. Several matches ask for a choice and do not move the camera. “Show me why”, “What changed?”, and “Which machines depend on it?” use the current selection for “it”. An organisation, user, or role change remounts the dock and drops that memory. A focus moves the existing factory camera when the target is resolved. Playback does not gate that move.

A live factory machine still has no sample time and no approved limit after `normalizeMachine` (G24). The dock says so. The sentence “M-12 is at 6.5 mm/s, below its 7.5 mm/s limit” is only for a caller that supplies a timestamp, a matching unit, and a freshness window. No part is named (G23). Dependencies are named from the graph already loaded. The dock does not call `fetchBlastRadius`. “Prepare a draft” is a link to `/overview#quick-voice-input` and does not submit a rule. Routes, shell commands, acknowledgements, handovers, simulators, gateways, and workflow saves are refused and write nothing.

Play uses `window.speechSynthesis` when the browser has it, with the language registry’s spoken code. Tamil stays `ta-IN`. Assamese asks the browser for `bn-IN`. The enterprise ribbon code `or-IN` is not in the registry, so that plan says playback would use `en-IN`. Studio translate and Bulbul are not called.

## Phase 07 check

The preview checklist, picture fallback, and moderator sheet are in `docs/revamp/SURVEY.md`. No participant was present. The note table is blank.

The floor lead names one supplied warning or open incident and does not use mesh size. It is in the page flow at every width. Below 768 px it is full width, above the shorter stage and the asset list. Loading and an unavailable incident list do not name a machine. Amber copy says the warning mark is not selection, not hazard paint, and not a running motor. When a reviewed model draws amber and black stripes, the stage caption says that paint is not a warning.

`demoNote(true)` is the word Simulation. The factory page still passes `demo={false}` (G26). A shared workspace is not labeled.

“What needs your attention?” is the same closed attention command as “Which machine needs me?”. A supplied `warning: true` counts. The factory adapter sets that flag false. “Has a limit been crossed?” is a closed limit command. A rise below an approved limit is not a crossing. A factory machine with no timestamp and no approved limit is not graded (G24). The dock sentence says the buttons do not start, stop, or connect equipment.

## Phase 08 home

The same session flag also covers `/`, `/organisation`, `/integrations`, `/ops/onboard`, `/ops/onboard/:id`, `/ops/connections`, and `/ops/connections/:id`. `/factory` keeps its own preview. `/ops`, `/ops/machines`, and every other route stay classic. The flag is still off until `?spatial=1` or a stored `"1"`.

On `/`, preview replaces workspace setup and the live workspace poller. It does not replace `?view=rules`, `?view=draft`, `?view=incidents`, or `?view=members`. Those stay the classic forms. While the home chunk loads, the classic page is the only poller. After the chunk loads, that classic tree unmounts. A failed chunk returns the classic page with a short notice.

Organisation, integrations, Operations onboard, and Operations connections only gain a source label and Classic view. The existing wizard and forms stay mounted once. The label does not fetch, does not copy an endpoint address, and does not start a simulator.

Preview asks for a line and a source when several are returned. Classic still selects the first option. Both discovery calls are `GET /v1/enterprise/live/discover/{source}`. Both connect posts are `JSON.stringify({source, line, keys})` to `/v1/enterprise/live/connect`. Setup posts the same `{organisation, factory}` body as classic Continue, including industry `it` or `manufacturing` and the session language. Navigation does not post that body.

An empty asset list draws no equipment. Unknown equipment uses a generic placeholder. Discovery has no sample time (G27), so those cards say the sample time is not on the record and do not say “No recent data”. “Needs mapping”, “No recent data”, and “Ready to connect” appear only when the record supports them. A label such as “Hydraulic press” stays generic unless the caller passes `classSource: "declared"`. The live adapter does not.

A second click while a connect or setup request is in flight does not post. The same successful body does not post again. An unknown result, including a dropped connection, asks for a reload of the workspace or the organisation list before another submit. A React remount starts from an idle ledger and does not replay the POST. The ledger is memory only, so leaving the page forgets an in-flight write. A later click can submit, and a duplicate connect can receive the existing HTTP 409.

After a successful connect, the next workspace read opens an asset only when a returned id is listed for that source. Otherwise the home record stays and the missing id is named. No card is invented. Generate illustration is a separate button for `twins:write` on a connected asset. It loads `TwinSynthesizer` on that click. It does not connect a source and does not start monitoring.

Returning workspaces link to `/?view=rules`, `/?view=incidents`, `/handover`, and `/overview`. Those links do not write.

## Phase 09 inspection

The same session flag also covers `/machine-twin`, `/machine`, and `/ops/machines/{id}`. `/ops/machines`, `/factory`, and `/overview` stay out of this inspection. The flag is still off until `?spatial=1` or a stored `"1"`.

On those three routes, preview replaces one region: the twin detail stack, the machine-view press, or the operations overview schematic and its sensor list. The fleet list, the simulator, the single twin synthesizer, the studio history, the studio simulator buttons, the operations history tab, and the operations series fetch stay mounted. While the inspection chunk loads, the classic region is still the one on screen. After the chunk loads, that region unmounts so two scenes of the same machine are not active.

Assembled and Transparent are always available. Exploded is available only for an authored hierarchy. Live payloads do not have one (G29), so Exploded stays off there. The evidence fixture uses an illustration labeled as a visualization. It is not a measured machine and not a camera view.

IT vocabulary is used only when the session industry is `it`, or when a studio asset’s industry field is `it`. The asset name is ignored. A missing enterprise industry that the client fills as manufacturing is labeled as that fill-in (G28). CPU and memory keep the unit and the timestamp that are already on the sample.

Generate illustration and image upload appear only where `twins:write` or `*` is on the session, and only after a click. Operations and Studio do not offer them. Choosing a file stores its name in the page and does not send the bytes. A returned shape is checked against the existing geometry schema and does not replace a reviewed model while it is unconfirmed.

## Rollback

Remove `frontend/src/components/spatial/`, `frontend/src/lib/spatial/preview.ts`, `frontend/src/lib/spatial/usePreview.tsx`, `frontend/src/lib/spatial/preview.test.ts`, `frontend/src/lib/spatial/floor.ts`, `frontend/src/lib/spatial/floor.test.ts`, `frontend/src/lib/spatial/hero.ts`, `frontend/src/lib/spatial/hero.test.ts`, `frontend/src/lib/spatial/focus.ts`, `frontend/src/lib/spatial/focus.test.ts`, `frontend/src/lib/spatial/voice.ts`, `frontend/src/lib/spatial/voice.test.ts`, `frontend/src/lib/spatial/survey.ts`, `frontend/src/lib/spatial/survey.test.ts`, `frontend/src/lib/spatial/home.ts`, `frontend/src/lib/spatial/home.test.ts`, and `frontend/src/lib/spatial/useHomePreview.tsx`. Restore `frontend/src/app/factory/page.tsx`, `frontend/src/app/page.tsx`, `frontend/src/app/organisation/page.tsx`, `frontend/src/app/integrations/page.tsx`, `frontend/src/app/ops/onboard/page.tsx`, `frontend/src/app/ops/onboard/[connectionId]/page.tsx`, `frontend/src/app/ops/connections/page.tsx`, `frontend/src/app/ops/connections/[id]/page.tsx`, `frontend/src/components/Session.tsx`, and `frontend/tsconfig.json`. The session flag can be removed by signing out or by setting `spatial=0`. No server data is written by the switch, the floor, the line stage, the evidence sheet, a factory question, or the home label. Home preview writes only when Continue, Discover assets, or Connect selected is used, and those calls are the existing enterprise handlers.

Phase 09 also adds `frontend/src/lib/spatial/inspect.ts`, `frontend/src/lib/spatial/inspect.test.ts`, `frontend/src/lib/spatial/useInspectionPreview.tsx`, `frontend/src/components/spatial/InspectionSlot.tsx`, `frontend/src/components/spatial/InspectionView.tsx`, and `frontend/src/components/spatial/inspectionScene.ts`. Restoring `frontend/src/app/machine-twin/page.tsx`, `frontend/src/components/KriyantWorkspace.tsx`, and `frontend/src/components/ops/MachineDesk.tsx` removes the mount. The inspection view does not upload, synthesize, or simulate by itself.
