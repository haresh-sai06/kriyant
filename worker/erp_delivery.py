"""Idempotent demo-ERP delivery (F16 / K11).

The incident id is the ERP ``external_key``. Before a create, and again after
a timeout or 5xx, the worker reads GET /erp/tickets?external_key=. A ticket
the ERP already committed is stored locally and the outbox step completes.
A clean 503 leaves the incident in ticket_status ``pending`` so the outbox
can retry after 2, 8 and 30 seconds without a second ERP ticket.
"""

from __future__ import annotations

import contextvars
import os
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.store import Incident, Run, Ticket
from worker.outbox import TransientDeliveryError

_CLIENT: contextvars.ContextVar[ErpClient | None] = contextvars.ContextVar("erp_client", default=None)

# 504 means the ERP may already have committed. 503 is an explicit refusal.
_AMBIGUOUS = {500, 502, 504}


class ErpClient:
    """HTTP ERP client. Pass an ASGI app for tests, or a base URL for Compose."""

    def __init__(
        self,
        base_url: str | None = None,
        app: Any = None,
        transport: httpx.BaseTransport | None = None,
        timeout_s: float = 5.0,
    ) -> None:
        headers = {"content-type": "application/json"}
        if app is not None:
            # httpx.ASGITransport in this environment is async-only. TestClient
            # runs the same ASGI app on a synchronous client, which the worker
            # and pytest both need. A sync transport can still be injected.
            from fastapi.testclient import TestClient

            self._http = TestClient(app, raise_server_exceptions=False)
        elif transport is not None:
            self._http = httpx.Client(
                transport=transport,
                base_url=base_url or "http://mock-erp",
                timeout=timeout_s,
                headers=headers,
            )
        else:
            url = (base_url or os.environ.get("MOCK_ERP_URL", "")).rstrip("/")
            if not url:
                raise RuntimeError("MOCK_ERP_URL is not set")
            self._http = httpx.Client(base_url=url, timeout=timeout_s)

    def close(self) -> None:
        self._http.close()

    def lookup(self, external_key: str) -> dict | None:
        try:
            response = self._http.get("/erp/tickets", params={"external_key": external_key})
        except httpx.HTTPError as exc:
            raise TransientDeliveryError(f"ERP lookup failed: {exc}") from exc
        if response.status_code == 404:
            return None
        if response.status_code >= 500:
            raise TransientDeliveryError(f"ERP lookup status {response.status_code}")
        response.raise_for_status()
        return response.json()

    def create(self, body: dict) -> dict:
        try:
            response = self._http.post("/erp/tickets", json=body)
        except httpx.HTTPError as exc:
            raise AmbiguousWrite(str(exc)) from exc
        if response.status_code == 503:
            raise TransientDeliveryError("ERP returned 503")
        if response.status_code in _AMBIGUOUS or response.status_code >= 500:
            raise AmbiguousWrite(f"ERP status {response.status_code}")
        response.raise_for_status()
        return response.json()

    def set_fault(self, mode: str, times: int = 1) -> dict:
        response = self._http.post("/erp/faults", json={"mode": mode, "times": times})
        response.raise_for_status()
        return response.json()

    def all_tickets(self) -> list[dict]:
        response = self._http.get("/erp/tickets/all")
        response.raise_for_status()
        body = response.json()
        return list(body.get("tickets", []))


class AmbiguousWrite(Exception):
    """The create call did not return a body. The ticket might already exist."""


def active_client() -> ErpClient | None:
    return _CLIENT.get()


def use_client(client: ErpClient | None):
    """Bind the client used by the default outbox ERP sender. Returns a token."""
    return _CLIENT.set(client)


def reset_client(token) -> None:
    _CLIENT.reset(token)


def _mark(incident: Incident, status: str, db: Session, run_id: str | None) -> None:
    incident.ticket_status = status
    if run_id:
        run = db.get(Run, run_id)
        if run is not None and status == "pending":
            run.status = "Ticket pending"


def _attach(db: Session, incident: Incident, erp_ticket: dict) -> Ticket:
    external_id = str(erp_ticket["id"])
    existing = db.scalar(select(Ticket).where(Ticket.incident_id == incident.id))
    if existing is None:
        existing = Ticket(
            site_id=incident.site_id,
            incident_id=incident.id,
            external_id=external_id,
            state="open",
        )
        db.add(existing)
    else:
        existing.external_id = external_id
        existing.state = "open"
    incident.ticket_status = "delivered"
    db.flush()
    return existing


def deliver_ticket(
    db: Session,
    incident: Incident,
    payload: dict,
    client: ErpClient | None = None,
) -> Ticket:
    """Reconcile or create one ERP ticket and store its id on the incident."""
    erp = client or active_client()
    if erp is None:
        base = os.environ.get("MOCK_ERP_URL", "").strip()
        if not base:
            raise RuntimeError("no ERP client")
        erp = ErpClient(base_url=base)
    external_key = incident.id
    run_id = (payload or {}).get("runId")

    existing = erp.lookup(external_key)
    if existing is not None:
        return _attach(db, incident, existing)

    body = {
        "external_key": external_key,
        "site_id": incident.site_id,
        "asset_id": incident.asset_id,
        "summary": (incident.findings or payload.get("summary") or "Excursion incident")[:500],
        "priority": payload.get("priority") or "high",
        "evidence_refs": list(payload.get("evidenceRefs") or []),
    }
    try:
        created = erp.create(body)
    except AmbiguousWrite:
        recovered = erp.lookup(external_key)
        if recovered is None:
            _mark(incident, "manual_review", db, run_id)
            raise TransientDeliveryError("ERP write was not acknowledged and reconcile missed")
        return _attach(db, incident, recovered)
    except TransientDeliveryError:
        recovered = None
        try:
            recovered = erp.lookup(external_key)
        except TransientDeliveryError:
            recovered = None
        if recovered is not None:
            return _attach(db, incident, recovered)
        _mark(incident, "pending", db, run_id)
        raise
    return _attach(db, incident, created)
