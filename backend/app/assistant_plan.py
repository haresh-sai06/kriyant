"""Translate a user instruction into one bounded workspace action."""

from typing import Literal

import httpx
from pydantic import BaseModel, Field, ValidationError

from app.sarvam_client import SarvamClient, _extract_json_object


class AssistantRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2500, pattern=r"\S")
    language: str = Field(default="en-IN", max_length=20)


class AssistantPlan(BaseModel):
    action: Literal["navigate", "inspect", "draft_lesson", "reply"]
    target: Literal[
        "home", "machine", "process", "experience", "factory", "workspace",
        "incidents", "handover", "automations", "integrations",
    ] = "home"
    reply: str = Field(default="", max_length=1200)
    title: str = Field(default="", max_length=120)
    content: str = Field(default="", max_length=1800)


PROMPT = """You are the Kriyant workspace assistant. Answer in the user's language.
Return a JSON object with action, target, reply, and optional title and content.
Always include a short reply. For a lesson draft set target to experience.
Use navigate for requests to open a view. Targets are home, machine, process,
experience, factory, workspace, incidents, handover, automations, integrations.
Use inspect to list real workspace machines, shifts/orders, lessons, or incidents.
Its targets are machine, process, experience, incidents. Do not invent records.
Use draft_lesson only when asked to save a lesson and the user provided the facts.
Set title and content from those facts. The user reviews the draft before saving.
Use reply for help or clarification. Never claim a tool has already run.
You cannot approve, activate, close incidents, change roles, operate machinery,
execute commands, click arbitrary websites, or make requests to arbitrary URLs.
For those requests, explain the relevant manual workspace path if applicable."""


def plan_workspace_action(request: AssistantRequest, sarvam: SarvamClient) -> AssistantPlan:
    settings = sarvam.settings
    response = httpx.post(
        f"{settings.sarvam_token_factory_base_url.rstrip('/')}/chat/completions",
        headers={"api-subscription-key": settings.sarvam_api_key},
        json={
            "model": settings.sarvam_105b_model,
            "reasoning_effort": "none",
            "max_tokens": 800,
            "temperature": 0,
            "messages": [
                {"role": "system", "content": PROMPT},
                {"role": "user", "content": f"Preferred language: {request.language}\n{request.message}"},
            ],
        },
        timeout=25,
    )
    response.raise_for_status()
    try:
        content = response.json()["choices"][0]["message"]["content"]
        if not isinstance(content, str):
            raise TypeError("Expected a text response")
        plan = AssistantPlan.model_validate(_extract_json_object(content))
    except (KeyError, IndexError, TypeError, ValidationError) as exc:
        raise ValueError("Sarvam returned an invalid workspace plan") from exc
    if plan.action == "inspect" and plan.target not in {"machine", "process", "experience", "incidents"}:
        raise ValueError("Unsupported inspection target")
    if plan.action == "draft_lesson" and not (plan.title.strip() and plan.content.strip()):
        raise ValueError("The lesson draft is missing its title or content")
    if plan.action == "reply" and not plan.reply.strip():
        raise ValueError("Sarvam returned an empty answer")
    if plan.action == "draft_lesson":
        plan.target = "experience"
    return plan
