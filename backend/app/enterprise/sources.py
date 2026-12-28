"""Read-only, server-registered sources. No network destination comes from a browser."""

from dataclasses import dataclass
from datetime import datetime, timezone
import json
import math
import os
from pathlib import Path
import socket
import struct

import httpx

from app.enterprise.auth import operating_mode
from app.enterprise.models import utcnow


@dataclass(frozen=True)
class Sample:
    key: str
    label: str
    signal: str
    unit: str
    value: float
    at: datetime


def registry(org_id, industry):
    sources = {}
    if operating_mode() == "local_dev" or (
        os.getenv("KRIYANT_WORKSTATION") == "1" and os.getenv("RENDER") != "true"
    ):
        sources["host"] = dict(kind="host", name="Local server", industry="it")
        sources["sim"] = dict(
            kind="simulator",
            name="Machine simulator",
            industry="manufacturing",
            url=os.getenv("SIMULATOR_URL", "http://127.0.0.1:8030")
            + "/telemetry/latest",
        )
    config = os.getenv("KRIYANT_SOURCES_FILE")
    if config:
        for key, spec in json.loads(
            Path(config).read_text(encoding="utf-8-sig")
        ).items():
            if spec["org_id"] == org_id and key not in {"host", "sim"}:
                sources[key] = spec
    return {k: v for k, v in sources.items() if v["industry"] == industry}


def _word(sock, unit, address):
    def read(n):
        out = b""
        while len(out) < n:
            chunk = sock.recv(n - len(out))
            if not chunk:
                raise ValueError("Truncated Modbus reply")
            out += chunk
        return out

    sock.sendall(struct.pack(">HHHBBHH", 1, 0, 6, unit, 3, address, 1))
    if read(9) != struct.pack(">HHHBBB", 1, 0, 5, unit, 3, 2):
        raise ValueError("Invalid Modbus reply")
    return struct.unpack(">H", read(2))[0]


def _read(spec):
    kind = spec["kind"]
    if kind == "host":
        import psutil

        key = socket.gethostname()
        cpu = psutil.cpu_percent(interval=0.12)
        now = utcnow()
        yield Sample(key, key, "CPU utilization", "%", cpu, now)
        yield Sample(
            key, key, "Memory utilization", "%", psutil.virtual_memory().percent, now
        )
    elif kind == "modbus_tcp":
        with socket.create_connection(
            (spec["host"], spec.get("port", 502)), timeout=2
        ) as sock:
            for item in spec["registers"]:
                raw = _word(sock, item["unit_id"], item["address"])
                yield Sample(
                    item["asset"],
                    item["asset"],
                    item["signal"],
                    item["unit"],
                    raw * item["scale"],
                    utcnow(),
                )
    elif kind in {"simulator", "telemetry", "prometheus"}:
        params = {"query": spec["query"]} if kind == "prometheus" else {}
        headers = {}
        if spec.get("token_env"):
            headers["Authorization"] = "Bearer " + os.environ[spec["token_env"]]
        res = httpx.get(
            spec["url"], params=params, headers=headers, timeout=3, trust_env=False
        )
        res.raise_for_status()
        data = res.json()
        if kind == "prometheus":
            if data["status"] != "success" or data["data"]["resultType"] != "vector":
                raise ValueError("Expected instant vector")
            for row in data["data"]["result"]:
                key = row["metric"][spec["asset_label"]]
                ts, value = row["value"]
                yield Sample(
                    key,
                    key,
                    spec["signal"],
                    spec["unit"],
                    float(value),
                    datetime.fromtimestamp(ts, timezone.utc),
                )
        else:
            for r in data["readings"]:
                if r["quality"] != "good" or r["value"] is None:
                    continue
                key = r["asset_id"]
                label = data.get("machines", {}).get(key, {}).get("name") or key
                yield Sample(
                    key,
                    label,
                    r["signal_name"],
                    r["unit"],
                    float(r["value"]),
                    datetime.fromisoformat(r["timestamp"].replace("Z", "+00:00")),
                )
    else:
        raise ValueError("Unsupported source type")


MAX_GAP = 15


def read(spec):
    rows = {}
    for r in _read(spec):
        if (
            not r.key
            or not r.signal
            or len(r.key) > 128
            or len(r.label) > 160
            or len(r.signal) > 80
            or len(r.unit) > 32
            or not r.at.tzinfo
            or not math.isfinite(r.value)
        ):
            raise ValueError("Invalid sample")
        if not -2 <= (utcnow() - r.at).total_seconds() <= MAX_GAP:
            continue
        if (r.key, r.signal) in rows:
            raise ValueError("Ambiguous signal")
        rows[r.key, r.signal] = r
    if not rows:
        raise ValueError("No current readings")
    return rows
