# Feature ticket list

Kriyant • Design 1.0 • 25 December 2026

## Foundation and authoring

K01–K13 are P0 demo work. All tickets are planned. Day 1 is 25 December. Dependencies and acceptance tests are also recorded in the companion CSV.

**K01  /  Backend**  
Seed site, signals and event feed. Duplicate events leave one sample. A gap marks M12 unknown.

*F06 F07    •    Day 1    •    Depends on none    •    T05*

**K02  /  Platform**  
Enforce roles and line assignments. A second site cannot read M12. Missing owners route to the supervisor queue.

*F06 F09    •    Day 1    •    Depends on K01    •    T09*

**K03  /  Voice**  
Capture, edit and read back speech. A corrected duration appears in speech and text. Typing works during an outage.

*F01 F02    •    Day 2    •    Depends on K02    •    T01 T10*

**K04  /  Backend**  
Parse and replay a rule. Missing fields block activation. Fixture replay makes zero ERP writes.

*F03 F04    •    Day 2    •    Depends on K02    •    T02 T11*

**K05  /  Web**  
Review exact version and pause. Reject self-review. Editing a tested version requires a fresh replay.

*F05    •    Day 2    •    Depends on K04    •    T03*

**K06  /  Web**  
Build list and machine detail. Last update, unit and gap state match the event feed at tablet width.

*F06 F07    •    Day 3    •    Depends on K01 K02    •    T05*

**Delivery rule**

The API and Studio teams can work against the same sample payloads while speech integration proceeds. No agent runs until K05 passes.

## Runtime and handover

Complete the operational chain before adding browser or 3D work. Each ticket owner is a proposed role, not an assigned individual.

**K07  /  Backend**  
Review and retire expert lessons. A withdrawn lesson disappears from the next evidence search.

*F08    •    Day 3    •    Depends on K02    •    T07*

**K08  /  Backend**  
Resolve shifts and owners. A boundary time belongs to exactly one shift. Missing owners remain visible.

*F09    •    Day 3    •    Depends on K02    •    T08*

**K09  /  Runtime**  
Run durable timed monitoring. Close the UI and run the six-minute trace. Exactly one incident opens.

*F11 F12    •    Day 3    •    Depends on K01 K05    •    T04 T05*

**K10  /  Runtime**  
Collect evidence concurrently. A failed inventory call shows unavailable while repair references remain visible.

*F13    •    Day 4    •    Depends on K07 K08 K09    •    T12*

**K11  /  Backend**  
Reconcile ERP delivery. Drop a reply after commit. Restart and recover the same ticket ID.

*F14 F16    •    Day 4    •    Depends on K09 K10    •    T06*

**K12  /  Web**  
Alert and transfer ownership. Receipt does not close the incident. The incoming shift sees the same open ID.

*F17 F18    •    Day 4    •    Depends on K08 K09    •    T08*

**Delivery rule**

A durable incident and its notification must survive an ERP outage. Demonstrate T06 with a dropped response, including inspection of the external ticket count.

## Release and expansion

K13 gates the demo. K14–K15 are optional P1 tickets. K16–K17 are P2 pilot investigations requiring separate validation.

**K13  /  QA**  
Execute release and guardrail suites. Attach trace IDs and expected versus actual results for T01–T12 and all challenges.

*F01 F03 F14    •    Day 5    •    Depends on K03 K05 K06 K11 K12    •    T01–T12*

**K14  /  Runtime**  
Read a sandbox supplier quote. Extract an allowlisted part. A changed page yields unavailable and no purchase.

*F21    •    Stretch    •    Depends on K11    •    T13*

**K15  /  Web**  
Add 3D and performance views. Scene selection opens the same asset as the table. Stock includes a timestamp.

*F10 F19    •    Stretch    •    Depends on K06    •    T14*

**K16  /  Data**  
Evaluate a historical model. Produce a held-out comparison against timed rules including false alarms and lead time.

*F15    •    Pilot    •    Depends on K13    •    Pilot*

**K17  /  Platform**  
Assess real adapters and local execution. Document site permission, reachable interfaces, loss of connectivity and isolation test results.

*F20 F22    •    Pilot    •    Depends on K13    •    Pilot*

**Delivery rule**

Close a ticket only after review, passing acceptance evidence and a link to the implementation change. Keep deferred features visible in the backlog.

