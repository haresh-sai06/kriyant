"""Site and line RBAC for /v1 routes.

Demo callers present ``Authorization: Bearer <persona>`` or ``X-Demo-User``.
The persona token is the user's subject (meena, ravi, shift-lead-a,
shift-lead-b, site2-user). Site and line come from the active membership,
never from a client-supplied site that the caller does not belong to.
"""

from dataclasses import dataclass

from fastapi import Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.errors import V1Error, trace_id
from app.v1.store import Line, Membership, Site, User, get_v1_db, record_audit

READ_ROLES = frozenset({"operator", "technician", "supervisor", "admin"})
AUDIT_ROLES = frozenset({"supervisor", "admin"})
ASSIGN_ROLES = frozenset({"supervisor", "admin"})


@dataclass(frozen=True)
class Principal:
    user_id: str
    subject: str
    display_name: str
    locale: str
    role: str
    site_id: str
    site_code: str
    line_id: str | None
    line_code: str | None
    membership_id: str


def bearer_token(request: Request) -> str | None:
    header = request.headers.get("authorization")
    if header is None:
        demo = request.headers.get("x-demo-user")
        if demo and demo.strip():
            return demo.strip()
        return None
    scheme, _, rest = header.partition(" ")
    if scheme.lower() != "bearer" or not rest.strip():
        raise V1Error(401, "unauthorized", "Invalid identity.")
    return rest.strip()


def get_principal(request: Request, db: Session = Depends(get_v1_db)) -> Principal:
    from app import auth
    if auth.INTEGRATED:
        from app.database import SessionLocal
        with SessionLocal() as session:
            token = auth.subject(auth.current_user(request, session))
    else:
        token = bearer_token(request)
    if not token:
        raise V1Error(401, "unauthorized", "Invalid identity.")
    rows = db.execute(
        select(User, Membership, Site, Line)
        .join(Membership, Membership.user_id == User.id)
        .join(Site, Site.id == Membership.site_id)
        .outerjoin(Line, Line.id == Membership.line_id)
        .where(User.subject == token, Membership.active.is_(True))
        .order_by(Site.code)
    ).all()
    if not rows:
        raise V1Error(401, "unauthorized", "Invalid identity.")
    requested = request.headers.get("x-site-id")
    if requested and requested.strip():
        wanted = requested.strip()
        rows = [row for row in rows if row[2].id == wanted or row[2].code == wanted]
        if not rows:
            raise V1Error(403, "forbidden", "Action is not permitted.")
    user, membership, site, line = rows[0]
    if line is not None and line.site_id != site.id:
        raise V1Error(403, "forbidden", "Action is not permitted.")
    return Principal(
        user_id=user.id,
        subject=user.subject,
        display_name=user.display_name,
        locale=user.locale,
        role=membership.role,
        site_id=site.id,
        site_code=site.code,
        line_id=line.id if line is not None else None,
        line_code=line.code if line is not None else None,
        membership_id=membership.id,
    )


def require_roles(*roles: str):
    allowed = frozenset(roles)

    def dependency(
        request: Request,
        principal: Principal = Depends(get_principal),
        db: Session = Depends(get_v1_db),
    ) -> Principal:
        if principal.role not in allowed:
            record_audit(
                db,
                site_id=principal.site_id,
                actor_id=principal.user_id,
                action="access.denied",
                resource_id=request.url.path,
                result="denied",
                trace_id=trace_id(request),
            )
            db.commit()
            raise V1Error(403, "forbidden", "Action is not permitted.")
        return principal

    return dependency


# Imported for callers that want the read-role set without rebuilding it.
def role_allows(principal: Principal, roles: frozenset[str]) -> bool:
    return principal.role in roles


__all__ = [
    "ASSIGN_ROLES",
    "AUDIT_ROLES",
    "Principal",
    "READ_ROLES",
    "get_principal",
    "require_roles",
]
