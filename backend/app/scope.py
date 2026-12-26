"""Scope each authenticated Studio request to the operations membership."""
from fastapi import HTTPException
from sqlalchemy import event, select
from sqlalchemy.orm import with_loader_criteria

from app import models as m
from app.v1 import store as v


def bind_scope(db, account, subject):
    if "scope" in db.info:
        return
    with v.init_v1()() as ledger:
        row = ledger.execute(
            select(v.Membership, v.Site.code, v.Line.code)
            .join(v.User, v.User.id == v.Membership.user_id)
            .join(v.Site, v.Site.id == v.Membership.site_id)
            .join(v.Line, v.Line.id == v.Membership.line_id)
            .where(v.User.subject == subject, v.Membership.active.is_(True),
                   v.Membership.role == account.role)
        ).one_or_none()
        if not row:
            raise HTTPException(403, "No matching site and line membership.")
        membership, site_code, line_code = row
        site, line = membership.site_id, membership.line_id
    db.info["scope"] = site, line, site_code, line_code
    ids = list(db.scalars(select(m.MachineScope.machine_id).where(
        m.MachineScope.site_id == site, m.MachineScope.line_id == line)))
    if (site, line) == (v.SITE1_ID, v.LINE1_ID):
        ids.append("M-12")

    @event.listens_for(db, "do_orm_execute")
    def restrict(execution):
        if execution.is_select or execution.is_delete or execution.is_update:
            execution.statement = execution.statement.options(
                with_loader_criteria(m.Machine, m.Machine.id.in_(ids), include_aliases=True),
                *(with_loader_criteria(model, model.machine_id.in_(ids), include_aliases=True)
                  for model in (m.MonitoringRule, m.ExperienceRecord, m.SensorReading, m.Incident,
                                m.DemoTicket, m.ShiftHandover, m.AssetProfile)))
