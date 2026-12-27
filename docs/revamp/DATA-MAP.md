# Display data map

Phase 01. Pure adapters live in `frontend/src/lib/spatial`. They do not fetch, poll, cache, or write. Each function reads one existing response shape. A display label is never an identity. Stores are not merged.

Checked against the product tree at `cc8c235` (parent `ada550c`; product files still match `fae3945`). No route or client was changed in this phase.

## Identity

`ResourceRef` is `source + kind + authorized scope + opaque id`. `generation` is stored for stale-response checks and is not part of identity. `sameResource` can be true across generations. `acceptScoped` rejects a generation or enterprise membership-revision mismatch as stale, and rejects a different org, site, line, subject, or account as a scope mismatch.

| Source | Scope that must be present | Opaque id | Not an id |
| --- | --- | --- | --- |
| `enterprise-live` | organization, active membership | live asset id from connect (`new_id("asset")`) | label, `name`, external key, line label |
| `enterprise-twin` | organization, active membership | `KGNode.id` where `node_type` is `asset` | label, `MachineAsset.code`, grid position |
| `studio` | signed-in account | `machines.id`, for example `M-12` | display name, sessionStorage selection |
| `operations` | site, subject, and the line when membership is line-restricted | `assets.id` UUID | `assets.code` such as `M12`, dossier class |

Org A and org B can both show the label `M-12`. They stay two refs. A live asset and a twin node with the same label stay two refs. The only cross-source id pair this module will carry is the one in `backend/app/integration.py` `asset_key`: Studio machine id `M-12` to `ops.ASSET_M12_ID` (`cccccccc-cccc-4ccc-8ccc-cccccccc0001`), and only when the caller passes that mapping with `bridgeActive: true` and the destination grants access. `M12` is not that pair. `OPS_STUDIO_BRIDGE` is a different switch and defaults off.

Duplicate labels are shown as `label · line · source · scope`. If that full string still collides inside one bundle, the opaque id is appended.

## Time

`parseInstant` is the only normalizer.

| Input | Result |
| --- | --- |
| `null`, blank | `epochMs: null`, unit `absent`. Not fresh |
| finite number, or a numeric string | unix seconds, unless the absolute value is at least `1e11` or the caller passes `unix-milliseconds`. `0` is a real instant |
| ISO-8601 | `Date.parse`. The same civil instant as the matching unix seconds |
| unparseable | `epochMs: null`. Not fresh |

Kept beside the normalized instant: raw source value, unit, basis (`source-observed`, `receipt`, or `server`), sample quality, expected cadence, fresh window, and the original metric name. Zero and negative measurements stay numbers. `null` is not coerced to `0`.

Freshness from `classifyFreshness`: no epoch is `untimed`; no clock, a non-finite age, more than 2 seconds of future skew, or neither cadence nor window is `undetermined`; age past the window is `stale`; age past the cadence is `delayed`; otherwise `fresh`. Enterprise live uses `workspace.gap` seconds as the window (`MAX_GAP` is 15 in `backend/app/enterprise/sources.py`) and does not trust the boolean `fresh` when the timestamp is missing or old.

Operations snapshot rows use the server status word (`fresh` / `stale`) after a parseable `observedAt`. `monitor.stale` forces stale. A blank value is `missing`, not zero. `receivedAt` is receipt time and is not the sample time. The ops client type `OpsSnapshot` omits `receivedAt` and `originalUnit`. `backend/app/v1/ops/telemetry.py` sends both. The display wire keeps them optional so a client snapshot still typechecks, and a caller that has the wire fields can pass them through.

## Claims that stay independent

| Claim | What it may use | What it must not use |
| --- | --- | --- |
| Operating mode | only `running`, `stopped`, `idle` | `nominal`, `online`, `healthy`, `warning`, `critical`, `watch`, `unknown`, `offline`, `connected` |
| Connection | sample availability and transport | motor state, health score, forecast severity |
| Health | rules below | `KGNode.status`, `MachineAsset.status`, a score, a limit from the fallback table |
| Severity | withheld unless a later phase has an approved source | forecast severity, draft SAP notes, the words on `status` |
| Forecast eligibility | operations dossier revision, limit approval, `forecastReady`, synthetic and demo flags | a health color |
| Selection | the caller’s ref, if that ref is in the current bundle | health, and any ref from another scope |

Health:

- Enterprise live and Studio never return `clear`. An open or acknowledged incident is attention and stays on the machine when the feed is offline or stale. A unit mismatch is attention. No samples, no timestamp, a stale sample, or a delayed sample is `none` with that reason. A fresh live sample with no incident is still `unverified`, not green.
- Enterprise twin nodes never return `clear`. A finite `health_score` or a forecast row is `unverified`. Missing both is `missing`. Forecast severity is withheld. A draft SAP id is `draft-not-delivered` and `opensTicket` is false.
- `adaptEnterpriseMachineAsset` ignores `normalizeMachine`. Unknown family stays `unknown` (not `press`). Null health stays missing. Signals are untimed because `MachineAsset` has no sample timestamp. Placement is `unsurveyed`.
- Operations can return `clear` only when the monitor is configured (`primary` is not `observing`), quality is `good`, `observedAt` parses, freshness is `fresh`, the value is non-null (zero is allowed), transport is not down, there is no open incident, no current advisory, and no unit mismatch. A stopped asset can be clear. No timestamp cannot. An open incident stays attention during an outage. A current advisory is attention, not a critical severity, and does not open a ticket.

Operations forecast, checked in this order: `forecastReady === false` → not ready; active deployment revision disagrees with the prediction → incompatible revision; no latest prediction → unknown; `predictions.synthetic` or every latest row `demoReference` → unsupported; a current advisory with an approved limit and a compatible (or missing) deployment → eligible; no approved limit → not eligible; otherwise unsupported. `OpsDossier.illustrativeModel` is the literal `true`, so a dossier model is illustrative and `partsVerified` is false. The client type has no verified-parts state.

## Source fields

### Enterprise live — `GET /v1/enterprise/live/workspace`

Adapter: `adaptEnterpriseLive`. Provenance string: `v1.enterprise.live.workspace`.

| Wire field | Display use |
| --- | --- |
| `assets[].id` | machine ref id |
| `assets[].label` | display label only |
| `assets[].name` | unused. Not an id |
| `assets[].source` `host`, or a catalog source with `kind: host` | family `it-host`. Anything else is `unknown`. There is no archetype on this payload |
| `assets[].line` plus `lines[].label` | line id and line label |
| `assets[].mode` | feed mode only when it is `live` or `simulated`. Not an operating mode |
| `assets[].has_model` | present illustrative geometry, or missing. Parts are not verified |
| `signals[].name` | original metric name. Signal id is `assetId + unit separator + name` |
| `signals[].value`, `unit` | measurement. Null stays null |
| `signals[].ts` | source-observed unix seconds |
| `signals[].available` | connection, together with freshness |
| `signals[].fresh` | not authoritative |
| `rules[]` active, same asset and `spec.signal` | expected unit only |
| `incidents[]` | incident links. Open and acknowledged stay visible when the feed is down |
| `gap` | fresh window in seconds |
| `chart[]` | `[unix seconds, value]` via `readEnterpriseChartPoint` |
| positions | none. The connect grid is not a survey (`GAPS.md` G7) |

Permissions copied from the session string list, including `*`: read `twins:read`, connect `connectors:manage`, draft `workflows:create`, approve `workflows:approve`, incident `incidents:manage`, handover `handovers:create`. Revoked, forbidden, and offline bundles are empty and grant nothing.

### Enterprise twin — graph node, not `MachineAsset`

Adapter: `adaptEnterpriseTwinNodes` reads `EnterpriseTwinNode` (the `serialize_node` shape plus forecast rows). Nodes with another `org_id`, or with `node_type` other than `asset`, are dropped. Provenance is whatever the caller passes (the graph client does not invent one here).

| Wire field | Display use |
| --- | --- |
| `id` | machine ref id |
| `label` | display label, else the id |
| `archetype` | family only for press, cnc, robot, conveyor, reactor, furnace, turbine, rack, loom, host, it-host. Other strings, including `not-a-real-class`, stay `unknown` |
| `status`, forecast `severity` | not operating mode, not connection, not severity. See G6 |
| `health_score` | presence only. The number is not a health claim |
| `position` | `unsurveyed` |
| `geometry_spec` | illustrative model, parts not verified |
| forecasts | withheld advisories. Limits unverified (G5). Eligibility `limits-unverified` |

`adaptEnterpriseMachineAsset` is a separate refusal path for the normalized client object. Do not feed it a live-workspace asset.

### Studio — `GET /api/workspace`

Adapter: `adaptStudioWorkspace`. Provenance: `api.workspace`.

| Wire field | Display use |
| --- | --- |
| `machine.id` | machine ref id. Account scope is separate |
| `machine.name`, `machine.line` | display |
| `machine.status` | operating mode only for running, stopped, idle |
| `readings[].metric`, `value` | observation. Zero stays zero |
| `readings[].recorded_at` | source-observed ISO. Absent is untimed even if `fresh` is implied elsewhere |
| `readings[].source === simulator` | feed mode simulated |
| incidents, citations, tickets | incident links and evidence. A citation with no `reviewed_by` is unsupported. Tickets are labeled Studio demo tickets |

All write capabilities stay false. When `processRouterMounted` is false, `POST /api/handovers` and the process acknowledge route are omitted from the listed native actions. The pages still own those handlers when the process router is mounted. This module does not call them.

### Operations — `GET /v1/ops/snapshot` plus `OpsDossier`

Adapter: `adaptOperations`. The snapshot and the dossier are not joined to enterprise or Studio by code or label. Context site, subject, and line must match the scope or the bundle is forbidden. A line-restricted scope drops assets on other lines, and drops incidents whose machine was dropped. Incidents with no machine stay. Provenance is `snapshot.provenance.source` when present.

| Wire field | Display use |
| --- | --- |
| `assets[].assetId` | machine ref id |
| `assets[].code` | display label only |
| `assets[].lineId` | line. Label comes from the caller’s line table, not from string-matching a site |
| `assets[].state`, `signals[].mode` | operating mode, first known signal mode, else asset state |
| `monitor` | configured when `primary` is not `observing`. `transportDown` and `stale` are connection and freshness, not health by themselves. `primary: incident` keeps the incident visible |
| `signals[].code` | original metric name |
| `signals[].value` | decimal string. `"0"` and `"-2.5"` stay numbers |
| `signals[].unit`, `originalUnit` | actual and original. Mismatch if they differ, or if the active binding unit differs |
| `signals[].quality` | `good`, `bad`, `uncertain`, else unspecified or missing |
| `signals[].observedAt`, `receivedAt` | source time and receipt time |
| `signals[].source.transport`, `simulator` | connection and feed mode |
| dossier `machineClass` | family, same allow-list as twin archetypes |
| dossier limits, bindings, deployments, `predictions.latest` | advisory validity and forecast eligibility. `opensTicket` on the document is ignored and stored as false |
| `predictions.synthetic`, `demoReference` | withhold. Not eligible |
| `serverTime` | server basis, not the sample time |

`canRead`, `canConnect`, `canDraftRule`, and `canApprove` follow the four server booleans already on the ops client. `canAcknowledgeIncident` and `canPublishHandover` stay false here. `triage.test.ts` already asserts a client flag cannot grant close or assign. Acknowledgement and handover stay on `/incidents` and `/handover`.

## Navigation

`resolveNavigation` returns a verified href, a workspace-only href, or an unavailable reason. It does not navigate.

Verified hrefs, and only these, carry the destination id:

- operations machine → `/ops/machines/{id}`
- operations incident → `/incidents/{id}`

These pages do not read a resource id from the URL, so the link is workspace-only and `carriesResourceId` is false:

| Intent | Href |
| --- | --- |
| Enterprise live machine or workspace | `/` |
| Enterprise live incident | `/?view=incidents` |
| Enterprise live handover | `/operations` (enterprise handovers, not `/handover`) |
| Twin machine | `/machine-twin` |
| Twin workspace | `/factory` |
| Twin incident or handover | `/operations` |
| Studio machine | `/machine` |
| Studio incident | `/process` |
| Studio handover | `/process#handover` |
| Operations workspace | `/ops` |
| Operations machine list | `/ops/machines` |
| Operations handover | `/handover` |

`frontend/src/app/overview/page.tsx` links to `/machine-twin?asset=`. `frontend/src/app/machine-twin/page.tsx` does not read that query. The resolver does not invent a deep link for it. Studio machine choice is `sessionStorage` key `kriyant.asset` (`Fleet.tsx`, `KriyantWorkspace.tsx`), not `machine_id` in the URL.

A cross-source target without the explicit mapping, or with the bridge inactive, opens the other workspace catalog (`/`, `/factory`, `/machine`, or `/ops`) with no id in the href. A mapped resource the caller cannot access is unavailable (`forbidden`), not a silent id transfer. Revoked membership has no href.

## Refresh

Nothing in `frontend/src/lib/spatial` calls `setInterval`, `setTimeout`, `fetch`, `WebSocket`, or `EventSource`. `SPATIAL_POLLING` is `disabled`. These owners already refresh. This phase does not start another poller.

| Source | Owner | Interval |
| --- | --- | --- |
| Enterprise live | `frontend/src/app/page.tsx` `setTimeout(load, 2500)` after each workspace response. Server loop in `backend/app/enterprise/live.py` `run_live`, about 2 s plus collection. `feed.latest.ts` is unix seconds | client 2500 ms, server about 2 s |
| Enterprise twin | `frontend/src/app/factory/page.tsx` `loadData` on mount and on `subscribeOrgChanged` (`kriyant-org-changed`). `fetchMachines`, `fetchKnowledgeGraph`, `fetchBlastRadius` in `twinApi.ts` | not the 2.5 s live poll |
| Studio | `frontend/src/components/KriyantWorkspace.tsx` `setInterval(pull, 6000)` | 6000 ms while that page is visible |
| Operations snapshot | `frontend/src/lib/ops/plant.ts` `nextDelay`, 2 s doubling to 30 s | per snapshot request |
| Enterprise session | `EnterpriseProvider` recheck about 60 s | `GET /v1/enterprise/session` |

`MachineDesk.tsx` also has a 15 s tick. It is not a spatial poller and this phase does not attach to it.

## Native actions

The catalog names the existing client and path. Calling one of them remains that client’s job. A view change must not connect a gateway, save a rule, acknowledge a ticket, or publish a handover.

| Id | Method and path | Client |
| --- | --- | --- |
| enterprise-live-read | `GET /v1/enterprise/live/workspace` | enterprise live page |
| enterprise-live-connect | `POST /v1/enterprise/live/connect` | enterprise live page |
| enterprise-live-rule | `POST /v1/enterprise/live/rules` | enterprise live page |
| enterprise-live-pause | `POST /v1/enterprise/live/pause/{rule_id}` | enterprise live page |
| enterprise-live-member | `POST /v1/enterprise/live/members` | enterprise live page |
| enterprise-incident | `PATCH /v1/enterprise/incidents/{id}` | enterprise API |
| enterprise-handover | `POST /v1/enterprise/handovers` | enterprise API |
| enterprise-machines | `GET /v1/enterprise/twins/machines` | enterprise API |
| enterprise-graph | `GET /v1/enterprise/graph` | enterprise API |
| enterprise-blast | `GET /v1/enterprise/graph/impact/{asset_id}` | enterprise API |
| studio-workspace | `GET /api/workspace` | Studio API |
| studio-approval | `POST /api/rules/{id}/approval` | Studio API |
| studio-handover | `POST /api/handovers` | Studio API, only while the process router is mounted |
| studio-incident | `POST /api/twins/{id}/process/incidents/{incident_id}/acknowledge` | Studio API, same mount. Handler is `backend/app/routes/process.py` |
| ops-snapshot | `GET /v1/ops/snapshot` | ops client |
| ops-ack | `POST /v1/incidents/{id}/ack` | v1 client. Not granted by this module’s capability flags |
| ops-handover | `POST /v1/handovers` | v1 client. Same |

## Unresolved

- No surveyed machine position. Twin `position` and the live connect grid stay `unsurveyed` or `none`.
- No verified part decomposition. Geometry is illustrative.
- Enterprise live has no motor state and no forecast document. Operating mode stays unknown. Forecast stays `not-a-forecast-source`.
- `MachineAsset.status` and `archetype` are not safe to display. See G20.
- `KGNode.status` still means sample presence in live collect and severity after the predictive pass. The adapter does not copy it.
- Predictive `DEFAULT_SIGNAL_LIMITS` can still write incidents in the backend. The display model does not treat those as an approved limit or a severity.
- Ops client snapshots still drop `receivedAt` and `originalUnit` unless a caller passes the telemetry wire through.
- `/machine-twin?asset=` is not a verified deep link.
- Studio and enterprise selections are client state, not resource URLs.
- Cross-source identity beyond the single `asset_key` pair does not exist. Do not add one in the client.
