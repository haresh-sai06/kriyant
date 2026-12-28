"""Run against a disposable workstation database with the API, simulator and web running."""

import json
import os
import secrets
from pathlib import Path
import tempfile
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect


def check():
    url = "http://127.0.0.1:3000/"
    session = json.load(urlopen("http://127.0.0.1:8000/api/auth/options", timeout=8))
    assert session["registration"] is True
    folder = Path(tempfile.mkdtemp(prefix="kriyant-preview-"))
    print(folder, flush=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome")
        ctx = browser.new_context(viewport=dict(width=1366, height=850))
        ctx.route("https://fonts.**/*", lambda r: r.abort())
        errors = []
        ctx.on("weberror", lambda error: errors.append(str(error.error)))
        page = ctx.new_page()
        page.set_default_timeout(18000)
        accounts = {}

        def snap(name):
            page.screenshot(path=folder / f"{name}.png", full_page=True, timeout=12000)
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")

        def click(label):
            page.get_by_text(label, exact=True).first.click(timeout=12000)

        def register(name):
            email = f"local-{secrets.token_hex(6)}@example.invalid"
            password = secrets.token_urlsafe(20)
            accounts[name] = (email, password)
            page.goto(url, wait_until="domcontentloaded")
            expect(page.get_by_role("button", name="Sign in")).to_be_visible(
                timeout=20000
            )
            assert not page.locator("header").count()
            snap("login")
            click("Create an account")
            page.get_by_label("Full name").fill(name)
            page.get_by_label("Email", exact=True).fill(email)
            page.get_by_label("Password", exact=True).fill(password)
            click("Create account")
            expect(page.get_by_text("Create a workspace")).to_be_visible(timeout=18000)

        def logout():
            page.get_by_label("My account").first.click()
            click("Sign out")
            expect(page.get_by_role("button", name="Sign in")).to_be_visible(
                timeout=18000
            )
            assert not page.locator("header").count()

        def login(name):
            email, password = accounts[name]
            page.get_by_label("Email", exact=True).fill(email)
            page.get_by_label("Password", exact=True).fill(password)
            page.get_by_role("button", name="Sign in").click()
            expect(page.get_by_label("My account").first).to_be_visible(timeout=18000)

        try:
            for domain in ("Manufacturing", "IT infrastructure"):
                register("Reviewer")
                logout()
                register("Owner")
                expect(page.get_by_text("Create a workspace")).to_be_visible(
                    timeout=15000
                )
                click(domain)
                snap(domain + "-setup")
                for k, v in (
                    ("org", domain + " QA"),
                    ("site", "Local QA"),
                    ("line", "Test group"),
                ):
                    page.locator(f'[name="{k}"]').fill(v)
                click("Continue")
                click("Discover assets")
                expect(page.get_by_text("Connect selected")).to_be_visible(
                    timeout=12000
                )
                if domain == "Manufacturing":
                    for box in page.get_by_role("checkbox").all():
                        box.check()
                click("Connect selected")
                expect(page.get_by_text("Receiving")).to_be_visible(timeout=15000)
                expect(page.locator(".kr-chart")).to_be_visible(timeout=14000)
                snap(domain)
                page.get_by_label("Change theme").click()
                page.set_viewport_size(dict(width=390, height=844))
                snap(domain + "-phone")
                page.set_viewport_size(dict(width=1024, height=768))
                snap(domain + "-tablet")
                page.get_by_label("Open terminal", exact=True).click()
                terminal = page.locator(".ent-term-input")
                terminal.fill("doctor")
                terminal.press("Enter")
                expect(
                    page.get_by_text("Local workstation (", exact=False)
                ).to_be_visible(timeout=10000)
                page.get_by_label("Close terminal drawer").click()
                if domain == "Manufacturing" and os.getenv("LIVE_GEOMETRY_TEST") == "1":
                    click("Create 3D model")
                    page.get_by_label("Equipment description").fill(
                        "Industrial hydraulic stamping press with four steel posts, a wide base and a raised platen."
                    )
                    click("Generate preview")
                    expect(page.get_by_text("Attach model to twin")).to_be_visible(
                        timeout=70000
                    )
                    snap("geometry")
                    click("Attach model to twin")
                    expect(page.get_by_text("Replace 3D model")).to_be_visible(
                        timeout=10000
                    )
                click("Create automation")
                page.locator('[name="threshold"]').fill("-1")
                page.locator('[name="seconds"]').fill("4")
                click("Replay & request review")
                expect(
                    page.get_by_text(
                        "Waiting for an independent reviewer.", exact=False
                    )
                ).to_be_visible(timeout=15000)
                click("Add a reviewer")
                page.get_by_label("Account email").fill(accounts["Reviewer"][0])
                page.get_by_label("Workspace role").select_option("supervisor")
                page.get_by_role("button", name="Add member").click()
                expect(page.get_by_text("Member added.", exact=False)).to_be_visible(
                    timeout=10000
                )
                logout()
                login("Reviewer")
                click("Automations")
                click("Approve")
                click("Activate")
                expect(page.get_by_text("Pause")).to_be_visible(timeout=12000)
                page.close()
                time.sleep(10)
                page = ctx.new_page()
                page.goto(url + "?view=incidents", wait_until="domcontentloaded")
                expect(page.get_by_text("Acknowledge", exact=True)).to_have_count(
                    1, timeout=15000
                )
                snap(domain + "-incident")
                click("Acknowledge")
                expect(page.get_by_text("Resolve", exact=True)).to_be_visible()
                click("Handover")
                page.get_by_label("From shift", exact=True).fill("Outgoing")
                page.get_by_label("To shift", exact=True).fill("Incoming")
                page.get_by_label("Handover notes").fill("Check open alerts")
                click("Save Shift Handover")
                expect(
                    page.get_by_text("Check open alerts", exact=True).first
                ).to_be_visible(timeout=12000)
                expect(
                    page.get_by_text("(acknowledged) |", exact=False)
                ).to_be_visible()
                page.goto(url + "?view=incidents", wait_until="domcontentloaded")
                click("Resolve")
                expect(page.get_by_text("resolved", exact=False)).to_be_visible(
                    timeout=10000
                )
                click("Automations")
                click("Pause")
                expect(page.get_by_text("Activate", exact=True)).to_be_visible(
                    timeout=10000
                )
                logout()
                print(domain, "passed", flush=True)
            assert not errors, errors
        except Exception:
            print(ascii(page.locator("body").inner_text()[:1200]), errors, flush=True)
            snap("failure")
            raise
        finally:
            browser.close()


if __name__ == "__main__":
    check()
