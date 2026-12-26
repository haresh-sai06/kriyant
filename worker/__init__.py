"""Expose the packaged runtime when launched from the repository root."""
from pathlib import Path

__path__.append(str(Path(__file__).resolve().parents[1] / "backend" / "worker"))
