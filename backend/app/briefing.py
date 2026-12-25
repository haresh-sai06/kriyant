"""Compose the shift briefing without granting the model write access."""
from langchain_core.runnables import RunnableLambda
from app.sarvam_client import SarvamClient


def briefing_chain(client: SarvamClient, speak: bool):
    def prepare(context: dict) -> dict:
        # Keep identities of lesson authors and reviewers out of model input.
        evidence = [{k: item[k] for k in ("record_id", "title", "summary")}
                    for item in context["citations"] if item.get("reviewed_by")]
        return {**context, "citations": evidence}

    def summarize(context: dict) -> dict:
        draft = client.generate_grounded_handover_summary(**context)
        return {**draft, "language_code": context["language_code"]}

    def narrate(draft: dict) -> dict:
        if not draft["summary"].strip():
            raise ValueError("Empty handover summary")
        audio = client.synthesize_speech_bulbul(
            text=draft["summary"], language_code=draft["language_code"],
        ) if speak else {"audio_base64": None, "provider": "disabled"}
        return {**draft, "audio_base64": audio["audio_base64"], "audio_provider": audio["provider"]}

    return (RunnableLambda(prepare, name="Select reviewed evidence")
            | RunnableLambda(summarize, name="Token Factory briefing")
            | RunnableLambda(narrate, name="Bulbul narration"))
