# Kriyant

<p align="center"><strong>Turn spoken maintenance experience into reviewed monitoring rules.</strong></p>

<p align="center">
  <img alt="Design 1.0" src="https://img.shields.io/badge/design-1.0-006E65">
  <img alt="Status: skeleton and documentation" src="https://img.shields.io/badge/status-skeleton%20%2B%20documentation-555555">
  <img alt="Sarvam AI Year-End Hackathon" src="https://img.shields.io/badge/Sarvam%20AI-Year--End%20Hackathon-FF6B35">
  <img alt="OpenAPI 3.0.3" src="https://img.shields.io/badge/OpenAPI-3.0.3-6BA539">
  <img alt="Proposed stack: Next.js, FastAPI, PostgreSQL" src="https://img.shields.io/badge/proposed-Next.js%20%C2%B7%20FastAPI%20%C2%B7%20PostgreSQL-102E39">
</p>

**Kriyant** helps multilingual factory teams turn spoken maintenance experience into reviewed monitoring rules. The first release follows one machine warning from detection to handover: an engineer speaks a rule in mixed Tamil and English, a second person reviews a replay, and after the browser closes a simulated warning creates one demo ticket that the next shift still sees.

This repository is the **base project**: the Design 1.0 documentation set, the proposed OpenAPI contract, the ticket backlog and the test plan. It holds no application code. The working reference implementation lives at [ishyamprasath/kriyant](https://github.com/ishyamprasath/kriyant).

> **Planning baseline, 25 December 2026.** Sarvam AI Year-End Hackathon / Open Initiative. Version 1.0 specifies intended behaviour. The documents describe a proposed implementation, and all planned tests are marked *Not run*.

---

## Contents

- [Problem and personas](#problem-and-personas)
- [System architecture](#system-architecture)
- [Core feature scope](#core-feature-scope)
- [Safety guardrails and scope boundaries](#safety-guardrails-and-scope-boundaries)
- [Repository structure](#repository-structure)
- [Documentation index](#documentation-index)
- [Verification and release criteria](#verification-and-release-criteria)
- [Reference implementation](#reference-implementation)

---

## Problem and personas

Factory teams carry maintenance knowledge in conversation, across languages and across shifts. Kriyant captures that experience by voice, turns it into a typed monitoring rule, and keeps the resulting incident and its owner visible from one shift to the next.

| Persona | Who | What they need |
| --- | --- | --- |
| **Operator** | Meena | Monitors multiple machines. Needs a dated reading, a clear alert in her preferred language and a way to see whether maintenance received it. |
| **Technician** | Ravi | Remembers an earlier bearing repair. Can offer a lesson with supporting records and later record what inspection actually found. |
| **Supervisor** | Shift lead | Approves the exact rule, assigns responsibility and checks unresolved work. |
| **Site Administrator** | Site admin | Maintains permissions and connections. |

**Proof of value for the five-day prototype:** an engineer speaks a rule in mixed Tamil and English. A second person reviews a replay. After the browser closes, a simulated warning creates one demo ticket. The next shift sees that same ticket.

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

    subgraph Server["FastAPI under /v1"]
        API["Validated endpoints<br/>bearer session, site and role checks"]
        VOICE["Voice adapter<br/>Saaras speech-to-text<br/>Bulbul text-to-speech"]
        PARSE["Intent parser<br/>restricted rule proposal"]
    end

    subgraph Data["PostgreSQL"]
        DB[("Records, rule state,<br/>job leases, transactional outbox, audit")]
    end

    subgraph Runtime["Independent Python worker"]
        WK["Evaluate, commit,<br/>collect evidence, deliver, resume"]
    end

    subgraph Adapters["Isolated demo adapters"]
        SIM["Synthetic telemetry simulator"]
        ERP["Demo ERP<br/>tickets keyed by incident ID"]
        INV["Sample inventory and<br/>approved repair history"]
        SUP["Optional Playwright session<br/>fixed test supplier site"]
    end

    SARVAM["Sarvam AI APIs"]

    OP --> UI
    TE --> UI
    SU --> UI
    AD --> UI
    UI -- "HTTPS, poll scoped state every 5 s" --> API
    API --> VOICE
    API --> PARSE
    VOICE -- "server-side key" --> SARVAM
    API --> DB
    SIM -- "POST /samples" --> API
    WK -- "claim 30 s lease" --> DB
    WK --> INV
    WK -- "POST /tickets with incidentId" --> ERP
    WK -. "stretch: read-only quote" .-> SUP
```

### Execution paths

| Path | Status | How it works |
| --- | --- | --- |
| **Intrinsic** | Default | A Python worker evaluates signals, queries approved records, writes to the demo ERP API and builds reports. A third-party service called through an API still uses this path. No desktop session is needed. |
| **Extrinsic** | Stretch | A disposable Playwright session visits a fixed test supplier site with no API and reads part ID, currency, price and capture time. Purchases, downloads and arbitrary destinations are disabled, and the session is destroyed on exit. |
| **Local** | Future | For a Windows-only ERP, a site-managed agent would need an authorised host, permitted session and signed job identity. If offline, the job is flagged unavailable. It never falls back to another machine or gets wider permissions. |

### Proposed stack

| Layer | Choice |
| --- | --- |
| Client | Next.js with TypeScript, React Flow for rule previews |
| API | FastAPI for validated endpoints and Sarvam adapters; scoped state polled every five seconds during the demo |
| State and jobs | PostgreSQL for records, job leases and the transactional outbox |
| Runtime | A separate Python worker in Docker Compose |
| Voice | Sarvam speech-to-text (Saaras) and text-to-speech (Bulbul), behind server adapters |

### Runtime contract

1. **Ingest.** One sample every ten seconds in UTC. Validate site, signal, unit, event ID and quality. A duplicate cannot advance the timer.
2. **Evaluate.** Start at the first reading strictly above the selected limit. Reset on equality, lower values, invalid quality or a gap over 15 seconds. Require 300 elapsed seconds of uninterrupted valid samples.
3. **Commit.** In one transaction, open one incident if none is active and enqueue evidence retrieval. Continued high readings update the same incident.
4. **Collect.** Query approved lessons, repair history and sample inventory concurrently. After five seconds, label unavailable sources and continue with partial evidence.
5. **Deliver.** Use the incident ID as the ERP request key. Retry transient errors after 2, 8 and 30 seconds. If reconciliation is unavailable, flag manual review and stop blind writes.
6. **Resume.** Workers claim a 30-second lease, reclaim expired jobs, reload approvals and resume from the last committed step.

The demo uses a configurable synthetic vibration limit. The example duration and sample rate are test fixtures, never operating limits for real equipment.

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

## Repository structure

```text
kriyant/
├── README.md                          This overview
├── contracts/
│   └── Kriyant_OpenAPI.yaml           Proposed REST contract: 31 HTTP operations under /v1
└── docs/
    ├── Kriyant_Design_1.0_Complete.pdf  All ten documents in one PDF
    ├── Feature_Tickets.csv            17 tickets (K01–K17) with dependencies and tests
    ├── Test_Evidence.csv              14 planned checks (T01–T14), all Not run
    ├── markdown/                      Documents 01–10 in Markdown
    └── pdf/                           Documents 01–10 in PDF
```

This is a documentation and design skeleton. It intentionally contains no application code.

---

## Documentation index

Read the numbered documents in order. PDF and Markdown contain the same specifications.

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

All T01–T08 core cases and T09–T12 control cases must pass before declaring the demo ready. T13–T14 apply when the relevant extensions are enabled. Capture evidence per case. Every case is currently **Not run**.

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

---

## Reference implementation

The working demo built from this design is maintained at **[ishyamprasath/kriyant](https://github.com/ishyamprasath/kriyant)**.

- Live studio: [kriyant-studio.vercel.app](https://kriyant-studio.vercel.app/)
- API health: [kriyant-api.onrender.com/api/health](https://kriyant-api.onrender.com/api/health)

That repository carries the same documentation set alongside its code. Where the implementation differs from this design, for example API paths under `/api` instead of `/v1` and cookie sessions instead of bearer tokens, the code and its README describe the actual behaviour.
