"""Durable PostgreSQL background worker for Kriyant.

Run via:
    python -m app.worker

Consumes persisted jobs from `durable_jobs` using SELECT FOR UPDATE SKIP LOCKED
on PostgreSQL, evaluates active approved rules against Machine Twin telemetry,
and opens at most one evidence-backed incident and demo ERP ticket per episode.
"""

import logging
import signal
import socket
from threading import Event

from app.config import get_settings
from app.database import SessionLocal, init_db
from app.queue import process_one_job
from app.seed import seed_demo_data
from app import auth

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("kriyant.worker")

def run_worker_loop(stop: Event) -> None:

    settings = get_settings()
    worker_id = f"kriyant-worker-{socket.gethostname()}"

    logger.info(
        "Started %s polling PostgreSQL durable_jobs every %.1fs",
        worker_id,
        settings.worker_poll_interval_seconds,
    )

    while not stop.is_set():
        try:
            with SessionLocal() as db:
                result = process_one_job(db, worker_id=worker_id)
            if result is not None:
                logger.info("Processed durable job: %s", result)
                continue
        except Exception:
            logger.exception("Error while executing durable worker job; continuing loop.")

        stop.wait(settings.worker_poll_interval_seconds)

    logger.info("Durable worker stopped.")


if __name__ == "__main__":
    stop = Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    init_db()
    if not auth.LOCAL_OPEN:
        with SessionLocal() as db:
            seed_demo_data(db)
    run_worker_loop(stop)
