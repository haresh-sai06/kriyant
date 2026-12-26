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
        if set(rows.fieldnames or []) != set(TelemetryEvent.model_fields) | {"machine_id"}:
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
    with httpx.Client(base_url="http://127.0.0.1:8000", trust_env=False, timeout=20) as api:
        print(import_log(api, args.csv, args.machine_id))
