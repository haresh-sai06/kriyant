"""Compose the shift briefing without granting the model write access."""
from langchain_core.runnables import RunnableLambda
from app.sarvam_client import SarvamClient


# Native-script ranges and compact labels for a provider outage.
BRIEFINGS = {
    "hi-IN": (0x0900, "पाली हस्तांतरण", "अनसुलझी घटनाएँ", "केवल निगरानी, मशीन नियंत्रण नहीं"),
    "mr-IN": (0x0900, "पाळी हस्तांतरण", "प्रलंबित घटना", "केवळ निरीक्षण, यंत्र नियंत्रण नाही"),
    "kn-IN": (0x0C80, "ಪಾಳಿ ಹಸ್ತಾಂತರ", "ಬಾಕಿ ಘಟನೆಗಳು", "ಮೇಲ್ವಿಚಾರಣೆ ಮಾತ್ರ, ಯಂತ್ರ ನಿಯಂತ್ರಣವಿಲ್ಲ"),
    "te-IN": (0x0C00, "షిఫ్ట్ అప్పగింత", "పరిష్కారం కాని ఘటనలు", "పర్యవేక్షణ మాత్రమే, యంత్ర నియంత్రణ లేదు"),
    "ml-IN": (0x0D00, "ഷിഫ്റ്റ് കൈമാറ്റം", "തീർപ്പാകാത്ത സംഭവങ്ങൾ", "നിരീക്ഷണം മാത്രം, യന്ത്ര നിയന്ത്രണമില്ല"),
    "bn-IN": (0x0980, "শিফট হস্তান্তর", "অমীমাংসিত ঘটনা", "শুধু পর্যবেক্ষণ, যন্ত্র নিয়ন্ত্রণ নয়"),
    "gu-IN": (0x0A80, "પાળી હસ્તાંતરણ", "બાકી ઘટનાઓ", "માત્ર દેખરેખ, મશીન નિયંત્રણ નહીં"),
    "pa-IN": (0x0A00, "ਸ਼ਿਫਟ ਹਵਾਲਗੀ", "ਅਣਸੁਲਝੀਆਂ ਘਟਨਾਵਾਂ", "ਸਿਰਫ਼ ਨਿਗਰਾਨੀ, ਮਸ਼ੀਨ ਕੰਟਰੋਲ ਨਹੀਂ"),
    "od-IN": (0x0B00, "ସିଫ୍ଟ ହସ୍ତାନ୍ତର", "ଅସମାଧିତ ଘଟଣା", "କେବଳ ନିରୀକ୍ଷଣ, ଯନ୍ତ୍ର ନିୟନ୍ତ୍ରଣ ନୁହେଁ"),
}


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
        elif context["language_code"] in BRIEFINGS:
            start, title, pending, notice = BRIEFINGS[context["language_code"]]
            text = draft["summary"]
            ids = [row["ticket_number"] for row in context["tickets"]]
            ids.extend(f"[{row['record_id']}]" for row in context["citations"])
            if (sum(start <= ord(c) < start + 128 for c in text) < 12
                    or len(text) > 490 or any(key not in text for key in ids)):
                summary = (f"{title} · {context['machine_id']} · {context['incoming_owner']}. "
                           f"{pending}: {len(context['incidents'])}. {' '.join(ids)} {notice}.")
                draft = {"summary": summary, "provider": "localized_template", "model": "template"}
        return {**draft, "language_code": context["language_code"]}

    def narrate(draft: dict) -> dict:
        if not draft["summary"].strip():
            raise ValueError("Empty handover summary")
        audio = client.synthesize_speech_bulbul(
            text=draft["summary"], language_code=draft["language_code"],
        ) if speak and len(draft["summary"]) <= 490 else {"audio_base64": None, "provider": "disabled"}
        return {**draft, "audio_base64": audio["audio_base64"], "audio_provider": audio["provider"]}

    return (RunnableLambda(prepare, name="Select reviewed evidence")
            | RunnableLambda(summarize, name="Token Factory briefing")
            | RunnableLambda(narrate, name="Bulbul narration"))
