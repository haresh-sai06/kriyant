"""Error envelope for /v1 routes. Member 1 keeps FastAPI's default shape."""

from uuid import uuid4

from fastapi import Request
from fastapi.responses import JSONResponse


class V1Error(Exception):
    def __init__(self, status_code: int, code: str, message: str, details: dict | None = None):
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details
        super().__init__(message)


def trace_id(request: Request) -> str:
    current = getattr(request.state, "trace_id", None)
    if current:
        return current
    incoming = request.headers.get("x-trace-id") or request.headers.get("x-request-id")
    value = incoming.strip() if incoming and incoming.strip() else str(uuid4())
    request.state.trace_id = value
    return value


def v1_error_response(request: Request, exc: V1Error) -> JSONResponse:
    content = {"code": exc.code, "message": exc.message, "traceId": trace_id(request)}
    if getattr(exc, "details", None):
        content["details"] = exc.details
    return JSONResponse(status_code=exc.status_code, content=content)
