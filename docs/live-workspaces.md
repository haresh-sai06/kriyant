# Live workspaces

## Local preview

Use a disposable database for evaluation. Run the API, simulator and web on the same computer. The workstation launcher binds services to the loopback address. Each user signs in with an individual account. Keep local services private to this machine.

From the repository root in PowerShell, with the repository virtual environment active and dependencies installed from backend/requirements.txt, run

```powershell
$env:KRIYANT_LOCAL_OPEN="0"
$env:KRIYANT_SEED_DEMO="0"
python run_enterprise.py
```

In another terminal, start the web app.

```powershell
Set-Location frontend
$env:NEXT_PUBLIC_API_BASE_URL="http://127.0.0.1:8000"
npm run dev
```

Open [Kriyant](http://127.0.0.1:3000). Choose Create an account on the sign-in screen. Use the workspace selector to create another workspace. The Home ribbon provides live monitoring, automations, incidents and handover. Overview opens the previous dashboard. Operations includes the enterprise handover log and a separate link to the older shift desk.

1. Enter your organization, industry, site or environment and line or cluster. This creates the hierarchy and review roles, with no connected assets.
2. Choose a data source and discover assets. Manufacturing can use the standalone simulator. IT can read actual CPU and memory utilization on the API host. These two options appear in the workstation launcher. Discovery requires valid, recent samples. Selecting several assets creates distinct twins.
3. Choose an asset and signal. Create an automation using an operating limit and duration supplied by the responsible engineer. Replay runs isolated scenarios and up to 1,000 recorded samples. Only the approved live runtime can open an incident.
4. Have another authorized person approve and activate the monitor. Ask your teammate to register on the same installation. In Workspace → Add member, enter their account email and select Supervisor. They can sign in and open Automations to review the tested version.
5. Keep the API running. You can close the browser. A sustained breach creates one incident per active signal. Normal readings rearm the monitor. Bad samples, lost connections or gaps over 15 seconds reset the timer. Pause removes the pending timer.
6. Acknowledge the incident. Open Home → Handover and supply the outgoing shift, incoming shift and notes. The log retains the unresolved incident IDs, status and owner at that instant. Resolve the incident separately.

## Register another source

An administrator places a JSON file outside the repository and sets KRIYANT_SOURCES_FILE to its absolute path on the API server. The registry is read on discovery and polling. Each entry belongs to an exact organization ID and industry. Use a unique stable key for each source. Never repoint a key to a different physical asset. The browser receives display names and source keys only. Network addresses, credentials and queries stay on the server.

The values below illustrate the file format. Replace all placeholders and register only equipment you are authorized to read.

```json
{
  "line-reader": {
    "org_id": "<manufacturing workspace id>",
    "industry": "manufacturing",
    "kind": "modbus_tcp",
    "name": "Line gateway",
    "host": "<approved gateway host>",
    "port": 502,
    "registers": [
      {
        "asset": "<equipment id>",
        "signal": "<signal name>",
        "unit_id": 1,
        "address": 0,
        "unit": "<engineering unit>",
        "scale": 1
      }
    ]
  },
  "host-metrics": {
    "org_id": "<IT workspace id>",
    "industry": "it",
    "kind": "prometheus",
    "name": "Service availability",
    "url": "https://<approved metrics host>/api/v1/query",
    "query": "up",
    "asset_label": "instance",
    "signal": "Availability",
    "unit": "",
    "token_env": "METRICS_READ_TOKEN"
  }
}
```

Modbus reads one unsigned holding register per mapping with function 03. The engineering value equals the register value multiplied by scale. Confirm the address, device ID and conversion using the manufacturer's register map before connecting. Prometheus requires one instant-vector result per unique asset label. Choose an expression that accounts for scrape freshness. The optional token_env refers to a server environment variable.

For an existing HTTP bridge use kind `telemetry` with an approved URL. Its JSON response must contain a readings array. Each reading needs asset_id, signal_name, finite numeric value, unit, quality set to good and an ISO 8601 timestamp with time zone. A change of unit invalidates the binding. A failed source never switches to simulator data.

## Verification and limits

- Use one API process with a persistent database for the local preview. The polling loop runs inside that process every two seconds plus collection time. Timers and readings survive process restarts. Suspended hosting suspends collection. Validate capacity, retention and failover before scaling to a plant.
- Session-cookie access requires an explicit enterprise_workspace_members row. The account creating a workspace receives org_admin for that workspace. Existing databases need membership assignments before rollout. Hosted installations require provisioned accounts. JWT identities remain scoped to the organization in their claims.
- The current workspace setup creates one site or environment. When several sites exist, handover API callers must specify site_id. The quick handover form is for single-site workspaces.
- Automation opens internal incidents only. No PLC write, live SAP dispatch or remote shell is involved.
- Run `python -m pytest backend/tests/test_live_pipeline.py` with the root and backend on PYTHONPATH. With Chrome, Python Playwright, the services above and disposable local databases, run `python frontend/smoke_live.py`. It creates disposable accounts and two QA workspaces, forces test breaches, validates handover and leaves both rules paused. Set LIVE_GEOMETRY_TEST=1 to include one billable geometry request. Screenshots are written to a temporary folder. Run `python frontend/check_layout.py` against the same disposable installation to check widths, clipping and toolbar collisions across 16 views at four screen widths. It creates an additional test account.



## Terminal

Open the terminal icon in the signed-in ribbon and run `doctor`, then `status` or `help`. The terminal verifies workspace membership and the terminal:exec permission. It disconnects when closed or when switching workspaces. A hosted browser cannot start a native shell on a visitor's device.

Use the same Kriyant commands from your own terminal with Python 3.11+ and httpx installed. From the repository root, use `python kriyant_cli.py` in Windows PowerShell or `python3 kriyant_cli.py` in macOS Terminal or Linux. For a configured remote API, add `--server https://<your-api-host>`. Credentials are prompted interactively. The application never receives commands typed outside this client. Use `exit` to end the session.

## 3D models

Set SARVAM_API_KEY and DEMO_MOCK_AI=false in backend/.env or the server environment and restart the launcher. Keep the key out of frontend settings. The launcher passes it to the API and agent service. Select a connected asset and choose Create 3D model. Enter a description or choose an authorized PNG, JPEG or WebP equipment photo under 4 MB. Generating a preview submits this content to Sarvam. The text route uses sarvam-105b. The image route uses gemma4 on Token Factory. Check the approximate geometry and choose Attach model to twin. Live signals, limits, rules and incidents remain attached to the same asset. Generated dimensions are illustrative. Use manufacturer drawings for engineering work.

## Existing installations

The launcher now defaults to authenticated mode. Clear KRIYANT_LOCAL_OPEN overrides before using the web application. The KRIYANT_LOCAL_OPEN=1 switch is for isolated API test fixtures only. The database initializer creates the workspace membership and live feed tables on startup. Before moving a workstation to a shared environment, provide organization membership mappings, a shared JWT signing secret for trusted token issuers, HTTPS, configured origins, a dedicated collector process strategy, and data retention policies.
