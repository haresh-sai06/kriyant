"""Read a completed historian export without writing to the equipment or source file."""
import argparse
import csv
from pathlib import Path

import httpx

from app.schemas import TelemetryEvent


def import_log(client, path: Path, machine_id: str):
    fleet = client.get("/api/workspace/fleet")
    fleet.raise_for_status()
    asset = next((a for a in fleet.json() if a["id"] == machine_id), None)
    if not asset or asset["source"] != "gateway":
        raise ValueError("Select a registered gateway asset.")
    accepted = duplicates = 0
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.DictReader(stream)
        columns = set(TelemetryEvent.model_fields) | {"machine_id"}
        if set(rows.fieldnames or []) not in (columns, columns - {"quality"}):
            raise ValueError("Unexpected CSV columns.")
        for row in rows:
            if row.pop("machine_id") != machine_id:
                raise ValueError(f"Wrong asset on line {rows.line_num}.")
            event = TelemetryEvent.model_validate(row)
            response = client.post(f"/api/twins/{machine_id}/machine/samples",
                                   json=event.model_dump(mode="json"))
            response.raise_for_status()
            if response.json()["duplicate"]:
                duplicates += 1
            else:
                accepted += 1
    return {"accepted": accepted, "duplicates": duplicates}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("machine_id")
    parser.add_argument("csv", type=Path)
    args = parser.parse_args()
    import os
    from getpass import getpass
    port = int(os.environ.get("KRIYANT_API_PORT", "8000"))
    with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False, timeout=20) as api:
        if email := os.environ.get("KRIYANT_IMPORT_EMAIL"):
            api.post("/api/auth/login", json={"email": email, "password": getpass()}).raise_for_status()
        print(import_log(api, args.csv, args.machine_id))
