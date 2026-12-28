# Route and ownership map

Checkout `2b939ab` (tree identical to `fae3945`). Source of truth is the files named here, not `docs/ops/BOUNDARIES.md`. That older note says `/` is Studio and that `/ops` does not exist. Both statements are false in this tree.

Phase 01 re-checked this map on 2026-12-27 at `ada550c`. That commit adds only `docs/revamp`. `git diff fae3945 HEAD -- . ':(exclude)docs/revamp'` is empty. No route, shell, or client changed. The sections below still describe the product tree.

Phase 02 does not add or rename a route. It documents the `/factory` preview query in "Factory preview query" below. `layout.tsx` and `EnterpriseShell` are unchanged.

## After login, and on org switch

Signed out: `SessionGate` (`frontend/src/components/Session.tsx`) shows the sign-in form. `EnterpriseShell` is not mounted. Registration is offered only when `GET /api/auth/options` returns `registration: true`, which the API does for a loopback workstation that is not integrated (`backend/app/auth.py`).

Signed in, first URL `/`:

- No enterprise org, or the session says onboarding is required: create-workspace form.
- Otherwise: live digital twins for the active org, polling `/v1/enterprise/live/workspace`.

Org switch rewrites `kriyant-active-org-id`, refetches the enterprise session, navigates to `/`, and remounts `main` because `EnterpriseShell` keys it by `orgId`. Enterprise page state and the home poller restart. The terminal transcript clears if the drawer is open. Studio `/api` data and the Operations persona do not switch with the org. See `BASELINE.md`.

There is one enterprise ribbon on every signed-in page. A second, collapsed Studio ribbon (`frontend/src/components/Ribbon.tsx`, class `studio kr-secondary`) is also mounted where noted below. Default Studio ribbon state is collapsed.

## Shells

| Piece | File | Count |
| --- | --- | --- |
| Session gate | `frontend/src/components/Session.tsx` | One, in `frontend/src/app/layout.tsx` |
| Enterprise provider, ribbon, palette, terminal | `frontend/src/components/chrome/EnterpriseShell.tsx` | One each. Terminal and palette are outside the org-keyed `main` |
| Original Studio ribbon and workspace | `Ribbon.tsx`, `KriyantWorkspace.tsx` | Only on `/agent`, `/machine`, `/experience`, `/process` |
| Operations chrome | `OpsChrome` → `OpsShell`, which renders `Ribbon` again | Every `/ops/**` page, `/incidents`, `/incidents/[id]`, `/handover` |

Pages that render both ribbons: `/agent`, `/machine`, `/experience`, `/process`, `/ops`, `/ops/plant`, `/ops/machines`, `/ops/machines/[id]`, `/ops/connections`, `/ops/connections/[id]`, `/ops/onboard`, `/ops/onboard/[connectionId]`, `/ops/pipelines`, `/ops/pipelines/[id]`, `/ops/predictions`, `/incidents`, `/incidents/[id]`, `/handover`.

Pages with only the enterprise ribbon: `/`, `/overview`, `/factory`, `/machine-twin`, `/experience-twin`, `/process-twin`, `/agent-studio`, `/organisation`, `/operations`, `/inventory`, `/integrations`, `/intelligence`, `/administration`.

Enterprise ribbon tabs (`EnterpriseRibbon.tsx`, the grouped `ribbonTabs` list): Home `/`, Workspace `/organisation`, Digital twins `/factory`, Agent Studio `/agent-studio`, Operations `/operations`, Integrations `/integrations`, Intelligence `/intelligence`, Administration `/administration`. Overview is a command under Home, not its own tab. The original Studio tab list in `Ribbon.tsx` still points Home at `/`, Agent at `/agent`, Machine at `/machine`, Experience at `/experience`, Process at `/process`. Those Studio URLs remain valid. They are not the enterprise twins of the same names.

Command palette entries come from `ENTERPRISE_TABS` plus actions. They include routes that are not in the shortened tab strip, such as `/machine-twin` and `/ops`.

## Clients

| Client | Prefix | Identity | Fallback |
| --- | --- | --- | --- |
| `frontend/src/lib/api.ts` | `/api` | Session cookie. 401 outside `/api/auth/` dispatches `session-ended` | Throws. No mock data |
| `frontend/src/lib/enterpriseApi.ts` and `twinApi.ts` | `/v1/enterprise` | Cookie plus `X-Org-Id` and, in `local_dev`, `X-Dev-Role` | Failed reads return `source: "OFFLINE"` and empty collections. `fetchAgents` substitutes static `AGENT_REGISTRY` when the list is missing or empty, and marks that result `OFFLINE` |
| `frontend/src/lib/v1Api.ts` | `/v1` incidents, handovers, queues | `Authorization: Bearer <persona>` and `X-Demo-User`. When integrated, the server ignores that persona and uses the Studio subject map | `NEXT_PUBLIC_USE_MOCKS=true` never calls the API. A network throw silently switches to in-browser mocks. HTTP errors do not |
| `frontend/src/lib/ops/client.ts` | `/v1/ops` | Same persona headers, plus `Idempotency-Key` on writes, `credentials: include` | No mock fallback. Network and HTTP errors throw `OpsClientError`. Scope generation aborts stale calls |

`localOpen` in `Session.tsx` is the constant `false`. The Studio UI does not treat the browser as local-open.

## Enterprise routes

Role means the enterprise membership role and permission, not the Studio `operator` / `supervisor` role and not the v1 persona. `org_admin` with no `org_roles` row receives `*`. Any other role with no row receives `org:manage` and `twins:read` (`_resolve_permissions`). Aliases are in `backend/app/enterprise/auth.py`. Flag checks are not authorization.

Home query `view` is part of the route. Direct links are the ribbon and in-page links.

| URL | File | Role | Reads | Writes | Fallback | Primary action |
| --- | --- | --- | --- | --- | --- | --- |
| `/` | `src/app/page.tsx` | `twins:read` to see the workspace. `connectors:manage` to connect. `workflows:create` to draft. `workflows:approve` to approve, activate, pause. `incidents:manage` to acknowledge or resolve. `twins:write` to open the model tool. `org_admin` to add members | `GET /v1/enterprise/live/workspace` every 2.5s. Discover `GET .../live/discover/{source}` | Onboard `POST /v1/enterprise/orgs/onboard`. Connect `POST .../live/connect`. Rules `POST .../live/rules`. Pause `POST .../live/pause/{rule_id}`. Approve and activate `POST /v1/enterprise/workflows/{id}/approve` and `/activate`. Incident `PATCH /v1/enterprise/incidents/{id}`. Members `POST .../live/members` | Offline text and retry. Empty org shows setup. No assets shows connect or an administrator message. No invented readings | Watch one asset's signals, or create the workspace |
| `/?view=connect` | same | `connectors:manage` | discover | connect | "No new assets" or source errors | Discover, then connect selected keys to one line |
| `/?view=draft` and `/?view=rules` | same | create / approve as above | workspace poll | rules, approve, activate, pause | Replay failure stays on the API error. Author cannot approve their own pending rule | Submit a threshold rule for a fresh signal |
| `/?view=incidents` | same | `incidents:manage` to change status | workspace poll, which embeds enterprise incidents | PATCH status | Empty copy: "No incidents from connected twins." Link to `/operations` | Acknowledge or resolve an enterprise incident |
| `/?view=members` | same | `org_admin` | session | `POST .../live/members` | Other roles see the administrator sentence | Add an existing account |
| `/?view=new` | same | signed-in account | org list | onboard | Validation if any of the three names is blank | Create a manufacturing or IT workspace |
| `/overview` | `src/app/overview/page.tsx` | session plus whatever each enterprise call enforces | `getMachines`, `getPredictions`, `getIncidents`, `getGateways`, `getHandovers` | `voiceCommand`, `simulatorControl` | Offline / empty states in that page. Voice does not approve a rule | Scan enterprise status and send a voice command or simulator control |
| `/factory` | `src/app/factory/page.tsx` | `twins:read` to load. `twins:write` if the model tool is used | `fetchMachines`, `fetchKnowledgeGraph`, `fetchBlastRadius` for the selected asset. Hash `#graph` selects the graph | No layout save in this page. Create 3D model opens `TwinSynthesizer`, which posts synthesize and materialize | `OFFLINE` empty graph | Inspect the enterprise fleet or graph, or generate a model |
| `/machine-twin` | `src/app/machine-twin/page.tsx` | `twins:read` | `fetchMachines`, machine detail | none on the list itself | `OFFLINE` | Open one enterprise machine's telemetry |
| `/experience-twin` | `src/app/experience-twin/page.tsx` | experience read/write aliases of twins permissions | `fetchExperience` | `createExperience`, upload, review, translate | `OFFLINE` empty library. Hash `#upload` opens the form | File or review an enterprise lesson |
| `/process-twin` | `src/app/process-twin/page.tsx` | twins read / write | `fetchProcessTwin` | `createProcessShift`, `createProcessOrder` | `OFFLINE` | Add a shift or a production order on the enterprise process twin |
| `/agent-studio` | `src/app/agent-studio/page.tsx` | workflow permissions | `fetchWorkflows`, agents, traces | `createWorkflow`, simulate, approve | Empty workflow list. Hash `#traces` switches tab. `fetchAgents` can show the static registry as `OFFLINE` | Author an enterprise workflow and simulate it |
| `/organisation` | `src/app/organisation/page.tsx` | `org:manage` / hierarchy write for mutations | `getHierarchy` | `createHierarchyNode`, `onboardOrg`, `synthesizeTwin`, `extractDocument`, `proposeAdaptation`, `voiceCommand` | Empty hierarchy | Edit the org tree or run the 8-step onboard |
| `/operations` | `src/app/operations/page.tsx` | incident and handover permissions | `fetchIncidents`, `fetchHandovers` from `twinApi` (enterprise, not `/v1`) | `patchIncident`, `createHandover`, `generateHandoverBrief` | `OFFLINE`. Does not read `/incidents` or `/handover` | Acknowledge an enterprise incident or save an enterprise handover |
| `/inventory` | `src/app/inventory/page.tsx` | inventory permissions | `fetchInventory` | `createSparePart`, `checkSapStock`, `createSapNotification` | `OFFLINE` | Record a spare or draft a SAP notification |
| `/integrations` | `src/app/integrations/page.tsx` | `connectors:manage` for enterprise writes | `getGateways`, `getConnectors` | `createGateway`, `createConnector`, test, discover. Also `POST {NEXT_PUBLIC_EDGE_GATEWAY_URL or http://127.0.0.1:8040}/simulate-outage` and `/sync/flush` | Gateway errors surface as text. The edge routes take `active`, while the page sends `enabled` | Register an enterprise connector, or poke the loopback gateway |
| `/intelligence` | `src/app/intelligence/page.tsx` | `twins:read` | `fetchMachines`, `fetchPredictions`, blast radius | `generateAdaptationProposal` where that control is shown | `OFFLINE` predictions | Read enterprise forecasts. They are not Operations advisories |
| `/administration` | `src/app/administration/page.tsx` | `org:manage`, `audit:read` | roles, policies, audit | `saveRoles`, `savePolicies` | API error text | Edit role templates and approval policies |

Factory ids, units, and timestamps come from `/v1/enterprise/twins/machines` and `/v1/enterprise/graph`. Home readings come from `/v1/enterprise/live/workspace`. The same label can exist in both without being the same row. Home does not poll the graph. Factory does not use the 2.5 second live poll.

## Factory preview query

`/factory?spatial=1` is not a new route. It is a session presentation flag read by `PreviewSearchSync` on the existing factory page. `spatial=0` clears it. The parameter is removed from the address after it is applied. Unrelated query parameters and the hash stay. No other page mounts the preview frame. The factory reads remain `fetchMachines`, `fetchKnowledgeGraph`, and `fetchBlastRadius`. While the preview is on, the page also calls existing `fetchIncidents` once per preview entry and once each time that factory load finishes. It does not poll. Details are in `PREVIEW.md`.

`/factory?asset=<machine id>` is not a new route. The preview writes it with `history.pushState` when the user selects a mesh, label, list row, or machine node, and removes it when the user returns to the line. Back and forward read it from `popstate`. A deleted id is removed with `replaceState`. Classic factory does not write `asset`. The shell organisation key still remounts the page.

## Original Studio routes

All of these still require the session cookie. Domain routers also depend on `current_user`. Studio role `supervisor` is required by `auth.supervisor` for reset, machine create, and worker tick. Operators use the workspace. `localOpen` is false in the client, so the UI still asks for a distinct reviewer name.

Data source is `/api/workspace` and the machine-scoped `/api/twins/{id}/...` routes. Public incidents and tickets on that payload are Studio rows. When `INTEGRATED` is true, `queue.py` may later copy an approved rule evaluation into v1. The page does not call `/v1`.

| URL | File | Reads | Writes | Primary action | Both ribbons |
| --- | --- | --- | --- | --- | --- |
| `/agent` | `src/app/agent/page.tsx` → `KriyantWorkspace` view `agent` | workspace, fleet | `POST /api/agent/instructions`, `POST /api/rules/{id}/replay`, `POST /api/rules/{id}/approval`, `POST /api/rules/{id}/pause`, `POST /api/voice/transcribe-audio`, `POST /api/voice/speak` | Dictate a rule, replay it, and have a different person approve it | Yes |
| `/machine` | `src/app/machine/page.tsx` view `machine` | workspace, fleet | `POST /api/simulator/telemetry`. The page shows the gateway sample URL `POST /api/twins/{id}/machine/samples` | Run a named simulator scenario against the Studio machine | Yes |
| `/experience` | `src/app/experience/page.tsx` view `experience` | `GET /api/twins/{id}/experience` | create, review, retire, translate | Capture a lesson and review it | Yes |
| `/process` | `src/app/process/page.tsx` view `process` | workspace incidents | acknowledge and resolve under `/api/twins/{id}/process/incidents/...`, `POST /api/handovers` | Acknowledge Studio work and publish a Studio handover | Yes |

`/process` writes 404 when the API is integrated, because `main.py` does not include the process router in that mode. Agent, machine, and experience routers stay. Deep links `#instruction`, `#simulator`, `#lesson`, `#handover`, and `#signal` scroll inside `KriyantWorkspace`. Query `machine_id` is passed to `GET /api/workspace`.

Demo reset `POST /api/demo/reset` and `POST /api/workspace/machine` exist on the API for supervisors. They are not the enterprise onboard flow.

## Operations routes

Persona after the session gate: `meena` operator site-1 line L1, `ravi` technician, `shift-lead-a` and `shift-lead-b` supervisors, `site2-user` supervisor site-2 (`v1Api.ts`). When the API is not integrated, those bearer tokens are the v1 identity. When it is integrated, `get_principal` uses the Studio account's mapped subject instead, and an unmapped account is 401. The persona switcher does not sign anyone into Enterprise.

Nav that exists (`frontend/src/lib/ops/nav.ts`): `/ops`, `/ops/plant`, `/ops/machines`, `/ops/predictions`, `/ops/connections`, `/ops/pipelines`, `/incidents`, `/handover`. Plant snapshot poll backoff starts at 2000 ms and doubles up to 30 seconds (`nextDelay`). A stale subject or generation is dropped (`shouldApplySnapshot`).

| URL | File | Who can write | Reads | Writes | Primary action |
| --- | --- | --- | --- | --- | --- |
| `/ops` | `src/app/ops/page.tsx` | readers see attention; reviewers see the approval list | `/v1/ops/context`, `/v1/ops/attention`, snapshot | none on the board itself | See line attention for the persona's site and line |
| `/ops/plant` | `ops/plant/page.tsx` | curator to place topology | snapshot, topology | `POST /v1/ops/topology` when a layout is saved | Read the line graph. Edges are the topology document, not correlated readings |
| `/ops/machines` | `ops/machines/page.tsx` | read | same snapshot filters as the plant | none | List the same line |
| `/ops/machines/[id]` | `ops/machines/[id]/page.tsx` | read; curator actions live in child desks | dossier, series, predictions, pipelines | profile and limit review only through the desks | Read one v1 asset. The drawing is illustrative |
| `/ops/predictions` | `ops/predictions/page.tsx` | feedback is a separate write | `/v1/ops/predictions` | prediction feedback route | Read advisories. They are not failure probabilities and do not open tickets |
| `/ops/connections` | `ops/connections/page.tsx` | supervisor for simulator mutations | context, connections | `mutateOpsConnection`, scenario | Start or stop a demo simulator connection |
| `/ops/connections/[id]` | diagnostics page | read | diagnostics | none | Read heartbeat, mappings, and event totals |
| `/ops/onboard`, `/ops/onboard/[connectionId]` | onboard pages | supervisor / curator as the ops client enforces | connection and discovery | create connection, confirm candidates | Name a demo source. The page does not store secrets |
| `/ops/pipelines`, `/ops/pipelines/[id]` | pipeline pages | operator read-only; curator edits; a different supervisor approves | pipeline revisions, activation | save revision, replay, submit, approve, reject, disable, rollback | Edit a proposal and replay it before approval |
| `/incidents` | `src/app/incidents/page.tsx` | v1 role rules. Client flags cannot grant close or assign (`triage.test.ts`) | `GET /v1/incidents` | ack, assign, close | Work the v1 queue. Not the enterprise incident list |
| `/incidents/[id]` | `incidents/[id]/page.tsx` | same | `GET /v1/incidents/{id}` | ack, assign, close | Read observed facts separately from advisories |
| `/handover` | `src/app/handover/page.tsx` | supervisor for publish, as the v1 route enforces | `GET /v1/handovers` | `POST /v1/handovers`, accept | Publish a v1 shift snapshot |

Query and hash on these pages are kept by the App Router and by `crumbFor`. Incident queue filters are designed to round-trip on the link. This session did not click them.

`/operations` in the enterprise ribbon is not `/ops`. The ribbon labels `/ops` as "Plant operations".

## API families

Mounted on `app.main` in this checkout. Counts are from `app.openapi()` during Phase 00, non-integrated process: 152 paths.

| Family | Examples | Producer of record |
| --- | --- | --- |
| `/api/auth/*` | options, register, login, me, password, logout | Account session |
| `/api/health`, `/api/languages`, `/api/workspace`, `/api/workspace/fleet` | Studio home payload | Public Studio tables |
| `/api/rules/*`, `/api/agent/instructions`, `/api/voice/*` | Studio authoring | Studio rules. Speech may call Sarvam when the key is live |
| `/api/twins/{id}/machine/readings` and `/samples` | Gateway ingest | `SensorReading` plus `evaluate_rule` job |
| `/api/simulator/telemetry`, `/api/worker/tick` | Studio simulation and a supervisor tick | Studio tables |
| `/api/twins/{id}/experience/*` | Lessons | Studio experience records |
| `/api/twins/{id}/process/*`, `/api/handovers` | Studio incidents and handover | Omitted entirely when `INTEGRATED` |
| `/api/demo/reset` | Supervisor | Studio demo reset |
| `/v1/enterprise/live/*` | workspace, discover, connect, rules, pause, members | `live_feeds` and `EnterpriseTelemetry` |
| `/v1/enterprise/*` | orgs, graph, twins, workflows, incidents, handovers, ingest batches, predictions, terminal | Enterprise tables. Ingest also writes forecasts |
| `/v1/incidents`, `/v1/handovers`, `/v1/queues`, `/v1/assignments` | Operations response | v1 incident and handover tables |
| `/v1/ops/*` | context, connections, telemetry batches, snapshot, pipelines, predictions, studio | v1 ops tables. Studio import is off unless `OPS_STUDIO_BRIDGE=fixture` |

`contracts/Kriyant_OpenAPI.yaml` is the original Studio contract. It is not the enterprise or ops catalog. FastAPI's generated OpenAPI is the mounted catalog. This phase did not modify the contract file.

## Ownership matrix

| Surface | Owner in this tree | Spatial work may later mount | Must stay intact |
| --- | --- | --- | --- |
| `layout.tsx`, `EnterpriseShell`, ribbon, palette, terminal, session | Enterprise shell | Phase 02 mounts the preview inside the existing `/factory` page, which already sits in the org-keyed `main`. The shell files are unchanged | Shortcuts, account, theme, org select, collapse |
| `/` live workspace | Enterprise home | Read-only presentation of the same live client | Poll, connect, rules, pause, members |
| `/factory`, twins, organisation, inventory, integrations, intelligence, administration, `/operations`, `/overview` | Enterprise product pages | Per-phase presentation beside the classic page | Existing handlers |
| `/agent`, `/machine`, `/experience`, `/process`, `KriyantWorkspace`, `Ribbon`, `api.ts` | Original Studio | Do not replace | Query, hash, approval, demo, errors |
| `/ops/**`, `/incidents`, `/handover`, `lib/ops`, `components/ops` | Operations | Do not point them at enterprise ids | Persona scope, idempotency, no mock fallback |
| `backend/**`, workers, edge, simulator, mock ERP, `db/**`, contracts, existing tests | Read-only for this redesign | No edits in the standing brief | Behavior cited above |

Phase 02 adds the opt-in `/factory` preview described above. Classic remains the default. `layout.tsx` and `EnterpriseShell` are unchanged. `frontend/src/lib/spatial` also holds the Phase 01 display adapters.
