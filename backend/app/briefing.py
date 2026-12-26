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
        if context["language_code"] == "ta-IN":
            text = draft["summary"]
            tickets = [row["ticket_number"] for row in context["tickets"]]
            sources = [row["record_id"] for row in context["citations"]]
            if (sum("அ" <= char <= "௿" for char in text) < 12 or len(text) > 490
                    or any(code not in text for code in tickets + sources)):
                details = [f"{context['incoming_owner']}, {context['machine_id']} இயந்திரத்தின் பணி ஒப்படைப்பு."]
                if context["incidents"]:
                    details.append(f"தீர்க்கப்படாத நிகழ்வுகள் {len(context['incidents'])}.")
                    if tickets:
                        details.append("நிலுவையில் உள்ள பராமரிப்பு சீட்டுகள் " + ", ".join(tickets) + ".")
                    details.append("ஆய்வின் நிலையைச் சரிபார்க்கவும்.")
                else:
                    details.append("நிலுவையில் நிகழ்வுகள் எதுவும் இல்லை.")
                if sources:
                    details.append("ஆதாரங்கள் " + " ".join(f"[{key}]" for key in sources) + ".")
                details.append("கிரியந்த் சான்றுகளை மட்டுமே கண்காணிக்கிறது. இயந்திரத்தை இயக்குவதில்லை.")
                draft = {"summary": " ".join(details), "provider": "tamil_template", "model": "template"}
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
