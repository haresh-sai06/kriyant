"""Demo ERP & SAP S/4HANA OData Sandbox with idempotent tickets and fault injection.

Keeps all existing ``/erp/*`` endpoints working AND adds contract-compatible SAP
S/4HANA OData endpoints:
- ``/sap/opu/odata/sap/API_MAINTNOTIFICATION/MaintenanceNotification`` (GET/POST)
- ``/sap/opu/odata/sap/API_MATERIAL_STOCK_SRV/A_MaterialStock`` (GET)
"""

import threading
from datetime import datetime, timezone
from typing import Any

from fastapi import FastAPI, Header, HTTPException, Query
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


class SAPMaintNotificationIn(BaseModel):
    NotificationType: str = "M2"
    NotificationText: str = ""
    LongText: str = ""
    TechnicalObject: str = ""
    MaintPriority: str = "2"
    ExternalKey: str | None = None


DEFAULT_SAP_STOCK: list[dict[str, Any]] = [
    {
        "Material": "MAT-100201",
        "Plant": "1010",
        "StorageLocation": "0001",
        "MaterialDescription": "SKF Deep Groove Bearing 6205",
        "MatlWrhsStkQtyInMatlBaseUnit": "2.000",
        "MaterialBaseUnit": "EA",
    },
    {
        "Material": "MAT-100202",
        "Plant": "1010",
        "StorageLocation": "0001",
        "MaterialDescription": "Hydraulic Cylinder Seal Kit 88mm",
        "MatlWrhsStkQtyInMatlBaseUnit": "0.000",
        "MaterialBaseUnit": "EA",
    },
    {
        "Material": "MAT-100203",
        "Plant": "1010",
        "StorageLocation": "0001",
        "MaterialDescription": "Servo Absolute Encoder Module",
        "MatlWrhsStkQtyInMatlBaseUnit": "5.000",
        "MaterialBaseUnit": "EA",
    },
    {
        "Material": "MAT-100204",
        "Plant": "1010",
        "StorageLocation": "0001",
        "MaterialDescription": "Type-K Thermocouple Probe 1200C",
        "MatlWrhsStkQtyInMatlBaseUnit": "8.000",
        "MaterialBaseUnit": "EA",
    },
    {
        "Material": "MAT-200101",
        "Plant": "2020",
        "StorageLocation": "0002",
        "MaterialDescription": "PTFE Sanitary Flange Gasket 40mm",
        "MatlWrhsStkQtyInMatlBaseUnit": "14.000",
        "MaterialBaseUnit": "EA",
    },
]


class ErpState:
    """Process-local ticket & SAP notification book. Share one instance with the ASGI app and tests."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.tickets: dict[str, dict] = {}
        self.sap_notifications: dict[str, dict] = {}
        self.sap_stock: list[dict[str, Any]] = [dict(item) for item in DEFAULT_SAP_STOCK]
        self._seq = 0
        self._sap_seq = 10000000
        self.fault_mode = "none"
        self.fault_remaining = 0
        self.posts = 0
        self.commits = 0

    def reset(self) -> None:
        with self._lock:
            self.tickets.clear()
            self.sap_notifications.clear()
            self.sap_stock = [dict(item) for item in DEFAULT_SAP_STOCK]
            self._seq = 0
            self._sap_seq = 10000000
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

    def create_sap_notification(
        self,
        body: SAPMaintNotificationIn,
        idem_key: str | None = None,
    ) -> dict[str, Any]:
        key = idem_key or body.ExternalKey or f"auto-{body.TechnicalObject}-{body.NotificationText[:24]}"
        with self._lock:
            existing = self.sap_notifications.get(key)
            if existing is not None:
                return dict(existing)
            self._sap_seq += 1
            record = {
                "MaintenanceNotification": str(self._sap_seq),
                "NotificationType": body.NotificationType,
                "NotificationText": body.NotificationText,
                "LongText": body.LongText,
                "TechnicalObject": body.TechnicalObject,
                "MaintPriority": body.MaintPriority,
                "ExternalKey": key,
                "CreationDate": datetime.now(timezone.utc).isoformat(),
                "SystemStatus": "OSNO",
            }
            self.sap_notifications[key] = record
            return dict(record)

    def list_sap_notifications(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self.sap_notifications.values())

    def get_sap_stock(self, material: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if not material:
                return [dict(item) for item in self.sap_stock]
            return [dict(item) for item in self.sap_stock if item["Material"] == material]


def create_app(state: ErpState | None = None) -> FastAPI:
    erp = state or ErpState()
    app = FastAPI(title="Kriyant mock ERP & SAP S/4HANA OData Sandbox")
    app.state.erp = erp

    @app.get("/erp/health")
    def health() -> dict:
        return {"status": "ok", "sap_odata": True}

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
        ticket, _status = erp.create(body)
        return ticket

    @app.post("/erp/faults")
    def faults(body: FaultIn) -> dict:
        try:
            return erp.set_fault(body.mode, body.times)
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    # =====================================================================
    # SAP S/4HANA OData v2/v4 Contract-Compatible Endpoints
    # =====================================================================

    @app.get("/sap/opu/odata/sap/API_MAINTNOTIFICATION/MaintenanceNotification")
    def sap_list_notifications() -> dict[str, Any]:
        return {"d": {"results": erp.list_sap_notifications()}}

    @app.post("/sap/opu/odata/sap/API_MAINTNOTIFICATION/MaintenanceNotification", status_code=201)
    def sap_create_notification(
        body: SAPMaintNotificationIn,
        idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    ) -> dict[str, Any]:
        record = erp.create_sap_notification(body, idem_key=idempotency_key)
        return {"d": record}

    @app.get("/sap/opu/odata/sap/API_MATERIAL_STOCK_SRV/A_MaterialStock")
    def sap_material_stock(material: str | None = Query(default=None)) -> dict[str, Any]:
        return {"d": {"results": erp.get_sap_stock(material=material)}}

    return app


app = create_app()
