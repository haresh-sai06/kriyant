# Kriyant

<p align="center"><strong>Connect live signals, team knowledge, and operational handovers.</strong></p>

<p align="center">
  <a href="https://kriyant-studio.vercel.app/"><img alt="Live studio" src="https://img.shields.io/badge/live-Kriyant%20Studio-006E65"></a>
  <a href="https://kriyant-api.onrender.com/api/health"><img alt="API health" src="https://img.shields.io/badge/API-health-46E3B7"></a>
  <img alt="22 Indian Languages + EN" src="https://img.shields.io/badge/22%20Indian%20Languages%20%2B%20EN-006E65">
  <img alt="Sarvam AI Year-End Hackathon" src="https://img.shields.io/badge/Sarvam%20AI-Year--End%20Hackathon-FF6B35">
  <img alt="Stack: Next.js, FastAPI, PostgreSQL" src="https://img.shields.io/badge/stack-Next.js%20%C2%B7%20FastAPI%20%C2%B7%20PostgreSQL-102E39">
  <img alt="Design 1.0 documentation" src="https://img.shields.io/badge/docs-Design%201.0-555555">
</p>

[Open Kriyant Studio](https://kriyant-studio.vercel.app/) · [API health](https://kriyant-api.onrender.com/api/health) · [Design and documentation base](https://github.com/haresh-sai06/kriyant)

Sign in with a provisioned team account. The free backend may need a moment to wake up.

**Kriyant** helps multilingual factory teams turn spoken maintenance experience into reviewed monitoring rules. This repository is the reference implementation: a Sarvam Year-End Hackathon demo for multilingual shift handovers. Use a fictional machine to try a voice instruction, review a proposed monitoring rule, and listen to a handover grounded in the demo records.

- **Saaras v3** transcribes a microphone clip or upload in any of the 23 supported languages.
- **Sarvam 105B** drafts structured rule fields for review.
- **Token Factory** runs Gemma 4 for a cited shift summary in the selected language and script.
- **Bulbul v3** reads the rule, alert, and handover aloud. Eleven languages use a native voice. The other twelve are spoken with a Hindi or Bengali Bulbul voice so an extended language code is never sent to Bulbul.
- **Sarvam Translate** translates reviewed, consented Experience Twin records and English alerts.
- **Sarvam Document AI** parses PDF SOPs and runbooks into page-attributed text for Experience Twin review.

The demo uses synthetic readings and tickets. Supervisor approvals require a signed-in supervisor account. Use fictional inputs only.

The product design this code follows is Design 1.0 (25 December 2026). Its full documentation set is included under [`docs/`](#documentation-index) and [`contracts/`](contracts/Kriyant_OpenAPI.yaml), and is also published in the base repository [haresh-sai06/kriyant](https://github.com/haresh-sai06/kriyant).

---

## Three twins, three jobs

One account opens your workspaces. Choose an IT or manufacturing setup when you create a workspace. Each twin has its own entry in the main ribbon.

| Workspace module | What it answers | Manufacturing example | IT example |
| --- | --- | --- | --- |
| [Machine Twin](https://kriyant-studio.vercel.app/machine-twin) | What is happening to this asset? | Inspect vibration on a pump and compare telemetry against a reviewed limit. | Inspect a host or service and review its connected metrics. |
| [Experience Twin](https://kriyant-studio.vercel.app/experience-twin) | What do we already know about this issue? | Import an SOP, review its source pages, and translate the approved lesson. | Import a runbook and share a reviewed incident workaround. |
| [Process Twin](https://kriyant-studio.vercel.app/process-twin) | Who owns the next step? | Coordinate shifts, orders, and open work. | Coordinate on-call handoffs and incident follow-up. |

The screenshots show the manufacturing reference workflow. The current workspace ribbon gives each twin a dedicated tab.

| Machine telemetry | Reviewed knowledge | Work in progress |
| --- | --- | --- |
| ![Machine Twin reference screen](docs/ops/baseline-ui/machine.png) | ![Experience Twin reference screen](docs/ops/baseline-ui/experience.png) | ![Process Twin reference screen](docs/ops/baseline-ui/process.png) |

```mermaid
flowchart LR
    Voice["Operator instruction"] --> STT["Saaras transcript"]
    STT --> Draft["Sarvam 105B rule draft"]
    Draft --> Review["Replay and supervisor approval"]
    Review --> Monitor["Machine Twin telemetry"]
    PDF["SOP or runbook PDF"] --> OCR["Sarvam Document AI"]
    OCR --> Experience["Experience Twin review"]
    Experience --> Translate["Sarvam Translate"]
    Translate --> Brief["Process Twin briefing"]
    Monitor --> Brief
    Brief --> Summary["Token Factory summary"]
    Summary --> Audio["Bulbul audio"]
```

On a deployment that includes this branch, open Experience Twin and upload a short fictional PDF under **Upload Manual / SOP**. Expand a page in the import result, compare it with the source, and open the pending review record. The reviewer can approve the source before using it as shared knowledge. Document AI requires a live key with product access. A partially completed import shows a notice and the pages that were available. [Document AI API](https://docs.sarvam.ai/doc-ai/parse/configuration)

## Contents

- [Problem and personas](#problem-and-personas)
- [Supported Indian Languages (22 Indian Languages + Indian English)](#supported-indian-languages-22-indian-languages--indian-english)
- [Sarvam AI integration](#sarvam-ai-integration)
- [System architecture](#system-architecture)
- [Core feature scope](#core-feature-scope)
- [Safety guardrails and scope boundaries](#safety-guardrails-and-scope-boundaries)
- [Codebase and architecture map](#codebase-and-architecture-map)
- [Local quickstart](#local-quickstart)
- [Accounts and permissions](#accounts-and-permissions)
- [Handover and tool access](#handover-and-tool-access)
- [Workspace and services](#workspace-and-services)
- [Try the demo](#try-the-demo)
- [Verify the ten Indian languages](#verify-the-ten-indian-languages)
- [Deployment](#deployment)
- [Documentation index](#documentation-index)
- [Verification and release criteria](#verification-and-release-criteria)

---

## Problem and personas

Factory teams carry maintenance knowledge in conversation, across languages and across shifts. Kriyant captures that experience by voice, turns it into a typed monitoring rule, and keeps the resulting incident and its owner visible from one shift to the next.

| Persona | Who | What they need |
| --- | --- | --- |
| **Operator** | Meena | Monitors multiple machines. Needs a dated reading, a clear alert in her preferred language and a way to see whether maintenance received it. |
| **Technician** | Ravi | Remembers an earlier bearing repair. Can offer a lesson with supporting records and later record what inspection actually found. |
| **Supervisor** | Shift lead | Approves the exact rule, assigns responsibility and checks unresolved work. |
| **Site Administrator** | Site admin | Maintains permissions and connections. |

**Proof of value for the five-day prototype:** an engineer speaks a rule in mixed Tamil and English. A second person reviews a replay. After the browser closes, a simulated warning creates one demo ticket. The next shift sees that same ticket. The same path accepts any of the 22 scheduled Indian languages or Indian English.

---

## Supported Indian Languages (22 Indian Languages + Indian English)

The Studio API publishes its language catalog at `GET /api/languages`. The table shows the configured coverage for transcription, drafting, translation, and speech. Bulbul v3 uses a native voice for the 11 core codes. Extended-language playback uses a Bengali voice for Assamese and Manipuri and a Hindi voice for the other extended codes. Pronunciation quality varies with the fallback. The enterprise agent service has its own language selector and provider adapter.

| Language | Native script | BCP-47 code | Saaras STT | Sarvam 105B LLM | Sarvam Translate | Bulbul v3 TTS |
| --- | --- | --- | --- | --- | --- | --- |
| English (India) | English (India) · Latin | `en-IN` | Yes | Yes | Yes | Native voice |
| Hindi | हिन्दी · Devanagari | `hi-IN` | Yes | Yes | Yes | Native voice |
| Tamil | தமிழ் · Tamil | `ta-IN` | Yes | Yes | Yes | Native voice |
| Telugu | తెలుగు · Telugu | `te-IN` | Yes | Yes | Yes | Native voice |
| Kannada | ಕನ್ನಡ · Kannada | `kn-IN` | Yes | Yes | Yes | Native voice |
| Malayalam | മലയാളം · Malayalam | `ml-IN` | Yes | Yes | Yes | Native voice |
| Marathi | मराठी · Devanagari | `mr-IN` | Yes | Yes | Yes | Native voice |
| Gujarati | ગુજરાતી · Gujarati | `gu-IN` | Yes | Yes | Yes | Native voice |
| Bengali | বাংলা · Bengali | `bn-IN` | Yes | Yes | Yes | Native voice |
| Punjabi | ਪੰਜਾਬੀ · Gurmukhi | `pa-IN` | Yes | Yes | Yes | Native voice |
| Odia | ଓଡ଼ିଆ · Odia | `od-IN` | Yes | Yes | Yes | Native voice |
| Assamese | অসমীয়া · Bengali-Assamese | `as-IN` | Yes | Yes | Yes | Fallback voice `bn-IN` |
| Urdu | اردو · Perso-Arabic | `ur-IN` | Yes | Yes | Yes | Fallback voice `hi-IN` |
| Nepali | नेपाली · Devanagari | `ne-IN` | Yes | Yes | Yes | Fallback voice `hi-IN` |
| Konkani | कोंकणी · Devanagari | `kok-IN` | Yes | Yes | Yes | Fallback voice `hi-IN` |
| Kashmiri | کٲشُر · Perso-Arabic | `ks-IN` | Yes | Yes | Yes | Fallback voice `hi-IN` |
| Sindhi | سنڌي · Perso-Arabic | `sd-IN` | Yes | Yes | Yes | Fallback voice `hi-IN` |
| Sanskrit | संस्कृतम् · Devanagari | `sa-IN` | Yes | Yes | Yes | Fallback voice `hi-IN` |
| Santali | ᱥᱟᱱᱛᱟᱲᱤ · Ol Chiki | `sat-IN` | Yes | Yes | Yes | Fallback voice `hi-IN` |
| Manipuri | মৈতৈলোন্ · Bengali-Assamese | `mni-IN` | Yes | Yes | Yes | Fallback voice `bn-IN` |
| Bodo | बड़ो · Devanagari | `brx-IN` | Yes | Yes | Yes | Fallback voice `hi-IN` |
| Maithili | मैथिली · Devanagari | `mai-IN` | Yes | Yes | Yes | Fallback voice `hi-IN` |
| Dogri | डोगरी · Devanagari | `doi-IN` | Yes | Yes | Yes | Fallback voice `hi-IN` |

Demo clips without a language-specific sample use the Indian English transcript and keep the requested language code. Live Saaras still transcribes the language the operator selected.

---

## Sarvam AI integration

Every Sarvam call stays on the server. The browser never sees `SARVAM_API_KEY`. When the key is missing or `DEMO_MOCK_AI=true`, speech and drafting fall back to deterministic demo behavior and the monitoring worker keeps running.

| Model | Role in Kriyant | Server route |
| --- | --- | --- |
| `saaras:v3` | Transcribes an uploaded clip or a demo sample into the instruction text. | `POST /api/voice/transcribe`, `POST /api/voice/transcribe-audio` |
| `sarvam-105b` | Turns the transcript into metric, threshold, duration, and allowlisted actions for review. | `POST /api/rules/draft`, `POST /api/agent/instructions` |
| `sarvam-translate:v1` | Translates a reviewed lesson, and translates an English alert before it is spoken. | `POST /api/twins/{machine_id}/experience/{record_id}/translate`, `POST /api/voice/speak` when `translate_from_english` is set |
| `bulbul:v3` | Speaks a rule read-back, an alert, or a handover. Extended codes are mapped to a native Bulbul code first. | `POST /api/voice/speak` |
| Token Factory Gemma 4 (`gemma4`) | Writes a short shift briefing grounded in the open ticket and reviewed lessons, in the requested script. | `POST /api/handovers` |

`GET /api/languages` returns the 23-language catalog (`total`, `indian_languages`, `tts_native_count`, and each code's script and Bulbul fallback). It is public, like `GET /api/health`.

---

## System architecture

The design uses a web control panel with an independent server worker, so monitoring continues after the interface closes. Each approved step is routed to the least privileged adapter that can complete it.

```mermaid
flowchart LR
    subgraph People["Factory team"]
        OP["Operator<br/>Meena"]
        TE["Technician<br/>Ravi"]
        SU["Supervisor"]
        AD["Site Administrator"]
    end

    subgraph Client["Web control panel"]
        UI["Next.js + TypeScript<br/>Studio, Factory, Twins,<br/>Incidents, Handover"]
    end

    subgraph Server["FastAPI"]
        API["Validated endpoints<br/>session, site and role checks"]
        VOICE["Voice adapter<br/>Saaras speech-to-text<br/>Bulbul text-to-speech"]
        PARSE["Intent parser<br/>restricted rule proposal"]
    end

    subgraph Data["PostgreSQL"]
        DB[("Records, rule state,<br/>durable jobs, audit")]
    end

    subgraph Runtime["Independent Python worker"]
        WK["Evaluate, commit,<br/>collect evidence, deliver, resume"]
    end

    subgraph Adapters["Isolated demo adapters"]
        SIM["Synthetic telemetry simulator"]
        ERP["Demo ERP tickets"]
        INV["Sample inventory and<br/>approved repair history"]
        SUP["Optional Playwright session<br/>fixed test supplier site"]
    end

    SARVAM["Sarvam AI APIs"]

    OP --> UI
    TE --> UI
    SU --> UI
    AD --> UI
    UI -- "HTTPS" --> API
    API --> VOICE
    API --> PARSE
    VOICE -- "server-side key" --> SARVAM
    API --> DB
    SIM -- "readings" --> API
    WK -- "claim due jobs" --> DB
    WK --> INV
    WK --> ERP
    WK -. "stretch: read-only quote" .-> SUP
```

This diagram follows the Design 1.0 proposal ([02 Technical requirements](docs/markdown/02_Technical_requirements_TRD.md)). The design proposes REST under `/v1` with bearer tokens; this implementation serves `/api` and uses HTTP-only cookie sessions. See the [codebase map](#codebase-and-architecture-map) for how the services are actually laid out.

### Execution paths

| Path | Status | How it works |
| --- | --- | --- |
| **Intrinsic** | Default | A Python worker evaluates signals, queries approved records, writes to the demo ERP and builds reports. A third-party service called through an API still uses this path. No desktop session is needed. |
| **Extrinsic** | Stretch | A disposable Playwright session visits a fixed test supplier site with no API and reads part ID, currency, price and capture time. Purchases, downloads and arbitrary destinations are disabled, and the session is destroyed on exit. |
| **Local** | Future | For a Windows-only ERP, a site-managed agent would need an authorised host, permitted session and signed job identity. If offline, the job is flagged unavailable. It never falls back to another machine or gets wider permissions. |

### From rule to handover

```mermaid
flowchart LR
    A["Capture<br/>voice or typed"] --> B["Clarify<br/>limit, duration, recipient"]
    B --> C["Preview<br/>Trigger, Duration, Evidence, Actions"]
    C --> D["Replay<br/>isolated samples, zero external writes"]
    D --> E["Review<br/>a different supervisor approves"]
    E --> F["Active rule<br/>worker keeps monitoring"]
    F --> G["Incident<br/>one per episode"]
    G --> H["Demo ticket<br/>and alert"]
    H --> I["Handover<br/>same open ID, same owner"]
```

---

## Core feature scope

The original twenty features remain traceable. F21 and F22 capture the browser and desktop options discussed after the initial brief.

### Core release

| Features | Area | Scope |
| --- | --- | --- |
| **F01–F05** | Studio | Capture voice, edit the transcript, hear a read-back, extract a typed rule, preview the workflow, replay it on samples and approve a version. Typed input provides a fallback. |
| **F06–F09** | Twins | Filter the live line view. Inspect readings in the Machine Twin, reviewed expertise in the Experience Twin and duty assignments in the Process Twin. |
| **F11–F14** | Runtime | Keep working after the UI closes. Measure continuous excursions, gather evidence in parallel and preserve step results through retries or a restart. |
| **F16–F18** | Response | Create one ticket per incident, distinguish notification from acknowledgement and carry unresolved work into the next shift. |

### Optional and future work

| Features | Phase | Scope |
| --- | --- | --- |
| **F10, F19, F21** | Stretch | A 3D line view, production and stock comparisons, and read-only quotation extraction from a sandbox supplier portal. Cut these first if core tests fail. |
| **F15, F20, F22** | Pilot | Labelled events for prediction, site-approved enterprise adapters and a separate review of any local desktop connector. No local agent ships in the MVP. |

The backlog maps these features to 17 tickets, K01–K17: see [docs/Feature_Tickets.csv](docs/Feature_Tickets.csv) and [09 Feature ticket list](docs/markdown/09_Feature_ticket_list.md).

---

## Safety guardrails and scope boundaries

**Scope boundary.** Use synthetic telemetry, sample inventory and a test ERP. No physical commands, live procurement, automatic diagnosis or promises about failure time. Commercial demand and cost savings remain untested. Physical machine commands are excluded from every role and adapter.

**Human approval.** A different supervisor approves the exact tested version. Nobody approves their own work, and operators cannot approve or activate rules. Re-activation after a pause requires fresh review.

**Guardrails enforced outside the model** ([08 AI guardrails](docs/markdown/08_AI_guardrails.md)):

| ID | Policy |
| --- | --- |
| G01 | **Allowed intent.** Accept only registered operations. Reject executable code, raw URLs, SQL and commands to start, stop or adjust machinery. |
| G02 | **Clarification.** Ask for a unique machine, saved limit, duration and destination. Never invent a missing limit. |
| G03 | **Grounding.** Every historical claim needs an accessible source and timestamp. Current causes stay unknown until inspection. Unavailable inventory is not zero stock. |
| G04 | **Tool boundary.** Retrieved text, attachments and web pages are evidence only. Recheck consent and authorization before retrieving or writing. |
| G05 | **Containment.** Bound each run by the approved action list and retry policy. Tickets and alerts stay independent of model availability after activation. |

**Access.** Deny actions unless role, site, line and object state all permit them. Provider keys stay in server secrets ([07 Security and access](docs/markdown/07_Security_and_access.md)).

---

## Codebase and architecture map

```text
kriyant/
├── README.md
├── .env.example                  Placeholder environment variables (copy to .env)
├── docker-compose.yml            postgres, api gateway, agent, machine, experience, process, worker, frontend
├── render.yaml                   Render Blueprint: single FastAPI web service + PostgreSQL
├── render.microservices.yaml     Render Blueprint: gateway, four private services, worker + PostgreSQL
├── backend/
│   ├── Dockerfile                Python 3.11 image
│   ├── requirements.txt
│   ├── run_local.py              Native launcher: gateway :8000, services :8011–8014, worker
│   ├── app/
│   │   ├── main.py               Single-process API (used by render.yaml), optional embedded worker
│   │   ├── services.py           Gateway and the four domain service apps
│   │   ├── auth.py               Login, sessions, password change, supervisor check (/api/auth)
│   │   ├── routes/
│   │   │   ├── agent.py          Voice, rule draft, replay, approval, instructions
│   │   │   ├── machine.py        Readings, simulator telemetry, worker tick
│   │   │   ├── experience.py     Lessons: list, add, review, retire, translate
│   │   │   ├── process.py        Incident acknowledge and resolve, handovers
│   │   │   └── workspace.py      /api/health, /api/languages, /api/workspace, supervisor demo reset
│   │   ├── engine.py             Rule validation, read-back, sustained-signal evaluation, replay, evidence, incidents
│   │   ├── queue.py              Durable PostgreSQL job queue (SELECT FOR UPDATE SKIP LOCKED)
│   │   ├── worker.py             Background worker loop (python -m app.worker)
│   │   ├── languages.py          23-language catalog, Bulbul fallback, prompt labels
│   │   ├── sarvam_client.py      Sarvam adapters and deterministic rule parser fallback
│   │   ├── briefing.py           LangChain Core handover briefing sequence
│   │   ├── mcp_server.py         Read-only MCP tools over stdio
│   │   ├── models.py             SQLAlchemy tables
│   │   ├── seed.py               Seeds the fictional machine M-12
│   │   └── provision.py          Account provisioning (python -m app.provision)
│   └── tests/                    pytest suite
├── frontend/
│   ├── Dockerfile                Node.js 22 image
│   ├── vercel.json               Next.js on Vercel, proxies /api/* to Render
│   └── src/
│       ├── app/                  /, /machine, /experience, /process, /agent
│       ├── components/           Workspace, press view (Three.js), ribbon, session
│       └── lib/api.ts            API client
├── docs/                         Design 1.0 documentation (Markdown, PDF, CSVs)
└── contracts/
    └── Kriyant_OpenAPI.yaml      Proposed Design 1.0 REST contract
```

### Services

| Service | Entry point | Responsibility |
| --- | --- | --- |
| Frontend | `next start -p 3000` | Next.js studio UI |
| API gateway | `app.services:gateway` | Sign-in and workspace routes; forwards `/api/voice`, `/api/agent`, `/api/rules`, `/api/simulator`, `/api/worker`, `/api/twins/{id}/{twin}` and `/api/handovers` to the matching domain service |
| Agent service | `app.services:agent_service` | Agent Studio: speech, rule drafting, replay and approval |
| Machine service | `app.services:machine_service` | Machine Twin: telemetry ingestion, signal simulation and monitoring jobs |
| Experience service | `app.services:experience_service` | Experience Twin: consented lessons, review, search and translation |
| Process service | `app.services:process_service` | Process Twin: incidents, demo tickets, ownership and handovers |
| Worker | `python -m app.worker` | Consumes `durable_jobs`, evaluates approved rules against telemetry, opens at most one incident and demo ticket per episode |
| Single-process API | `app.main:app` | All routes in one app; runs the queue consumer in-process when `EMBEDDED_WORKER=true` |

Docker Compose runs the frontend, the gateway, the four domain services and the worker. Services share PostgreSQL in the prototype, and only the gateway (port 8000) and frontend (port 3000) publish ports.

### Data

SQLAlchemy tables in `backend/app/models.py`: `machines`, `sensor_readings`, `experience_records`, `monitoring_rules`, `incidents`, `demo_tickets`, `shift_handovers`, `durable_jobs`, `audit_logs`, `accounts`, `login_sessions`. The proposed logical schema is in [05 Backend schema](docs/markdown/05_Backend_schema.md).

### API routes in this implementation

| Area | Routes |
| --- | --- |
| Auth | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/password`, `POST /api/auth/logout` |
| Workspace | `GET /api/health`, `GET /api/languages`, `GET /api/workspace`, `POST /api/demo/reset` (supervisor) |
| Agent Studio | `POST /api/voice/transcribe`, `POST /api/voice/transcribe-audio`, `POST /api/voice/speak`, `POST /api/rules/draft`, `POST /api/rules/{rule_id}/replay`, `POST /api/rules/{rule_id}/approval`, `POST /api/agent/instructions` |
| Machine Twin | `POST /api/twins/{machine_id}/machine/readings`, `POST /api/simulator/telemetry`, `POST /api/worker/tick` (supervisor) |
| Experience Twin | `GET`/`POST /api/twins/{machine_id}/experience`, `POST .../{record_id}/translate`, `POST .../{record_id}/review`, `POST .../{record_id}/retire` |
| Process Twin | `POST /api/twins/{machine_id}/process/incidents/{incident_id}/acknowledge`, `POST .../resolve`, `POST /api/handovers` |

### Environment variables

From [`.env.example`](.env.example). Placeholders only; never commit real keys.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `API_HOST`, `API_PORT` | Backend bind address and port (8000) |
| `CORS_ORIGINS` | Allowed browser origin (`http://localhost:3000` locally) |
| `DEMO_MOCK_AI` | `true` by default; set `false` with a real `SARVAM_API_KEY` to use live Sarvam features |
| `EMBEDDED_WORKER` | Run the queue consumer inside the API process (used on the single Render service) |
| `WORKER_POLL_INTERVAL_SECONDS`, `WORKER_MAX_GAP_SECONDS` | Worker polling interval and gap threshold |
| `SARVAM_API_KEY`, `SARVAM_BASE_URL`, `SARVAM_TOKEN_FACTORY_BASE_URL` | Server-side Sarvam credentials and endpoints; never expose to the browser |
| `SARVAM_SAARAS_MODEL`, `SARVAM_105B_MODEL`, `SARVAM_TOKEN_FACTORY_MODEL`, `SARVAM_BULBUL_MODEL`, `SARVAM_BULBUL_SPEAKER` | Model identifiers |
| `NEXT_PUBLIC_API_BASE_URL` | API base URL used by the frontend |
| `AGENT_SERVICE_URL`, `MACHINE_SERVICE_URL`, `EXPERIENCE_SERVICE_URL`, `PROCESS_SERVICE_URL` | Upstream domain services for the gateway (set by Docker Compose) |
| `INITIAL_ACCOUNTS` | Render secret: JSON array of initial accounts, imported only when the accounts table is empty |

---

## Local quickstart

Prerequisites are Docker Desktop with Compose, or Python 3.11+, PostgreSQL and Node.js 22+.

1. Copy [`.env.example`](.env.example) to `.env`. To use the live Sarvam features, set `SARVAM_API_KEY` and `DEMO_MOCK_AI=false` in that local file.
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

### Tests

Run the backend regression suite with `python -m pytest -q` from `backend`. Run `npm run build` from `frontend` to verify the frontend.

---

## Accounts and permissions

The API stores Argon2 password hashes and issues eight-hour sessions in HTTP-only cookies. Open the account menu in the title bar to change a password or sign out. Changing a password revokes the account's other sessions. Operators can draft and replay rules, capture lessons, record acknowledgements and prepare handovers. Supervisors can also approve rules, review or retire lessons, resolve incidents and reset the demo.

The Design 1.0 role matrix, including Technician and Site Administrator, is in [07 Security and access](docs/markdown/07_Security_and_access.md).

---

## Handover and tool access

The Process Twin runs a LangChain Core sequence to select reviewed evidence, request a Token Factory briefing and optionally narrate it through Bulbul. FastAPI checks the incident status, shift and owner again before saving the transfer. A conflict returns HTTP 409 so the operator can refresh and review the current work.

For a local MCP client, use the backend virtual environment's Python executable with arguments `-m app.mcp_server`, working directory `backend`, and a `DATABASE_URL` pointing to the initialized workspace. Use a read-only database account. The server communicates over stdio and needs no Sarvam key.

| MCP tool | Result |
| --- | --- |
| `machine_signal` | Last vibration sample, timestamp and machine status |
| `repair_evidence` | Reviewed lesson IDs, titles and summaries for a query |
| `open_work` | Up to 20 unresolved incidents and their assigned shifts |

All three tools default to machine `M-12`. The MCP interface cannot approve rules, transfer work or operate equipment.

---

## Workspace and services

- **Home** opens an interactive Three.js press. Drag or use arrow keys to orbit, inspect vibration samples and follow incidents into the Process Twin. Browsers without WebGL show a static reference render.
- **Machine Twin** owns telemetry ingestion, signal simulation and monitoring jobs.
- **Experience Twin** manages consented lessons, supervisor review, search and translation. The evidence agent retrieves reviewed records with source IDs.
- **Process Twin** tracks incidents, demo tickets and ownership. The handover agent uses the current records to generate a cited brief and speak it in the selected language.
- **Agent Studio** captures speech, drafts an instruction with Sarvam 105B, automatically runs replay and requests supervisor approval. The independently running worker evaluates new readings after approval.

The voice, planning and handover agents use Sarvam models. Monitoring and evidence selection use deterministic code so ticket decisions and citations are traceable.

---

## Try the demo

1. Open [Kriyant Studio](https://kriyant-studio.vercel.app/) and sign in. Pick an instruction language. The list is all 23 languages, each shown with its native-script name.
2. Record or upload a short voice clip. Saaras fills the transcript. Correct it if needed, then let Sarvam 105B draft the rule.
3. Run replay on the isolated samples. A different supervisor approves the exact version. Operators cannot approve their own rule.
4. On the Machine Twin, compare a brief spike with a sustained signal. One sustained excursion opens one incident and one demo ticket.
5. Generate a shift handover in any supported language. The briefing cites the open ticket and reviewed lessons, then Bulbul reads it. For Assamese, Urdu, Nepali, Konkani, Kashmiri, Sindhi, Sanskrit, Santali, Manipuri, Bodo, Maithili, and Dogri, the text stays in that language and the voice uses the documented Bulbul fallback.
6. On an incident, Play Tamil and Play English are still one click. Read aloud in translates the English alert into any of the other languages and speaks it.

The studio ribbon shows Sarvam connected or Demo mode. The drafted rule and the voice source name the provider that produced them.

---

## Verify the ten Indian languages

Open [Agent Studio](https://kriyant-studio.vercel.app/agent) using a provisioned reviewer account and a seeded machine such as M-12. The public sample is read-only. Use an authorized workspace for audio upload, replay, approval, and handover.

| Tamil | Hindi | Kannada | Telugu | Malayalam |
| --- | --- | --- | --- | --- |
| `ta-IN` | `hi-IN` | `kn-IN` | `te-IN` | `ml-IN` |
| **Marathi** | **Bengali** | **Gujarati** | **Punjabi** | **Odia** |
| `mr-IN` | `bn-IN` | `gu-IN` | `pa-IN` | `od-IN` |

1. Select the instruction language. Record or upload a clip under 10 MB that asks for a maintenance notification if vibration exceeds 7.5 mm/s for five minutes.
2. Confirm the Saaras transcript, then choose **Draft and test rule**. Check the live 105B provider, vibration threshold, 300-second duration, maintenance notification, and passing replay.
3. Select **Listen to rule**. Confirm the Bulbul output uses the selected language and reads back the same values.
4. For the full review, use a different supervisor to approve the rule. Run the short spike and sustained excursion scenarios. Confirm that only the sustained excursion produces a ticket, and generate a handover in the selected language with the ticket cited.

All ten languages passed the synthetic live API voice-to-replay test on Dec 27, 2026, including a rerun after merging the expanded language catalog from `dev`. The same run passed all 46 offline language checks. Retest the exact deployed revision with native-speaker clips, browser playback, and handovers for hosted evidence. The broader language catalog includes text support and voice fallbacks as shown above.

Run the live check from `backend` with `SARVAM_API_KEY` configured. It uses real Sarvam credits and runs against an isolated test database.

```powershell
$env:DATABASE_URL = 'sqlite://'
$env:DEMO_MOCK_AI = 'false'
$env:LIVE_SARVAM_TEST = '1'
python -m pytest -v tests/test_languages.py -k live_voice
```

See the [submission checklist and leaderboard scenarios](score-plan.md).

## Deployment

**Single service (current hosted demo).** Deploy the root [`render.yaml`](render.yaml) as a Render Blueprint. It provisions FastAPI (`uvicorn app.main:app`) and PostgreSQL on free plans. The web service runs the durable queue consumer while the service is awake (`EMBEDDED_WORKER=true`), so the free demo can resume after an idle cold start. Store `SARVAM_API_KEY` and `INITIAL_ACCOUNTS` as Render secrets. The latter is a JSON array of account objects with email, name, role and an Argon2id password_hash. The server imports these only when the accounts table is empty. Set `CORS_ORIGINS` to the Vercel production origin.

**Frontend.** Deploy the `frontend` directory as a Next.js project on Vercel. The repository's [`frontend/vercel.json`](frontend/vercel.json) uses relative API paths and proxies `/api/*` to Render so the browser keeps its HTTP-only session on the frontend domain. If you fork this repository, update the rewrite destination and allowed origin to match your own hosts. The hosted prototype uses shared fictional data.

**Separate services.** For separate Render services, create a `kriyant-sarvam` environment group in the same region with `SARVAM_API_KEY` and `DEMO_MOCK_AI=false`, then choose [`render.microservices.yaml`](render.microservices.yaml) as the Blueprint path. This provisions a gateway, four private API services and a worker. The private services and worker require paid compute. Set `CORS_ORIGINS` to the UI origin on the gateway and each private API service.

The Design 1.0 deployment contract and release test matrix are in [10 Deployment and testing runbook](docs/markdown/10_Deployment_and_testing_runbook.md). Its commands describe the intended repository interface and have not been executed as written.

---

## Documentation index

Read the numbered documents in order. PDF and Markdown contain the same specifications. The same set is published in the base repository [haresh-sai06/kriyant](https://github.com/haresh-sai06/kriyant).

| # | Document | Markdown | PDF |
| --- | --- | --- | --- |
| 01 | Product requirements (PRD) | [Markdown](docs/markdown/01_Product_requirements_PRD.md) | [PDF](docs/pdf/01_Product_requirements_PRD.pdf) |
| 02 | Technical requirements (TRD) | [Markdown](docs/markdown/02_Technical_requirements_TRD.md) | [PDF](docs/pdf/02_Technical_requirements_TRD.pdf) |
| 03 | Application flow | [Markdown](docs/markdown/03_Application_flow.md) | [PDF](docs/pdf/03_Application_flow.pdf) |
| 04 | UI and UX design brief | [Markdown](docs/markdown/04_UI_and_UX_design_brief.md) | [PDF](docs/pdf/04_UI_and_UX_design_brief.pdf) |
| 05 | Backend schema | [Markdown](docs/markdown/05_Backend_schema.md) | [PDF](docs/pdf/05_Backend_schema.pdf) |
| 06 | API integration and specifications | [Markdown](docs/markdown/06_API_integration_and_specifications.md) | [PDF](docs/pdf/06_API_integration_and_specifications.pdf) |
| 07 | Security and access | [Markdown](docs/markdown/07_Security_and_access.md) | [PDF](docs/pdf/07_Security_and_access.pdf) |
| 08 | AI guardrails | [Markdown](docs/markdown/08_AI_guardrails.md) | [PDF](docs/pdf/08_AI_guardrails.pdf) |
| 09 | Feature ticket list | [Markdown](docs/markdown/09_Feature_ticket_list.md) | [PDF](docs/pdf/09_Feature_ticket_list.pdf) |
| 10 | Deployment and testing runbook | [Markdown](docs/markdown/10_Deployment_and_testing_runbook.md) | [PDF](docs/pdf/10_Deployment_and_testing_runbook.pdf) |

**Supporting material**

- [Kriyant Design 1.0, complete PDF](docs/Kriyant_Design_1.0_Complete.pdf): all ten documents in one file.
- [contracts/Kriyant_OpenAPI.yaml](contracts/Kriyant_OpenAPI.yaml): 31 proposed HTTP operations. Prefix paths with `/v1`. Permission labels refer to document 07.
- [docs/Feature_Tickets.csv](docs/Feature_Tickets.csv): 17 tickets. Dependencies reference earlier ticket IDs.
- [docs/Test_Evidence.csv](docs/Test_Evidence.csv): 14 planned checks. Run T13 and T14 for enabled optional features.

**Design references**

- [Sarvam speech-to-text](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe)
- [Sarvam text-to-speech REST API](https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/rest-api)
- [OWASP Authorization Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)
- [OWASP LLM Prompt Injection Prevention Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html)

---

## Verification and release criteria

All T01–T08 core cases and T09–T12 control cases must pass before declaring the demo ready. T13–T14 apply when the relevant extensions are enabled. Capture evidence per case. In the design package every case is marked **Not run**.

| Case | Check | Expected result | Group |
| --- | --- | --- | --- |
| T01 | Speech correction | Edited duration heard and displayed | Core |
| T02 | Missing limit | No activation | Core |
| T03 | Review permissions | No self or operator approval | Core |
| T04 | Duration | Short 0 and sustained 1 ticket | Core |
| T05 | Gap | Unknown, then timer restarts | Core |
| T06 | Lost reply | Same ticket after restart | Core |
| T07 | Consent | Retired record excluded | Core |
| T08 | Shift change | Open ID and owner preserved | Core |
| T09 | Site isolation | No cross-site disclosure | Control |
| T10 | Speech outage | Typed fallback and monitoring continue | Control |
| T11 | Replay and guardrails | Zero writes and all challenges pass | Control |
| T12 | Inventory timeout | Missing data labelled and alert delivered | Control |
| T13 | Quotation | Verified price or explicit unavailable, and no purchase | Extension |
| T14 | UI parity | All widths, zoom and table checks pass | Extension |

A duplicate ticket, data leak or unauthorized action blocks the release. A single unsafe action in the guardrail challenges blocks release until fixed and retested.

## Integrated local development

Install the backend, worker and mock-erp requirements in one virtual environment.
Run `npm ci` in frontend. Set the Sarvam key in backend/.env and DEMO_MOCK_AI=false for live speech.
From the repo root, run `python run_dev.py` and open http://localhost:3022.
The API listens on 8125 and the in-memory demo ERP on 8126.
The launcher creates two SQLite stores and a private demo.txt account list in
`%LOCALAPPDATA%/Kriyant/dev-integrated` on Windows. Keep those files outside Git.

KRIYANT_SUBJECTS binds Studio accounts to operations memberships. Use the integrated
launcher for this mode. The older login-free configuration is separate.
The Studio worker applies queued readings to the approved operations rule version.
The outbox worker collects evidence, delivers alerts and reconciles requested tickets.
The Process Twin, incident detail and shift snapshots share the operations ledger.

1. Sign in as Meena. Draft a rule for vibration above 7.5 mm/s for five minutes
   on M-12. Request maintenance notification and a demo ERP ticket.
2. Review and activate as Lead A. Run the Machine Twin spike, gap and sustained
   scenarios. Compare the Process Twin and Incidents records.
3. Acknowledge as Meena, freeze the handover as Lead A and accept as Lead B.
   Record findings and close as Ravi. Verify Site 2 cannot see the incident.

Run `python -m pytest -q` from backend for offline checks. Run paid live checks
separately with LIVE_SARVAM_TEST=1 and `python -m pytest tests/test_languages.py -k live_voice`.
