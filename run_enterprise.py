"""Launch the complete Kriyant Enterprise local stack (5 services).

Services:
  1. Core Platform API   http://127.0.0.1:8000
  2. Mock SAP S/4HANA    http://127.0.0.1:8010
  3. Agent AI Service    http://127.0.0.1:8020
  4. Machine Simulator   http://127.0.0.1:8030 (+ Modbus TCP :5020)
  5. Edge Gateway        http://127.0.0.1:8040

Supports SQLite (default, zero external setup) or PostgreSQL via DATABASE_URL.
Cleanly terminates all child services on Ctrl+C.
"""

from __future__ import annotations

import os
import signal
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
DATA_DIR = ROOT / ".enterprise_data"


def wait_for(url: str, name: str, timeout_s: float = 25.0) -> bool:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urlopen(url, timeout=1.5):
                print(f"[ready] {name} -> {url}")
                return True
        except Exception:
            time.sleep(0.5)
    print(f"[warn]  {name} did not respond within {timeout_s}s ({url})")
    return False


def main() -> int:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    db_url = os.environ.get("DATABASE_URL") or f"sqlite:///{(DATA_DIR / 'enterprise.db').as_posix()}"
    v1_url = os.environ.get("V1_DATABASE_URL") or f"sqlite:///{(DATA_DIR / 'ops.db').as_posix()}"
    from dotenv import dotenv_values
    private = dotenv_values(ROOT / "backend" / ".env")
    local_open = os.environ.get("KRIYANT_LOCAL_OPEN", "0")

    env = dict(os.environ)
    env.update(
        {
            "DATABASE_URL": db_url,
            "V1_DATABASE_URL": v1_url,
            "KRIYANT_LOCAL_OPEN": local_open,
            "KRIYANT_WORKSTATION": "1",
            "DEMO_MOCK_AI": os.environ.get("DEMO_MOCK_AI", private.get("DEMO_MOCK_AI") or "false"),
            "CORE_API_URL": "http://127.0.0.1:8000",
            "MOCK_ERP_URL": "http://127.0.0.1:8010",
            "AGENT_SERVICE_URL": "http://127.0.0.1:8020",
            "SIMULATOR_URL": "http://127.0.0.1:8030",
            "EDGE_GATEWAY_URL": "http://127.0.0.1:8040",
            "CORS_ORIGINS": os.environ.get(
                "CORS_ORIGINS",
                "http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001",
            ),
            "PYTHONPATH": os.pathsep.join([str(ROOT), str(ROOT / "backend")]),
            "EDGE_BUFFER_DB": str(DATA_DIR / "edge_buffer.db"),
        }
    )

    services: list[tuple[str, Path, list[str], str]] = [
        ("mock-erp", ROOT / "mock-erp", [sys.executable, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "8010"], "http://127.0.0.1:8010/erp/health"),
        ("backend", ROOT / "backend", [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"], "http://127.0.0.1:8000/api/auth/options"),
    ]
    if (ROOT / "agent_service" / "main.py").exists():
        services.append(
            ("agent-service", ROOT, [sys.executable, "-m", "uvicorn", "agent_service.main:app", "--host", "127.0.0.1", "--port", "8020"], "http://127.0.0.1:8020/health")
        )
    if (ROOT / "machine_simulator" / "main.py").exists():
        services.append(
            ("machine-simulator", ROOT, [sys.executable, "-m", "uvicorn", "machine_simulator.main:app", "--host", "127.0.0.1", "--port", "8030"], "http://127.0.0.1:8030/health")
        )
    if (ROOT / "edge_gateway" / "main.py").exists():
        services.append(
            ("edge-gateway", ROOT, [sys.executable, "-m", "uvicorn", "edge_gateway.main:app", "--host", "127.0.0.1", "--port", "8040"], "http://127.0.0.1:8040/health")
        )

    procs: list[tuple[str, subprocess.Popen[bytes]]] = []
    shutting_down = False

    def shutdown(*_args: object) -> None:
        nonlocal shutting_down
        if shutting_down:
            return
        shutting_down = True
        print("\n[stop] Shutting down Kriyant Enterprise services...")
        for name, proc in reversed(procs):
            if proc.poll() is None:
                print(f"[stop] {name} (pid={proc.pid})")
                proc.terminate()
        deadline = time.time() + 5.0
        while time.time() < deadline and any(p.poll() is None for _, p in procs):
            time.sleep(0.2)
        for _, proc in procs:
            if proc.poll() is None:
                proc.kill()

    signal.signal(signal.SIGINT, shutdown)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, shutdown)

    print("============================================================")
    print(" Kriyant Enterprise Architecture Stack")
    print(f" DB Mode : {'SQLite' if db_url.startswith('sqlite') else 'PostgreSQL'}")
    print(f" Auth    : {'local_dev (KRIYANT_LOCAL_OPEN=1)' if local_open == '1' else 'enterprise'}")
    print("============================================================")

    try:
        for name, cwd, cmd, _health in services:
            print(f"[start] {name}: {' '.join(cmd)}")
            child = env.copy()
            if name in {"backend", "agent-service"}:
                child.setdefault("SARVAM_API_KEY", private.get("SARVAM_API_KEY") or "")
            else:
                child.pop("SARVAM_API_KEY", None)
            procs.append((name, subprocess.Popen(cmd, cwd=cwd, env=child)))

        for name, _cwd, _cmd, health_url in services:
            wait_for(health_url, name)

        print("\nAll available services started. Press Ctrl+C to stop.")
        while not shutting_down:
            for name, proc in procs:
                if proc.poll() is not None:
                    print(f"[exit] {name} exited with code {proc.returncode}")
                    raise SystemExit(proc.returncode or 1)
            time.sleep(1.0)
    except (KeyboardInterrupt, SystemExit):
        pass
    finally:
        shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
