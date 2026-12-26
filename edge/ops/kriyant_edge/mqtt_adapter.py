"""MQTT fixture client. Topic filters come from configuration. QoS 1 duplicates collapse."""

from __future__ import annotations

import json
import socket
import threading

from kriyant_edge.envelope import apply_scale, envelope
from kriyant_edge.local_only import assert_local_runtime, assert_loopback


def _remaining(data: bytes, start: int) -> tuple[int, int]:
    value = 0
    shift = 0
    index = start
    while True:
        digit = data[index]
        index += 1
        value += (digit & 0x7F) << shift
        if digit & 0x80 == 0:
            return value, index
        shift += 7


def _encode_remaining(length: int) -> bytes:
    out = bytearray()
    while True:
        digit = length % 128
        length //= 128
        if length:
            digit |= 0x80
        out.append(digit)
        if not length:
            return bytes(out)


def _pack(packet_type: int, flags: int, payload: bytes) -> bytes:
    return bytes([(packet_type << 4) | flags]) + _encode_remaining(len(payload)) + payload


def _read_packet(sock: socket.socket) -> tuple[int, int, bytes]:
    header = sock.recv(1)
    if not header:
        raise ConnectionError("socket closed")
    value = 0
    shift = 0
    while True:
        digit = sock.recv(1)
        if not digit:
            raise ConnectionError("socket closed")
        value += (digit[0] & 0x7F) << shift
        if digit[0] & 0x80 == 0:
            break
        shift += 7
    body = b""
    while len(body) < value:
        chunk = sock.recv(value - len(body))
        if not chunk:
            break
        body += chunk
    return header[0] >> 4, header[0] & 0x0F, body


def _text(value: str) -> bytes:
    raw = value.encode("utf-8")
    return len(raw).to_bytes(2, "big") + raw


class MqttFixtureBroker(threading.Thread):
    """Local broker for tests. It publishes only the scripted messages."""

    def __init__(self, username: str, password: str, messages: list[tuple[str, bytes, int]]) -> None:
        super().__init__(daemon=True)
        self.username = username
        self.password = password
        self.messages = messages
        self.server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.server.bind(("127.0.0.1", 0))
        self.server.listen(1)
        self.port = self.server.getsockname()[1]
        self.failed_auth = 0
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
            header = conn.recv(1)
            if not header:
                return
            length, _ = self._read_remaining(conn)
            body = self._read_exact(conn, length)
            if not self._accept_connect(body):
                self.failed_auth += 1
                conn.sendall(_pack(2, 0, bytes([0, 4])))
                return
            conn.sendall(_pack(2, 0, bytes([0, 0])))
            sub = conn.recv(1)
            if not sub:
                return
            sub_len, _ = self._read_remaining(conn)
            sub_body = self._read_exact(conn, sub_len)
            packet_id = sub_body[:2]
            conn.sendall(_pack(9, 0, packet_id + bytes([1])))
            for topic, payload, packet in self.messages:
                encoded = _text(topic) + packet.to_bytes(2, "big") + payload
                conn.sendall(_pack(3, 2, encoded))
                conn.sendall(_pack(3, 2 | 8, encoded))
                ack = conn.recv(1)
                if ack:
                    ack_len, _ = self._read_remaining(conn)
                    self._read_exact(conn, ack_len)
        except OSError:
            return
        finally:
            conn.close()

    def _accept_connect(self, body: bytes) -> bool:
        try:
            name_len = int.from_bytes(body[0:2], "big")
            cursor = 2 + name_len + 1 + 1 + 2
            client_len = int.from_bytes(body[cursor : cursor + 2], "big")
            cursor += 2 + client_len
            user_len = int.from_bytes(body[cursor : cursor + 2], "big")
            cursor += 2
            username = body[cursor : cursor + user_len].decode()
            cursor += user_len
            pass_len = int.from_bytes(body[cursor : cursor + 2], "big")
            cursor += 2
            password = body[cursor : cursor + pass_len].decode()
        except (IndexError, UnicodeError):
            return False
        return username == self.username and password == self.password

    def _read_remaining(self, conn: socket.socket) -> tuple[int, int]:
        value = 0
        shift = 0
        while True:
            digit = conn.recv(1)[0]
            value += (digit & 0x7F) << shift
            if digit & 0x80 == 0:
                return value, 0
            shift += 7

    def _read_exact(self, conn: socket.socket, length: int) -> bytes:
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


class MqttAdapter:
    adapter = "mqtt"

    def __init__(self, *, host: str, port: int, username: str, password: str, client_id: str, topic_filters: list[str], mappings: list[dict], source_ref: str) -> None:
        assert_local_runtime()
        self.host = assert_loopback(host)
        self.port = port
        self.username = username
        self.password = password
        self.client_id = client_id
        self.topic_filters = list(topic_filters)
        self.mappings = list(mappings)
        self.source_ref = source_ref
        self._socket: socket.socket | None = None
        self._seen: set[tuple[str, int]] = set()
        self._error: str | None = None
        self.reconnects = 0
        if not self.topic_filters:
            raise ValueError("MQTT topic filters are required")

    def close(self) -> None:
        if self._socket is not None:
            self._socket.close()
            self._socket = None

    def _connect(self) -> None:
        payload = _text("MQTT") + bytes([4, 0xC2, 0, 30]) + _text(self.client_id) + _text(self.username) + _text(self.password)
        sock = socket.create_connection((self.host, self.port), timeout=2)
        sock.sendall(_pack(1, 0, payload))
        packet_type, _flags, body = _read_packet(sock)
        if packet_type != 2 or len(body) < 2 or body[1] != 0:
            sock.close()
            self._error = "unauthorized"
            raise ConnectionError("MQTT connection was refused")
        filters = b"".join(_text(topic) + bytes([1]) for topic in self.topic_filters)
        sock.sendall(_pack(8, 2, (1).to_bytes(2, "big") + filters))
        _read_packet(sock)
        self._socket = sock
        self._error = None

    def test_connection(self) -> dict:
        self.close()
        try:
            self._connect()
        except ConnectionRefusedError as exc:
            self._error = "offline"
            return {"ok": False, "adapter": "mqtt", "reason": "offline", "detail": type(exc).__name__, "fixture": True, "writesEnabled": False}
        except ConnectionError:
            return {"ok": False, "adapter": "mqtt", "reason": "unauthorized", "fixture": True, "writesEnabled": False}
        except OSError as exc:
            self._error = "offline"
            return {"ok": False, "adapter": "mqtt", "reason": "offline", "detail": type(exc).__name__, "fixture": True, "writesEnabled": False}
        return {"ok": True, "adapter": "mqtt", "fixture": True, "writesEnabled": False, "topicFilters": self.topic_filters}

    def health(self) -> dict:
        return {
            "adapter": "mqtt",
            "connected": self._socket is not None,
            "reason": self._error,
            "reconnects": self.reconnects,
            "fixture": True,
            "writesEnabled": False,
        }

    def list_declared_devices(self) -> list[dict]:
        devices = {}
        for item in self.mappings:
            devices.setdefault(item["deviceKey"], {"deviceKey": item["deviceKey"], "source": "mqtt-map"})
        return list(devices.values())

    def list_tags(self, device_key: str) -> list[dict]:
        return [
            {"tag": item["tag"], "unit": item.get("unit"), "topic": item["topic"], "scaleConfigured": "scale" in item}
            for item in self.mappings
            if item["deviceKey"] == device_key
        ]

    def subscribe_or_poll(self, *, limit: int = 20) -> list[dict]:
        if self._socket is None:
            self.reconnects += 1
            self._connect()
        found = []
        sock = self._socket
        assert sock is not None
        sock.settimeout(0.5)
        while len(found) < limit:
            try:
                packet_type, flags, body = _read_packet(sock)
            except socket.timeout:
                break
            except ConnectionError:
                self.close()
                self._error = "offline"
                break
            if packet_type != 3:
                continue
            topic_len = int.from_bytes(body[0:2], "big")
            topic = body[2 : 2 + topic_len].decode()
            cursor = 2 + topic_len
            packet_id = int.from_bytes(body[cursor : cursor + 2], "big") if flags & 0x06 else 0
            if flags & 0x06:
                cursor += 2
                sock.sendall(_pack(4, 0, packet_id.to_bytes(2, "big")))
            if not self._topic_allowed(topic):
                continue
            identity = (topic, packet_id)
            if identity in self._seen:
                continue
            self._seen.add(identity)
            payload = body[cursor:]
            mapped = self._map(topic, payload, packet_id)
            if mapped is not None:
                found.append(mapped)
        return found

    def _topic_allowed(self, topic: str) -> bool:
        for pattern in self.topic_filters:
            if pattern.endswith("/#"):
                if topic.startswith(pattern[:-1]):
                    return True
            elif pattern == topic:
                return True
        return False

    def _map(self, topic: str, payload: bytes, packet_id: int) -> dict | None:
        mapping = next((item for item in self.mappings if item["topic"] == topic), None)
        if mapping is None:
            return None
        try:
            document = json.loads(payload.decode("utf-8"))
        except (UnicodeError, json.JSONDecodeError):
            return None
        if not isinstance(document, dict):
            return None
        raw_quality = document.get(mapping.get("qualityKey", "quality"))
        quality = raw_quality if raw_quality in {"good", "bad", "uncertain"} else None
        observed = document.get(mapping.get("timeKey", "ts"))
        source_timestamp = isinstance(observed, str) and bool(observed)
        scale = mapping["scale"] if "scale" in mapping else None
        try:
            value, applied = apply_scale(document.get("value"), scale)
        except (TypeError, ValueError):
            return None
        event_id = f"mqtt:{mapping['deviceKey']}:{mapping['tag']}:{observed or 'none'}:{packet_id}"
        return envelope(
            event_id=event_id,
            device_key=mapping["deviceKey"],
            tag=mapping["tag"],
            value=value,
            unit=mapping.get("unit"),
            quality=quality,
            observed_at=observed if source_timestamp else None,
            mode=str(document.get("mode") or "unknown"),
            adapter="mqtt",
            source_ref=self.source_ref,
            source_timestamp=source_timestamp,
            scale_applied=applied,
        )
