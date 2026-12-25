"""Provision a local account without an open registration endpoint."""
from argparse import ArgumentParser
from getpass import getpass

from app.auth import hasher
from app.database import SessionLocal, init_db
from app.models import Account


def provision(email: str, name: str, role: str, password: str):
    if role not in {"operator", "supervisor"} or not 12 <= len(password) <= 256:
        raise ValueError("Choose a valid role and a password of 12 to 256 characters.")
    with SessionLocal() as db:
        db.add(Account(email=email.strip().lower(), name=name, role=role, password_hash=hasher.hash(password)))
        db.commit()


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("email")
    parser.add_argument("name")
    parser.add_argument("role", choices=["operator", "supervisor"])
    args = parser.parse_args()
    init_db()
    provision(args.email, args.name, args.role, getpass("Password: "))
