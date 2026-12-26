import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { OpsClientError, opsRequest } from "./client.ts";

test("operations client does not import the legacy mock fallback", () => {
  const source = readFileSync(new URL("./client.ts", import.meta.url), "utf8");
  assert.equal(source.includes("v1Api"), false);
  assert.equal(source.includes("buildMock"), false);
  assert.equal(source.includes("NEXT_PUBLIC_USE_MOCKS"), false);
});

test("successful context keeps provenance and request id", async () => {
  process.env.NEXT_PUBLIC_USE_MOCKS = "true";
  process.env.NEXT_PUBLIC_API_BASE_URL = "http://ops.example";
  let seen = "";
  const result = await opsRequest(
    { path: "/v1/ops/context", subject: "meena", requestId: "req-1" },
    (async (url, init) => {
      seen = String(url);
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("Authorization"), "Bearer meena");
      assert.equal(headers.get("X-Demo-User"), "meena");
      assert.equal(headers.get("X-Request-Id"), "req-1");
      return new Response(
        JSON.stringify({
          site: { siteId: "s", code: "site-1", name: "Site 1", zone: "IN-SOUTH" },
          lines: [],
          lineScope: { lineId: "l", restricted: true },
          role: "operator",
          subject: "meena",
          capabilities: {
            readOperations: true,
            curateMappings: false,
            draftProposals: false,
            manageSimulatorConnections: false,
            reviewAnotherAuthorsRevision: false,
            manageExternalGateways: false,
          },
          serverTime: "2026-01-01T00:00:00Z",
          featureFlags: {
            "ops.context": true,
            "ops.connections": true,
            "ops.discovery": true,
            "ops.jobs": true,
            "ops.ingest": false,
            "ops.pipelines": false,
            "ops.forecasts": false,
          },
          provenance: { source: "v1.membership", generatedAt: "2026-01-01T00:00:00Z", demoPersona: true },
        }),
        { status: 200, headers: { "X-Request-Id": "srv-9", "X-Data-Provenance": "v1.membership" } },
      );
    }) as typeof fetch,
  );
  assert.equal(seen, "http://ops.example/v1/ops/context");
  assert.equal(result.requestId, "srv-9");
  assert.equal(result.provenance, "v1.membership");
  assert.equal(result.provenanceMissing, false);
  assert.equal(result.data.role, "operator");
});

test("HTTP errors stay errors and network failures do not invent data", async () => {
  await assert.rejects(
    () =>
      opsRequest(
        { path: "/v1/ops/context", subject: "meena" },
        (async () =>
          new Response(JSON.stringify({ code: "forbidden", message: "Action is not permitted.", traceId: "t-1" }), {
            status: 403,
            headers: { "X-Request-Id": "srv-403" },
          })) as typeof fetch,
      ),
    (error: unknown) => {
      assert.ok(error instanceof OpsClientError);
      assert.equal(error.code, "forbidden");
      assert.equal(error.status, 403);
      assert.equal(error.traceId, "t-1");
      assert.equal(error.requestId, "srv-403");
      return true;
    },
  );

  await assert.rejects(
    () =>
      opsRequest(
        { path: "/v1/ops/context", subject: "meena", requestId: "req-net" },
        (async () => {
          throw new TypeError("connect ECONNREFUSED");
        }) as typeof fetch,
      ),
    (error: unknown) => {
      assert.ok(error instanceof OpsClientError);
      assert.equal(error.code, "network");
      assert.equal(error.status, 0);
      assert.equal(error.requestId, "req-net");
      return true;
    },
  );
});

test("abort is reported and the signal is forwarded", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () =>
      opsRequest(
        { path: "/v1/ops/context", subject: "meena", signal: controller.signal, requestId: "req-abort" },
        (async (_url, init) => {
          assert.equal(init?.signal?.aborted, true);
          throw Object.assign(new Error("aborted"), { name: "AbortError" });
        }) as typeof fetch,
      ),
    (error: unknown) => {
      assert.ok(error instanceof OpsClientError);
      assert.equal(error.code, "aborted");
      return true;
    },
  );
});
