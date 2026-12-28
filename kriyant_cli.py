"""Interactive Kriyant command client. Run from PowerShell, zsh, bash or another shell."""

import argparse
from getpass import getpass
import platform
from urllib.parse import urlsplit

import httpx


def safe_output(value):
    return "".join(c for c in str(value) if c.isprintable() or c == "\n")


def run(client, email, password, workspace, ask=input):
    login = client.post("/api/auth/login", json={"email": email, "password": password})
    login.raise_for_status()
    try:
        orgs = (
            client.get("/v1/enterprise/orgs").raise_for_status().json()["organisations"]
        )
        if not orgs:
            raise ValueError("Create or join a workspace in the browser first.")
        if not workspace and len(orgs) > 1:
            for org in orgs:
                print(safe_output(org["name"]), org["id"])
            workspace = ask("Workspace ID: ").strip()
        org = (
            next((o for o in orgs if o["id"] == workspace), None)
            if workspace
            else orgs[0]
        )
        if not org:
            raise ValueError("Unknown workspace ID.")
        print(
            safe_output(org["name"]),
            "|",
            platform.system(),
            "| Type help for commands, exit to disconnect.",
        )
        while True:
            line = ask("kriyant> ").strip()
            if line in ("exit", "quit"):
                break
            if not line:
                continue
            result = (
                client.post(
                    "/v1/enterprise/terminal/command",
                    json={"command": line},
                    headers={"X-Org-Id": org["id"]},
                )
                .raise_for_status()
                .json()
            )
            print("\n" * 30 if result["clear"] else safe_output(result["output"]))
    finally:
        client.post("/api/auth/logout").raise_for_status()


def main():
    parser = argparse.ArgumentParser(
        description="Use Kriyant operations from your own terminal."
    )
    parser.add_argument("--server", default="http://127.0.0.1:8000")
    parser.add_argument("--workspace")
    options = parser.parse_args()
    url = urlsplit(options.server)
    if url.scheme != "https" and not (
        url.scheme == "http" and url.hostname in ("127.0.0.1", "localhost", "::1")
    ):
        parser.error("Use HTTPS or a local loopback server.")
    print("Signing in to", safe_output(options.server))
    with httpx.Client(base_url=options.server, timeout=12, trust_env=False) as client:
        try:
            run(
                client,
                input("Email: ").strip(),
                getpass("Password: "),
                options.workspace,
            )
        except (EOFError, KeyboardInterrupt):
            print("Disconnected.")
        except httpx.HTTPStatusError as e:
            raise SystemExit(
                f"Server returned {e.response.status_code}. Check your account and terminal permission."
            ) from None
        except (httpx.RequestError, ValueError) as e:
            raise SystemExit(safe_output(e)) from None


if __name__ == "__main__":
    main()
