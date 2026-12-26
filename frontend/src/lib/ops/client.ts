/**
 * Network client for /v1/ops.
 * A failed request throws. This module does not read or write mock incidents.
 */

import type { OpsConnection, OpsContext, OpsErrorBody, OpsPage } from "./types";

export interface OpsResult<T> {
  data: T;
  requestId: string | null;
  provenance: string | null;
  provenanceMissing: boolean;
}

export class OpsClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly traceId: string | null;
  readonly requestId: string | null;

  constructor(status: number, code: string, message: string, traceId: string | null, requestId: string | null) {
    super(message);
    this.name = "OpsClientError";
    this.status = status;
    this.code = code;
    this.traceId = traceId;
    this.requestId = requestId;
  }
}

export interface OpsRequest {
  path: string;
  method?: string;
  subject: string;
  body?: unknown;
  signal?: AbortSignal;
  requestId?: string;
}

type FetchFn = typeof fetch;

function baseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
  return raw.replace(/\/$/, "");
}

export function opsErrorFromResponse(status: number, payload: unknown, requestId: string | null): OpsClientError {
  const body = payload && typeof payload === "object" ? (payload as OpsErrorBody) : undefined;
  const code = body?.code || (status === 0 ? "network" : "invalid");
  const message = body?.message || "Operations request failed.";
  return new OpsClientError(status, code, message, body?.traceId ?? null, requestId);
}

export async function opsRequest<T>(
  input: OpsRequest,
  fetcher: FetchFn = globalThis.fetch,
): Promise<OpsResult<T>> {
  const requestId = input.requestId ?? crypto.randomUUID();
  let response: Response;
  try {
    response = await fetcher(`${baseUrl()}${input.path}`, {
      method: input.method ?? "GET",
      signal: input.signal,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${input.subject}`,
        "X-Demo-User": input.subject,
        "X-Request-Id": requestId,
        ...((input.method ?? "GET") === "GET"
          ? {}
          : { "Idempotency-Key": input.requestId ?? requestId }),
        ...(input.body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: input.body === undefined ? undefined : JSON.stringify(input.body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new OpsClientError(0, "aborted", "The operations request was aborted.", null, requestId);
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw new OpsClientError(0, "aborted", "The operations request was aborted.", null, requestId);
    }
    throw new OpsClientError(0, "network", "Operations request failed.", null, requestId);
  }
  const echoed = response.headers.get("x-request-id") ?? requestId;
  const provenance = response.headers.get("x-data-provenance");
  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    throw opsErrorFromResponse(response.status, payload, echoed);
  }
  const data = payload as T;
  const embedded =
    data && typeof data === "object" && "provenance" in data
      ? (data as { provenance?: { source?: string } }).provenance?.source
      : undefined;
  return {
    data,
    requestId: echoed,
    provenance: provenance ?? embedded ?? null,
    provenanceMissing: !provenance && !embedded,
  };
}

export function getOpsContext(subject: string, signal?: AbortSignal): Promise<OpsResult<OpsContext>> {
  return opsRequest<OpsContext>({ path: "/v1/ops/context", subject, signal });
}

export function listOpsConnections(
  subject: string,
  signal?: AbortSignal,
): Promise<OpsResult<OpsPage<OpsConnection>>> {
  return opsRequest<OpsPage<OpsConnection>>({ path: "/v1/ops/connections", subject, signal });
}

export function getOpsConnection(subject: string, connectionId: string, signal?: AbortSignal) {
  return opsRequest<OpsConnection>({ path: `/v1/ops/connections/${connectionId}`, subject, signal });
}

export function createOpsConnection(
  subject: string,
  body: { name: string; kind: "simulator"; lineId: string; industryHint: string; transportState: "unknown" },
  signal?: AbortSignal,
) {
  return opsRequest<OpsConnection>({ path: "/v1/ops/connections", method: "POST", subject, body, signal });
}

export function mutateOpsConnection(
  subject: string,
  connectionId: string,
  action: "test" | "discover" | "pause" | "resume",
  signal?: AbortSignal,
) {
  return opsRequest<Record<string, unknown>>({
    path: `/v1/ops/connections/${connectionId}/${action}`,
    method: "POST",
    subject,
    body: {},
    signal,
  });
}

export function setOpsScenario(subject: string, connectionId: string, scenario: string, signal?: AbortSignal) {
  return opsRequest<Record<string, unknown>>({
    path: `/v1/ops/connections/${connectionId}/scenario`,
    method: "POST",
    subject,
    body: { scenario },
    signal,
  });
}
