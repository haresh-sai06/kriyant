"""Demo ERP with idempotent tickets and fault injection.

POST /erp/tickets stores one ticket per ``external_key`` (the incident id).
A repeated key returns the ticket already committed. ``drop_after_commit``
stores that ticket and then answers 504, so a caller that lost the reply can
find the same id with GET /erp/tickets?external_key=. ``transient_error``
answers 503 a fixed number of times and does not store a ticket.
"""

import threading
from typing import Any

from fastapi import FastAPI, HTTPException, Query
from pydantic import BaseModel, Field

class TicketIn(BaseModel):
    external_key: str
    site_id: str
    asset_id: str
    summary: str = ""
    priority: str = "medium"
    evidence_refs: list[Any] = Field(default_factory=list)


class FaultIn(BaseModel):
    mode: str
    times: int = 1


class ErpState:
    """Process-local ticket book. Share one instance with the ASGI app and tests."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.tickets: dict[str, dict] = {}
        self._seq = 0
        self.fault_mode = "none"
        self.fault_remaining = 0
        self.posts = 0
        self.commits = 0

    def reset(self) -> None:
        with self._lock:
            self.tickets.clear()
            self._seq = 0
            self.fault_mode = "none"
            self.fault_remaining = 0
            self.posts = 0
            self.commits = 0

    def set_fault(self, mode: str, times: int = 1) -> dict:
        if mode not in {"none", "drop_after_commit", "transient_error"}:
            raise ValueError(f"unknown fault mode {mode}")
        with self._lock:
            self.fault_mode = mode
            self.fault_remaining = 0 if mode == "none" else max(1, int(times))
            return {"mode": self.fault_mode, "times": self.fault_remaining}

    def snapshot(self) -> list[dict]:
        with self._lock:
            return list(self.tickets.values())

    def by_key(self, external_key: str) -> dict | None:
        with self._lock:
            found = self.tickets.get(external_key)
            return dict(found) if found is not None else None

    def create(self, body: TicketIn) -> tuple[dict, int]:
        """Return (ticket, http_status). Raises HTTPException for injected faults."""
        with self._lock:
            self.posts += 1
            existing = self.tickets.get(body.external_key)
            if existing is not None:
                return dict(existing), 200

            if self.fault_mode == "transient_error" and self.fault_remaining > 0:
                self.fault_remaining -= 1
                if self.fault_remaining == 0:
                    self.fault_mode = "none"
                raise HTTPException(status_code=503, detail="transient ERP error")

            self._seq += 1
            ticket = {
                "id": str(self._seq),
                "external_key": body.external_key,
                "site_id": body.site_id,
                "asset_id": body.asset_id,
                "summary": body.summary,
                "priority": body.priority,
                "evidence_refs": list(body.evidence_refs),
            }
            self.tickets[body.external_key] = ticket
            self.commits += 1
            dropped = self.fault_mode == "drop_after_commit"
            if dropped:
                self.fault_mode = "none"
                self.fault_remaining = 0
                raise HTTPException(status_code=504, detail="dropped reply")
            return dict(ticket), 201


def create_app(state: ErpState | None = None) -> FastAPI:
    erp = state or ErpState()
    app = FastAPI(title="Kriyant mock ERP")
    app.state.erp = erp

    @app.get("/erp/health")
    def health() -> dict:
        return {"status": "ok"}

    @app.get("/erp/tickets/all")
    def all_tickets() -> dict:
        return {"tickets": erp.snapshot()}

    @app.get("/erp/tickets")
    def lookup(external_key: str = Query(...)) -> dict:
        found = erp.by_key(external_key)
        if found is None:
            raise HTTPException(status_code=404, detail="ticket not found")
        return found

    @app.post("/erp/tickets")
    def create_ticket(body: TicketIn) -> dict:
        ticket, status = erp.create(body)
        if status == 200:
            return ticket
        # 201 on first commit. FastAPI response_model stays the body either way.
        return ticket

    @app.post("/erp/faults")
    def faults(body: FaultIn) -> dict:
        try:
            return erp.set_fault(body.mode, body.times)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    return app


app = create_app()
