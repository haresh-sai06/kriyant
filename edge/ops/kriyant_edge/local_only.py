"""Refuse any target that is not an explicit local test address."""

from __future__ import annotations

import os

LOOPBACK = frozenset({"127.0.0.1", "localhost", "::1"})


def assert_local_runtime() -> None:
    if os.environ.get("OPS_EDGE_ENV", "").strip() != "local":
        raise RuntimeError("Gateway adapters run only when OPS_EDGE_ENV=local.")


def assert_loopback(host: str) -> str:
    cleaned = (host or "").strip().lower()
    if cleaned not in LOOPBACK:
        raise RuntimeError("Adapter host must be a loopback test address.")
    return cleaned
