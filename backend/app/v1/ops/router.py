"""Operations HTTP routes. Mounted from the handovers router at /v1/ops."""

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.v1.auth import READ_ROLES, Principal, require_roles
from app.v1.errors import V1Error, trace_id
from app.v1.idempotency import IdempotencySlot, idempotency_slot
from app.v1.ops import service
from app.v1.ops.ingest import (
    MAX_BODY_BYTES,
    MAX_EVENTS,
    accept_batch,
    intake_enabled,
    resolve_machine_producer,
)
from app.v1.ops import discovery as discovery_api
from app.v1.ops import analysis as analysis_api
from app.v1.ops import activation as activation_api
from app.v1.ops import forecast as forecast_api
from app.v1.ops import editor as editor_api
from app.v1.ops.schema import (
    AnalysisIn,
    AnalysisRetryIn,
    AnalyzeIn,
    ApproveReviewIn,
    DisableIn,
    LimitDecisionIn,
    LimitReviewIn,
    RejectRevisionIn,
    ReplayRequestIn,
    ReviewRejectIn,
    RevisionIn,
    RollbackIn,
    SubmitReviewIn,
    BindingIn,
    CandidatePatch,
    ConfirmIn,
    ConnectionIn,
    GatewayIdentityIn,
    GatewayReportIn,
    MappingImportIn,
    DiscoveryIn,
    JobIn,
    ProfilePatch,
    ReplayIn,
    ScenarioIn,
    TelemetryBatchIn,
    TopologyIn,
    TopologyPatch,
)
from app.v1.ops import attention as attention_api
from app.v1.ops import machine_view
from app.v1.ops import telemetry
from app.v1.ops import topology as topology_api
from app.v1.store import Actor, IdempotencyKey, User, as_utc, get_v1_db, utcnow
from sqlalchemy import select
from hmac import compare_digest

router = APIRouter(prefix="/ops", tags=["ops"])


def actor_for(principal: Principal, request: Request) -> Actor:
    return Actor(
        user_id=principal.user_id,
        site_id=principal.site_id,
        site_code=principal.site_code,
        line_id=principal.line_id,
        trace_id=trace_id(request),
    )


def _with_request(request: Request, payload: dict, status_code: int = 200) -> JSONResponse:
    response = JSONResponse(status_code=status_code, content=payload)
    response.headers["X-Request-Id"] = trace_id(request)
    source = "v1.ops"
    if isinstance(payload.get("provenance"), dict):
        source = str(payload["provenance"].get("source") or source)
    response.headers["X-Data-Provenance"] = source
    return response


async def _model(request: Request, model):
    try:
        data = await request.json()
    except Exception as exc:
        raise V1Error(422, "validation", "Invalid fields.") from exc
    if not isinstance(data, dict):
        raise V1Error(422, "validation", "Invalid fields.")
    try:
        return model.model_validate(data)
    except ValidationError as exc:
        raise V1Error(422, "validation", "Invalid fields.") from exc


def _commit(db: Session, principal: Principal, slot: IdempotencySlot, status_code: int, payload: dict) -> JSONResponse:
    slot.save(db, principal, status_code, payload)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(
            select(IdempotencyKey).where(
                IdempotencyKey.idem_key == slot.key,
                IdempotencyKey.method == slot.method,
                IdempotencyKey.path == slot.path,
                IdempotencyKey.site_id == principal.site_id,
                IdempotencyKey.user_id == principal.user_id,
            )
        )
        if existing is None or as_utc(existing.expires_at) <= utcnow():
            raise V1Error(409, "conflict", "Request conflicted with a concurrent write.") from None
        if not compare_digest(existing.body_sha256, slot.body_sha256):
            raise V1Error(409, "conflict", "Idempotency-Key was already used with a different request body.")
        body = existing.response_json
        if isinstance(body, str):
            import json

            body = json.loads(body)
        return JSONResponse(status_code=existing.status_code, content=body)
    return JSONResponse(status_code=status_code, content=payload)


def _finish(request: Request, response: JSONResponse) -> JSONResponse:
    response.headers["X-Request-Id"] = trace_id(request)
    source = "v1.ops"
    content_type = response.media_type
    if content_type == "application/json":
        # Header only. Body was already stored for idempotent replay.
        response.headers["X-Data-Provenance"] = source
    return response


@router.get("/context")
def get_context(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    payload = service.build_context(db, principal)
    return _with_request(request, payload)


@router.get("/connections")
def get_connections(
    request: Request,
    cursor: str | None = None,
    limit: int | None = None,
    siteId: str | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    payload = service.list_connections(
        db,
        actor_for(principal, request),
        cursor,
        service.parse_limit(limit),
        siteId,
    )
    return _with_request(request, payload)


@router.post("/connections")
async def post_connection(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, ConnectionIn)
    payload = service.create_connection(db, principal, actor_for(principal, request), body)
    return _finish(request, _commit(db, principal, slot, 201, payload))


@router.get("/studio")
def get_studio_bridge(request: Request, principal: Principal = Depends(require_roles(*READ_ROLES))):
    del principal
    from app.v1.ops.studio import bridge_status

    return _with_request(request, bridge_status())


@router.post("/studio/imports")
async def post_studio_import(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    try:
        data = await request.json()
    except Exception as exc:
        raise V1Error(422, "validation", "Invalid fields.") from exc
    if not isinstance(data, dict):
        raise V1Error(422, "validation", "Invalid fields.")
    from app.v1.ops.studio import import_fixture

    payload = import_fixture(db, principal, actor_for(principal, request), data)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.get("/incidents/{incident_id}/summary")
def get_incident_summary(
    incident_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    from app.v1.ops.studio import incident_summary

    return _with_request(request, incident_summary(db, actor_for(principal, request), incident_id))


@router.get("/adapters")
def get_adapters(request: Request, principal: Principal = Depends(require_roles(*READ_ROLES))):
    from app.v1.ops.gateway import public_catalog

    del principal
    return _with_request(request, public_catalog())


@router.post("/connections/{connection_id}/mapping")
async def post_mapping(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, MappingImportIn)
    from app.v1.ops.gateway import store_mapping
    from app.v1.ops.service import GATEWAY_ROLES, _owned_connection, require_capability

    actor = actor_for(principal, request)
    row = _owned_connection(db, actor, connection_id)
    require_capability(db, principal, actor, GATEWAY_ROLES, "ops.connection.denied")
    if row.kind != "external_gateway":
        raise V1Error(422, "validation", "Mapping import applies to a gateway connection.")
    payload = store_mapping(db, row, [point.model_dump() for point in body.points])
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/connections/{connection_id}/gateway-identity")
async def post_gateway_identity(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, GatewayIdentityIn)
    from app.v1.ops.gateway import issue_identity
    from app.v1.ops.service import GATEWAY_ROLES, _owned_connection, require_capability

    actor = actor_for(principal, request)
    row = _owned_connection(db, actor, connection_id)
    require_capability(db, principal, actor, GATEWAY_ROLES, "ops.connection.denied")
    payload = issue_identity(db, row, expires_in_s=body.expiresInSeconds)
    return _finish(request, _commit(db, principal, slot, 201, payload))


@router.post("/connections/{connection_id}/gateway-identity/rotate")
async def post_gateway_rotate(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, GatewayIdentityIn)
    from app.v1.ops.gateway import rotate_identity
    from app.v1.ops.service import GATEWAY_ROLES, _owned_connection, require_capability

    actor = actor_for(principal, request)
    row = _owned_connection(db, actor, connection_id)
    require_capability(db, principal, actor, GATEWAY_ROLES, "ops.connection.denied")
    payload = rotate_identity(db, row, expires_in_s=body.expiresInSeconds)
    return _finish(request, _commit(db, principal, slot, 201, payload))


@router.post("/connections/{connection_id}/gateway-identity/revoke")
async def post_gateway_revoke(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    from app.v1.ops.gateway import revoke_identity
    from app.v1.ops.service import GATEWAY_ROLES, _owned_connection, require_capability

    actor = actor_for(principal, request)
    row = _owned_connection(db, actor, connection_id)
    require_capability(db, principal, actor, GATEWAY_ROLES, "ops.connection.denied")
    payload = revoke_identity(db, row)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/gateway/reports")
async def post_gateway_report(request: Request, db: Session = Depends(get_v1_db)):
    connection = _producer(request, db)
    body = await _model(request, GatewayReportIn)
    from app.v1.ops.gateway import record_report

    payload = record_report(db, connection, body.model_dump())
    db.commit()
    return _with_request(request, payload)


@router.get("/connections/{connection_id}/diagnostics")
def get_connection_diagnostics(
    connection_id: str,
    request: Request,
    assetId: str | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    from app.v1.ops.diagnostics import connection_diagnostics

    payload = connection_diagnostics(db, actor_for(principal, request), connection_id, asset_id=assetId)
    return _with_request(request, payload)


@router.get("/connections/{connection_id}")
def get_connection(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    payload = service.get_connection(db, actor_for(principal, request), connection_id)
    return _with_request(request, payload)


def _empty_mutation(request: Request, principal: Principal, slot: IdempotencySlot, db: Session, connection_id: str, action):
    if slot.is_replay:
        return _finish(request, slot.replay())
    payload = action(db, principal, actor_for(principal, request), connection_id)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/connections/{connection_id}/test")
async def post_test(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    return _empty_mutation(request, principal, slot, db, connection_id, service.test_connection)


@router.post("/connections/{connection_id}/discover")
async def post_discover_job(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    return _empty_mutation(request, principal, slot, db, connection_id, service.discover_connection)


@router.post("/connections/{connection_id}/pause")
async def post_pause(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    return _empty_mutation(request, principal, slot, db, connection_id, service.pause_connection)


@router.post("/connections/{connection_id}/resume")
async def post_resume(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    return _empty_mutation(request, principal, slot, db, connection_id, service.resume_connection)


@router.post("/connections/{connection_id}/scenario")
async def post_scenario(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, ScenarioIn)
    payload = service.set_connection_scenario(db, principal, actor_for(principal, request), connection_id, body.scenario)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/connections/{connection_id}/replay")
async def post_replay(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, ReplayIn)
    payload = service.replay_connection(db, principal, actor_for(principal, request), connection_id, body.steps)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/connections/{connection_id}/probe")
def post_probe(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    payload = service.probe_connection(db, actor_for(principal, request), connection_id)
    return _with_request(request, payload)


@router.post("/connections/{connection_id}/discovery-runs")
async def post_discovery(
    connection_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, DiscoveryIn)
    payload = service.create_discovery(db, principal, actor_for(principal, request), connection_id, body)
    return _finish(request, _commit(db, principal, slot, 201, payload))


@router.post("/bindings")
async def post_binding(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, BindingIn)
    payload = service.create_binding(db, principal, actor_for(principal, request), body)
    return _finish(request, _commit(db, principal, slot, 201, payload))


@router.get("/topology")
def get_topology(
    request: Request,
    lineId: str | None = None,
    siteId: str | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    actor = actor_for(principal, request)
    service.reject_foreign_site(db, actor, siteId)
    payload = topology_api.get_topology(db, principal, actor, lineId)
    return _with_request(request, payload)


@router.patch("/topology")
async def patch_topology(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, TopologyPatch)
    payload = topology_api.patch_topology(db, principal, actor_for(principal, request), body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/topology-edges")
async def post_topology(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, TopologyIn)
    payload = service.create_topology(db, principal, actor_for(principal, request), body)
    return _finish(request, _commit(db, principal, slot, 201, payload))


@router.get("/jobs")
def get_jobs(
    request: Request,
    cursor: str | None = None,
    limit: int | None = None,
    siteId: str | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    payload = service.list_jobs(
        db,
        actor_for(principal, request),
        cursor,
        service.parse_limit(limit),
        siteId,
    )
    return _with_request(request, payload)


@router.post("/jobs")
async def post_job(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, JobIn)
    payload = service.create_job(db, principal, actor_for(principal, request), body)
    return _finish(request, _commit(db, principal, slot, 201, payload))


def _producer(request: Request, db: Session):
    from app.v1.auth import bearer_token

    token = bearer_token(request)
    if not token:
        raise V1Error(401, "unauthorized", "Invalid identity.")
    persona = db.scalar(select(User).where(User.subject == token))
    if persona is not None:
        raise V1Error(403, "forbidden", "Persona tokens cannot submit machine readings.")
    if not intake_enabled():
        raise V1Error(403, "dependency_offline", "External intake is disabled.")
    if token.startswith("gw1."):
        from app.v1.ops.gateway import resolve_gateway_producer

        return resolve_gateway_producer(db, token)
    return resolve_machine_producer(db, token)


@router.post("/telemetry/batches")
async def post_telemetry_batch(request: Request, db: Session = Depends(get_v1_db)):
    raw = await request.body()
    if len(raw) > MAX_BODY_BYTES:
        raise V1Error(422, "validation", "Batch exceeds the byte limit.")
    connection = _producer(request, db)
    try:
        data = await request.json()
    except Exception as exc:
        raise V1Error(422, "validation", "Invalid fields.") from exc
    if not isinstance(data, dict):
        raise V1Error(422, "validation", "Invalid fields.")
    events = data.get("events")
    if isinstance(events, list) and len(events) > MAX_EVENTS:
        raise V1Error(422, "validation", "Batch exceeds the event limit.")
    try:
        body = TelemetryBatchIn.model_validate(data)
    except ValidationError as exc:
        raise V1Error(422, "validation", "Invalid fields.") from exc
    payload = accept_batch(db, connection.id, body)
    db.commit()
    return _with_request(request, payload)


@router.get("/discoveries/{discovery_id}")
def get_discovery(
    discovery_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    payload = discovery_api.get_discovery(db, actor_for(principal, request), discovery_id)
    return _with_request(request, payload)


@router.patch("/candidates/{candidate_id}")
async def patch_candidate(
    candidate_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, CandidatePatch)
    payload = discovery_api.patch_candidate(db, principal, actor_for(principal, request), candidate_id, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/discoveries/{discovery_id}/confirm")
async def post_confirm(
    discovery_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, ConfirmIn)
    payload = discovery_api.confirm_discovery(db, principal, actor_for(principal, request), discovery_id, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.get("/assets/{asset_id}/profile")
def get_profile(
    asset_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    payload = discovery_api.get_profile(db, actor_for(principal, request), asset_id)
    return _with_request(request, payload)


@router.patch("/assets/{asset_id}/profile")
async def patch_profile(
    asset_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, ProfilePatch)
    payload = discovery_api.patch_profile(db, principal, actor_for(principal, request), asset_id, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/assets/analyze")
async def post_analyze(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, AnalyzeIn)
    payload = discovery_api.analyze_fleet(db, principal, actor_for(principal, request), body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/analyses")
async def post_analysis(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, AnalysisIn)
    payload = analysis_api.start_analysis(db, principal, actor_for(principal, request), body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.get("/analyses/{analysis_id}")
def get_analysis(
    analysis_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, analysis_api.get_analysis(db, actor_for(principal, request), analysis_id))


@router.post("/analyses/{analysis_id}/cancel")
async def post_analysis_cancel(
    analysis_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    payload = analysis_api.cancel_analysis(db, principal, actor_for(principal, request), analysis_id)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/analyses/{analysis_id}/retry")
async def post_analysis_retry(
    analysis_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, AnalysisRetryIn)
    payload = analysis_api.retry_analysis(db, principal, actor_for(principal, request), analysis_id, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.get("/analyses")
def get_analyses(
    request: Request,
    connectionId: str | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(
        request,
        editor_api.list_analyses(db, actor_for(principal, request), connection_id=connectionId),
    )


@router.get("/pipelines")
def get_pipelines(
    request: Request,
    assetId: str | None = None,
    status: str | None = None,
    connectionId: str | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(
        request,
        editor_api.list_pipelines(
            db,
            actor_for(principal, request),
            asset_id=assetId,
            status=status,
            connection_id=connectionId,
        ),
    )


@router.get("/pipelines/{pipeline_id}")
def get_pipeline(
    pipeline_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, editor_api.pipeline_index(db, actor_for(principal, request), pipeline_id))


@router.get("/pipelines/{pipeline_id}/revisions/{revision}")
def get_pipeline_revision(
    pipeline_id: str,
    revision: int,
    request: Request,
    compare: int | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    actor = actor_for(principal, request)
    pipeline = editor_api._pipeline_for(db, actor, pipeline_id)
    row = editor_api._revision(db, actor, pipeline, revision)
    return _with_request(request, editor_api.revision_document(db, actor, pipeline, row, compare=compare))


@router.post("/pipelines/{pipeline_id}/revisions")
async def post_pipeline_revision(
    pipeline_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, RevisionIn)
    payload = editor_api.create_revision(db, principal, actor_for(principal, request), pipeline_id, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/pipelines/{pipeline_id}/revisions/{revision}/reject")
async def post_pipeline_reject(
    pipeline_id: str,
    revision: int,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, RejectRevisionIn)
    payload = editor_api.reject_revision(db, principal, actor_for(principal, request), pipeline_id, revision, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.get("/pipelines/{pipeline_id}/activation")
def get_pipeline_activation(
    pipeline_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, activation_api.activation_state(db, actor_for(principal, request), pipeline_id))


@router.post("/pipelines/{pipeline_id}/revisions/{revision}/replay")
async def post_pipeline_replay(
    pipeline_id: str,
    revision: int,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, ReplayRequestIn)
    payload = activation_api.replay_revision(db, principal, actor_for(principal, request), pipeline_id, revision, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.get("/predictions")
def get_predictions(
    request: Request,
    assetId: str | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, forecast_api.list_predictions(db, actor_for(principal, request), assetId))


@router.get("/attention")
def get_attention(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, attention_api.attention(db, principal))


@router.get("/predictions/{prediction_id}/feedback")
def get_prediction_feedback(
    prediction_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(
        request,
        attention_api.list_feedback(db, actor_for(principal, request), prediction_id),
    )


@router.post("/predictions/{prediction_id}/feedback")
async def post_prediction_feedback(
    prediction_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, attention_api.FeedbackIn)
    payload = attention_api.add_feedback(db, actor_for(principal, request), prediction_id, body)
    return _finish(request, _commit(db, principal, slot, 201, payload))


@router.get("/assets/{asset_id}/predictions")
def get_asset_predictions(
    asset_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, forecast_api.list_predictions(db, actor_for(principal, request), asset_id))


@router.get("/replays/{replay_id}")
def get_ops_replay(
    replay_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, activation_api.get_replay(db, actor_for(principal, request), replay_id))


@router.post("/pipelines/{pipeline_id}/revisions/{revision}/submit")
async def post_pipeline_submit(
    pipeline_id: str,
    revision: int,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, SubmitReviewIn)
    payload = activation_api.submit_revision(db, principal, actor_for(principal, request), pipeline_id, revision, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/pipelines/{pipeline_id}/revisions/{revision}/approve")
async def post_pipeline_approve(
    pipeline_id: str,
    revision: int,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, ApproveReviewIn)
    payload = activation_api.approve_revision(db, principal, actor_for(principal, request), pipeline_id, revision, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/pipelines/{pipeline_id}/revisions/{revision}/review-reject")
async def post_pipeline_review_reject(
    pipeline_id: str,
    revision: int,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, ReviewRejectIn)
    payload = activation_api.reject_review(db, principal, actor_for(principal, request), pipeline_id, revision, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/pipelines/{pipeline_id}/disable")
async def post_pipeline_disable(
    pipeline_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, DisableIn)
    payload = activation_api.disable_pipeline(db, principal, actor_for(principal, request), pipeline_id, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.post("/pipelines/{pipeline_id}/rollback")
async def post_pipeline_rollback(
    pipeline_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, RollbackIn)
    payload = activation_api.rollback_pipeline(db, principal, actor_for(principal, request), pipeline_id, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.get("/deployments/{deployment_id}")
def get_ops_deployment(
    deployment_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, activation_api.get_deployment(db, actor_for(principal, request), deployment_id))


@router.post("/limit-reviews")
async def post_limit_review(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, LimitReviewIn)
    payload = activation_api.create_limit_review(db, principal, actor_for(principal, request), body)
    return _finish(request, _commit(db, principal, slot, 201, payload))


@router.post("/limit-reviews/{review_id}/decision")
async def post_limit_decision(
    review_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return _finish(request, slot.replay())
    body = await _model(request, LimitDecisionIn)
    payload = activation_api.decide_limit(db, principal, actor_for(principal, request), review_id, body)
    return _finish(request, _commit(db, principal, slot, 200, payload))


@router.get("/assets")
def get_assets(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, telemetry.list_assets(db, principal))


@router.get("/assets/{asset_id}")
def get_asset(
    asset_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, telemetry.get_asset(db, principal, asset_id))


@router.get("/assets/{asset_id}/dossier")
def get_asset_dossier(
    asset_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, machine_view.dossier(db, principal, actor_for(principal, request), asset_id))


@router.get("/assets/{asset_id}/series")
def get_series(
    asset_id: str,
    request: Request,
    signalId: str | None = None,
    start: str | None = Query(default=None, alias="from"),
    end: str | None = Query(default=None, alias="to"),
    maxPoints: int | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(
        request,
        telemetry.series(
            db,
            principal,
            asset_id,
            signal_id=signalId,
            start_raw=start,
            end_raw=end,
            max_points=maxPoints,
        ),
    )


@router.get("/snapshot")
def get_snapshot(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return _with_request(request, telemetry.snapshot(db, principal))
