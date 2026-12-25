# Kriyant

[Open Kriyant Studio](https://kriyant-studio.vercel.app/) · [API health](https://kriyant-api.onrender.com/api/health)

Sign in with a provisioned team account. The free backend may need a moment to wake up.

Kriyant is a Sarvam Year-End Hackathon demo for multilingual shift handovers. Use a fictional machine to try a voice instruction, review a proposed monitoring rule, and listen to a handover grounded in the demo records.

- **Saaras** transcribes a microphone clip or upload.
- **Sarvam 105B** drafts structured rule fields for review.
- **Token Factory** runs Gemma 4 for a cited shift summary.
- **Bulbul** reads the rule and handover aloud.
- **Sarvam Translate** translates reviewed, consented Experience Twin records.

The demo uses synthetic readings and tickets. Supervisor approvals require a signed-in supervisor account. Use fictional inputs only.

## Run locally

Prerequisites are Docker Desktop with Compose, or Python 3.11+, PostgreSQL and Node.js 22+.

1. Copy `.env.example` to `.env`. To use the live Sarvam features, set `SARVAM_API_KEY` and `DEMO_MOCK_AI=false` in that local file.
2. Run `docker compose up --build`.
3. Create a supervisor with `docker compose exec api python -m app.provision lead@example.org Lead supervisor`. Enter a password when prompted. Use a different email and the role `operator` for a second account.
4. Open [http://localhost:3000](http://localhost:3000). The API health check is at [http://localhost:8000/api/health](http://localhost:8000/api/health).

### Native development

Create a PostgreSQL database owned by a dedicated application role. In `backend/.env`, set `DATABASE_URL`, `CORS_ORIGINS=http://localhost:3000` and any server-side Sarvam settings. From `backend`, with a Python virtual environment active, run the following commands.

```sh
python -m pip install -r requirements.txt
python -m app.provision lead@example.org Lead supervisor
python -m app.provision operator@example.org Operator operator
python run_local.py
```

Provision each account once. The local launcher starts the gateway on port 8000, four services on ports 8011 through 8014 and the queue worker. In a second terminal, run `npm ci` and `npm run dev` from `frontend`. Use localhost consistently for the browser and API.

### Accounts and permissions

The API stores Argon2 password hashes and issues eight-hour sessions in HTTP-only cookies. Open the account menu in the title bar to change a password or sign out. Changing a password revokes the account's other sessions. Operators can draft and replay rules, capture lessons, record acknowledgements and prepare handovers. Supervisors can also approve rules, review or retire lessons, resolve incidents and reset the demo.

Run the backend regression suite with `python -m pytest -q` from `backend`. Run `npm run build` from `frontend` to verify the frontend.

## Handover and tool access

The Process Twin runs a LangChain Core sequence to select reviewed evidence, request a Token Factory briefing and optionally narrate it through Bulbul. FastAPI checks the incident status, shift and owner again before saving the transfer. A conflict returns HTTP 409 so the operator can refresh and review the current work.

For a local MCP client, use the backend virtual environment's Python executable with arguments `-m app.mcp_server`, working directory `backend`, and a `DATABASE_URL` pointing to the initialized workspace. Use a read-only database account. The server communicates over stdio and needs no Sarvam key.

| MCP tool | Result |
| --- | --- |
| `machine_signal` | Last vibration sample, timestamp and machine status |
| `repair_evidence` | Reviewed lesson IDs, titles and summaries for a query |
| `open_work` | Up to 20 unresolved incidents and their assigned shifts |

All three tools default to machine `M-12`. The MCP interface cannot approve rules, transfer work or operate equipment.

## Workspace and services

- **Home** opens an interactive Three.js press. Drag or use arrow keys to orbit, inspect vibration samples and follow incidents into the Process Twin. Browsers without WebGL show a static reference render.
- **Machine Twin** owns telemetry ingestion, signal simulation and monitoring jobs.
- **Experience Twin** manages consented lessons, supervisor review, search and translation. The evidence agent retrieves reviewed records with source IDs.
- **Process Twin** tracks incidents, demo tickets and ownership. The handover agent uses the current records to generate a cited brief and speak it in the selected language.
- **Agent Studio** captures speech, drafts an instruction with Sarvam 105B, automatically runs replay and requests supervisor approval. The independently running worker evaluates new readings after approval.

Docker Compose runs the Next.js frontend, FastAPI gateway, four domain API services, and the separate monitoring worker. Services share PostgreSQL in the prototype. The queue persists work across process restarts. Only the gateway and frontend publish ports. The voice, planning and handover agents use Sarvam models. Monitoring and evidence selection use deterministic code so ticket decisions and citations are traceable.

## Try the demo

Record or upload a short voice clip, or load the built-in sample transcript. Verify the rule fields, run replay, and approve the rule in the supervisor view. Compare a brief spike with a sustained signal, then generate a spoken shift handover. The app displays which features use a live Sarvam provider.

## Hosting

Deploy the root `render.yaml` as a Render Blueprint. It provisions FastAPI and PostgreSQL. The web service runs the durable queue consumer while the service is awake, so the free demo can resume after an idle cold start. Store `SARVAM_API_KEY` and `INITIAL_ACCOUNTS` as Render secrets. The latter is a JSON array of account objects with email, name, role and an Argon2id password_hash. The server imports these only when the accounts table is empty. Set `CORS_ORIGINS` to the Vercel production origin.

Deploy the `frontend` directory as a Next.js project on Vercel. The repository's Vercel configuration uses relative API paths and proxies `/api/*` to Render so the browser keeps its HTTP-only session on the frontend domain. If you fork this repository, update the rewrite destination and allowed origin to match your own hosts. The hosted prototype uses shared fictional data.

For separate Render services, create a `kriyant-sarvam` environment group in the same region with `SARVAM_API_KEY` and `DEMO_MOCK_AI=false`, then choose `render.microservices.yaml` as the Blueprint path. This provisions a gateway, four private API services and a worker. The private services and worker require paid compute. Set CORS_ORIGINS to the UI origin on the gateway and each private API service.
