# UI and UX design brief

Kriyant • Design 1.0 • 25 December 2026

## Workspace layout

Design for a supervisor’s desktop and a shared tablet on a noisy factory floor. Keep asset identity, data freshness and ownership visible during every decision.

### Primary surfaces

**Factory overview**  
Persistent site, line and shift filters. Show unknown feeds and unowned incidents before healthy rows. Columns include machine, state, last reading, age, open ticket and owner. Selecting a row opens its detail pane.

**Machine detail**  
Top row shows ID, signal, unit and freshness. Plot the latest readings with a labelled limit and gaps. Tabs expose repair history, approved lessons, assignments and active rules. Always offer a table alternative.

**Agent Studio**  
Left pane contains transcript and editable fields. Centre shows the workflow. Right pane contains validation, replay evidence and version review. Keep the primary action specific, such as “Submit version 3”.

**Incident detail**  
Lead with observed facts and the next responsible team. Separate historical evidence from technician findings. Show ticket status, source links, action history and acknowledgement control.

**Handover**  
Group open items by owner. Include age, latest action and next step. Flag missing owners first. Keep a snapshot of what the incoming supervisor acknowledged.

**Responsive behaviour**

At 1200 px and above use three panes. At 768–1199 px use a list and drawer. Below 768 px use a single column with explicit Next and Back. Keep voice input optional.

## Interaction and visual rules

The interface must work with sound muted, gloves off and keyboard-only input. A missed audio cue must never hide an incident or approval decision.

### Design system

**Typography**  
Use Noto Sans with Tamil and Devanagari families. Body 16 px, screen title 28 px, labels 14 px. Use tabular numerals, a visible unit and date on readings. Allow long translated labels to wrap.

**Colour and spacing**  
Canvas #F7FAF9, text #102E39, action #006E65. Use amber #FFD58A with dark text for attention and red #A12424 with white text for faults. Pair labels and icons with colour. Use an 8 px spacing grid.

**Accessibility**  
Target 48 px touch controls, 4.5:1 body contrast, visible focus and logical tab order. Provide a list equivalent for the workflow graph. Pause speech on demand and display every spoken response as text.

### State copy and acceptance

**Loading / empty**  
Use “Loading readings” while fetching. Distinguish “No machines match these filters” from “No sensor data received”. Show stale timestamps and never draw a line through absent samples.

**Blocked / failed**  
Name the missing field and focus its control. Example “Choose the vibration limit for M12.” For network errors show the last saved version and retry option. Never show a successful write until confirmed.

**Design review**

At 360, 820 and 1440 px, verify no clipped units, a complete Tamil label, accessible confirmation and keyboard navigation. Test at 200% zoom and with voice playback disabled.

