"""Start the signed-in development stack. Run from the repo with the backend venv."""
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import sys
import time
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent
BACKEND = ROOT / "backend"
WEB = ROOT / "frontend"
DATA = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "Kriyant" / "dev-integrated"
USERS = [
    ("meena", "Meena", "operator"), ("shift-lead-a", "Lead A", "supervisor"),
    ("shift-lead-b", "Lead B", "supervisor"), ("ravi", "Ravi", "technician"),
    ("site2-user", "Site 2", "supervisor"),
]


def main():
    DATA.mkdir(parents=True, exist_ok=True)
    accounts = {name.lower().replace(" ", "") + "@kriyant.test": (subject, name, role)
                for subject, name, role in USERS}
    os.environ.update(
        DATABASE_URL="sqlite:///" + (DATA / "studio.db").as_posix(),
        V1_DATABASE_URL="sqlite:///" + (DATA / "ops.db").as_posix(),
        KRIYANT_SUBJECTS=json.dumps({k: v[0] for k, v in accounts.items()}),
        KRIYANT_LOCAL_OPEN="0", EMBEDDED_WORKER="false", INITIAL_ACCOUNTS="",
        CORS_ORIGINS="http://localhost:3022", MOCK_ERP_URL="http://127.0.0.1:8126",
        WORKER_HEARTBEAT=str(DATA / "heartbeat"),
        PYTHONPATH=os.pathsep.join([str(ROOT), str(BACKEND)]),
    )
    sys.path.insert(0, str(BACKEND))
    from app.provision import init_db, provision, Account, SessionLocal
    init_db()
    with SessionLocal() as db:
        for email, (_, name, role) in accounts.items():
            if db.get(Account, email) is None:
                password = secrets.token_urlsafe(16)
                provision(email, name, role, password)
                with (DATA / "demo.txt").open("a", encoding="utf8") as output:
                    print(role, email, password, file=output)
    print("Local account list:", DATA / "demo.txt")
    children = []

    def launch(directory, *args):
        children.append(subprocess.Popen(args, cwd=directory))

    def python(directory, *args):
        launch(directory, sys.executable, "-m", *args)

    try:
        python(BACKEND, "uvicorn", "app.main:app", "--port", "8125")
        python(ROOT / "mock-erp", "uvicorn", "main:app", "--port", "8126")
        for attempt in range(90):
            if any(child.poll() is not None for child in children):
                raise RuntimeError("Could not start API or demo ERP")
            try:
                with urlopen("http://127.0.0.1:8125/api/health", timeout=2):
                    break
            except OSError:
                time.sleep(1)
        else:
            raise RuntimeError("API startup timed out")
        python(BACKEND, "app.worker")
        python(ROOT, "worker.main")
        python(ROOT, "worker.ops_jobs")
        web_env = dict(os.environ, NEXT_PUBLIC_API_BASE_URL="http://localhost:8125",
                       NEXT_PUBLIC_LOCAL_OPEN="0", NEXT_PUBLIC_USE_MOCKS="false")
        children.append(subprocess.Popen([shutil.which("node"), "node_modules/next/dist/bin/next",
                                          "dev", "-H", "localhost", "-p", "3022"], cwd=WEB, env=web_env))
        while all(child.poll() is None for child in children):
            time.sleep(1)
        raise RuntimeError("A development service stopped")
    finally:
        for child in children:
            if child.poll() is None:
                child.terminate()


if __name__ == "__main__":
    main()
