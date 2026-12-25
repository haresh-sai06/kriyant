# Product requirements (PRD)

Kriyant • Design 1.0 • 25 December 2026

## The product decision

Kriyant helps multilingual factory teams turn spoken maintenance experience into reviewed monitoring rules. The first release follows one machine warning from detection to handover.

### Problem and audience

**Operator**  
Meena monitors multiple machines. She needs a dated reading, a clear alert in her preferred language and a way to see whether maintenance received it.

**Technician**  
Ravi remembers an earlier bearing repair. He can offer a lesson with supporting records and later record what inspection actually found.

**Supervisor**  
A shift lead approves the exact rule, assigns responsibility and checks unresolved work. A site administrator maintains permissions and connections.

### Success for the five-day prototype

**Proof of value**  
An engineer speaks a rule in mixed Tamil and English. A second person reviews a replay. After the browser closes, a simulated warning creates one demo ticket. The next shift sees that same ticket.

**Release criteria**  
All T01–T08 core cases and T09–T12 control cases must pass before declaring the demo ready. T13–T14 apply when the relevant extensions are enabled. Capture evidence per case.

**Scope boundary**  
Use synthetic telemetry, sample inventory and a test ERP. No physical commands, live procurement, automatic diagnosis or promises about failure time. Commercial demand and cost savings remain untested.

**Planning baseline • 25 December 2026**

Sarvam AI Year-End Hackathon / Open Initiative. Version 1.0 specifies intended behaviour. Application implementation and testing remain open.

## Feature scope and priorities

The original twenty features remain traceable. F21 and F22 capture the browser and desktop options discussed after the initial brief.

### Core release

**F01–F05   Studio**  
Capture voice, edit the transcript, hear a read-back, extract a typed rule, preview the workflow, replay it on samples and approve a version. Typed input provides a fallback.

**F06–F09   Twins**  
Filter the live line view. Inspect readings in the Machine Twin, reviewed expertise in the Experience Twin and duty assignments in the Process Twin.

**F11–F14   Runtime**  
Keep working after the UI closes. Measure continuous excursions, gather evidence in parallel and preserve step results through retries or a restart.

**F16–F18   Response**  
Create one ticket per incident, distinguish notification from acknowledgement and carry unresolved work into the next shift.

### Optional and future work

**F10, F19, F21**  
Stretch goals include a 3D line view, production and stock comparisons, and read-only quotation extraction from a sandbox supplier portal. Cut these first if core tests fail.

**F15, F20, F22**  
A pilot requires labelled events for prediction, site-approved enterprise adapters and a separate review of any local desktop connector. No local agent ships in the MVP.

**Pilot measures**

Compare similar shifts using median acknowledgement time, tickets per incident, handovers missing owners and corrected transcripts per language. Establish a baseline before setting improvement targets.

