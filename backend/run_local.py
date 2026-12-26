"""Run the local gateway, domain services and worker against backend/.env."""
import os
import subprocess
import sys
import time
import urllib.request

domains = {"agent": 8011, "machine": 8012, "experience": 8013, "process": 8014}
environment = {**os.environ, "EMBEDDED_WORKER": "false", "KRIYANT_LOCAL_OPEN": "1"}
for domain, port in domains.items():
    environment[domain.upper() + "_SERVICE_URL"] = f"http://127.0.0.1:{port}"

processes = []


def start(*args, live=True):
    env = environment.copy()
    if not live:
        env.update(DEMO_MOCK_AI="true", SARVAM_API_KEY="")
    processes.append(subprocess.Popen([sys.executable, "-m", *args], env=env))


if __name__ == "__main__":
    try:
        start("uvicorn", "app.services:gateway", "--port", "8000")
        for _ in range(120):
            if processes[0].poll() is not None:
                raise RuntimeError("Gateway exited during startup")
            try:
                urllib.request.urlopen("http://127.0.0.1:8000/api/health", timeout=1).close()
                break
            except OSError:
                time.sleep(0.25)
        else:
            raise RuntimeError("Gateway startup timed out")
        for domain, port in domains.items():
            start("uvicorn", f"app.services:{domain}_service", "--port", str(port), live=domain != "machine")
        start("app.worker", live=False)
        while all(process.poll() is None for process in processes):
            time.sleep(1)
        raise RuntimeError("A local service stopped unexpectedly")
    except KeyboardInterrupt:
        pass
    finally:
        for process in processes:
            if process.poll() is None:
                process.terminate()
