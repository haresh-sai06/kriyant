"""Kriyant Isolated Agent / AI Microservice (FastAPI on port 8020).

Completely isolated from the Core Platform API and deterministic monitoring worker
so AI outages never interrupt factory monitoring.
"""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from agent_service import __version__
from agent_service.orchestrator import AgentOrchestrator
from agent_service.sarvam import SUPPORTED_LANGUAGES, SarvamUnifiedClient

app = FastAPI(
    title="Kriyant Agent & AI Service",
    version=__version__,
    description=(
        "Isolated 15-agent orchestrator, unified Sarvam AI gateway (Saaras, Bulbul, "
        "Translate, Sarvam 105B, Token Factory, Document Intelligence), and multilingual "
        "voice-to-DAG workflow compiler with non-overridable governance guardrails."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

sarvam_client = SarvamUnifiedClient()
orchestrator = AgentOrchestrator(sarvam_client=sarvam_client)


# ---- Request Schemas ----
class VoiceCommandRequest(BaseModel):
    transcript: str | None = None
    language_code: str = "en-IN"
    asset_id: str | None = None
    auto_approve: bool = False
    requested_status: str | None = None
    speak_readback: bool = True


class AdaptProposeRequest(BaseModel):
    industry: str = "automotive"
    plant_name: str | None = None
    equipment: list[Any] = Field(default_factory=list)
    protocol: str = "opc_ua"


class DiagnoseRequest(BaseModel):
    asset_id: str = "M-12"
    signal: str = "vibration_mm_s"
    symptom: str | None = None
    current_value: float | None = None
    citations: list[dict[str, Any]] = Field(default_factory=list)
    language_code: str = "en-IN"


class HandoverBriefRequest(BaseModel):
    asset_id: str = "M-12"
    asset_name: str = "Machine 12"
    from_shift: str = "Shift A"
    to_shift: str = "Shift B"
    outgoing_owner: str = "Arun Kumar"
    incoming_owner: str = "Priya Nair"
    language_code: str = "ta-IN"
    incidents: list[dict[str, Any]] = Field(default_factory=list)
    tickets: list[dict[str, Any]] = Field(default_factory=list)
    citations: list[dict[str, Any]] = Field(default_factory=list)


class TranslateRequest(BaseModel):
    text: str
    source_language_code: str = "en-IN"
    target_language_code: str = "ta-IN"


class TwinSynthesizeRequest(BaseModel):
    description: str | None = None
    language: str = "en-IN"
    image_base64: str | None = None
    image_filename: str | None = None
    industry: str | None = None


# ---- Endpoints ----
@app.get("/health")
def health() -> dict[str, Any]:
    caps = sarvam_client.capabilities_status()
    return {
        "status": "ok",
        "service": "kriyant-agent-service",
        "version": __version__,
        "port": 8020,
        "agent_count": len(orchestrator.registry),
        "isolated_from_core_monitoring": True,
        "safety_invariants": {
            "never_invent_limits": True,
            "never_self_approve": True,
            "plc_write_forbidden": True,
            "no_unauthorized_discovery": True,
        },
        **caps,
    }


@app.get("/ai/languages")
def list_languages() -> dict[str, Any]:
    return {
        "count": len(SUPPORTED_LANGUAGES),
        "languages": [
            {"code": code, **meta} for code, meta in SUPPORTED_LANGUAGES.items()
        ],
    }


@app.get("/ai/agents")
def list_agents() -> dict[str, Any]:
    agents = orchestrator.list_agents()
    return {
        "count": len(agents),
        "provider": sarvam_client.active_provider,
        "agents": agents,
    }


@app.post("/ai/voice/command")
def voice_command(payload: VoiceCommandRequest) -> dict[str, Any]:
    return orchestrator.run_voice_command(
        transcript=payload.transcript,
        language_code=payload.language_code,
        asset_id=payload.asset_id,
        auto_approve=payload.auto_approve,
        requested_status=payload.requested_status,
        speak_readback=payload.speak_readback,
    )


@app.post("/ai/adapt/propose")
def adapt_propose(payload: AdaptProposeRequest) -> dict[str, Any]:
    return orchestrator.run_industry_adaptation(
        industry=payload.industry,
        plant_name=payload.plant_name,
        equipment=payload.equipment,
        protocol=payload.protocol,
    )


@app.post("/ai/diagnose")
def diagnose(payload: DiagnoseRequest) -> dict[str, Any]:
    return orchestrator.run_diagnosis(
        asset_id=payload.asset_id,
        signal=payload.signal,
        symptom=payload.symptom,
        current_value=payload.current_value,
        citations=payload.citations,
        language_code=payload.language_code,
    )


@app.post("/ai/documents/extract")
async def documents_extract(request: Request) -> dict[str, Any]:
    """Extract fault codes, repair steps, safety warnings, and spare parts.

    Supports both ``application/json`` (``{text, filename, asset_id}``) and
    ``multipart/form-data`` file uploads seamlessly.
    """
    content_type = (request.headers.get("content-type") or "").lower()
    if "multipart/form-data" in content_type:
        form = await request.form()
        upload = form.get("file")
        text_val = form.get("text")
        asset_id = form.get("asset_id")
        filename_override = form.get("filename")

        file_bytes: bytes | None = None
        filename = str(filename_override or "manual.txt")
        if upload is not None and hasattr(upload, "read"):
            file_bytes = await upload.read()
            if getattr(upload, "filename", None):
                filename = str(upload.filename)

        return orchestrator.run_document_extraction(
            text=str(text_val) if text_val else None,
            file_bytes=file_bytes,
            filename=filename,
            asset_id=str(asset_id) if asset_id else None,
        )

    try:
        body = await request.json()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid JSON or multipart payload: {exc}") from exc

    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Request body must be a JSON object.")

    return orchestrator.run_document_extraction(
        text=body.get("text"),
        filename=str(body.get("filename") or "manual.txt"),
        asset_id=body.get("asset_id"),
    )


@app.post("/ai/handover/brief")
def handover_brief(payload: HandoverBriefRequest) -> dict[str, Any]:
    return orchestrator.run_handover_brief(
        asset_id=payload.asset_id,
        asset_name=payload.asset_name,
        from_shift=payload.from_shift,
        to_shift=payload.to_shift,
        outgoing_owner=payload.outgoing_owner,
        incoming_owner=payload.incoming_owner,
        language_code=payload.language_code,
        incidents=payload.incidents,
        tickets=payload.tickets,
        citations=payload.citations,
    )


@app.post("/ai/translate")
def translate(payload: TranslateRequest) -> dict[str, Any]:
    return orchestrator.run_translation(
        text=payload.text,
        source_language_code=payload.source_language_code,
        target_language_code=payload.target_language_code,
    )


@app.post("/ai/twin/synthesize")
def twin_synthesize(payload: TwinSynthesizeRequest) -> dict[str, Any]:
    try:
        return orchestrator.run_twin_synthesis(
            description=payload.description,
            language=payload.language,
            image_base64=payload.image_base64,
            image_filename=payload.image_filename,
            industry=payload.industry,
        )
    except ValueError:
        raise HTTPException(422, "No valid geometry. Use a clear equipment photo or a more specific description.") from None
    except Exception:
        raise HTTPException(502, "The geometry provider did not respond successfully.") from None



@app.get("/ai/traces")
def get_traces(
    agent: str | None = Query(default=None),
    run_id: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=300),
) -> dict[str, Any]:
    traces = orchestrator.traces.list(agent=agent, run_id=run_id, limit=limit)
    return {
        "count": len(traces),
        "traces": traces,
    }
