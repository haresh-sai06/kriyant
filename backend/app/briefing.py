"""Compose the shift briefing without granting the model write access."""
from langchain_core.runnables import RunnableLambda
from app.sarvam_client import SarvamClient


# Inclusive script start, exclusive end, and compact labels for a provider outage.
# Perso-Arabic is U+0600..U+06FF (wider than the other 128-wide Indic blocks).
# Ol Chiki (Santali) is U+1C50..U+1C7F. Tamil is handled on its own path below.
BRIEFINGS = {
    "hi-IN": (0x0900, 0x0980, "पाली हस्तांतरण", "अनसुलझी घटनाएँ", "केवल निगरानी, मशीन नियंत्रण नहीं"),
    "mr-IN": (0x0900, 0x0980, "पाळी हस्तांतरण", "प्रलंबित घटना", "केवळ निरीक्षण, यंत्र नियंत्रण नाही"),
    "kn-IN": (0x0C80, 0x0D00, "ಪಾಳಿ ಹಸ್ತಾಂತರ", "ಬಾಕಿ ಘಟನೆಗಳು", "ಮೇಲ್ವಿಚಾರಣೆ ಮಾತ್ರ, ಯಂತ್ರ ನಿಯಂತ್ರಣವಿಲ್ಲ"),
    "te-IN": (0x0C00, 0x0C80, "షిఫ్ట్ అప్పగింత", "పరిష్కారం కాని ఘటనలు", "పర్యవేక్షణ మాత్రమే, యంత్ర నియంత్రణ లేదు"),
    "ml-IN": (0x0D00, 0x0D80, "ഷിഫ്റ്റ് കൈമാറ്റം", "തീർപ്പാകാത്ത സംഭവങ്ങൾ", "നിരീക്ഷണം മാത്രം, യന്ത്ര നിയന്ത്രണമില്ല"),
    "bn-IN": (0x0980, 0x0A00, "শিফট হস্তান্তর", "অমীমাংসিত ঘটনা", "শুধু পর্যবেক্ষণ, যন্ত্র নিয়ন্ত্রণ নয়"),
    "gu-IN": (0x0A80, 0x0B00, "પાળી હસ્તાંતરણ", "બાકી ઘટનાઓ", "માત્ર દેખરેખ, મશીન નિયંત્રણ નહીં"),
    "pa-IN": (0x0A00, 0x0A80, "ਸ਼ਿਫਟ ਹਵਾਲਗੀ", "ਅਣਸੁਲਝੀਆਂ ਘਟਨਾਵਾਂ", "ਸਿਰਫ਼ ਨਿਗਰਾਨੀ, ਮਸ਼ੀਨ ਕੰਟਰੋਲ ਨਹੀਂ"),
    "od-IN": (0x0B00, 0x0B80, "ସିଫ୍ଟ ହସ୍ତାନ୍ତର", "ଅସମାଧିତ ଘଟଣା", "କେବଳ ନିରୀକ୍ଷଣ, ଯନ୍ତ୍ର ନିୟନ୍ତ୍ରଣ ନୁହେଁ"),
    "as-IN": (0x0980, 0x0A00, "শিফ্ট হস্তান্তৰ", "অমীমাংসিত ঘটনা", "কেৱল নিৰীক্ষণ, যন্ত্ৰ নিয়ন্ত্ৰণ নহয়"),
    "ur-IN": (0x0600, 0x0700, "شفٹ حوالگی", "غیر حل شدہ واقعات", "صرف نگرانی، مشین کنٹرول نہیں"),
    "ne-IN": (0x0900, 0x0980, "सिफ्ट हस्तान्तरण", "अनसुलझे घटनाहरू", "केवल निगरानी, मेसिन नियन्त्रण होइन"),
    "kok-IN": (0x0900, 0x0980, "पाळी हस्तांतरण", "न सुटिल्लीं घडणुको", "फक्त देखरेख, यंत्र नियंत्रण ना"),
    "ks-IN": (0x0600, 0x0700, "شفٹ حوالگی", "حل نہ گژھن وٲل واقعات", "صرف نگرانی، مشین کنٹرول چھ نہ"),
    "sd-IN": (0x0600, 0x0700, "شفٽ حوالي", "اڻ سُلجھيل واقعا", "رڳو نگراني، مشين ڪنٽرول نه"),
    "sa-IN": (0x0900, 0x0980, "पालीहस्तान्तरणम्", "अनिर्णीताः घटनाः", "केवलं निरीक्षणम्, यन्त्रनियन्त्रणं न"),
    "sat-IN": (0x1C50, 0x1C80, "ᱥᱤᱯᱷᱴ ᱦᱟᱛᱮᱵᱟᱲᱟ", "ᱵᱟᱝ ᱢᱩᱪᱟᱹᱫ ᱜᱷᱚᱴᱚᱱ", "ᱠᱷᱟᱹᱞᱤ ᱧᱮᱞᱡᱚᱝ, ᱢᱮᱥᱤᱱ ᱥᱟᱥᱚᱱ ᱵᱟᱝ"),
    "mni-IN": (0x0980, 0x0A00, "শিফ্ট লৌথোকপা", "লোইশিল্লদবা থৌদোকশিং", "খালি য়েংবা, মশিন্দা নিয়ন্ত্রণ লৈতে"),
    "brx-IN": (0x0900, 0x0980, "सिफ्ट सोलायनो", "सुरायै नङै जाथाय", "नायबिजिरनायल', मेशिन सायखननो नङा"),
    "mai-IN": (0x0900, 0x0980, "शिफ्ट हस्तान्तरण", "अनसुलझल घटना सभ", "केवल निगरानी, मशीन नियंत्रण नहि"),
    "doi-IN": (0x0900, 0x0980, "शिफ्ट हस्तांतरण", "अनसुलझी घटनां", "सिर्फ निगरानी, मशीन नियंत्रण नेईं"),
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
            start, end, title, pending, notice = BRIEFINGS[context["language_code"]]
            text = draft["summary"]
            ids = [row["ticket_number"] for row in context["tickets"]]
            ids.extend(f"[{row['record_id']}]" for row in context["citations"])
            if (sum(start <= ord(c) < end for c in text) < 12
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
