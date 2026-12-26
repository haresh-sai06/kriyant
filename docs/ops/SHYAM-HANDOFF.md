# Proposed handoff for Studio integration

No patch is applied to Studio files. Homepage, navigation, press renderer, environment files, database schema owned by Studio, Sarvam clients, and deployment manifests stay as they are. This note is the proposed contract only.

Live Studio bridge connected: no. Studio does not currently write the export fixture. Fixture import verified is a separate test result in `docs/ops/STATUS.md`.

## Future integration points

1. Optional navigation link from Studio to `/ops`. Studio would add it. Operations already serves `/ops` without that link.
2. A future authenticated service identity, distinct from demo personas and from `kriyant_session`, before any server-to-server call.
3. Producer: Studio emits `kriyant.studio.export` version `0` only after a person exports a fictional or reviewed bundle. Consumer: `POST /v1/ops/studio/imports` when `OPS_STUDIO_BRIDGE=fixture`.
4. Consumer of handover facts: `GET /v1/ops/incidents/{id}/summary`. Studio must not receive lesson text, audio, or contact data from this DTO.
5. Event ownership: Studio keeps rule draft, replay, and lesson review events on `/api`. Operations keeps pipeline replay, approval, activation, incident, and handover events on `/v1`. Neither side treats the other's `approved` field as its own authorization.

## Feature flag and revocation

`OPS_STUDIO_BRIDGE` defaults to off. `fixture` accepts the agreed JSON only. Any other value, including `live`, refuses the import. Revocation is returning the flag to off and, if a gateway-style credential is added later, revoking that credential. Imported proposals stay inactive. They are not deployments. Rollback of the tables is `db/migrations/014_ops_studio_rollback.sql`. That script drops import, proposal, and incident-link rows. It does not drop pipeline revisions that an import already appended. Those revisions remain `needs_clarification` and are not activated.

## Sample

Fictional ids, not a plant:

```json
{
  "contract": "kriyant.studio.export",
  "contractVersion": "0",
  "fixture": true,
  "externalRevision": "stu-export-rev-4",
  "exportedAt": "2026-04-01T08:00:00Z",
  "identity": {"studioAccountId": "stu-cookie-lead-a", "displayName": "Shift Lead A"},
  "mapping": {
    "reviewed": true,
    "revision": "map-rev-1",
    "assetId": "cccccccc-cccc-4ccc-8ccc-cccccccc0001",
    "account": {"studioAccountId": "stu-cookie-lead-a", "userId": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003"}
  }
}
```

The full producer fixture and the consumer summary fixture are under `backend/tests/fixtures/studio/`.
