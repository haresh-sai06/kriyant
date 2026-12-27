"""Read-only OPC UA fixture session.

This is not the OPC UA binary stack. A local fixture speaks newline JSON on
loopback, checks a certificate pin, and allows browse only under configured
roots. There is no write method. asyncua is not imported.
"""

from __future__ import annotations

import hashlib
import json
import socket
import threading

from kriyant_edge.envelope import apply_scale, envelope
from kriyant_edge.local_only import assert_local_runtime, assert_loopback


class OpcUaFixtureServer(threading.Thread):
    def __init__(self, *, cert_material: bytes, nodes: dict[str, dict], notifications: list[dict]) -> None:
        super().__init__(daemon=True)
        self.cert_sha256 = hashlib.sha256(cert_material).hexdigest()
        self.nodes = nodes
        self.notifications = notifications
        self.server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.server.bind(("127.0.0.1", 0))
        self.server.listen(1)
        self.port = self.server.getsockname()[1]
        self.write_attempts = 0
        self._stop = threading.Event()

    def run(self) -> None:
        self.server.settimeout(0.2)
        while not self._stop.is_set():
            try:
                conn, _addr = self.server.accept()
            except (socket.timeout, OSError):
                continue
            self._serve(conn)

    def _serve(self, conn: socket.socket) -> None:
        conn.settimeout(2)
        file = conn.makefile("rwb")
        try:
            for _ in range(8):
                raw = file.readline()
                if not raw:
                    break
                message = json.loads(raw.decode())
                op = message.get("op")
                if op == "hello":
                    ok = message.get("certSha256") == self.cert_sha256 and str(message.get("endpoint", "")).startswith("opc.tcp://127.0.0.1")
                    file.write(json.dumps({"op": "hello", "ok": ok, "certSha256": self.cert_sha256}).encode() + b"\n")
                    file.flush()
                    if not ok:
                        break
                elif op == "browse":
                    root = str(message.get("root") or "")
                    allowed = [node for node in self.nodes.values() if str(node["nodeId"]).startswith(root)]
                    allowed = allowed[: int(message.get("limit") or 10)]
                    file.write(json.dumps({"op": "browse", "nodes": allowed}).encode() + b"\n")
                    file.flush()
                elif op == "subscribe":
                    file.write(json.dumps({"op": "notify", "items": self.notifications}).encode() + b"\n")
                    file.flush()
                elif op == "write":
                    self.write_attempts += 1
                    file.write(json.dumps({"op": "write", "ok": False, "reason": "read-only"}).encode() + b"\n")
                    file.flush()
                else:
                    file.write(json.dumps({"op": "error", "reason": "unsupported"}).encode() + b"\n")
                    file.flush()
        except (OSError, json.JSONDecodeError):
            return
        finally:
            conn.close()

    def stop(self) -> None:
        self._stop.set()
        self.server.close()


class OpcUaAdapter:
    adapter = "opcua"

    def __init__(self, *, host: str, port: int, endpoint: str, cert_pin: str, browse_roots: list[str], mappings: list[dict], source_ref: str, max_nodes: int = 20) -> None:
        assert_local_runtime()
        self.host = assert_loopback(host)
        if not endpoint.startswith("opc.tcp://127.0.0.1") and not endpoint.startswith("opc.tcp://localhost"):
            raise RuntimeError("OPC UA endpoint must be a loopback test address.")
        self.port = port
        self.endpoint = endpoint
        self.cert_pin = cert_pin.removeprefix("sha256:")
        self.browse_roots = list(browse_roots)
        self.mappings = list(mappings)
        self.source_ref = source_ref
        self.max_nodes = max_nodes
        self._file = None
        self._socket: socket.socket | None = None
        self._error: str | None = None
        self._nodes: list[dict] = []
        if not self.browse_roots:
            raise ValueError("OPC UA browse roots are required")

    def close(self) -> None:
        if self._socket is not None:
            self._socket.close()
            self._socket = None
            self._file = None

    def _open(self) -> None:
        sock = socket.create_connection((self.host, self.port), timeout=2)
        file = sock.makefile("rwb")
        file.write(json.dumps({"op": "hello", "endpoint": self.endpoint, "certSha256": self.cert_pin}).encode() + b"\n")
        file.flush()
        hello = json.loads(file.readline().decode())
        if not hello.get("ok") or hello.get("certSha256") != self.cert_pin:
            sock.close()
            self._error = "unauthorized"
            raise ConnectionError("certificate pin rejected")
        self._socket = sock
        self._file = file
        self._error = None

    def test_connection(self) -> dict:
        self.close()
        try:
            self._open()
        except ConnectionRefusedError:
            self._error = "offline"
            return {"ok": False, "adapter": "opcua", "reason": "offline", "fixture": True, "writesEnabled": False}
        except ConnectionError:
            return {"ok": False, "adapter": "opcua", "reason": "unauthorized", "fixture": True, "writesEnabled": False}
        except OSError:
            self._error = "offline"
            return {"ok": False, "adapter": "opcua", "reason": "offline", "fixture": True, "writesEnabled": False}
        return {"ok": True, "adapter": "opcua", "fixture": True, "writesEnabled": False, "session": "opcua-fixture/1"}

    def health(self) -> dict:
        return {"adapter": "opcua", "connected": self._socket is not None, "reason": self._error, "fixture": True, "writesEnabled": False}

    def list_declared_devices(self) -> list[dict]:
        if self._file is None:
            self._open()
        nodes = []
        for root in self.browse_roots:
            assert self._file is not None
            self._file.write(json.dumps({"op": "browse", "root": root, "limit": self.max_nodes}).encode() + b"\n")
            self._file.flush()
            body = json.loads(self._file.readline().decode())
            nodes.extend(body.get("nodes") or [])
        self._nodes = nodes[: self.max_nodes]
        devices = []
        seen = set()
        for node in self._nodes:
            key = node.get("deviceKey") or node.get("nodeId")
            if key in seen:
                continue
            seen.add(key)
            devices.append({"deviceKey": key, "nodeId": node.get("nodeId"), "source": "opcua-browse"})
        return devices

    def list_tags(self, device_key: str) -> list[dict]:
        return [
            {"tag": item["tag"], "unit": item.get("unit"), "nodeId": item.get("nodeId"), "scaleConfigured": "scale" in item}
            for item in self.mappings
            if item["deviceKey"] == device_key
        ]

    def subscribe_or_poll(self, *, limit: int = 20) -> list[dict]:
        if self._file is None:
            self._open()
        assert self._file is not None
        self._file.write(json.dumps({"op": "subscribe", "nodes": [item.get("nodeId") for item in self.mappings][:limit]}).encode() + b"\n")
        self._file.flush()
        body = json.loads(self._file.readline().decode())
        found = []
        for item in (body.get("items") or [])[:limit]:
            mapped = self._map(item)
            if mapped is not None:
                found.append(mapped)
        return found

    def _map(self, item: dict) -> dict | None:
        node_id = item.get("nodeId")
        mapping = next((row for row in self.mappings if row.get("nodeId") == node_id), None)
        if mapping is None:
            return None
        if not str(node_id).startswith(tuple(self.browse_roots)):
            return None
        raw_quality = item.get("quality")
        status = item.get("statusCode")
        if raw_quality in {"good", "bad", "uncertain"}:
            quality = raw_quality
        elif status in (0, "Good"):
            quality = "good"
        elif status not in (None,):
            quality = "bad"
        else:
            quality = None
        observed = item.get("sourceTimestamp")
        source_timestamp = isinstance(observed, str) and bool(observed)
        scale = mapping["scale"] if "scale" in mapping else None
        try:
            value, applied = apply_scale(item.get("value"), scale)
        except (TypeError, ValueError):
            return None
        return envelope(
            event_id=f"opcua:{mapping['deviceKey']}:{mapping['tag']}:{observed or 'none'}",
            device_key=mapping["deviceKey"],
            tag=mapping["tag"],
            value=value,
            unit=mapping.get("unit"),
            quality=quality,
            observed_at=observed if source_timestamp else None,
            mode=str(item.get("mode") or "unknown"),
            adapter="opcua",
            source_ref=self.source_ref,
            source_timestamp=source_timestamp,
            scale_applied=applied,
        )
