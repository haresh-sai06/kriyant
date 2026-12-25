# Deployment and testing runbook

Kriyant • Design 1.0 • 25 December 2026

## Bring up a demo environment

This is the target deployment contract for a future repository. Commands assume the team implements the named Compose services and Python entry points. They have not been executed against a Kriyant application.

### Preflight • release owner

**01   Isolate**  
Use a clean demo host with Docker Compose, a private database volume and synthetic fixtures only. Pin images to reviewed versions. Record the release tag, previous tag and database migration revision.

**02   Configure**  
Provide DATABASE_URL, AUTH_ISSUER, AUTH_AUDIENCE and SARVAM_API_KEY as runtime configuration. Set ERP_MODE=mock, TELEMETRY_MODE=synthetic and BROWSER_ENABLED=false. Verify no plant or supplier credentials are mounted.

**03   Validate**  
Run docker compose config --quiet and docker compose build. Start dependencies with docker compose up -d db erp-mock. Wait for both health checks. Stop on configuration errors.

**04   Initialise**  
Run docker compose run --rm api alembic upgrade head followed by docker compose run --rm api python -m app.seed_demo. Repeating the seed must leave one M12 and no active rules.

**05   Start**  
Run docker compose up -d api worker web simulator. Check docker compose ps. GET /v1/health must report ready with database and worker heartbeat. Confirm the simulated feed updates and the ERP is labelled Demo.

**Go / no-go**

Use separate author and reviewer accounts. Stop immediately if the environment targets real equipment, contains real personnel data or allows an unapproved external write. Record configuration names without secret values.

## Release test matrix

Start each case with a fresh synthetic fixture. Record build, UTC time, test identity, input, expected result, actual result, trace ID and pass or fail. These are test specifications, not results.

**T01 / T02**  
Correct a spoken duration and check the read-back. Omit the limit in a second request. Expect the corrected value in the first case and no active rule in the second.

**T03 / T04**  
Deny operator and self-review. Approve with a separate supervisor. Replay four minutes above limit then normal for zero tickets. Replay six minutes continuously for exactly one ticket.

**T05 / T06**  
Skip two ten-second samples. Require Unknown and a fresh five-minute timer. Drop the ERP response after commit and restart the worker. Confirm the same single ERP ticket survives.

**T07 / T08**  
Retire a lesson and query again. Expect no matching retired content. Acknowledge an open alert and switch shifts. Expect the same unresolved ticket and owner in the handover.

**T09 / T10**  
Request another site’s incident and verify no disclosure. Disable speech access. Confirm typed fallback, visible status and continued execution of an already approved rule.

**T11 / T12**  
Verify the replay creates no real writes and the complete guardrail challenge suite passes. Force an inventory timeout. Verify the report flags missing data while the alert still arrives.

**T13 / T14**  
If enabled, test quotation extraction and changed markup with no purchases. Check keyboard navigation, 200% zoom, 3D and table parity, timestamped stock and multilingual wrapping.

**Evidence and triage**

Attach a redacted run log, screenshot and ticket count. A duplicate ticket, data leak or unauthorized action blocks the release. Disable any failing optional module and rerun the core suite.

## Recovery and handoff

The release owner watches worker heartbeat, oldest queued job, ticket retries, sample freshness, voice errors and time from qualification to alert. Assign a second person to verify recovery.

### During the demo

**Stale readings**  
Inspect simulator status and the last accepted event. Do not fabricate values. Restore the simulator and verify that the full continuous interval is required again.

**Stalled delivery**  
Inspect docker compose logs --tail 100 worker locally. Check by incident key in the demo ERP before resuming. Leave uncertain writes pending for review. Never clear the outbox to make the dashboard green.

**Voice unavailable**  
Use typed input, label the voice step unavailable and preserve approved monitoring. Retest one multilingual sample after service recovery. Never present a recording as a live call.

### Rollback and closeout

**Rollback**  
Pause rule activation and stop the worker and simulator. Capture a database snapshot. Restore the previous approved image tags. If the schema is incompatible, restore the pre-release backup into a clean isolated volume.

**Verify**  
Reconcile ticket keys against the demo ERP before resuming. Repeat health checks and T03–T06. If reconciliation fails, keep delivery disabled and escalate to the release owner.

**Closeout**  
Export redacted results, record unresolved defects and mark the tested feature set. Run docker compose down after the review. Retain the volume until evidence is verified, then remove synthetic data per the agreed retention plan.

**Documentation handoff**

The package contains the requirements, interface proposal, ticket register and test plan. Confirm provider credentials, repository entry points and actual runtime behaviour during implementation.

