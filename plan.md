# Kriyant — Enterprise Architecture Plan

Kriyant is designed as an **industry-adaptive industrial intelligence and automation platform.**

A factory should be able to connect its existing infrastructure, build digital twins, create multilingual automation agents and orchestrate operations without replacing its existing machinery or ERP.

## 1. How will machines connect?

Both wired and wireless connections should be supported.

| Machine type | Communication | Proposed connector |
|---|---|---|
| Siemens PLC | Industrial Ethernet | OPC UA, S7 |
| Modern CNC machines | Ethernet | OPC UA, MTConnect |
| Legacy machinery | RS-485 | Modbus RTU |
| Industrial sensors | Ethernet | Modbus TCP |
| Wireless IoT sensors | Wi-Fi, cellular | MQTT |
| Existing SCADA | Industrial network | OPC UA |
| Older disconnected machinery | Retrofit sensors | IoT gateway |
| Existing equipment logs | Files, databases | CSV, SQL, REST |
| SAP-connected assets | Enterprise network | SAP APIs |

OPC UA is particularly useful for interoperability across different industrial manufacturers. [OPC Foundation](https://opcfoundation.org/about/opc-technologies/opc-ua/)

### Kriyant Edge Gateway

We should build a separate lightweight application installed inside the factory network.

Its responsibilities would include:

- Connecting to authorized machines.
- Collecting telemetry and equipment logs.
- Normalizing different industrial protocols.
- Buffering data during internet outages.
- Synchronizing with the main platform.
- Monitoring connector health.
- Maintaining secure communication.

Factories should never have to expose their PLCs directly to the public internet.

## 2. Entire factory digital twin

**One factory will contain multiple interconnected digital twins.**

```text
Organisation
 ├── Chennai Factory
 │    ├── Assembly Department
 │    │    ├── Production Line A
 │    │    │    ├── Machine 01
 │    │    │    ├── Machine 02
 │    │    │    └── Robot 03
 │    │    └── Production Line B
 │    ├── Quality Department
 │    ├── Maintenance Department
 │    └── Warehouse
 │
 └── Pune Factory
      ├── Production Lines
      ├── Machinery
      └── Warehouse
```

Each machine can have hundreds of individual signals, sensors, relationships and historical records.

### Our three foundational digital twins

| Twin | Enterprise capabilities |
|---|---|
| **Machine Twin** | Equipment state, telemetry, health, maintenance history, dependencies, operating limits and 3D representation |
| **Experience Twin** | Technician knowledge, repair procedures, manuals, SOPs, past incidents and multilingual expertise |
| **Process Twin** | Production workflows, shifts, responsibilities, inventory, ERP processes and operational dependencies |

These three twins should share a **factory knowledge graph**.

For example, when a machine fails, Kriyant should understand which production lines depend on it, which orders are affected, who can repair it and whether replacement parts are available.

## 3. Industry adaptability

A dedicated **Industry Adaptation Agent** proposes configurations for each industry.

We shouldn't hardcode Kriyant for automobile manufacturing.

| Industry | Example monitored operations |
|---|---|
| Automotive | CNC, welding, assembly, robotics |
| Pharmaceutical | Batch processing, cleanrooms, temperature |
| Textile | Loom speed, tension, yarn quality |
| Food processing | Refrigeration, pressure, hygiene |
| Electronics | PCB assembly, soldering, inspection |
| Steel | Furnace temperature, rolling mills |
| Energy | Turbines, transformers, power consumption |
| Warehousing | Conveyors, inventory and logistics |

### How the adaptation agent works

```text
Understand factory requirements
             ↓
Read authorized equipment metadata
             ↓
Understand manuals, SOPs and schemas
             ↓
Identify machines and available signals
             ↓
Map units, relationships and capabilities
             ↓
Recommend digital twin structures
             ↓
Generate proposed monitoring pipelines
             ↓
Validate through isolated simulation
             ↓
Engineer review and approval
             ↓
Activate approved pipelines
```

The agent should generate recommendations dynamically.

It must never independently invent operating limits, discover unauthorized devices, change PLC programs or activate safety-critical automation.

---

## 4. Complete onboarding experience

This is where our current application needs significant improvement.

### Step 1 — Organisation setup

- Company name and industry.
- Organisation hierarchy.
- Factory locations.
- Preferred languages.
- Deployment preferences.

### Step 2 — Factory configuration

- Departments.
- Production lines.
- Workstations.
- Warehouses.
- Shift schedules.
- Operating calendars.

### Step 3 — Connect infrastructure

A dedicated **Integration Hub** where businesses can configure:

- OPC UA
- MQTT
- Modbus
- SAP
- SCADA
- MES
- SQL databases
- REST APIs
- Equipment logs

Every connector should have connection testing, mapping, synchronization status and error diagnostics.

### Step 4 — Equipment onboarding

Three onboarding methods:

- Manual registration.
- Bulk equipment import.
- Authorized discovery through configured gateways.

### Step 5 — Knowledge onboarding

Upload:

- Equipment manuals.
- Maintenance records.
- Standard operating procedures.
- Historical breakdown reports.
- Electrical diagrams.
- Technician voice notes.

Sarvam-powered agents process this information into structured, reviewable knowledge.

### Step 6 — Digital twin generation

Generate machine, experience and process twins with relationships, signal mappings and data quality checks.

### Step 7 — Automation configuration

The user can describe an automation in any supported language.

Kriyant generates a workflow, simulates it, explains its consequences and requests approval.

### Step 8 — Go live

The platform starts monitoring with persistent workers, incident management, notifications, audit trails and shift handovers.

---

## 5. Proposed technical architecture

```text
┌──────────────────────────────────────────────┐
│             KRIYANT WORKSPACE                │
│       Next.js · TypeScript · React Flow      │
│        WebGL · 3D Factory · Voice UI         │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│         API Gateway · FastAPI · RBAC         │
│         Organisation & Tenant Isolation      │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│             AGENT ORCHESTRATION              │
│       LangGraph · LangChain · MCP            │
│        Sarvam AI · Token Factory             │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│              DIGITAL TWIN CORE               │
│                                              │
│  Machine Twin  Experience Twin  Process Twin │
│             Factory Knowledge Graph          │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│             OPERATIONAL SERVICES             │
│  Rules · Simulation · Incidents · Inventory  │
│  Maintenance · Notifications · Workflows     │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│                 DATA LAYER                   │
│ PostgreSQL · TimescaleDB · pgvector · Redis  │
│       Object Storage · Event Streaming       │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│             INTEGRATION PLATFORM             │
│       SAP · MES · SCADA · ERP · CMMS         │
└──────────────────────┬───────────────────────┘
                       │
┌──────────────────────▼───────────────────────┐
│             KRIYANT EDGE GATEWAY             │
│      OPC UA · MQTT · Modbus · REST           │
└──────────────────────┬───────────────────────┘
                       │
          Machines · PLCs · Sensors
```

## 6. Multi-agent architecture

Instead of having a single general-purpose AI agent, we should introduce specialized agents.

| Agent | Responsibility |
|---|---|
| Industry Adaptation Agent | Understand factory context and recommend configurations |
| Onboarding Agent | Guide equipment and infrastructure setup |
| Connector Agent | Interpret schemas and recommend signal mappings |
| Voice Agent | Multilingual operator communication |
| Planning Agent | Convert requirements into typed workflows |
| Machine Agent | Interpret equipment telemetry |
| Knowledge Agent | Retrieve verified technical knowledge |
| Simulation Agent | Test proposed workflows |
| Monitoring Agent | Coordinate deterministic monitoring |
| Diagnostic Agent | Investigate potential causes using evidence |
| Maintenance Agent | Prepare maintenance recommendations |
| Inventory Agent | Check material and spare-part availability |
| ERP Agent | Coordinate approved enterprise transactions |
| Handover Agent | Generate shift summaries |
| Governance Agent | Check permissions, policies and approvals |

Continuous monitoring, timers and safety constraints must remain deterministic even when AI services are unavailable.

## 7. Sarvam integration

| Sarvam product | Proposed usage |
|---|---|
| Saaras | Multilingual speech recognition |
| Bulbul | Spoken alerts and instructions |
| Sarvam Translate | Knowledge and communication translation |
| Sarvam 105B | Reasoning, planning and workflow generation |
| Token Factory | Agent inference and grounded summaries |
| Document Intelligence | Manual and document extraction, subject to API availability |

All ten Indian languages should work across the relevant workflows, with English retained.

---

## 8. SAP integration

Consider this proposed automobile factory scenario.

An operator says in Tamil:

> Machine 12 vibration continuous ah five minutes limit cross panna maintenance team ku inform panni, spare parts availability check panni ticket create pannu.

Kriyant should execute the following approved workflow:

1. Understand the instruction.
2. Resolve Machine 12 within the correct factory.
3. Retrieve approved vibration limits.
4. Generate and simulate a monitoring rule.
5. Obtain approval.
6. Monitor live equipment telemetry.
7. Detect a sustained breach.
8. Retrieve similar historical failures.
9. Check SAP inventory availability.
10. Create a maintenance notification in SAP.
11. Notify the responsible technician.
12. Track acknowledgement and resolution.
13. Update the experience twin after review.
14. Include unresolved work in the next shift handover.

SAP provides maintenance notification operations that we can integrate against an authorized environment. [SAP documentation](https://help.sap.com/docs/SAP_S4HANA_CLOUD/f9ba73d1b8c543c2bd2ba1666271af86/ae5d2dfd196945199dc3f2562b3a5e63.html)

We will initially use a contract-compatible sandbox. Real SAP validation requires an authorized SAP environment.

---

## 9. Proposed application navigation

Use a monochromatic, PowerPoint-style ribbon interface.

| Main tab | Subsections |
|---|---|
| Home | Command center, operational health |
| Organisation | Sites, departments, lines, equipment |
| Factory | 3D factory, topology, live operations |
| Machine Twin | Signals, history, health, dependencies |
| Experience Twin | Knowledge, manuals, technician lessons |
| Process Twin | Workflows, shifts, responsibilities |
| Agent Studio | Voice, builder, simulation, deployment |
| Integrations | Gateways, connectors, synchronization |
| Operations | Incidents, maintenance, handovers |
| Inventory | Stock, spare parts, procurement |
| Intelligence | Diagnostics, performance, recommendations |
| Administration | Permissions, policies, audit, settings |

No permanent sidebar. Light and dark themes, contextual ribbons, professional icons and functional 3D visualizations.

---

## 10. Our eight features — revised scope

We can retain the original eight assignments while expanding their capabilities.

| Feature | Revised enterprise scope |
|---|---|
| F01 | Multilingual voice workspace |
| F02 | Multilingual conversational read-back |
| F03 | Visual multi-agent workflow designer |
| F04 | Isolated digital twin simulation engine |
| F05 | Workflow versioning, approvals and governance |
| F06 | Multi-factory onboarding, asset registry and connectivity |
| F07 | Real-time machine digital twins and factory topology |
| F08 | Industrial knowledge management and experience intelligence |

## Additional foundational modules

Both team members coordinate these modules because they affect both halves.

- Organisation and tenant management.
- Industry Adaptation Agent.
- Edge Gateway.
- Connector framework.
- Factory knowledge graph.
- Event-driven communication.
- Enterprise security.
- ERP integration contracts.

The original 50/50 division needs rebalancing because these additions significantly expand F06–F08.

## 11. Implementation order

| Phase | Deliverable |
|---|---|
| 1 | Audit existing implementation and finalize architecture |
| 2 | Organisation, site, line and asset onboarding |
| 3 | Edge Gateway and real protocol connectors |
| 4 | Industry adaptation and signal mapping |
| 5 | Machine Twin and factory visualization |
| 6 | Experience Twin and document intelligence |
| 7 | Voice-driven multi-agent workflow studio |
| 8 | Simulation, approval and version management |
| 9 | Integration with teammate's worker, incidents and ERP |
| 10 | Security, failure recovery, performance and end-to-end testing |

## Important decision regarding authentication

Enterprise deployments require authentication and role-based access control.

The design includes two operating modes.

- **Local development mode** with login-free access.
- **Enterprise mode** with authentication, organisation isolation, permissions and approval policies.
