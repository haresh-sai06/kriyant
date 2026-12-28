# Gateway adapters and offline recovery

Phase 14 adds an isolated package at `edge/ops`. The simulator does not import it and keeps working when that directory is absent from the API process. Nothing here dials a plant network.

## What was exercised

| Adapter | Evidence | Library | Hardware |
| --- | --- | --- | --- |
| MQTT topic filters, JSON map, reconnect classification, QoS 1 duplicate suppression | Fixture-tested against `MqttFixtureBroker` on `127.0.0.1` | Python standard library. `paho-mqtt` is not imported. | Not validated |
| OPC UA endpoint, certificate pin, allowlisted browse, bounded read, subscription | Fixture-tested against `opcua-fixture/1` newline JSON on `127.0.0.1`. This is not the OPC UA binary stack. | `asyncua` is not imported. | Not validated |
| Modbus TCP function 3, supplied map, byte order, scale, unit, unit id, 5 second minimum poll | Fixture-tested against `ModbusFixtureServer` on `127.0.0.1`. Function 6 is rejected in configuration. | `pymodbus` is not imported. | Not validated |
| RS-485 | Disabled. `Rs485Adapter` raises before opening a port. | None | Not validated |
| Spool, backoff, overflow, dead letters, reboot, expired credential stop | Fixture-tested in `edge/ops/tests/test_adapters.py` | `sqlite3` | Not validated |
| Gateway identity issue, rotate, revoke, expiry | API-tested with argon2 hashes | `argon2-cffi` already used by the API environment | Not a plant credential |

Untested: a real MQTT broker, a real OPC UA server, a real Modbus device, and any serial bus.

## Source timestamps, quality, and scale

MQTT and the OPC UA fixture copy `ts` or `sourceTimestamp` when the payload has one. Modbus registers do not carry a clock. Unless the map sets `sourceTimestamp`, the envelope leaves `observedAt` null and `source.sourceTimestamp` false. The spool dead-letters that row with `source_timestamp_missing` instead of stamping receipt time as the observation time.

Quality is copied only when it is `good`, `bad`, or `uncertain`. A missing or unknown quality is not turned into `good`. Modbus has no standard quality word, so the supplied map must name it. Scale is applied only when the map contains `scale`. A missing scale is not treated as 1.

Late samples that do reach `POST /v1/ops/telemetry/batches` still follow Phase 03: the original `observedAt` is stored, and a late or equal timestamp is quarantined. The gateway report's delayed count is the edge process's own count. It is not a substitute for quarantine.

## Identity and registry

`OPS_EDGE_ENV=local` and `OPS_ADAPTER_REGISTRY` pointing at a JSON file enable `GET /v1/ops/adapters`. Entries whose host is not `127.0.0.1`, `localhost`, or `::1` are dropped. The browser sends an adapter id and the registry's source reference. An `endpoint` field on the connection body is rejected. The API test action sets `socketOpened` false.

Gateway tokens are `gw1.<keyId>.<secret>`. The secret is returned once from the issue or rotate call and hashed with argon2. The operations pages do not request or store it. Place it in `GATEWAY_SECRET_FILE` from `edge/ops/config/gateway.env.example`. Diagnostics and connection reads omit the secret. Expired, revoked, and unknown tokens receive 401. Persona subjects still cannot post batches or reports.

`/v1` demo personas stay demo-only. Gateway configuration is for the local test environment.

## Recovery in the UI

The edge client keeps a sqlite spool, retries with exponential backoff, and posts `POST /v1/ops/gateway/reports` when intake is enabled. `/ops/connections/[id]` shows live, delayed, gaps, overflow, dead letters, and connection state when a report exists. With no report the page says "No gateway report yet" and does not show zeros as measurements.

Onboarding lists the simulator plus installed registry rows. Mapping import uses the same discovery candidate review as the simulator. "Test again" rechecks the registry and stored mapping errors.

## Run

```
cd /tmp/kriyant/edge/ops
OPS_EDGE_ENV=local PYTHONPATH=. /tmp/kriyant-venv/bin/pytest -q tests/test_adapters.py
```

Do not install `edge/ops/requirements.txt` into the API virtualenv. The lock lists no third-party distributions.
