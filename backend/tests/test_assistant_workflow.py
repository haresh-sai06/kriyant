import json
from types import SimpleNamespace

import pytest

from app import assistant_plan as planner


def plan(monkeypatch, steps, payload=None):
    payload = payload or {"action": "workflow", "target": None, "steps": steps}
    response = SimpleNamespace(
        raise_for_status=lambda: None,
        json=lambda: {"choices": [{"message": {"content": json.dumps(payload)}}]},
    )
    monkeypatch.setattr(planner.httpx, "post", lambda *args, **kwargs: response)
    client = SimpleNamespace(settings=SimpleNamespace(
        sarvam_token_factory_base_url="https://example.test", sarvam_api_key="unused",
        sarvam_105b_model="test"))
    return planner.plan_workspace_action(planner.AssistantRequest(message="demo"), client)


def test_order_and_null_placeholders(monkeypatch):
    result = plan(monkeypatch, [
        {"action": "onboard", "target": "manufacturing", "value": "Acme|Site|Line"},
        {"action": "generate", "target": None, "value": "Haas VF-2"},
        {"action": "stream", "value": "on"},
        {"action": "forecast"},
    ])
    assert [s.action for s in result.steps] == ["onboard", "generate", "stream", "forecast"]


@pytest.mark.parametrize("steps", [
    [], [{"action": "browser"}], [{"action": "shell"}],
    [{"action": "forecast"}] * 25,
    [{"action": "stream", "value": "maybe"}],
    [{"action": "simulate", "target": "terminal", "value": "on"}],
    [{"action": "forecast"}, {"action": "onboard", "target": "it", "value": "A|B|C"}],
])
def test_invalid_plans_are_rejected(monkeypatch, steps):
    with pytest.raises(ValueError):
        plan(monkeypatch, steps)

def test_spoken_reply_accepts_content_without_executing_steps(monkeypatch):
    reply = plan(monkeypatch, [], {"action":"reply", "content":"I can show orders.",
                                   "target":None, "steps":[{"action":"drift"}]})
    assert reply.reply == "I can show orders."
    assert reply.action == "reply" and not reply.steps
