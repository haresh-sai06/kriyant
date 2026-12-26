from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ExperienceRecord, Machine, SensorReading


def seed_demo_data(db: Session) -> Machine:
    """Idempotently seed fictional Machine 12, Experience Twin records, and baseline telemetry."""
    machine = db.get(Machine, "M-12")
    if machine is None:
        machine = Machine(
            id="M-12",
            name="Machine 12 — Line B Hydraulic Spindle Press",
            line="Line B — Precision Stamping",
            status="nominal",
            approved_limits_json={
                "vibration_mm_s": {
                    "min": 1.0,
                    "max": 12.0,
                    "default_approved": 7.5,
                    "unit": "mm/s",
                    "label": "Spindle Vibration RMS",
                },
                "temperature_c": {
                    "min": 30.0,
                    "max": 95.0,
                    "default_approved": 78.0,
                    "unit": "C",
                    "label": "Bearing Housing Temperature",
                },
            },
            allowed_actions_json=[
                "notify_maintenance",
                "open_demo_erp_ticket",
                "escalate_shift_handover",
            ],
        )
        db.add(machine)
        db.flush()

    now = datetime.now(timezone.utc)
    records = [
        ExperienceRecord(
            id="EXP-101",
            machine_id="M-12",
            title="Drive-end bearing wear after sustained 8.0+ mm/s vibration",
            summary=(
                "In October, Machine 12 showed sustained vibration above 7.8 mm/s for over 5 minutes "
                "during high-load stamping. Maintenance found a loose drive-end bearing locknut and "
                "re-torqued + re-greased the assembly before shaft scoring occurred."
            ),
            author_name="Suresh Babu (Senior Technician)",
            language_code="en-IN",
            record_type="repair_history",
            consent_granted=True,
            reviewed_by="Meera Nair",
            reviewed_at=now - timedelta(days=28),
            tags_json=["vibration", "vibration_mm_s", "bearing", "spindle", "locknut"],
        ),
        ExperienceRecord(
            id="EXP-102",
            machine_id="M-12",
            title="Transient 45-second vibration spike during die changeover is normal",
            summary=(
                "Brief vibration spikes up to 9.0 mm/s lasting under 90 seconds occur during hydraulic "
                "die clamp seating. Operators should wait for a continuous 5-minute sustained reading "
                "before opening a maintenance ticket."
            ),
            author_name="Ravi Kumar (Line B Operator)",
            language_code="en-IN",
            record_type="reviewed_lesson",
            consent_granted=True,
            reviewed_by="Meera Nair",
            reviewed_at=now - timedelta(days=14),
            tags_json=["vibration", "vibration_mm_s", "spike", "changeover", "false-positive"],
        ),
        ExperienceRecord(
            id="EXP-103",
            machine_id="M-12",
            title="Hydraulic return manifold resonance check for Line B press",
            summary=(
                "When vibration remains above 7.5 mm/s with normal oil temperature, inspect the "
                "return manifold mounting bracket bolts and accumulator pre-charge pressure."
            ),
            author_name="Ananya Deshmukh (Reliability Engineer)",
            language_code="en-IN",
            record_type="repair_history",
            consent_granted=True,
            reviewed_by="Meera Nair",
            reviewed_at=now - timedelta(days=7),
            tags_json=["vibration", "vibration_mm_s", "hydraulic", "manifold", "maintenance"],
        ),
        ExperienceRecord(
            id="EXP-104",
            machine_id="M-12",
            title="Unreviewed operator draft note (excluded from citations)",
            summary=(
                "Personal unverified guess about coolant pump vibration — not reviewed by supervisor "
                "and consent not granted."
            ),
            author_name="Anonymous Draft",
            language_code="en-IN",
            record_type="reviewed_lesson",
            consent_granted=False,
            reviewed_by=None,
            reviewed_at=None,
            tags_json=["vibration", "vibration_mm_s"],
        ),
    ]

    for record in records:
        if db.get(ExperienceRecord, record.id) is None:
            db.add(record)

    existing_readings = db.scalar(
        select(SensorReading.id).where(SensorReading.machine_id == "M-12").limit(1)
    )
    if existing_readings is None:
        baseline = [3.1, 3.3, 3.2, 3.5, 3.4, 3.2]
        start = now - timedelta(seconds=10*(len(baseline)-1))
        for idx, val in enumerate(baseline):
            db.add(
                SensorReading(
                    machine_id="M-12",
                    metric="vibration_mm_s",
                    value=val,
                    recorded_at=start + timedelta(seconds=idx*10),
                    source="simulator",
                )
            )

    db.commit()
    return machine
