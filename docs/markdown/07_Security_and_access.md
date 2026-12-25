# Security and access

Kriyant • Design 1.0 • 25 December 2026

## Access and trust boundaries

Deny actions unless role, site, line and object state all permit them. Authenticate users through a configured identity provider. The demo uses individually assigned test identities and synthetic records.

### Role matrix

**Operator**  
Read assigned assets and incidents, request spoken summaries and acknowledge alerts. No activation, closure or connector administration.

**Technician**  
Read scoped evidence, request a test quote, author rules and lessons, run replays and record inspection findings. Closing requires documented findings. Cannot approve own work.

**Supervisor**  
May also draft, replay, review others’ work, pause rules, reassign incidents and accept handovers. A supervisor cannot approve their own revision. Re-check membership at decision time.

**Administrator**  
Manage site mappings, roles, connector secrets and permitted actions. May read scoped audit records. No implicit approvals. Log changes and require a new sign-in after privilege changes.

**Service identities**  
Simulator can submit readings only for assigned assets. The worker can claim jobs and use allowlisted adapters under an approved version. The browser runner has access only to its synthetic portal.

**Enforcement tests**

Try a second site ID, an operator review, self-approval and a revoked worker grant. Expect no cross-site disclosure or side effect. Record denial metadata with the request trace.

## Operational safeguards

Treat audio, worker knowledge and maintenance records as distinct data classes. The prototype accepts fictional plant data. A live pilot requires a separate site decision on retention and processing.

### Controls and response

**Identity and secrets**  
Validate issuer, audience, expiry and signature server-side. Use short-lived credentials. Keep provider keys in server secrets, exclude them from logs and bundles, and rotate any exposed key before restarting the adapter.

**Data minimisation**  
Discard raw audio after transcription. Do not persist original transcripts by default. Store reviewed fields and consented lessons. Purge disposable demo data after judging. Agree backup and audit retention before a pilot.

**Network separation**  
Keep database and ERP fixtures private. Restrict worker egress by adapter. Run optional browsing in a disposable isolated environment with no host mounts, plant network access or reusable credentials.

**Audit**  
Capture actor, site, version, action, outcome, resource, UTC time and trace ID. Restrict changes and exports. Mask tokens, free-form prompts and sensitive evidence. Test that denied actions generate records.

**Incident response**  
Pause affected jobs, disable the connector, preserve redacted traces and reconcile pending requests. Rotate affected credentials, retest scope restrictions and obtain supervisor sign-off before re-enabling work.

**Reference and boundary**

OWASP Authorization Cheat Sheet and LLM Prompt Injection Prevention Cheat Sheet inform this design. Physical machine commands are excluded from every role and adapter.

