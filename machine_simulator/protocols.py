"""Real lightweight Modbus TCP server (FC03 Read Holding Registers) using stdlib asyncio + struct."""

from __future__ import annotations

import asyncio
import logging
import socket
import struct
import threading
from typing import Callable

from .profiles import SimulationEngine

logger = logging.getLogger("kriyant.machine_simulator.modbus")

FC_READ_HOLDING_REGISTERS = 0x03
EXC_ILLEGAL_FUNCTION = 0x01
EXC_ILLEGAL_DATA_ADDRESS = 0x02
EXC_ILLEGAL_DATA_VALUE = 0x03


def build_modbus_exception_frame(transaction_id: int, unit_id: int, fc: int, exc_code: int) -> bytes:
    pdu = struct.pack(">BB", fc | 0x80, exc_code)
    mbap = struct.pack(">HHHB", transaction_id, 0, len(pdu) + 1, unit_id)
    return mbap + pdu


def handle_modbus_adu(adu: bytes, read_registers: Callable[[int, int], list[int]]) -> bytes:
    """Parse a single Modbus TCP ADU and return the response ADU."""
    if len(adu) < 8:
        return b""
    transaction_id, protocol_id, length, unit_id = struct.unpack(">HHHB", adu[:7])
    if protocol_id != 0:
        return b""
    pdu = adu[7 : 6 + length]
    if not pdu:
        return build_modbus_exception_frame(transaction_id, unit_id, 0, EXC_ILLEGAL_FUNCTION)

    fc = pdu[0]
    if fc != FC_READ_HOLDING_REGISTERS:
        return build_modbus_exception_frame(transaction_id, unit_id, fc, EXC_ILLEGAL_FUNCTION)

    if len(pdu) != 5:
        return build_modbus_exception_frame(transaction_id, unit_id, fc, EXC_ILLEGAL_DATA_VALUE)

    start_addr, quantity = struct.unpack(">HH", pdu[1:5])
    if quantity < 1 or quantity > 125:
        return build_modbus_exception_frame(transaction_id, unit_id, fc, EXC_ILLEGAL_DATA_VALUE)
    if start_addr + quantity > 65535:
        return build_modbus_exception_frame(transaction_id, unit_id, fc, EXC_ILLEGAL_DATA_ADDRESS)

    values = read_registers(start_address=start_addr, count=quantity)
    byte_count = quantity * 2
    payload = struct.pack(f">{quantity}H", *[max(0, min(0xFFFF, int(v))) for v in values])
    resp_pdu = struct.pack(">BB", fc, byte_count) + payload
    mbap = struct.pack(">HHHB", transaction_id, 0, len(resp_pdu) + 1, unit_id)
    return mbap + resp_pdu


class ModbusTCPServer:
    """Embedded threaded asyncio Modbus TCP server speaking real MBAP/PDU FC03 over loopback/LAN."""

    def __init__(
        self,
        engine: SimulationEngine,
        host: str = "127.0.0.1",
        port: int = 5020,
    ) -> None:
        self.engine = engine
        self.host = host
        self.requested_port = port
        self.bound_port: int | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._server: asyncio.AbstractServer | None = None
        self._thread: threading.Thread | None = None
        self._ready = threading.Event()
        self._error: Exception | None = None
        self._running = False
        self.requests_served = 0

    @property
    def is_running(self) -> bool:
        return self._running and self.bound_port is not None

    async def _handle_client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            while True:
                header = await reader.readexactly(7)
                _tid, _pid, length, _uid = struct.unpack(">HHHB", header)
                remaining = max(0, length - 1)
                pdu = await reader.readexactly(remaining) if remaining else b""
                adu = header + pdu
                response = handle_modbus_adu(adu, self.engine.read_holding_registers)
                if response:
                    self.requests_served += 1
                    writer.write(response)
                    await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionResetError, BrokenPipeError, OSError):
            pass
        finally:
            try:
                writer.close()
                await writer.wait_closed()
            except OSError:
                pass

    def _run_loop(self) -> None:
        loop = asyncio.new_event_loop()
        self._loop = loop
        asyncio.set_event_loop(loop)

        async def _serve() -> None:
            server = await asyncio.start_server(
                self._handle_client,
                host=self.host,
                port=self.requested_port,
                reuse_address=True,
            )
            self._server = server
            sock = server.sockets[0]
            self.bound_port = sock.getsockname()[1]
            self._running = True
            self._ready.set()
            async with server:
                await server.serve_forever()

        try:
            loop.run_until_complete(_serve())
        except asyncio.CancelledError:
            pass
        except Exception as exc:  # pragma: no cover - surfaced in start()
            self._error = exc
            self._ready.set()
        finally:
            self._running = False
            pending = asyncio.all_tasks(loop)
            for task in pending:
                task.cancel()
            if pending:
                loop.run_until_complete(asyncio.gather(*pending, return_exceptions=True))
            loop.close()

    def start(self, timeout: float = 5.0) -> int:
        if self._running and self.bound_port is not None:
            return self.bound_port
        self._ready.clear()
        self._error = None
        self._thread = threading.Thread(target=self._run_loop, name="kriyant-modbus-tcp", daemon=True)
        self._thread.start()
        if not self._ready.wait(timeout=timeout):
            raise TimeoutError("Timed out starting Modbus TCP server")
        if self._error is not None:
            raise RuntimeError(f"Failed to start Modbus TCP server on {self.host}:{self.requested_port}: {self._error}")
        logger.info("Modbus TCP server listening on %s:%s", self.host, self.bound_port)
        return int(self.bound_port)

    def stop(self) -> None:
        if self._loop and self._server:
            def _shutdown() -> None:
                if self._server:
                    self._server.close()
                for task in asyncio.all_tasks(self._loop):
                    task.cancel()

            self._loop.call_soon_threadsafe(_shutdown)
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=3.0)
        self._running = False
        self._server = None
        self._loop = None
        self._thread = None


def find_free_port(host: str = "127.0.0.1") -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((host, 0))
        return int(s.getsockname()[1])
