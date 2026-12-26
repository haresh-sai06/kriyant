from datetime import datetime
from os import environ

LOCAL_OPEN = environ.get("KRIYANT_LOCAL_OPEN") == "1"
from typing import Any, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field


LanguageCode = Literal["ta-IN", "hi-IN", "kn-IN", "te-IN", "ml-IN", "mr-IN", "bn-IN", "gu-IN", "pa-IN", "od-IN", "en-IN"]


class TranscribeRequest(BaseModel):
    language_code: LanguageCode = "hi-IN"
    sample_scenario: Literal["ravi_missing_limit", "ravi_complete_rule", "corrected_speech"] = "ravi_complete_rule"
    override_transcript: str | None = None


class TranscribeResponse(BaseModel):
    transcript: str
    language_code: str
    provider: str
    model: str
    confidence: float


class DraftRuleRequest(BaseModel):
    machine_id: str = Field(default=... if LOCAL_OPEN else "M-12")
    author_name: str = "Unassigned"
    author_role: str = "operator"
    language_code: LanguageCode = "hi-IN"
    raw_transcript: str = Field(min_length=1, max_length=2000)
    corrected_transcript: str | None = Field(default=None, max_length=2000)
    explicit_threshold: float | None = None
    explicit_duration_seconds: int | None = None
    explicit_actions: list[str] | None = None


class RuleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    rule_code: str
    version: int
    machine_id: str
    author_name: str
    author_role: str
    language_code: str
    raw_transcript: str
    corrected_transcript: str
    metric: str | None
    operator: str
    threshold: float | None
    unit: str | None
    duration_seconds: int | None
    max_gap_seconds: int
    actions_json: list[str]
    status: str
    validation_errors_json: list[str]
    readback_text: str
    draft_provider: str
    replay_passed: bool
    replay_summary_json: dict[str, Any] | None
    approved_by: str | None
    approved_at: datetime | None
    created_at: datetime


class ReplayPoint(BaseModel):
    offset_seconds: int
    value: float


class ReplayRequest(BaseModel):
    scenario: Literal["acceptance_suite", "brief_spike", "data_gap_reset", "sustained_breach", "custom"] = "acceptance_suite"
    custom_points: list[ReplayPoint] | None = None


class ReplayScenarioResult(BaseModel):
    name: str
    triggered: bool
    expected_trigger: bool
    passed: bool
    sustained_seconds: int
    gap_resets: int
    peak_value: float
    explanation: str


class ReplayResponse(BaseModel):
    rule_id: int
    replay_passed: bool
    results: list[ReplayScenarioResult]
    rule_status: str


class ApprovalRequest(BaseModel):
    supervisor_name: str = "Reviewer"
    supervisor_role: str = "supervisor"
    decision: Literal["approve", "reject"] = "approve"
    notes: str | None = None


class SimulateTelemetryRequest(BaseModel):
    machine_id: str = Field(default=... if LOCAL_OPEN else "M-12")
    scenario: Literal["brief_spike", "data_gap_reset", "sustained_breach", "recovery_repeat"] = "sustained_breach"
    clear_previous_readings: bool = True
    process_immediately: bool = False


class SimulateTelemetryResponse(BaseModel):
    machine_id: str
    scenario: str
    readings_inserted: int
    job_id: int | None
    worker_result: dict[str, Any] | None = None


class HandoverRequest(BaseModel):
    machine_id: str = Field(default=... if LOCAL_OPEN else "M-12")
    from_shift: str = Field(default="Current shift", max_length=40)
    to_shift: str = Field(default="Next shift", max_length=40)
    outgoing_owner: str = Field(default="Unassigned", max_length=80)
    incoming_owner: str = Field(default="Unassigned", max_length=80)
    language_code: LanguageCode = "hi-IN"
    speak_aloud: bool = True


class HandoverOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    machine_id: str
    from_shift: str
    to_shift: str
    outgoing_owner: str
    incoming_owner: str
    language_code: str
    unresolved_incident_ids_json: list[int]
    grounded_summary: str
    summary_provider: str
    summary_model: str
    spoken_text: str
    audio_base64: str | None
    audio_provider: str
    citations_json: list[dict[str, Any]]
    created_at: datetime


class SpeakRequest(BaseModel):
    translate_from_english: bool = False
    text: str = Field(min_length=1, max_length=2000)
    language_code: LanguageCode = "hi-IN"


class SpeakResponse(BaseModel):
    text: str
    language_code: str
    audio_base64: str | None
    provider: str
    model: str


class ExperienceDraft(BaseModel):
    reference: str | None = Field(default=None, max_length=120)
    model_config = ConfigDict(str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=160)
    summary: str = Field(min_length=1, max_length=2000)
    author_name: str = Field(default="Unassigned", min_length=1, max_length=80)
    language_code: LanguageCode = "en-IN"
    consent_granted: bool


class ExperienceReview(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    reviewer: str = Field(default="Local workspace", min_length=1, max_length=80)
    role: Literal["operator", "supervisor"] = "operator"


class TelemetryEvent(BaseModel):
    quality: Literal["good", "bad", "uncertain"] = "good"
    event_id: str = Field(min_length=1, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")
    sensor_id: str = Field(min_length=1, max_length=20, pattern=r"^[a-zA-Z0-9_-]+$")
    metric: str = Field(max_length=64)
    unit: str = Field(max_length=16)
    value: float = Field(ge=0, le=10000, allow_inf_nan=False)
    recorded_at: AwareDatetime


class Acknowledgement(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    actor: str = Field(min_length=1, max_length=80)


class IncidentResolution(ExperienceReview):
    findings: str = Field(min_length=1, max_length=1200)
