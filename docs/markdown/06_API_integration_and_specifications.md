# API integration and specifications

Kriyant • Design 1.0 • 25 December 2026

## Service contract

Proposed REST interface under /v1. The companion OpenAPI YAML lists methods, typed inputs, success responses and required scopes. Use HTTPS and server-validated bearer tokens for protected calls.

### Request conventions

**Identity**  
Resolve user and site from the validated session and active membership. ID fields carry opaque strings. The UI displays friendly codes. UTC timestamps use ISO 8601. Lists use an opaque cursor and a maximum of 100 items.

**Writes**  
Send an Idempotency-Key per logical POST. Bind the stored response to caller, site, route and body for 24 hours. Same key with changed content returns 409. Permanent ticket uniqueness also applies.

**Errors**  
Return code, message and traceId. Use 401 for invalid identity, 403 for denied actions, 404 for unavailable objects, 409 for state conflict, 422 for invalid fields, 429 for throttling and 503 for temporary dependency failure.

### Example exchange

**Draft   /rules**  
POST with assetId “M12”, limitId “L7”, durationSec 300 and actions [“history”, “ticket”, “alert”]. A 201 response returns versionId “V3” and state “draft”. Resolve the displayed codes to seeded IDs for this example.

**Replay and decide**  
POST /versions/V3/replay with fixture “suite”. Expect passed true and externalWrites 0. A different supervisor sends decision “approve” to POST /versions/V3/review. Expect state “active”.

**Ambiguous input**

POST /interpret can return missing fields. Do not create a version automatically. Resolve unknown machine names or conflicting units with the user before sending POST /rules.

## Adapter contracts

External providers sit behind server adapters. The application owns validation, authorization and durable state. Keep the demo ERP and supplier portal isolated from live accounts.

### Voice and language

**Saaras input**  
The API receives multipart audio at /voice/transcribe. Forward a supported recording to Sarvam POST /speech-to-text with the server-side api-subscription-key header. Map the result to text and locale. Offer typing on timeout.

**Bulbul output**  
Send approved summary text and language to Sarvam POST /text-to-speech. Decode the returned base64 audio for playback. Keep the on-screen text if speech fails. Do not send entire maintenance histories.

**Intent parser**  
Map edited text to a restricted rule proposal. Validate the referenced assets, limits, recipients and actions against site records. A template parser may support the demo when language model access is unavailable.

### Industrial and business adapters

**Events and ERP**  
The simulator posts events to /samples using a machine identity. The worker calls the private demo ERP POST /tickets with incidentId and evidenceRefs. GET /tickets/by-incident/{id} reconciles after timeouts.

**Supplier browser**  
Optional /quotes accepts partId only. Resolve a fixed test destination server-side. Return partId, source, currency, unitPrice and capturedAt, or an explicit unavailable result. Never place an order.

**Provider references**

docs.sarvam.ai/api-reference/speech-to-text/transcribe and docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/rest-api. Confirm model IDs, language coverage and account quotas in integration testing.

