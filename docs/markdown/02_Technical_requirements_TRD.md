# Technical requirements (TRD)

Kriyant • Design 1.0 • 25 December 2026

## Where execution happens

Use a web control panel with an independent server worker. Route each approved step to the least privileged adapter that can complete it. The interface can close without cancelling monitoring.

### Execution paths

**Intrinsic • default**  
A Python worker evaluates signals, queries approved records, writes to the demo ERP API and builds reports. A third-party service called through an API still uses this path. No desktop session is needed.

**Extrinsic • stretch**  
A disposable Playwright session visits a fixed test supplier site with no API. It reads part ID, currency, price and capture time. Disable purchases, downloads and arbitrary destinations. Destroy the session on exit.

**Local • future**  
For a Windows-only ERP, a site-managed agent would need an authorised host, permitted session and signed job identity. If offline, flag the job unavailable. Never fall back to another machine or grant wider permissions.

### Proposed stack

**Client and API**  
Next.js with TypeScript for UI, React Flow for rule previews, FastAPI for validated endpoints and Sarvam adapters. Poll scoped state every five seconds during the demo. Add push delivery only if needed.

**State and jobs**  
PostgreSQL holds records, job leases and the transactional outbox. Run a separate Python worker in Docker Compose. Review the existing harness against recovery tests before reuse. Defer a separate queue service.

**Decision rationale**

Only screen-dependent work needs a browser or local session. The core flow must pass with the browser runner disabled. No uploaded scripts or model-generated code execute on the server.

## Runtime and recovery

The demo uses a configurable synthetic vibration limit. The example duration and sample rate are test fixtures, never operating limits for real equipment.

### Evaluation contract

**1   Ingest**  
Receive one sample every ten seconds in UTC. Validate site, signal, unit, event ID and quality. Record late samples for history only. A duplicate cannot advance the timer.

**2   Evaluate**  
Start at the first reading strictly above the selected limit. Reset on equality, lower values, invalid quality or a gap over 15 seconds. A stale feed shows Unknown. Require 300 elapsed seconds with uninterrupted valid samples.

**3   Commit**  
In one transaction lock the rule state, open one incident if none is active and enqueue evidence retrieval. Continued high readings update the same incident. Rearm after both technician closure and a fresh normal reading.

**4   Collect**  
Query approved lessons, repair history and sample inventory concurrently. After five seconds, label unavailable sources and continue with partial evidence. A missing lookup must not be reported as zero stock.

**5   Deliver**  
Use the incident ID as the ERP request key. Check by key after a timeout. Retry transient errors after 2, 8 and 30 seconds. If reconciliation is unavailable, flag manual review and stop blind writes.

**6   Resume**  
Workers claim a 30-second lease and renew during work. Reclaim expired jobs, reload approvals and resume from the last committed step. Emit the incident alert even if ticket creation is pending.

**Proposed performance budget**

With ten simulated machines, target a visible incident within five seconds of the qualifying event at p95. Measure over 100 trials. Report ERP and voice latency separately.

