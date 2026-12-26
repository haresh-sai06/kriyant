from asyncio import to_thread
from collections import deque
from contextlib import asynccontextmanager
from threading import Event, Lock, Thread
from time import monotonic

from app import auth
from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.database import SessionLocal, init_db
from app.dependencies import get_sarvam_client as get_sarvam_client
from app.provision import bootstrap_accounts
from app.routes import agent, experience, machine, process, workspace
from app.seed import seed_demo_data
from app.worker import run_worker_loop

@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    if not auth.LOCAL_OPEN:
        with SessionLocal() as db:
            seed_demo_data(db)
            bootstrap_accounts(db)
    if not get_settings().embedded_worker:
        yield
        return
    stop = Event()
    worker = Thread(target=run_worker_loop, args=(stop,), daemon=True)
    worker.start()
    try:
        yield
    finally:
        stop.set()
        await to_thread(worker.join, 5)


settings = get_settings()
app = FastAPI(
    title="Kriyant — Voice-Programmable Factory Memory API",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

live_ai_paths = frozenset({"/api/voice/transcribe-audio", "/api/voice/speak", "/api/rules/draft", "/api/agent/instructions", "/api/handovers"})
live_ai_requests: deque[float] = deque()
live_ai_lock = Lock()


@app.middleware("http")
async def limit_live_ai_requests(request: Request, call_next):
    path = request.url.path.rstrip("/")
    live_request = path in live_ai_paths or (path.startswith("/api/twins/") and path.endswith("/translate"))
    if settings.has_live_sarvam_key and request.method == "POST" and live_request:
        now = monotonic()
        with live_ai_lock:
            while live_ai_requests and now - live_ai_requests[0] >= 3600:
                live_ai_requests.popleft()
            if len(live_ai_requests) >= 60:
                return JSONResponse({"detail": "The shared demo has reached its hourly voice and AI limit."}, status_code=429)
            live_ai_requests.append(now)
    return await call_next(request)

if not auth.LOCAL_OPEN:
    app.include_router(auth.router)
app.include_router(workspace.router)
for domain in (agent, machine, experience, process):
    app.include_router(domain.router, dependencies=[Depends(auth.current_user)])
