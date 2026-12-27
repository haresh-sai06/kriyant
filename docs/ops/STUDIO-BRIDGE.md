# Studio bridge

The operations demo runs with this bridge off. Nothing in this repository calls Studio, Sarvam, or a second incident service. `OPS_STUDIO_BRIDGE` defaults to off. The only accepted mode is `fixture`, and that mode reads an explicitly supplied fictional export. Setting the flag to `live` is refused. There is no Studio export producer in this checkout. Live Studio bridge connected: no.

## Identity mismatch

Studio accounts use the `kriyant_session` cookie from `backend/app/auth.py`. The cookie is an opaque session token. `/v1` demo memberships use `Authorization: Bearer <subject>` or `X-Demo-User`, where the subject is a persona such as `meena`, `ravi`, or `shift-lead-a`.

A matching display name does not authorize a cross-site mapping. Studio `author_name`, `supervisor_name`, and `reviewer` are free text. `/v1` authorization uses `memberships` for one site and one line. The import adapter records `conflicting_identity` when the reviewed account row does not point at the single membership on this site with that display name. It records `identity_namespace_mismatch` if a Studio account id equals a `/v1` user id or subject. A reviewed pair still does not approve a pipeline.

## Field mapping

Studio shapes were read from `backend/app/schemas.py`, `backend/app/models.py`, and the experience, machine, agent, and process routes. They were not changed.

| Studio | v1 operations | Rule |
| --- | --- | --- |
| `machines.id` string such as `M-12` | `assets.id` UUID, `assets.code` | Only through a reviewed mapping row. Payload site ids are ignored. |
| `machines.line` text | `lines.id` from the caller membership | The caller line wins. |
| `monitoring_rules.metric`, `unit`, `threshold`, `operator`, `duration_seconds` | Signal `metric` and `unit`. Threshold stays out of parameters until a local limit review. | Units must match exactly. `in/s` is not converted to `mm/s`. Non-finite thresholds are rejected. |
| `monitoring_rules.language_code`, experience `language_code` | Not copied onto incidents. v1 incidents have no language column. | Preserved on the fixture rule only as ignored context. |
| `monitoring_rules.version`, `rule_code` | `externalRevision` on the import, separate from `pipeline_revisions.revision` | Duplicate `externalRevision` does not create a second proposal. |
| `status`, `approved_by`, `approved_at`, `ApprovalRequest.decision` | Issue `studio_approval_ignored` | Not runtime authorization. |
| `replay_passed`, `replay_summary_json` | `replayPassed: false` on the proposal | The local replay route is still required. |
| `ExperienceDraft.consent_granted` | Issue `missing_consent` when required and not granted | Lesson body, transcript, and audio are dropped. |
| `ExperienceReview.reviewer` display name | Not an `ops_review_decisions` actor | Local supervisor membership must review. |
| `TelemetryEvent.recorded_at` aware datetime | `samples.observed_at` UTC | The summary returns UTC `observedAt`. Plant-local display stays in the existing UI. |
| `incidents.id` integer on the public table | `/v1` incident UUID | The summary reads `/v1` only. Public incident rows are not copied. |
| Studio HTTP `detail` string | `/v1` envelope `code`, `message`, `traceId` | Studio 404, 409, 422, and 403 details stay on `/api`. |

## Error behavior

Studio routes raise `HTTPException` with a `detail` string. Examples: unknown machine, missing consent, supervisor required, rule no longer awaiting approval, wrong unit. `/v1/ops/studio/imports` uses the v1 envelope. Off mode returns `studio_bridge_disabled`. Any other non-fixture mode returns `studio_bridge_refused`. An unreviewed mapping returns `mapping_unreviewed`. An asset outside the caller line returns `not_found`. An operator returns `forbidden`.

## What an import writes

A successful fixture import writes `ops_studio_imports`, an inactive `ops_studio_proposals` row, and a `pipeline_revisions` row with status `needs_clarification`. `activated_revision` is left unset. `runtime_authorized` and `replay_passed` stay false. The proposal author is the importing `/v1` user. Unknown signals, wrong units, missing consent, duplicate revisions, and conflicting identities are returned on `issues`. A repeated Studio incident key links the existing ref and does not insert an incident. Lessons are not written.

## Incident summary

`GET /v1/ops/incidents/{id}/summary` is a local read for a future handover consumer. It includes state, asset, signal, unit, source version and queue ids, up to five observed samples, owner id, and owner role. It omits findings, lesson body, voice audio, and contact fields. `published` is false. The route does not call another service.

Sample files: `backend/tests/fixtures/studio/export-v0.json` and `backend/tests/fixtures/studio/incident-summary-v0.json`.
