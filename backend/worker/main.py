"""Polling entry point for the headless excursion worker.

``python -m worker.main`` loops until interrupted. Tests call ``run_once``.
"""

from __future__ import annotations

import os
import sys
import time
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
_BACKEND = _ROOT
for _path in (str(_ROOT), str(_BACKEND)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from worker.excursion import run_once as evaluate_excursions  # noqa: E402
from worker.outbox import process_available  # noqa: E402

from app.v1.store import as_utc, init_v1, utcnow  # noqa: E402


def run_once(db, now=None, **outbox_kwargs) -> int:
    """Evaluate excursions, then lease and run due outbox jobs.

    The return value is the number of incidents opened in this pass.
    ``now`` is the worker clock for leases and due jobs. Sample order still
    uses each reading's observed time.
    """
    worker_id = outbox_kwargs.pop("worker_id", None) or os.environ.get("WORKER_ID", "").strip() or f"excursion-{os.getpid()}"
    moment = as_utc(now or utcnow())
    from app.auth import INTEGRATED
    from app.v1.ops.diagnostics import record_heartbeat

    record_heartbeat(db, worker_id=worker_id, kind="excursion", now=moment)
    # Studio jobs apply the exact approved version and ordered samples.
    opened = 0 if INTEGRATED else evaluate_excursions(db, worker_id=worker_id, now=moment)
    process_available(db, worker_id=worker_id, now=moment, **outbox_kwargs)
    return opened


def _write_heartbeat(path: str) -> None:
    if path:
        Path(path).write_text(utcnow().isoformat(), encoding="utf-8")


def run_forever(session_factory=None, interval_s: float | None = None) -> None:
    factory = session_factory or init_v1()
    interval = interval_s
    if interval is None:
        interval = float(os.environ.get("WORKER_POLL_SECONDS", "2"))
    heartbeat = os.environ.get("WORKER_HEARTBEAT", "").strip()
    while True:
        _write_heartbeat(heartbeat)
        with factory() as db:
            run_once(db)
        time.sleep(interval)


def main() -> None:
    heartbeat = os.environ.get("WORKER_HEARTBEAT", "").strip()
    _write_heartbeat(heartbeat)
    run_forever()


if __name__ == "__main__":
    main()
