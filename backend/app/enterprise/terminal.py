"""WebSocket interactive terminal endpoint for Local Dev Shell and Enterprise Ops CLI.

Security contract:
- ``local_dev`` mode (``KRIYANT_LOCAL_OPEN=1`` + strictly localhost client/hostname):
  spawns an interactive local shell (``powershell.exe`` on Windows, ``/bin/bash`` or
  ``/bin/zsh`` on POSIX) with real-time stdin/stdout/interrupt streaming.
- ``enterprise`` mode: NEVER spawns an OS shell. Runs an RBAC-gated, audit-logged
  **Kriyant Operations CLI** supporting:
  ``help``, ``status``, ``gateways``, ``connectors``, ``sim inject <asset> <fault>``,
  ``kg impact <asset>``, ``sap status``, ``incidents``, ``clear``.
"""

from __future__ import annotations

import asyncio
import json
import os
import shlex
import subprocess
import sys
import threading
from typing import Any

import httpx
from fastapi import APIRouter, Body, Depends, HTTPException, WebSocket, WebSocketDisconnect
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import SessionLocal, get_db
from app.enterprise.auth import (
    EnterpriseContext,
    _resolve_active_org,
    _resolve_permissions,
    is_local_request,
    operating_mode,
    record_audit,
    require_permission,
    set_rls_org_context,
    verify_jwt_token,
)
from app.enterprise.knowledge_graph import compute_blast_radius
from app.enterprise.models import (
    EdgeGateway,
    EnterpriseIncident,
    KGNode,
    SAPNotification,
    UniversalConnector,
)
from app.enterprise.sap_client import check_sap_health

router = APIRouter(prefix="/v1/enterprise/terminal", tags=["enterprise-terminal"])

CLI_HELP = """Kriyant Operations CLI (Enterprise Safe Mode — OS shell disabled)
Commands:
  help                        Show available commands
  doctor                      Check server platform and permissions
  status                      Fleet & platform subsystem status
  gateways                    List Edge Gateways and offline buffer depth
  connectors                  List configured Universal Connectors
  kg impact <asset_id>        Run Knowledge Graph blast-radius analysis
  sim inject <asset> <fault>  Trigger Machine Simulator fault (e.g. bearing_drift)
  sap status                  Check SAP S/4HANA OData adapter & draft queue
  incidents                   List open incidents for active organisation
  clear                       Clear terminal buffer
"""


def execute_ops_cli_command(db: Session, ctx: EnterpriseContext, raw_command: str) -> dict[str, Any]:
    """Execute one RBAC-gated, audit-logged Kriyant Operations CLI command."""
    cmd = raw_command.strip()
    if not cmd:
        return {"output": "", "action": "noop", "clear": False}

    try:
        tokens = shlex.split(cmd)
    except ValueError:
        tokens = cmd.split()
    if not tokens or len(cmd)>1024:
        return {"output":"Invalid command.", "action":"invalid", "clear":False}
    head = tokens[0].lower()
    if head == "doctor":
        import platform
        local = os.getenv("KRIYANT_WORKSTATION") == "1" and os.getenv("RENDER") != "true"
        target = f"Local workstation ({platform.system()})" if local else "Hosted workspace"
        record_audit(db, ctx, ctx.org_id, "terminal.doctor", "terminal", "cli")
        db.commit()
        return {"output":f"{target} | Signed in as {ctx.role} | Kriyant commands only. Type help.",
                "action":"doctor", "clear":False}

    if head == "clear":
        return {"output": "", "action": "clear", "clear": True}

    if head == "help":
        return {"output": CLI_HELP, "action": "help", "clear": False}

    if head == "status":
        assets = list(db.scalars(select(KGNode).where(KGNode.org_id == ctx.org_id, KGNode.node_type == "asset")).all())
        open_inc = list(db.scalars(select(EnterpriseIncident).where(EnterpriseIncident.org_id == ctx.org_id, EnterpriseIncident.status == "open")).all())
        gws = list(db.scalars(select(EdgeGateway).where(EdgeGateway.org_id == ctx.org_id)).all())
        out = [
            f"Organisation : {ctx.org_id}",
            f"Mode         : {ctx.mode} (role={ctx.role})",
            f"Assets       : {len(assets)} tracked",
            f"Open Alerts  : {len(open_inc)}",
            f"Edge Gateways: {len(gws)} ({sum(1 for g in gws if g.status == 'online')} online)",
            "Safety       : PLC_WRITE_FORBIDDEN | NO_SELF_APPROVAL | ENGINEER_LIMITS",
        ]
        record_audit(db, ctx, ctx.org_id, "terminal.status", "terminal", "cli", details={"cmd": cmd})
        db.commit()
        return {"output": "\n".join(out) + "\n", "action": "status", "clear": False}

    if head == "gateways":
        gws = list(db.scalars(select(EdgeGateway).where(EdgeGateway.org_id == ctx.org_id)).all())
        lines = [f"{g.id:<16} {g.status:<8} buf={g.buffer_depth}/{g.buffer_capacity}  {g.name}" for g in gws]
        record_audit(db, ctx, ctx.org_id, "terminal.gateways", "edge_gateway", "list", details={"cmd": cmd})
        db.commit()
        return {"output": ("\n".join(lines) or "No gateways registered.") + "\n", "action": "gateways", "clear": False}

    if head == "connectors":
        conns = list(db.scalars(select(UniversalConnector).where(UniversalConnector.org_id == ctx.org_id)).all())
        lines = [
            f"{c.id:<18} {c.protocol:<13} {c.mode:<10} ro={c.read_only}  {c.endpoint}"
            for c in conns
        ]
        record_audit(db, ctx, ctx.org_id, "terminal.connectors", "connector", "list", details={"cmd": cmd})
        db.commit()
        return {"output": ("\n".join(lines) or "No connectors configured.") + "\n", "action": "connectors", "clear": False}

    if head == "kg" and len(tokens) >= 3 and tokens[1].lower() == "impact":
        asset_id = tokens[2]
        impact = compute_blast_radius(db, ctx.org_id, asset_id)
        if not impact["found"]:
            return {"output": f"Asset '{asset_id}' not found in org '{ctx.org_id}'.\n", "action": "kg_impact", "clear": False}
        down = ", ".join(a["id"] for a in impact["downstream_assets"]) or "none"
        lines = [
            f"Blast Radius: {impact['asset_label']} ({asset_id})",
            f"  Severity       : {impact['severity'].upper()} (risk={impact['risk_score']}/100)",
            f"  Downstream     : {down}",
            f"  Impacted Orders: {len(impact['impacted_orders'])} (INR {impact['downtime_cost_per_hour_inr']:,.0f}/hr)",
            f"  Spares Checked : {len(impact['spare_parts'])}",
            f"  Lessons Linked : {len(impact['repair_lessons'])}",
        ]
        record_audit(db, ctx, ctx.org_id, "terminal.kg_impact", "kg_node", asset_id, details={"cmd": cmd})
        db.commit()
        return {"output": "\n".join(lines) + "\n", "action": "kg_impact", "clear": False}

    if head == "sim" and len(tokens) >= 4 and tokens[1].lower() == "inject":
        if not ctx.has_permission("simulator:control"):
            record_audit(db, ctx, ctx.org_id, "terminal.sim_inject", "simulator", tokens[2], outcome="denied", details={"cmd": cmd})
            db.commit()
            return {"output": f"PERMISSION DENIED: role '{ctx.role}' lacks 'simulator:control'.\n", "action": "denied", "clear": False}
        asset_id, fault = tokens[2], tokens[3]
        sim_url = os.environ.get("SIMULATOR_URL", "http://127.0.0.1:8030").rstrip("/")
        try:
            with httpx.Client(timeout=2.5) as client:
                r = client.post(f"{sim_url}/faults/inject", json={"asset_id": asset_id, "fault_type": fault})
                msg = f"Simulator response ({r.status_code}): {r.text[:240]}\n"
        except Exception:
            msg = f"Simulator offline at {sim_url}; recorded simulated inject request for {asset_id} ({fault}).\n"
        record_audit(db, ctx, ctx.org_id, "terminal.sim_inject", "simulator", asset_id, details={"fault": fault})
        db.commit()
        return {"output": msg, "action": "sim_inject", "clear": False}

    if head == "sap" and len(tokens) >= 2 and tokens[1].lower() == "status":
        health = check_sap_health(timeout=1.5)
        drafts = list(db.scalars(select(SAPNotification).where(SAPNotification.org_id == ctx.org_id, SAPNotification.status == "draft")).all())
        out = [
            f"SAP Endpoint : {health['endpoint']} ({health['mode']})",
            f"Reachable    : {health['reachable']}",
            f"Draft Notes  : {len(drafts)} pending review",
        ]
        record_audit(db, ctx, ctx.org_id, "terminal.sap_status", "sap", "status", details={"cmd": cmd})
        db.commit()
        return {"output": "\n".join(out) + "\n", "action": "sap_status", "clear": False}

    if head == "incidents":
        incs = list(db.scalars(select(EnterpriseIncident).where(EnterpriseIncident.org_id == ctx.org_id)).all())
        lines = [
            f"{i.id:<16} [{i.severity:<8}] {i.status:<12} {i.asset_id:<14} {i.title}"
            for i in incs[:15]
        ]
        record_audit(db, ctx, ctx.org_id, "terminal.incidents", "incident", "list", details={"cmd": cmd})
        db.commit()
        return {"output": ("\n".join(lines) or "No incidents found.") + "\n", "action": "incidents", "clear": False}

    # Block any attempt to invoke raw shell binaries in enterprise mode
    record_audit(db, ctx, ctx.org_id, "terminal.blocked", "terminal", head, outcome="denied", details={"cmd": cmd})
    db.commit()
    return {
        "output": f"Unknown or disallowed command '{head}' in Enterprise Safe Mode. Type 'help'.\n",
        "action": "blocked",
        "clear": False,
    }


@router.post("/command")
def terminal_command(command: str = Body(embed=True, min_length=1, max_length=1024),
                     ctx: EnterpriseContext = Depends(require_permission("terminal:exec")),
                     db: Session = Depends(get_db)):
    if not ctx.org_id or ctx.auth_method == "local_dev":
        raise HTTPException(403, "Sign in and select a workspace.")
    return execute_ops_cli_command(db,ctx,command)


def _resolve_ws_context(ws: WebSocket, db: Session) -> EnterpriseContext | None:
    mode = operating_mode()
    if mode == "local_dev":
        host = ws.client.host if ws.client else None
        hostname = ws.url.hostname
        if not is_local_request(host, hostname):
            return None
        role_key = ws.query_params.get("role") or ws.headers.get("X-Dev-Role") or "org_admin"
        requested_org = (ws.query_params.get("org_id") or ws.headers.get("X-Org-Id") or "").strip() or None
        org_id, onboarding_required = _resolve_active_org(db, requested_org)
        if org_id:
            set_rls_org_context(db, org_id)
        return EnterpriseContext(
            user_id=f"local:{role_key}",
            name=f"Local {role_key}",
            role=role_key,
            org_id=org_id,
            mode="local_dev",
            permissions=_resolve_permissions(db, org_id, role_key),
            auth_method="local_dev",
            onboarding_required=onboarding_required,
        )

    from app.auth import COOKIE
    if ws.cookies.get(COOKIE):
        from app.enterprise.models import WorkspaceMember
        from app.models import Account, LoginSession
        from app.auth import digest
        from time import time

        member = db.scalar(select(Account).join(LoginSession).where(
            LoginSession.digest == digest(ws.cookies[COOKIE]), LoginSession.expires > int(time())))
        org_id = ws.query_params.get("org_id")
        if not member or not org_id:
            return None
        binding = db.get(WorkspaceMember, (org_id,member.email))
        if not binding:
            return None
        set_rls_org_context(db,org_id)
        return EnterpriseContext(user_id=member.email,name=member.name,role=binding.role,
            org_id=org_id, mode="enterprise",permissions=_resolve_permissions(db,org_id,binding.role),
            auth_method="session_cookie")

    token = None
    if not token:
        auth_h = ws.headers.get("Authorization", "")
        if auth_h.startswith("Bearer "):
            token = auth_h[7:].strip()
    if not token:
        return None
    try:
        claims = verify_jwt_token(token)
    except Exception:
        return None
    org_id = str(claims["org_id"])
    role_key = str(claims.get("role", "operator"))
    set_rls_org_context(db, org_id)
    return EnterpriseContext(
        user_id=str(claims["sub"]),
        name=str(claims.get("name") or claims["sub"]),
        role=role_key,
        org_id=org_id,
        mode="enterprise",
        permissions=_resolve_permissions(db, org_id, role_key),
        auth_method="jwt",
    )


def _pick_local_shell() -> list[str]:
    if sys.platform.startswith("win"):
        return ["powershell.exe", "-NoLogo", "-NoProfile", "-Command", "-"]
    for candidate in ("/bin/bash", "/bin/zsh", "/bin/sh"):
        if os.path.exists(candidate):
            return [candidate]
    return ["/bin/sh"]


@router.websocket("/ws")
async def terminal_ws(ws: WebSocket) -> None:
    from app.config import get_settings
    if ws.headers.get("origin") not in get_settings().cors_origin_list:
        await ws.close(code=1008)
        return
    await ws.accept()
    with SessionLocal() as db:
        ctx = _resolve_ws_context(ws, db)
    if ctx is None or not ctx.org_id or not ctx.has_permission("terminal:exec"):
        await ws.send_json({"type": "error", "data": "Unauthorized terminal session."})
        await ws.close(code=1008)
        return

    # Optional explicit mode override for ops CLI even in local_dev (never escalates enterprise -> shell!)
    force_cli = ws.query_params.get("mode") == "cli"
    use_shell = ctx.mode == "local_dev" and not force_cli and os.getenv("KRIYANT_DEV_SHELL") == "1"

    if not use_shell:
        await ws.send_json(
            {
                "type": "banner",
                "mode": "enterprise_cli",
                "org_id": ctx.org_id,
                "role": ctx.role,
                "data": f"Kriyant Ops CLI connected ({ctx.org_id} | role={ctx.role}). Type 'help'.\n",
            }
        )
        try:
            while True:
                raw = await ws.receive_text()
                try:
                    msg = json.loads(raw)
                    cmd = str(msg.get("data", msg.get("command", "")))
                except Exception:
                    cmd = raw
                with SessionLocal() as db:
                    current = _resolve_ws_context(ws, db)
                    if not current or current.org_id != ctx.org_id or not current.has_permission("terminal:exec"):
                        await ws.close(code=1008)
                        return
                    res = execute_ops_cli_command(db, current, cmd)
                if res["clear"]:
                    await ws.send_json({"type": "clear"})
                else:
                    await ws.send_json({"type": "output", "data": res["output"], "action": res["action"]})
                await ws.send_json({"type": "prompt", "data": f"kriyant:{ctx.org_id}> "})
        except WebSocketDisconnect:
            return

    # Local dev interactive OS shell (localhost only)
    shell_cmd = _pick_local_shell()
    await ws.send_json(
        {
            "type": "banner",
            "mode": "local_shell",
            "org_id": ctx.org_id,
            "role": ctx.role,
            "data": f"Local Dev Shell attached ({' '.join(shell_cmd)}). Ctrl+C interrupts active command.\n",
        }
    )
    proc = subprocess.Popen(
        shell_cmd,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    loop = asyncio.get_running_loop()
    stop_event = threading.Event()

    def reader() -> None:
        assert proc.stdout is not None
        try:
            for line in iter(proc.stdout.readline, ""):
                if stop_event.is_set():
                    break
                asyncio.run_coroutine_threadsafe(
                    ws.send_json({"type": "output", "data": line}),
                    loop,
                )
        except Exception:
            pass

    t = threading.Thread(target=reader, daemon=True)
    t.start()
    try:
        while True:
            raw = await ws.receive_text()
            msg_type = "input"
            data = raw
            try:
                parsed = json.loads(raw)
                msg_type = parsed.get("type", "input")
                data = str(parsed.get("data", ""))
            except Exception:
                pass
            if msg_type == "interrupt" or data == "\x03":
                # Terminate & respawn cleanly on interrupt for cross-platform reliability
                proc.terminate()
                try:
                    proc.wait(timeout=1.5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                await ws.send_json({"type": "output", "data": "\n^C (session interrupted)\n"})
                break
            if proc.stdin and proc.poll() is None:
                data = data.replace("\r\n", "\n").replace("\r", "\n")
                if not data.endswith("\n"):
                    data += "\n"
                proc.stdin.write(data)
                proc.stdin.flush()
    except WebSocketDisconnect:
        pass
    finally:
        stop_event.set()
        if proc.poll() is None:
            proc.terminate()
