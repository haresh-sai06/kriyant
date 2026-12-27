"""Request models for /v1/ops. Responses are plain dicts documented in CONTRACTS.md."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class MachineClientIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    clientKey: str = Field(min_length=1, max_length=160)
    secret: str = Field(min_length=8, max_length=200)


class ConnectionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=160)
    kind: str
    lineId: str | None = None
    siteId: str | None = None
    transportState: str = "unknown"
    industryHint: str | None = None
    machineClient: MachineClientIn | None = None
    adapterId: str | None = Field(default=None, max_length=80)
    sourceRef: str | None = Field(default=None, max_length=80)


class MappingPointIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    deviceKey: str = Field(min_length=1, max_length=160)
    tag: str = Field(min_length=1, max_length=160)
    unit: str | None = Field(default=None, max_length=32)
    scale: float | None = None
    quality: str | None = Field(default=None, max_length=32)


class MappingImportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    points: list[MappingPointIn] = Field(max_length=100)


class GatewayReportIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    state: str
    live: int | None = None
    delayed: int | None = None
    gaps: int | None = None
    overflow: int | None = None
    deadLetters: int | None = None
    preview: list[dict] = Field(default_factory=list, max_length=8)


class GatewayIdentityIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expiresInSeconds: int = Field(ge=60, le=86400)


class ScenarioIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scenario: str = Field(min_length=1, max_length=32)


class ReplayIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    steps: int = Field(ge=1, le=12)


class CandidateIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    externalDeviceKey: str = Field(min_length=1, max_length=160)
    tagKey: str = Field(min_length=1, max_length=160)
    confidence: float | None = None


class DiscoveryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scanKey: str = Field(min_length=1, max_length=160)
    siteId: str | None = None
    candidates: list[CandidateIn] = Field(default_factory=list, max_length=100)


class BindingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    connectionId: str
    assetId: str
    signalId: str
    externalDeviceKey: str = Field(min_length=1, max_length=160)
    tagKey: str = Field(min_length=1, max_length=160)
    unit: str = Field(min_length=1, max_length=32)
    candidateId: str | None = None
    operatorConfirmed: bool = False
    siteId: str | None = None


class TopologyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    fromAssetId: str
    toAssetId: str
    relation: str
    expectedRevision: int = Field(ge=0)
    siteId: str | None = None
    lineId: str | None = None


class PlacementIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    assetId: str = Field(min_length=1, max_length=80)
    x: float
    y: float


class TopologyPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lineId: str | None = None
    expectedRevision: int = Field(ge=0)
    placements: list[PlacementIn] = Field(min_length=1, max_length=400)
    siteId: str | None = None


class TelemetryEventIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    eventId: str = Field(min_length=1, max_length=160)
    deviceKey: str = Field(min_length=1, max_length=160)
    tag: str = Field(min_length=1, max_length=160)
    value: str | int | float
    unit: str = Field(min_length=1, max_length=32)
    quality: str
    observedAt: str
    mode: str


class TelemetryBatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    connectionId: str | None = None
    events: list[TelemetryEventIn] = Field(min_length=1, max_length=50)


class CandidatePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expectedRevision: int = Field(ge=1)
    declaredUnit: str | None = Field(default=None, max_length=32)
    include: bool | None = None
    ignoreReason: str | None = Field(default=None, max_length=240)
    displayLabel: str | None = Field(default=None, max_length=160)


class ManualTagIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tagKey: str = Field(min_length=1, max_length=160)
    unit: str = Field(min_length=1, max_length=32)
    canonical: str = Field(min_length=1, max_length=64)


class ManualDeviceIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    deviceKey: str = Field(min_length=1, max_length=160)
    label: str = Field(min_length=1, max_length=160)
    machineClass: str = Field(min_length=1, max_length=64)
    tags: list[ManualTagIn] = Field(min_length=1, max_length=20)


class ConfirmIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    confirmExact: bool = False
    candidateIds: list[str] = Field(default_factory=list, max_length=100)
    expectedRevisions: dict[str, int] = Field(default_factory=dict)
    productionConnectionConfirmed: bool = False
    acknowledgeRemap: bool = False
    manualDevices: list[ManualDeviceIn] = Field(default_factory=list, max_length=20)


class ExcerptIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=160)
    page: str = Field(min_length=1, max_length=32)
    text: str = Field(min_length=1, max_length=2000)


class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expectedRevision: int = Field(ge=1)
    purpose: str | None = Field(default=None, max_length=400)
    technicianNotes: str | None = Field(default=None, max_length=2000)
    excerpt: ExcerptIn | None = None


class AnalyzeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lineId: str | None = None


class AnalysisIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lineId: str | None = None
    connectionId: str | None = None
    assetIds: list[str] = Field(default_factory=list, max_length=24)
    siteId: str | None = None


class AnalysisRetryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    assetIds: list[str] = Field(default_factory=list, max_length=24)


class GraphNodeIn(BaseModel):
    model_config = ConfigDict(extra="allow")

    id: str = Field(min_length=1, max_length=64)
    kind: str = Field(min_length=1, max_length=64)


class GraphEdgeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    from_: str = Field(alias="from", min_length=1, max_length=64)
    to: str = Field(min_length=1, max_length=64)


class RevisionIn(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    expectedRevision: int = Field(ge=1)
    baseRevision: int = Field(ge=1)
    nodes: list[GraphNodeIn] = Field(default_factory=list, max_length=40)
    edges: list[GraphEdgeIn] = Field(default_factory=list, max_length=80)
    duplicate: bool = False
    reapply: bool = False


class RejectRevisionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expectedRevision: int = Field(ge=1)
    reason: str = Field(min_length=3, max_length=500)


class JobIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: str = Field(min_length=1, max_length=64)
    dedupKey: str = Field(min_length=1, max_length=200)
    payload: dict = Field(default_factory=dict)
    siteId: str | None = None
    lineId: str | None = None


class LimitReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    signalId: str = Field(min_length=1, max_length=80)
    value: str = Field(min_length=1, max_length=40)
    unit: str = Field(min_length=1, max_length=32)
    citation: str = Field(min_length=8, max_length=500)
    durationS: int = Field(ge=1, le=86400)


class LimitDecisionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["approve", "reject"]
    reason: str = Field(min_length=3, max_length=500)


class ReplaySampleIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    observedAt: datetime
    value: str = Field(min_length=1, max_length=40)
    quality: Literal["good", "bad", "uncertain"]
    mode: Literal["production", "idle", "maintenance", "unknown"] = "production"
    unit: str | None = None


class ReplayRequestIn(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    source: Literal["historical", "fixture"]
    from_: datetime | None = Field(default=None, alias="from")
    to: datetime | None = None
    samples: list[ReplaySampleIn] = Field(default_factory=list, max_length=500)
    limitReviewId: str | None = None


class SubmitReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expectedRevision: int = Field(ge=1)
    replayId: str = Field(min_length=1, max_length=80)
    reason: str = Field(min_length=3, max_length=500)


class ApproveReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expectedRevision: int = Field(ge=1)
    expectedCas: int = Field(ge=0)
    replayId: str = Field(min_length=1, max_length=80)
    reason: str = Field(min_length=3, max_length=500)
    confirmDownstream: bool


class ReviewRejectIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expectedRevision: int = Field(ge=1)
    replayId: str = Field(min_length=1, max_length=80)
    reason: str = Field(min_length=3, max_length=500)


class DisableIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expectedCas: int = Field(ge=0)
    confirm: bool


class RollbackIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expectedCas: int = Field(ge=0)
    deploymentId: str = Field(min_length=1, max_length=80)
    confirm: bool
