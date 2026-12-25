# Application flow

Kriyant • Design 1.0 • 25 December 2026

## Create and approve a rule

Start at /studio/new. Ravi is the author and Meena’s shift lead is the reviewer. Each step has a visible exit and a recovery path.

### Primary path

**01   Capture**  
Select M12, hold the microphone or type. Show recording duration. Release to transcribe. Cancel discards the recording. If speech fails, retain typed edits and offer retry.

**02   Clarify**  
“If vibration stays high for five minutes, check past repairs and alert maintenance.” Ask which saved limit applies. Ask separately before adding a ticket. Show the chosen line and recipient.

**03   Preview**  
Render Trigger → Duration → Evidence → Actions. Display the limit reference, units and duration in digits. Read back the summary in the selected language. Edits invalidate the current replay.

**04   Replay**  
Run a brief spike, sustained high signal and missing-data case against isolated samples. Show expected and actual steps and zero external writes. Failed cases return to the editor.

**05   Review**  
Submit a passing version to /reviews. A different supervisor compares the changes and either returns it with a reason or approves and activates the exact tested version.

**06   Manage**  
At /agents/{id}, show active version, last evaluation and run history. Pause stops new work and unissued writes. Re-activation requires fresh review. Edits create an independent draft.

**Version conflict**

If another reviewer acts first, refresh the current state and show who acted. Never replay an approval silently. The previously active version stays live until its replacement is approved.

## Respond and hand over

Example times are local to the demo plant. The same incident reference follows both shifts. The worker keeps UTC timestamps and the interface displays Asia/Kolkata.

### Normal path

**10:00   /factory**  
M12 crosses its demo limit. The Machine Twin displays the current reading, unit, last update and elapsed time. The worker evaluates the approved rule in the background.

**10:05   /incidents**  
INC-42 opens. The Experience Twin links Ravi’s reviewed lubrication note. The Process Twin selects the maintenance queue for this shift. The run timeline lists missing evidence.

**10:06   /incidents/42**  
The demo ERP returns WO-42. The operator plays a Tamil summary and acknowledges the alert. Acknowledgement records receipt only. The ticket remains open.

**Shift change**  
At /handover the supervisor checks open items and current owners. The incoming supervisor acknowledges the snapshot. A technician later records findings and closes the incident.

### Exceptions and alternate path

**Missing owner**  
Route to the site supervisor queue and mark “Owner needed”. Never drop the incident. A failed ERP request shows “Ticket pending” alongside the local incident.

**Optional quote**  
From the incident, request a quote for an approved part. Show the captured supplier, timestamp and price. A changed page returns “Unable to verify price”. Core ticket handling continues.

**Navigation contract**

Deep links resolve after sign-in and site checks. A removed or inaccessible resource returns the same neutral unavailable screen. Back navigation preserves filters and selected shift.

