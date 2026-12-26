"""Request models for /v1/ops. Responses are plain dicts documented in CONTRACTS.md."""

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


class JobIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: str = Field(min_length=1, max_length=64)
    dedupKey: str = Field(min_length=1, max_length=200)
    payload: dict = Field(default_factory=dict)
    siteId: str | None = None
    lineId: str | None = None
