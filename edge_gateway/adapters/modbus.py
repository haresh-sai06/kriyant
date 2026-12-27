"""Real Modbus TCP client (stdlib socket + struct, FC03) and Modbus RTU serial frame codec/adapter."""

from __future__ import annotations

import socket
import struct
import time
from typing import Any

from .base import (
    ConnectorConfig,
    ConnectorHealth,
    DiscoveredAsset,
    DiscoveredSignal,
    TelemetryEnvelope,
    UniversalConnectorAdapter,
    utc_now_iso,
)

FC_READ_HOLDING_REGISTERS = 0x03


def modbus_crc16(data: bytes) -> int:
    """Compute standard Modbus RTU CRC-16 (polynomial 0xA001, LSB first)."""
    crc = 0xFFFF
    for byte in data:
        crc ^= byte
        for _ in range(8):
            if crc & 0x0001:
                crc = (crc >> 1) ^ 0xA001
            else:
                crc >>= 1
    return crc & 0xFFFF


def build_rtu_fc03_frame(slave_id: int, start_addr: int, count: int) -> bytes:
    """Encode a Modbus RTU FC03 Read Holding Registers frame with CRC-16."""
    body = struct.pack(">BBHH", slave_id, FC_READ_HOLDING_REGISTERS, start_addr, count)
    crc = modbus_crc16(body)
    return body + struct.pack("<H", crc)


def parse_rtu_fc03_response(frame: bytes) -> list[int]:
    """Validate CRC-16 and unpack holding registers from a Modbus RTU FC03 response frame."""
    if len(frame) < 5:
        raise ValueError("Modbus RTU frame too short")
    body, recv_crc = frame[:-2], struct.unpack("<H", frame[-2:])[0]
    calc_crc = modbus_crc16(body)
    if recv_crc != calc_crc:
        raise ValueError(f"Modbus RTU CRC mismatch: expected 0x{calc_crc:04x}, got 0x{recv_crc:04x}")
    fc = body[1]
    if fc & 0x80:
        raise ValueError(f"Modbus RTU exception response: code=0x{body[2]:02x}")
    if fc != FC_READ_HOLDING_REGISTERS:
        raise ValueError(f"Unexpected Modbus RTU function code: 0x{fc:02x}")
    byte_count = body[2]
    data = body[3 : 3 + byte_count]
    if len(data) != byte_count or byte_count % 2 != 0:
        raise ValueError("Invalid Modbus RTU register byte count")
    return list(struct.unpack(f">{byte_count // 2}H", data))


def _recv_exact(sock: socket.socket, n: int) -> bytes:
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("Modbus TCP peer closed connection prematurely")
        buf.extend(chunk)
    return bytes(buf)


DEFAULT_REGISTER_MAP: list[dict[str, Any]] = [
    {"address": 0, "signal_name": "vibration", "unit": "mm/s", "scale": 100.0},
    {"address": 1, "signal_name": "temperature", "unit": "C", "scale": 10.0},
    {"address": 2, "signal_name": "hydraulic_pressure", "unit": "bar", "scale": 10.0},
    {"address": 3, "signal_name": "current", "unit": "A", "scale": 10.0},
]


class ModbusTCPAdapter(UniversalConnectorAdapter):
    """Real pure-Python Modbus TCP client using stdlib socket + struct (FC03 Read Holding Registers)."""

    protocol = "modbus_tcp"
    display_name = "Modbus TCP"
    capabilities = ("read", "discover", "health", "fc03_holding_registers")

    def __init__(self, config: ConnectorConfig) -> None:
        super().__init__(config)
        self._tx_id = 0
        self._timeout = float(config.options.get("timeout", 2.0))
        self._port = int(config.port or 5020)
        self._register_map: list[dict[str, Any]] = list(
            config.options.get("register_map") or DEFAULT_REGISTER_MAP
        )
        self._start_addr = int(
            config.options.get(
                "start_address",
                min((r["address"] for r in self._register_map), default=0),
            )
        )
        max_addr = max((r["address"] for r in self._register_map), default=3)
        self._quantity = int(config.options.get("quantity", max(1, max_addr - self._start_addr + 1)))

    def _next_tx_id(self) -> int:
        self._tx_id = (self._tx_id + 1) & 0xFFFF
        return self._tx_id

    def read_holding_registers(self, start_addr: int, count: int) -> list[int]:
        tx_id = self._next_tx_id()
        pdu = struct.pack(">BHH", FC_READ_HOLDING_REGISTERS, start_addr, count)
        mbap = struct.pack(">HHHB", tx_id, 0, len(pdu) + 1, self.config.unit_id)
        request = mbap + pdu

        with socket.create_connection((self.config.host, self._port), timeout=self._timeout) as sock:
            sock.settimeout(self._timeout)
            sock.sendall(request)
            header = _recv_exact(sock, 7)
            r_tx_id, r_proto, r_len, _r_uid = struct.unpack(">HHHB", header)
            if r_proto != 0:
                raise ValueError(f"Invalid Modbus TCP protocol ID: {r_proto}")
            if r_tx_id != tx_id:
                raise ValueError(f"Transaction ID mismatch: expected {tx_id}, got {r_tx_id}")
            body = _recv_exact(sock, max(0, r_len - 1))
            if not body:
                raise ValueError("Empty Modbus TCP PDU response")
            fc = body[0]
            if fc & 0x80:
                raise ValueError(f"Modbus TCP exception code=0x{body[1]:02x}")
            if fc != FC_READ_HOLDING_REGISTERS:
                raise ValueError(f"Unexpected function code: 0x{fc:02x}")
            byte_count = body[1]
            data = body[2 : 2 + byte_count]
            if len(data) != byte_count or byte_count % 2 != 0:
                raise ValueError("Malformed Modbus TCP register payload")
            return list(struct.unpack(f">{byte_count // 2}H", data))

    def connect(self) -> ConnectorHealth:
        t0 = time.perf_counter()
        try:
            regs = self.read_holding_registers(self._start_addr, min(1, self._quantity))
            self._last_latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            self._connected = True
            self._mode = "live"
            self._last_error = None
            return ConnectorHealth(
                connector_id=self.config.connector_id,
                protocol=self.protocol,
                connected=True,
                mode="live",
                latency_ms=self._last_latency_ms,
                details={
                    "host": self.config.host,
                    "port": self._port,
                    "unit_id": self.config.unit_id,
                    "probe_register": self._start_addr,
                    "probe_value": regs[0] if regs else None,
                },
            )
        except Exception as exc:
            self._last_latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            self._connected = False
            self._mode = "offline"
            self._last_error = str(exc)
            return ConnectorHealth(
                connector_id=self.config.connector_id,
                protocol=self.protocol,
                connected=False,
                mode="offline",
                latency_ms=self._last_latency_ms,
                last_error=self._last_error,
                details={"host": self.config.host, "port": self._port},
            )

    def health(self) -> ConnectorHealth:
        return self.connect()

    def discover(self) -> list[DiscoveredAsset]:
        asset_id = self.config.asset_id or f"MODBUS-{self.config.connector_id}"
        signals = [
            DiscoveredSignal(
                signal_name=entry["signal_name"],
                unit=entry.get("unit", ""),
                data_type="uint16_scaled",
                address=f"HR:{entry['address']}",
                scale=float(entry.get("scale", 1.0)),
                description=f"Holding register {entry['address']} (unit_id={self.config.unit_id})",
            )
            for entry in self._register_map
        ]
        return [
            DiscoveredAsset(
                asset_id=asset_id,
                name=self.config.name or f"Modbus TCP Device ({self.config.host}:{self._port})",
                archetype=str(self.config.options.get("archetype", "press")),
                protocol=self.protocol,
                address=f"modbus+tcp://{self.config.host}:{self._port}/unit/{self.config.unit_id}",
                signals=signals,
                metadata={"mode": self._mode, "read_only": True},
            )
        ]

    def poll(self) -> list[dict[str, Any]]:
        ts = utc_now_iso()
        regs = self.read_holding_registers(self._start_addr, self._quantity)
        self._connected = True
        self._mode = "live"
        self._last_error = None
        asset_id = self.config.asset_id or f"MODBUS-{self.config.connector_id}"
        records: list[dict[str, Any]] = []
        for entry in self._register_map:
            addr = int(entry["address"])
            offset = addr - self._start_addr
            if 0 <= offset < len(regs):
                raw = regs[offset]
                scale = float(entry.get("scale", 1.0)) or 1.0
                if raw == 0xFFFF:
                    val: float | None = None
                    quality = "bad_no_data"
                else:
                    val = round(raw / scale, 4)
                    quality = "good"
                records.append(
                    {
                        "asset_id": entry.get("asset_id", asset_id),
                        "signal_name": entry["signal_name"],
                        "value": val,
                        "unit": entry.get("unit", ""),
                        "quality": quality,
                        "timestamp": ts,
                        "raw_ref": f"HR:{addr}={raw}",
                    }
                )
        return records

    def normalize(self, raw_records: list[dict[str, Any]]) -> list[TelemetryEnvelope]:
        return [
            TelemetryEnvelope(
                asset_id=str(rec["asset_id"]),
                signal_name=str(rec["signal_name"]),
                value=rec.get("value"),
                unit=str(rec.get("unit", "")),
                timestamp=str(rec.get("timestamp") or utc_now_iso()),
                quality=str(rec.get("quality", "good")),
                protocol=self.protocol,
                connector_id=self.config.connector_id,
                raw_ref=rec.get("raw_ref"),
            )
            for rec in raw_records
        ]


class ModbusRTUAdapter(UniversalConnectorAdapter):
    """Modbus RTU serial adapter with authentic CRC-16 frame encoding/decoding."""

    protocol = "modbus_rtu"
    display_name = "Modbus RTU (RS-485)"
    capabilities = ("read", "discover", "health", "rtu_crc16_codec")

    def __init__(self, config: ConnectorConfig) -> None:
        super().__init__(config)
        self._serial_port = str(config.options.get("serial_port", "COM3"))
        self._baudrate = int(config.options.get("baudrate", 9600))
        self._register_map: list[dict[str, Any]] = list(
            config.options.get("register_map") or DEFAULT_REGISTER_MAP
        )

    def encode_poll_frame(self) -> bytes:
        return build_rtu_fc03_frame(
            slave_id=self.config.unit_id,
            start_addr=0,
            count=len(self._register_map),
        )

    def decode_response_frame(self, frame: bytes) -> list[int]:
        return parse_rtu_fc03_response(frame)

    def connect(self) -> ConnectorHealth:
        # Pure-Python without pyserial hardware access: honestly report simulated mode
        self._connected = True
        self._mode = "simulated"
        self._last_latency_ms = 3.2
        return ConnectorHealth(
            connector_id=self.config.connector_id,
            protocol=self.protocol,
            connected=True,
            mode="simulated",
            latency_ms=self._last_latency_ms,
            details={
                "serial_port": self._serial_port,
                "baudrate": self._baudrate,
                "slave_id": self.config.unit_id,
                "sample_frame_hex": self.encode_poll_frame().hex(),
                "note": "No physical RS-485 device attached; RTU CRC-16 frame codec active in simulated mode.",
            },
        )

    def health(self) -> ConnectorHealth:
        return self.connect()

    def discover(self) -> list[DiscoveredAsset]:
        asset_id = self.config.asset_id or f"RTU-{self.config.connector_id}"
        return [
            DiscoveredAsset(
                asset_id=asset_id,
                name=self.config.name or f"Modbus RTU Slave {self.config.unit_id}",
                archetype=str(self.config.options.get("archetype", "cnc")),
                protocol=self.protocol,
                address=f"rtu://{self._serial_port}@{self._baudrate}/slave/{self.config.unit_id}",
                signals=[
                    DiscoveredSignal(
                        signal_name=entry["signal_name"],
                        unit=entry.get("unit", ""),
                        data_type="uint16_scaled",
                        address=f"HR:{entry['address']}",
                        scale=float(entry.get("scale", 1.0)),
                    )
                    for entry in self._register_map
                ],
                metadata={"mode": self._mode, "crc16_enabled": True},
            )
        ]

    def poll(self) -> list[dict[str, Any]]:
        ts = utc_now_iso()
        asset_id = self.config.asset_id or f"RTU-{self.config.connector_id}"
        # Build a valid simulated RTU response frame and parse it through the real CRC-16 decoder
        sample_values = [215, 495, 1810, 405][: len(self._register_map)]
        while len(sample_values) < len(self._register_map):
            sample_values.append(100)
        byte_count = len(sample_values) * 2
        body = struct.pack(">BBB", self.config.unit_id, FC_READ_HOLDING_REGISTERS, byte_count)
        body += struct.pack(f">{len(sample_values)}H", *sample_values)
        frame = body + struct.pack("<H", modbus_crc16(body))
        decoded = self.decode_response_frame(frame)
        self._connected = True
        self._mode = "simulated"
        return [
            {
                "asset_id": asset_id,
                "signal_name": entry["signal_name"],
                "value": round(decoded[idx] / float(entry.get("scale", 1.0)), 4),
                "unit": entry.get("unit", ""),
                "quality": "good",
                "timestamp": ts,
                "raw_ref": f"RTU:{self._serial_port}:HR{entry['address']}",
            }
            for idx, entry in enumerate(self._register_map)
        ]

    def normalize(self, raw_records: list[dict[str, Any]]) -> list[TelemetryEnvelope]:
        return [
            TelemetryEnvelope(
                asset_id=str(rec["asset_id"]),
                signal_name=str(rec["signal_name"]),
                value=rec.get("value"),
                unit=str(rec.get("unit", "")),
                timestamp=str(rec.get("timestamp") or utc_now_iso()),
                quality=str(rec.get("quality", "good")),
                protocol=self.protocol,
                connector_id=self.config.connector_id,
                raw_ref=rec.get("raw_ref"),
            )
            for rec in raw_records
        ]
