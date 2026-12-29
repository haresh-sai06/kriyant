"""Dual-mode enterprise auth, data-driven RBAC, RLS helper, and safety invariants.

Modes:
- ``local_dev``: active when ``KRIYANT_LOCAL_OPEN=1`` (and not hosted). Strictly
  enforces localhost client/hostname, honors ``X-Dev-Role`` and ``X-Org-Id`` headers
  for instant role and tenant switching during local development.
- ``enterprise``: requires a valid Argon2 session cookie (``kriyant_session`` /
  ``kriyant_dev_session``) or signed Bearer JWT. Enforces strict ``org_id`` isolation.

Empty-DB Contract:
- When the ``organisations`` table is empty, ``get_enterprise_context`` returns
  ``org_id=""`` and ``onboarding_required=True`` without inventing any fake org ID.
- When ``X-Org-Id`` is explicitly supplied, it is honored strictly without silently
  falling back to a different organisation.

Platform safety invariants are immutable and cannot be overridden by any org role
or approval policy.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import time
from dataclasses import dataclass, field
from typing import Any

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.database import get_db
from app.enterprise.models import (
    ApprovalPolicy,
    EnterpriseAuditLog,
    OrgRole,
    Organisation,
    WorkspaceMember,
    new_id,
)
from app.models import Account, LoginSession

# Canonical colon-delimited permission keys shared across Backend & UI
CANONICAL_PERMISSIONS: list[str] = [
    "org:manage",
    "hierarchy:write",
    "twins:read",
    "twins:write",
    "connectors:manage",
    "workflows:create",
    "workflows:approve",
    "incidents:manage",
    "handovers:create",
    "inventory:manage",
    "audit:read",
    "terminal:exec",
]

# Backward-compatible aliases mapping legacy/internal checks to canonical keys
_PERMISSION_ALIASES: dict[str, tuple[str, ...]] = {
    "governance:write": ("org:manage",),
    "org:manage": ("governance:write",),
    "org:read": ("twins:read", "org:manage"),
    "graph:read": ("twins:read",),
    "graph:write": ("twins:write", "hierarchy:write"),
    "connectors:read": ("connectors:manage", "twins:read"),
    "connectors:write": ("connectors:manage",),
    "experience:read": ("twins:read",),
    "experience:write": ("twins:write",),
    "experience:review": ("workflows:approve", "org:manage"),
    "workflows:read": ("twins:read", "workflows:create"),
    "workflows:write": ("workflows:create",),
    "workflows:activate": ("workflows:approve",),
    "incidents:read": ("incidents:manage", "twins:read"),
    "incidents:write": ("incidents:manage",),
    "handovers:read": ("handovers:create", "twins:read"),
    "handovers:write": ("handovers:create",),
    "inventory:read": ("inventory:manage", "twins:read"),
    "sap:read": ("inventory:manage", "incidents:manage", "twins:read"),
    "sap:write": ("inventory:manage", "incidents:manage"),
    "intelligence:read": ("twins:read",),
    "simulator:control": ("twins:write", "incidents:manage"),
    "terminal:ops": ("terminal:exec",),
    "ai:use": ("twins:read", "workflows:create"),
}

# Non-overridable platform safety invariants
SAFETY_INVARIANTS: dict[str, bool] = {
    "ai_cannot_self_approve": True,
    "ai_cannot_invent_limits": True,
    "plc_write_forbidden": True,
}

SAFETY_INVARIANT_DESCRIPTIONS: list[dict[str, Any]] = [
    {
        "key": "ai_cannot_self_approve",
        "enforced": True,
        "locked": True,
        "title": "AI Cannot Self-Approve",
        "description": "Workflows, limits, and rules proposed by AI require independent human approval. Authors cannot approve their own changes.",
    },
    {
        "key": "ai_cannot_invent_limits",
        "enforced": True,
        "locked": True,
        "title": "AI Cannot Invent Operating Limits",
        "description": "Operating thresholds must come from approved engineering specifications or human-verified records, never hallucinated defaults.",
    },
    {
        "key": "plc_write_forbidden",
        "enforced": True,
        "locked": True,
        "title": "PLC Write Forbidden (Read-Only OT)",
        "description": "All Edge Gateway connectors and AI agents operate strictly read-only against PLCs, SCADA, and industrial controllers.",
    },
]

LOCALHOST_HOSTS = frozenset({"127.0.0.1", "::1"})
LOCALHOST_NAMES = frozenset({"localhost", "127.0.0.1", "::1"})


_process_secret = os.urandom(32)


def _jwt_secret() -> bytes:
    configured = os.environ.get("KRIYANT_JWT_SECRET")
    return configured.encode("utf-8") if configured else _process_secret


def operating_mode() -> str:
    hosted = os.environ.get("RENDER") == "true"
    if not hosted and os.environ.get("KRIYANT_LOCAL_OPEN") == "1":
        return "local_dev"
    return "enterprise"


def is_local_request(host: str | None, hostname: str | None) -> bool:
    return (host or "") in LOCALHOST_HOSTS and (hostname or "") in LOCALHOST_NAMES


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * ((4 - len(data) % 4) % 4)
    return base64.urlsafe_b64decode((data + pad).encode("ascii"))


def create_jwt_token(
    subject: str,
    org_id: str,
    role: str,
    name: str = "",
    expires_in: int = 8 * 3600,
) -> str:
    """Create a pure-Python HS256 JWT token."""
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": subject,
        "org_id": org_id,
        "role": role,
        "name": name or subject,
        "iat": int(time.time()),
        "exp": int(time.time()) + expires_in,
    }
    signing_input = (
        f"{_b64url_encode(json.dumps(header, separators=(',', ':')).encode())}."
        f"{_b64url_encode(json.dumps(payload, separators=(',', ':')).encode())}"
    )
    sig = hmac.new(_jwt_secret(), signing_input.encode("ascii"), hashlib.sha256).digest()
    return f"{signing_input}.{_b64url_encode(sig)}"


def verify_jwt_token(token: str) -> dict[str, Any]:
    parts = token.split(".")
    if len(parts) != 3:
        raise HTTPException(status_code=401, detail="Malformed bearer token.")
    signing_input = f"{parts[0]}.{parts[1]}"
    expected = _b64url_encode(
        hmac.new(_jwt_secret(), signing_input.encode("ascii"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(parts[2], expected):
        raise HTTPException(status_code=401, detail="Invalid bearer token signature.")
    try:
        payload = json.loads(_b64url_decode(parts[1]).decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Invalid bearer token payload.") from exc
    if int(payload.get("exp", 0)) < int(time.time()):
        raise HTTPException(status_code=401, detail="Bearer token has expired.")
    if not payload.get("sub") or not payload.get("org_id"):
        raise HTTPException(status_code=401, detail="Bearer token missing required claims.")
    return payload


@dataclass
class EnterpriseContext:
    user_id: str
    name: str
    role: str
    org_id: str
    mode: str
    permissions: set[str] = field(default_factory=set)
    auth_method: str = "local_dev"
    onboarding_required: bool = False

    def has_permission(self, permission: str) -> bool:
        if "*" in self.permissions:
            return True
        if permission in self.permissions:
            return True
        for alias in _PERMISSION_ALIASES.get(permission, ()):
            if alias in self.permissions:
                return True
        return False


def set_rls_org_context(db: Session, org_id: str) -> None:
    """Apply PostgreSQL Row-Level Security tenant context when running on Postgres."""
    if not org_id:
        return
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        db.execute(text("SELECT set_config('app.current_org_id', :org_id, true)"), {"org_id": org_id})


def _resolve_permissions(db: Session, org_id: str, role_key: str) -> set[str]:
    if not org_id:
        # Clean zero-seed boot: allow local setup/onboarding before first org exists
        return {"*"} if role_key == "org_admin" else {"org:manage", "twins:read"}
    role = db.scalar(
        select(OrgRole).where(OrgRole.org_id == org_id, OrgRole.role_key == role_key)
    )
    if role is not None:
        return set(role.permissions_json or [])
    return set()


def _resolve_active_org(db: Session, requested_org_id: str | None) -> tuple[str, bool]:
    """Resolve active organisation strictly without inventing fake default IDs.

    Returns ``(org_id, onboarding_required)``.
    """
    any_org = db.scalar(select(Organisation).order_by(Organisation.created_at.asc()).limit(1))
    if any_org is None:
        return "", True
    if requested_org_id:
        # Honor explicit X-Org-Id strictly — never silently fall back to another org
        return requested_org_id, False
    return any_org.id, False


def get_enterprise_context(
    request: Request,
    db: Session = Depends(get_db),
) -> EnterpriseContext:
    from app import public_demo
    from app.auth import COOKIE
    if public_demo.active.get():
        demo_org = "org-chennai-auto"
        requested = (request.headers.get("X-Org-Id") or "").strip()
        if requested and requested != demo_org:
            raise HTTPException(status_code=403, detail="Demo workspace only.")
        return EnterpriseContext(
            user_id="demo", name=public_demo.display_name(request.cookies.get(COOKIE)), role="operator", org_id=demo_org,
            mode="enterprise", permissions={"twins:read", "twins:write", "simulator:control", "experience:write"}, auth_method="public_demo",
        )
    mode = operating_mode()
    if mode == "local_dev":
        host = request.client.host if request.client else None
        hostname = request.url.hostname
        if not is_local_request(host, hostname):
            raise HTTPException(status_code=403, detail="Local dev mode allows localhost requests only.")
        role_key = (request.headers.get("X-Dev-Role") or "org_admin").strip()
        requested_org = (request.headers.get("X-Org-Id") or "").strip() or None
        org_id, onboarding_required = _resolve_active_org(db, requested_org)
        if org_id:
            set_rls_org_context(db, org_id)
        perms = _resolve_permissions(db, org_id, role_key)
        return EnterpriseContext(
            user_id=f"local:{role_key}",
            name=f"Local {role_key.replace('_', ' ').title()}",
            role=role_key,
            org_id=org_id,
            mode="local_dev",
            permissions=perms,
            auth_method="local_dev",
            onboarding_required=onboarding_required,
        )

    # Enterprise mode: check Bearer JWT first, then Argon2 session cookie
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[len("Bearer ") :].strip()
        claims = verify_jwt_token(token)
        org_id = str(claims["org_id"])
        header_org = (request.headers.get("X-Org-Id") or "").strip()
        if header_org and header_org != org_id:
            raise HTTPException(status_code=403, detail="Cross-tenant access denied.")
        role_key = str(claims.get("role", "operator"))
        set_rls_org_context(db, org_id)
        perms = _resolve_permissions(db, org_id, role_key)
        return EnterpriseContext(
            user_id=str(claims["sub"]),
            name=str(claims.get("name") or claims["sub"]),
            role=role_key,
            org_id=org_id,
            mode="enterprise",
            permissions=perms,
            auth_method="jwt",
            onboarding_required=False,
        )

    from app.auth import check_origin
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        check_origin(request)
    cookie_token = request.cookies.get(COOKIE)
    if cookie_token:
        digest = hashlib.sha256(cookie_token.encode()).hexdigest()
        account = db.scalar(
            select(Account)
            .join(LoginSession)
            .where(LoginSession.digest == digest, LoginSession.expires > int(time.time()))
        )
        if account:
            # Cookie identities have no implicit access to any existing tenant.
            header = (request.headers.get("X-Org-Id") or "").strip()
            query = select(WorkspaceMember).where(WorkspaceMember.email == account.email)
            if header:
                query = query.where(WorkspaceMember.org_id == header)
            membership = db.scalar(query.order_by(WorkspaceMember.org_id))
            if not membership and header:
                raise HTTPException(403, "Workspace membership required.")
            org_id = membership.org_id if membership else ""
            onboarding_required = membership is None
            role_key = membership.role if membership else account.role
            if org_id:
                set_rls_org_context(db, org_id)
            perms = _resolve_permissions(db, org_id, role_key)
            return EnterpriseContext(
                user_id=account.email,
                name=account.name,
                role=role_key,
                org_id=org_id,
                mode="enterprise",
                permissions=perms,
                auth_method="session_cookie",
                onboarding_required=onboarding_required,
            )

    raise HTTPException(status_code=401, detail="Enterprise authentication required.")


def require_permission(permission: str):
    """FastAPI dependency checking data-driven permission from ``org_roles``."""

    def _checker(ctx: EnterpriseContext = Depends(get_enterprise_context)) -> EnterpriseContext:
        if not ctx.has_permission(permission):
            raise HTTPException(
                status_code=403,
                detail=f"Role '{ctx.role}' lacks required permission '{permission}'.",
            )
        return ctx

    return _checker


def assert_safety_invariants(payload: dict[str, Any]) -> None:
    """Reject any attempt to disable immutable platform safety invariants."""
    for key, required_val in SAFETY_INVARIANTS.items():
        if key in payload and payload[key] is not required_val:
            raise HTTPException(
                status_code=403,
                detail=f"Safety invariant '{key}' is immutable and cannot be disabled.",
            )
    if payload.get("plc_write") or payload.get("write_enabled") or payload.get("command_type") == "plc_write":
        raise HTTPException(
            status_code=403,
            detail="Safety invariant 'plc_write_forbidden': PLC write operations are permanently blocked.",
        )


def check_approval_policy(
    db: Session,
    org_id: str,
    resource_type: str,
    approver_id: str,
    approver_role: str,
    author_id: str,
    simulation_passed: bool | None = None,
) -> ApprovalPolicy | None:
    """Enforce data-driven approval policy plus immutable non-self-approval invariant."""
    policy = db.scalar(
        select(ApprovalPolicy).where(
            ApprovalPolicy.org_id == org_id,
            ApprovalPolicy.resource_type == resource_type,
            ApprovalPolicy.enabled.is_(True),
        )
    )
    # Immutable invariant: author or AI can NEVER self-approve
    if approver_id == author_id or approver_id.startswith("ai:") or approver_role == "ai_agent":
        raise HTTPException(
            status_code=403,
            detail="Safety invariant 'ai_cannot_self_approve': author or AI agent cannot self-approve.",
        )
    if policy is not None:
        if policy.required_roles_json and approver_role not in policy.required_roles_json:
            raise HTTPException(
                status_code=403,
                detail=f"Approval policy '{policy.name}' requires one of roles: {policy.required_roles_json}.",
            )
        if policy.require_simulation and simulation_passed is False:
            raise HTTPException(
                status_code=409,
                detail=f"Approval policy '{policy.name}' requires a passing simulation before approval.",
            )
    return policy


def record_audit(
    db: Session,
    ctx: EnterpriseContext | None,
    org_id: str,
    action: str,
    resource_type: str,
    resource_id: str,
    outcome: str = "allowed",
    details: dict[str, Any] | None = None,
    actor: str | None = None,
    role: str | None = None,
) -> EnterpriseAuditLog:
    entry = EnterpriseAuditLog(
        id=new_id("aud"),
        org_id=org_id,
        actor=actor or (ctx.user_id if ctx else "system"),
        role=role or (ctx.role if ctx else "system"),
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        outcome=outcome,
        details_json=details or {},
    )
    db.add(entry)
    return entry
