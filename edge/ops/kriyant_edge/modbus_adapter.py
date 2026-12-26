"""Modbus TCP read of a supplied map. Function codes other than 3 and 4 are absent."""

from __future__ import annotations

import socket
import struct
import threading

from kriyant_edge.envelope import apply_scale, envelope
from kriyant_edge.local_only import assert_local_runtime, assert_loopback

READ_CODES = frozenset({3, 4})
MIN_POLL_S = 5


def _words(payload: bytes, order: str) -> bytes:
    if len(payload) != 4:
        raise ValueError("float32 needs two registers")
    if order == "big":
        return payload
    if order == "little":
        return payload[::-1]
    if order == "mid-big":
        return bytes([payload[1], payload[0], payload[3], payload[2]])
    if order == "mid-little":
        return bytes([payload[2], payload[3], payload[0], payload[1]])
    raise ValueError("byte order is not configured")


class ModbusFixtureServer(threading.Thread):
    """Serves function 3 for the scripted register file. Writes are exceptions."""

    def __init__(self, registers: dict[int, int], *, unit_id: int = 1) -> None:
        super().__init__(daemon=True)
        self.registers = dict(registers)
        self.unit_id = unit_id
        self.write_attempts = 0
        self.server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.server.bind(("127.0.0.1", 0))
        self.server.listen(1)
        self.port = self.server.getsockname()[1]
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
        try:
            while True:
                header = self._read(conn, 7)
                if not header:
                    break
                txn, proto, length, unit = struct.unpack(">HHHB", header)
                pdu = self._read(conn, length - 1)
                if proto != 0 or not pdu:
                    break
                function = pdu[0]
                if unit != self.unit_id or function not in READ_CODES:
                    if function not in READ_CODES:
                        self.write_attempts += 1
                    response = bytes([function | 0x80, 0x01])
                else:
                    address, count = struct.unpack(">HH", pdu[1:5])
                    values = b"".join(self.registers.get(address + offset, 0).to_bytes(2, "big") for offset in range(count))
                    response = bytes([function, len(values)]) + values
                body = bytes([unit]) + response
                conn.sendall(struct.pack(">HHH", txn, 0, len(body)) + body)
        except OSError:
            return
        finally:
            conn.close()

    def _read(self, conn: socket.socket, length: int) -> bytes:
        buf = b""
        while len(buf) < length:
            chunk = conn.recv(length - len(buf))
            if not chunk:
                break
            buf += chunk
        return buf

    def stop(self) -> None:
        self._stop.set()
        self.server.close()


class ModbusTcpAdapter:
    adapter = "modbus"

    def __init__(self, *, host: str, port: int, unit_id: int, registers: list[dict], source_ref: str, poll_s: float = MIN_POLL_S, now=None) -> None:
        assert_local_runtime()
        self.host = assert_loopback(host)
        self.port = port
        self.unit_id = unit_id
        self.registers = list(registers)
        self.source_ref = source_ref
        self.poll_s = poll_s
        self.now = now or (lambda: 0)
        self._last_poll = None
        self._socket: socket.socket | None = None
        self._error: str | None = None
        self._txn = 1
        if self.poll_s < MIN_POLL_S:
            raise ValueError("Modbus polling must be at least 5 seconds")
        for item in self.registers:
            if "unit" not in item or not item["unit"]:
                raise ValueError("Each Modbus point needs a unit in the map")
            if item.get("function", 3) not in READ_CODES:
                raise ValueError("Only Modbus read functions 3 and 4 are available")

    def close(self) -> None:
        if self._socket is not None:
            self._socket.close()
            self._socket = None

    def _connect(self) -> None:
        self._socket = socket.create_connection((self.host, self.port), timeout=2)
        self._error = None

    def test_connection(self) -> dict:
        self.close()
        try:
            self._connect()
        except (ConnectionRefusedError, OSError):
            self._error = "offline"
            return {"ok": False, "adapter": "modbus", "reason": "offline", "fixture": True, "writesEnabled": False}
        return {"ok": True, "adapter": "modbus", "fixture": True, "writesEnabled": False, "unitId": self.unit_id}

    def health(self) -> dict:
        return {"adapter": "modbus", "connected": self._socket is not None, "reason": self._error, "fixture": True, "writesEnabled": False, "pollS": self.poll_s}

    def list_declared_devices(self) -> list[dict]:
        devices = {}
        for item in self.registers:
            devices.setdefault(item["deviceKey"], {"deviceKey": item["deviceKey"], "source": "modbus-map"})
        return list(devices.values())

    def list_tags(self, device_key: str) -> list[dict]:
        return [
            {
                "tag": item["tag"],
                "unit": item.get("unit"),
                "address": item["address"],
                "dataType": item["dataType"],
                "byteOrder": item["byteOrder"],
                "scaleConfigured": "scale" in item,
            }
            for item in self.registers
            if item["deviceKey"] == device_key
        ]

    def subscribe_or_poll(self, *, limit: int = 20) -> list[dict]:
        moment = self.now()
        if self._last_poll is not None and moment - self._last_poll < self.poll_s:
            return []
        if self._socket is None:
            try:
                self._connect()
            except OSError:
                self._error = "offline"
                return []
        self._last_poll = moment
        found = []
        for item in self.registers[:limit]:
            point = self._read_point(item)
            if point is not None:
                found.append(point)
        return found

    def _read_point(self, item: dict) -> dict | None:
        function = int(item.get("function", 3))
        address = int(item["address"])
        count = 2 if item["dataType"] == "float32" else 1
        assert self._socket is not None
        pdu = bytes([function]) + struct.pack(">HH", address, count)
        header = struct.pack(">HHHB", self._txn, 0, len(pdu) + 1, self.unit_id)
        self._txn += 1
        self._socket.sendall(header + pdu)
        response = self._read(self._socket, 64)
        if len(response) < 9:
            self._error = "offline"
            self.close()
            return None
        function_code = response[7]
        if function_code & 0x80:
            self._error = "unauthorized" if response[8] == 0x01 else "rejected"
            return None
        byte_count = response[8]
        payload = response[9 : 9 + byte_count]
        if item["dataType"] == "float32":
            raw = struct.unpack(">f", _words(payload, item["byteOrder"]))[0]
        elif item["dataType"] == "uint16":
            raw = int.from_bytes(payload[:2], "big")
        else:
            return None
        quality = item.get("quality")
        if quality not in {"good", "bad", "uncertain"}:
            quality = None
        scale = item["scale"] if "scale" in item else None
        try:
            value, applied = apply_scale(raw, scale)
        except (TypeError, ValueError):
            return None
        # Modbus registers do not carry a source clock unless the map says so.
        observed = item.get("sourceTimestamp") if isinstance(item.get("sourceTimestamp"), str) else None
        return envelope(
            event_id=f"modbus:{self.unit_id}:{address}:{item['tag']}:{observed or 'no-source-time'}",
            device_key=item["deviceKey"],
            tag=item["tag"],
            value=value,
            unit=item.get("unit"),
            quality=quality,
            observed_at=observed,
            mode=str(item.get("mode") or "unknown"),
            adapter="modbus",
            source_ref=self.source_ref,
            source_timestamp=observed is not None,
            scale_applied=applied,
        )

    def _read(self, sock: socket.socket, limit: int) -> bytes:
        sock.settimeout(2)
        return sock.recv(limit)
