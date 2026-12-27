"""Provision a local account without an open registration endpoint."""
from argparse import ArgumentParser
from getpass import getpass
from json import loads
from os import environ

from sqlalchemy import select

from app.auth import hasher
from app.database import SessionLocal, init_db
from app.models import Account


def provision(email: str, name: str, role: str, password: str):
    if role not in {"operator", "supervisor", "technician"} or not 12 <= len(password) <= 256:
        raise ValueError("Choose a valid role and a password of 12 to 256 characters.")
    with SessionLocal() as db:
        db.add(Account(email=email.strip().lower(), name=name, role=role, password_hash=hasher.hash(password)))
        db.commit()


def bootstrap_accounts(db):
    """Seed a new hosted database once. Never replace a changed password on restart."""
    initial = environ.get("INITIAL_ACCOUNTS")
    if not initial or db.scalar(select(Account.email).limit(1)):
        return
    for entry in loads(initial):
        if entry["role"] not in ("operator", "supervisor", "technician") or not entry["password_hash"].startswith("$argon2id$"):
            raise ValueError("Invalid initial account configuration")
        db.add(Account(**entry))
    db.commit()


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("email")
    parser.add_argument("name")
    parser.add_argument("role", choices=["operator", "supervisor"])
    args = parser.parse_args()
    init_db()
    provision(args.email, args.name, args.role, getpass("Password: "))
