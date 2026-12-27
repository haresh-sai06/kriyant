"""Independently deployable API surfaces for the Kriyant prototype."""
from contextlib import asynccontextmanager
from os import environ

import httpx
from app import auth
from fastapi import Depends, APIRouter, FastAPI, HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from app.main import register_v1, lifespan, limit_live_ai_requests, settings
from app.routes import agent, experience, machine, process, workspace


def service_for_path(path: str) -> str | None:
    if path.startswith(("/api/voice/", "/api/agent/", "/api/rules/")):
        return "agent"
    if path.startswith(("/api/simulator/", "/api/worker/")):
        return "machine"
    segments = path.strip("/").split("/")
    if len(segments) >= 4 and segments[:2] == ["api", "twins"]:
        if segments[3] in {"machine", "experience", "process"}:
            return segments[3]
    if path == "/api/handovers":
        return "process"
    return None


def create_service(domain: str, router: APIRouter) -> FastAPI:
    service = FastAPI(title=f"Kriyant {domain.title()} Service")
    service.include_router(router, dependencies=[Depends(auth.current_user)])
    service.middleware("http")(limit_live_ai_requests)
    return service


agent_service = create_service("agent", agent.router)
machine_service = create_service("machine", machine.router)
experience_service = create_service("experience", experience.router)
process_service = create_service("process", process.router)


@asynccontextmanager
async def gateway_lifespan(app: FastAPI):
    async with lifespan(app), httpx.AsyncClient(timeout=95) as upstream:
        app.state.upstream = upstream
        yield


gateway = FastAPI(title="Kriyant API Gateway", lifespan=gateway_lifespan)
if not auth.LOCAL_OPEN:
    gateway.include_router(auth.router)
gateway.include_router(workspace.router)
register_v1(gateway)
gateway.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Demo-User", "Idempotency-Key"],
)


@gateway.api_route("/api/{path:path}", methods=["GET", "POST"], include_in_schema=False)
async def proxy(path: str, request: Request) -> Response:
    auth.check_origin(request)
    endpoint = f"/api/{path}"
    domain = service_for_path(endpoint)
    if domain is None:
        raise HTTPException(status_code=404, detail="API route not found.")
    base_url = environ.get(f"{domain.upper()}_SERVICE_URL")
    if not base_url:
        raise HTTPException(status_code=503, detail=f"The {domain} service has no configured upstream.")
    if "://" not in base_url:
        base_url = f"http://{base_url}"
    try:
        length = request.headers.get("content-length", "")
        if length.isdecimal() and int(length) > 11 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Request exceeds the demo upload limit.")
        headers = {key: request.headers[key] for key in ("content-type", "cookie", "origin") if key in request.headers}
        response = await request.app.state.upstream.request(
            request.method, f"{base_url.rstrip('/')}{endpoint}", params=request.query_params,
            headers=headers, content=await request.body(),
        )
    except httpx.HTTPError as error:
        raise HTTPException(status_code=503, detail=f"The {domain} service is temporarily unavailable.") from error
    return Response(response.content, status_code=response.status_code, media_type=response.headers.get("content-type"))
