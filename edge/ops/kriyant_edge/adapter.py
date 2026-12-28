"""Adapter surface shared by the local fixtures."""

from __future__ import annotations

from typing import Protocol


class SourceAdapter(Protocol):
    def test_connection(self) -> dict: ...

    def list_declared_devices(self) -> list[dict]: ...

    def list_tags(self, device_key: str) -> list[dict]: ...

    def subscribe_or_poll(self, *, limit: int = 20) -> list[dict]: ...

    def health(self) -> dict: ...

    def close(self) -> None: ...


class SerialTransportDisabled(RuntimeError):
    """RS-485 stays off until compatible serial hardware and an explicit map exist."""


class Rs485Adapter:
    """Unsupported serial transport. Methods do not open a port."""

    adapter = "rs485"

    def test_connection(self) -> dict:
        raise SerialTransportDisabled("RS-485 is disabled. It needs compatible serial hardware and an explicit map.")

    def list_declared_devices(self) -> list[dict]:
        raise SerialTransportDisabled("RS-485 is disabled.")

    def list_tags(self, device_key: str) -> list[dict]:
        raise SerialTransportDisabled("RS-485 is disabled.")

    def subscribe_or_poll(self, *, limit: int = 20) -> list[dict]:
        raise SerialTransportDisabled("RS-485 is disabled.")

    def health(self) -> dict:
        return {"adapter": "rs485", "connected": False, "enabled": False, "fixture": True, "writesEnabled": False}

    def close(self) -> None:
        return None
