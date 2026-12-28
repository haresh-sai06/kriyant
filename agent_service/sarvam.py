"""Unified Sarvam AI client for Kriyant Agent Service.

Wraps:
- Saaras (speech-to-text)
- Bulbul (text-to-speech with valid playable WAV/base64 audio in mock mode)
- Sarvam Translate (10 Indian languages + English)
- Sarvam 105B (reasoning, planning, workflow DAG generation)
- Token Factory (Gemma grounded summaries & shift handovers)
- Document Intelligence (manual/SOP extraction with pure-Python text/PDF fallback)

Every method explicitly reports ``provider: "sarvam_live" | "sarvam_mock"``.
Live mode activates only when ``SARVAM_API_KEY`` is configured with a non-placeholder
key and ``DEMO_MOCK_AI`` is ``false``.
"""

from __future__ import annotations

import base64
import io
import json
import math
import os
import re
import struct
import wave
import zlib
from dataclasses import dataclass
from typing import Any

import httpx

SUPPORTED_LANGUAGES: dict[str, dict[str, str]] = {
    "ta-IN": {"name": "Tamil", "native": "தமிழ்", "script": "Tamil"},
    "hi-IN": {"name": "Hindi", "native": "हिन्दी", "script": "Devanagari"},
    "kn-IN": {"name": "Kannada", "native": "ಕನ್ನಡ", "script": "Kannada"},
    "te-IN": {"name": "Telugu", "native": "తెలుగు", "script": "Telugu"},
    "ml-IN": {"name": "Malayalam", "native": "മലയാളം", "script": "Malayalam"},
    "mr-IN": {"name": "Marathi", "native": "मराठी", "script": "Devanagari"},
    "bn-IN": {"name": "Bengali", "native": "বাংলা", "script": "Bengali"},
    "gu-IN": {"name": "Gujarati", "native": "ગુજરાતી", "script": "Gujarati"},
    "pa-IN": {"name": "Punjabi", "native": "ਪੰਜਾਬੀ", "script": "Gurmukhi"},
    "or-IN": {"name": "Odia", "native": "ଓଡ଼ିଆ", "script": "Odia"},
    "en-IN": {"name": "English", "native": "English", "script": "Latin"},
}

LANGUAGE_ALIASES: dict[str, str] = {
    "od-in": "or-IN",
    "or": "or-IN",
    "ta": "ta-IN",
    "hi": "hi-IN",
    "kn": "kn-IN",
    "te": "te-IN",
    "ml": "ml-IN",
    "mr": "mr-IN",
    "bn": "bn-IN",
    "gu": "gu-IN",
    "pa": "pa-IN",
    "en": "en-IN",
    "en-us": "en-IN",
    "en-gb": "en-IN",
    "tamil": "ta-IN",
    "hindi": "hi-IN",
    "kannada": "kn-IN",
    "telugu": "te-IN",
    "malayalam": "ml-IN",
    "marathi": "mr-IN",
    "bengali": "bn-IN",
    "gujarati": "gu-IN",
    "punjabi": "pa-IN",
    "odia": "or-IN",
    "oriya": "or-IN",
    "english": "en-IN",
    "tanglish": "ta-IN",
}


def normalize_language_code(code: str | None) -> str:
    """Normalize language code to one of the 11 supported BCP-47 tags."""
    if not code:
        return "en-IN"
    cleaned = code.strip()
    if cleaned in SUPPORTED_LANGUAGES:
        return cleaned
    lower = cleaned.lower()
    if lower in LANGUAGE_ALIASES:
        return LANGUAGE_ALIASES[lower]
    for supported in SUPPORTED_LANGUAGES:
        if supported.lower() == lower:
            return supported
    return "en-IN"


def _parse_bool(value: str | None, default: bool) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


@dataclass
class SarvamSettings:
    """Runtime configuration read from environment variables."""

    api_key: str = ""
    demo_mock_ai: bool = True
    base_url: str = "https://api.sarvam.ai"
    token_factory_base_url: str = "https://api.sarvam.ai/v2"
    saaras_model: str = "saaras:v3"
    reasoning_model: str = "sarvam-105b"
    token_factory_model: str = "gemma4"
    translate_model: str = "sarvam-translate:v1"
    bulbul_model: str = "bulbul:v3"
    bulbul_speaker: str = "kavitha"
    timeout_seconds: float = 25.0

    @classmethod
    def from_env(cls) -> "SarvamSettings":
        return cls(
            api_key=os.getenv("SARVAM_API_KEY", "").strip(),
            demo_mock_ai=_parse_bool(os.getenv("DEMO_MOCK_AI"), default=True),
            base_url=os.getenv("SARVAM_BASE_URL", "https://api.sarvam.ai").rstrip("/"),
            token_factory_base_url=os.getenv(
                "SARVAM_TOKEN_FACTORY_BASE_URL", "https://api.sarvam.ai/v2"
            ).rstrip("/"),
            saaras_model=os.getenv("SARVAM_SAARAS_MODEL", "saaras:v3"),
            reasoning_model=os.getenv("SARVAM_105B_MODEL", "sarvam-105b"),
            token_factory_model=os.getenv("SARVAM_TOKEN_FACTORY_MODEL", "gemma4"),
            translate_model=os.getenv("SARVAM_TRANSLATE_MODEL", "sarvam-translate:v1"),
            bulbul_model=os.getenv("SARVAM_BULBUL_MODEL", "bulbul:v3"),
            bulbul_speaker=os.getenv("SARVAM_BULBUL_SPEAKER", "kavitha"),
            timeout_seconds=float(os.getenv("SARVAM_TIMEOUT_SECONDS", "25.0")),
        )

    @property
    def is_live(self) -> bool:
        if self.demo_mock_ai:
            return False
        key = self.api_key.strip()
        if not key:
            return False
        lower = key.lower()
        if any(token in lower for token in ("placeholder", "your_sarvam", "changeme", "mock")):
            return False
        return True


SAMPLE_VOICE_TRANSCRIPTS: dict[str, str] = {
    "ta-IN": (
        "Machine 12 vibration continuous ah five minutes limit cross panna "
        "maintenance team ku inform panni, spare parts availability check panni ticket create pannu"
    ),
    "hi-IN": (
        "Machine 12 ka vibration 5 minute tak lagatar limit se upar rahe toh "
        "maintenance team ko inform karo, spare parts check karo aur SAP ticket create karo"
    ),
    "kn-IN": (
        "Machine 12 vibration 5 nimisha continuous limit mele iddre "
        "maintenance team ge inform madi, spare parts check madi ticket create madi"
    ),
    "te-IN": (
        "Machine 12 vibration 5 nimishalu continuous limit datithe "
        "maintenance team ki inform chesi, spare parts check chesi ticket create cheyyandi"
    ),
    "ml-IN": (
        "Machine 12 vibration 5 minute continuous limit cross cheythal "
        "maintenance team ine inform cheythu, spare parts check cheythu ticket create cheyyuka"
    ),
    "mr-IN": (
        "Machine 12 che vibration 5 minute satat limit peksha jast rahile tar "
        "maintenance team la inform kara, spare parts check kara ani ticket create kara"
    ),
    "bn-IN": (
        "Machine 12 er vibration 5 minute continuously limit cross korle "
        "maintenance team ke inform koro, spare parts check koro ebong ticket create koro"
    ),
    "gu-IN": (
        "Machine 12 nu vibration 5 minute continuous limit cross kare to "
        "maintenance team ne inform karo, spare parts check karo ane ticket create karo"
    ),
    "pa-IN": (
        "Machine 12 da vibration 5 minute lagatar limit cross kare taan "
        "maintenance team nu inform karo, spare parts check karo te ticket create karo"
    ),
    "or-IN": (
        "Machine 12 ra vibration 5 minute continuous limit cross kale "
        "maintenance team ku inform karantu, spare parts check karantu ebong ticket create karantu"
    ),
    "en-IN": (
        "If Machine 12 vibration continuously exceeds the approved limit for 5 minutes, "
        "notify the maintenance team, check spare parts availability, and create a draft ticket"
    ),
}

# Native-script phrase & glossary dictionaries for deterministic offline translation.
_PHRASE_TRANSLATIONS: dict[str, dict[str, str]] = {
    "ta-IN": {
        "alert_prefix": "எச்சரிக்கை",
        "handover_title": "பணிமாற்ற அறிக்கை",
        "monitor_only": "கிரியன்ட் ஆதாரங்களை மட்டுமே கண்காணிக்கிறது; இயந்திரங்களைக் கட்டுப்படுத்தாது.",
        "check_maintenance": "பராமரிப்பு நிலையைச் சரிபார்க்கவும்",
        "spare_parts": "உதிரி பாகங்கள்",
        "vibration": "அதிர்வு",
        "temperature": "வெப்பநிலை",
        "pressure": "அழுத்தம்",
        "bearing": "பேரிங்",
        "safety_warning": "பாதுகாப்பு எச்சரிக்கை",
        "pending_approval": "பொறியாளர் ஒப்புதல் நிலுவையில் உள்ளது",
        "unresolved_incidents": "தீர்க்கப்படாத நிகழ்வுகள்",
        "no_open_incidents": "திறந்த நிகழ்வுகள் எதுவும் இல்லை",
        "translated_note": "தமிழ் மொழிபெயர்ப்பு",
        "ticket": "டிக்கெட்",
        "next_action": "அடுத்த நடவடிக்கை",
        "citations": "சான்றுகள்",
        "shift": "ஷிப்ட்",
        "draft": "வரைவு",
    },
    "hi-IN": {
        "alert_prefix": "चेतावनी",
        "handover_title": "शिफ्ट हैंडओवर संक्षेप",
        "monitor_only": "क्रियंट केवल साक्ष्य की निगरानी करता है; मशीनों को नियंत्रित नहीं करता।",
        "check_maintenance": "मेंटेनेंस निरीक्षण स्थिति सत्यापित करें",
        "spare_parts": "स्पेयर पार्ट्स",
        "vibration": "कंपन",
        "temperature": "तापमान",
        "pressure": "दबाव",
        "bearing": "बेयरिंग",
        "safety_warning": "सुरक्षा चेतावनी",
        "pending_approval": "इंजीनियर स्वीकृति लंबित",
        "unresolved_incidents": "अनिर्णित घटनाएँ",
        "no_open_incidents": "कोई खुली घटना नहीं है",
        "translated_note": "हिन्दी अनुवाद",
        "ticket": "टिकट",
        "next_action": "अगली कार्रवाई",
        "citations": "संदर्भ",
        "shift": "शिफ्ट",
        "draft": "ड्राफ्ट",
    },
    "kn-IN": {
        "alert_prefix": "ಎಚ್ಚರಿಕೆ",
        "handover_title": "ಶಿಫ್ಟ್ ಹಸ್ತಾಂತರ ಸಾರಾಂಶ",
        "monitor_only": "ಕ್ರಿಯಂಟ್ ಸಾಕ್ಷ್ಯವನ್ನು ಮಾತ್ರ ಮೇಲ್ವಿಚಾರಣೆ ಮಾಡುತ್ತದೆ; ಯಂತ್ರಗಳನ್ನು ನಿಯಂತ್ರಿಸುವುದಿಲ್ಲ.",
        "check_maintenance": "ನಿರ್ವಹಣೆ ತಪಾಸಣೆ ಸ್ಥಿತಿಯನ್ನು ಪರಿಶೀಲಿಸಿ",
        "spare_parts": "ಸ್ಪೇರ್ ಪಾರ್ಟ್ಸ್",
        "vibration": "ಕಂಪನ",
        "temperature": "ತಾಪಮಾನ",
        "pressure": "ಒತ್ತಡ",
        "bearing": "ಬೇರಿಂಗ್",
        "safety_warning": "ಸುರಕ್ಷತಾ ಎಚ್ಚರಿಕೆ",
        "pending_approval": "ಎಂಜಿನಿಯರ್ ಅನುಮೋದನೆ ಬಾಕಿ ಇದೆ",
        "unresolved_incidents": "ಪರಿಹರಿಸದ ಘಟನೆಗಳು",
        "no_open_incidents": "ಯಾವುದೇ ತೆರೆದ ಘಟನೆಗಳಿಲ್ಲ",
        "translated_note": "ಕನ್ನಡ ಅನುವಾದ",
        "ticket": "ಟಿಕೆಟ್",
        "next_action": "ಮುಂದಿನ ಕ್ರಮ",
        "citations": "ಉಲ್ಲೇಖಗಳು",
        "shift": "ಶಿಫ್ಟ್",
        "draft": "ಕರಡು",
    },
    "te-IN": {
        "alert_prefix": "హెచ్చరిక",
        "handover_title": "షిఫ్ట్ హ్యాండ్‌ఓవర్ సారాంశం",
        "monitor_only": "క్రియెంట్ సాక్ష్యాలను మాత్రమే పర్యవేక్షిస్తుంది; యంత్రాలను నియంత్రించదు.",
        "check_maintenance": "నిర్వహణ తనిఖీ స్థితిని ధృవీకరించండి",
        "spare_parts": "స్పేర్ పార్ట్స్",
        "vibration": "వైబ్రేషన్",
        "temperature": "ఉష్ణోగ్రత",
        "pressure": "పీడనం",
        "bearing": "బేరింగ్",
        "safety_warning": "భద్రతా హెచ్చరిక",
        "pending_approval": "ఇంజనీర్ ఆమోదం పెండింగ్‌లో ఉంది",
        "unresolved_incidents": "పరిష్కారం కాని సంఘటనలు",
        "no_open_incidents": "తెరిచిన సంఘటనలు లేవు",
        "translated_note": "తెలుగు అనువాదం",
        "ticket": "టికెట్",
        "next_action": "తదుపరి చర్య",
        "citations": "ఆధారాలు",
        "shift": "షిఫ్ట్",
        "draft": "డ్రాఫ్ట్",
    },
    "ml-IN": {
        "alert_prefix": "മുന്നറിയിപ്പ്",
        "handover_title": "ഷിഫ്റ്റ് കൈമാറ്റ സംഗ്രഹം",
        "monitor_only": "ക്രിയന്റ് തെളിവുകൾ മാത്രം നിരീക്ഷിക്കുന്നു; യന്ത്രങ്ങളെ നിയന്ത്രിക്കില്ല.",
        "check_maintenance": "അറ്റകുറ്റപ്പണി പരിശോധനാ നില ഉറപ്പാക്കുക",
        "spare_parts": "സ്പെയർ പാർട്സ്",
        "vibration": "കമ്പനം",
        "temperature": "താപനില",
        "pressure": "മർദ്ദം",
        "bearing": "ബെയറിംഗ്",
        "safety_warning": "സുരക്ഷാ മുന്നറിയിപ്പ്",
        "pending_approval": "എഞ്ചിനീയർ അംഗീകാരം ബാക്കിയാണ്",
        "unresolved_incidents": "പരിഹരിക്കാത്ത സംഭവങ്ങൾ",
        "no_open_incidents": "തുറന്ന സംഭവങ്ങൾ ഇല്ല",
        "translated_note": "മലയാളം വിവർത്തനം",
        "ticket": "ടിക്കറ്റ്",
        "next_action": "അടുത്ത നടപടി",
        "citations": "റഫറൻസുകൾ",
        "shift": "ഷിഫ്റ്റ്",
        "draft": "കരട്",
    },
    "mr-IN": {
        "alert_prefix": "इशारा",
        "handover_title": "शिफ्ट हँडओव्हर सारांश",
        "monitor_only": "क्रियंट फक्त पुराव्यांचे निरीक्षण करते; यंत्रे नियंत्रित करत नाही.",
        "check_maintenance": "देखभाल तपासणी स्थिती तपासा",
        "spare_parts": "स्पेअर पार्ट्स",
        "vibration": "कंपन",
        "temperature": "तापमान",
        "pressure": "दाब",
        "bearing": "बेरिंग",
        "safety_warning": "सुरक्षा इशारा",
        "pending_approval": "अभियंता मंजुरी प्रलंबित आहे",
        "unresolved_incidents": "न सुटलेल्या घटना",
        "no_open_incidents": "कोणतीही खुली घटना नाही",
        "translated_note": "मराठी भाषांतर",
        "ticket": "तिकीट",
        "next_action": "पुढील कारवाई",
        "citations": "संदर्भ",
        "shift": "शिफ्ट",
        "draft": "मसुदा",
    },
    "bn-IN": {
        "alert_prefix": "সতর্কতা",
        "handover_title": "শিফট হ্যান্ডওভার সারাংশ",
        "monitor_only": "ক্রিয়েন্ট কেবল প্রমাণ পর্যবেক্ষণ করে; মেশিন নিয়ন্ত্রণ করে না।",
        "check_maintenance": "রক্ষণাবেক্ষণ পরিদর্শনের অবস্থা যাচাই করুন",
        "spare_parts": "স্পেয়ার পার্টস",
        "vibration": "কম্পন",
        "temperature": "তাপমাত্রা",
        "pressure": "চাপ",
        "bearing": "বেয়ারিং",
        "safety_warning": "নিরাপত্তা সতর্কতা",
        "pending_approval": "প্রকৌশলীর অনুমোদন অপেক্ষমাণ",
        "unresolved_incidents": "অমীমাংসিত ঘটনা",
        "no_open_incidents": "কোনো খোলা ঘটনা নেই",
        "translated_note": "বাংলা অনুবাদ",
        "ticket": "টিকিট",
        "next_action": "পরবর্তী পদক্ষেপ",
        "citations": "তথ্যসূত্র",
        "shift": "শিফট",
        "draft": "খসড়া",
    },
    "gu-IN": {
        "alert_prefix": "ચેતવણી",
        "handover_title": "શિફ્ટ હેન્ડઓવર સારાંશ",
        "monitor_only": "ક્રિયન્ટ ફક્ત પુરાવાનું નિરીક્ષણ કરે છે; મશીન નિયંત્રિત કરતું નથી.",
        "check_maintenance": "જાળવણી તપાસની સ્થિતિ ચકાસો",
        "spare_parts": "સ્પેર પાર્ટ્સ",
        "vibration": "કંપન",
        "temperature": "તાપમાન",
        "pressure": "દબાણ",
        "bearing": "બેરિંગ",
        "safety_warning": "સુરક્ષા ચેતવણી",
        "pending_approval": "એન્જિનિયર મંજૂરી બાકી છે",
        "unresolved_incidents": "ઉકેલાયા વગરની ઘટનાઓ",
        "no_open_incidents": "કોઈ ખુલ્લી ઘટના નથી",
        "translated_note": "ગુજરાતી અનુવાદ",
        "ticket": "ટિકિટ",
        "next_action": "આગળનું પગલું",
        "citations": "સંદર્ભો",
        "shift": "શિફ્ટ",
        "draft": "ડ્રાફ્ટ",
    },
    "pa-IN": {
        "alert_prefix": "ਚੇਤਾਵਨੀ",
        "handover_title": "ਸ਼ਿਫਟ ਹੈਂਡਓਵਰ ਸਾਰ",
        "monitor_only": "ਕ੍ਰਿਅੰਟ ਸਿਰਫ਼ ਸਬੂਤਾਂ ਦੀ ਨਿਗਰਾਨੀ ਕਰਦਾ ਹੈ; ਮਸ਼ੀਨਾਂ ਨੂੰ ਕੰਟਰੋਲ ਨਹੀਂ ਕਰਦਾ।",
        "check_maintenance": "ਮੁਰੰਮਤ ਜਾਂਚ ਸਥਿਤੀ ਦੀ ਪੁਸ਼ਟੀ ਕਰੋ",
        "spare_parts": "ਸਪੇਅਰ ਪਾਰਟਸ",
        "vibration": "ਕੰਪਨ",
        "temperature": "ਤਾਪਮਾਨ",
        "pressure": "ਦਬਾਅ",
        "bearing": "ਬੇਅਰਿੰਗ",
        "safety_warning": "ਸੁਰੱਖਿਆ ਚੇਤਾਵਨੀ",
        "pending_approval": "ਇੰਜੀਨੀਅਰ ਦੀ ਮਨਜ਼ੂਰੀ ਬਾਕੀ ਹੈ",
        "unresolved_incidents": "ਅਣਸੁਲਝੀਆਂ ਘਟਨਾਵਾਂ",
        "no_open_incidents": "ਕੋਈ ਖੁੱਲ੍ਹੀ ਘਟਨਾ ਨਹੀਂ ਹੈ",
        "translated_note": "ਪੰਜਾਬੀ ਅਨੁਵਾਦ",
        "ticket": "ਟਿਕਟ",
        "next_action": "ਅਗਲੀ ਕਾਰਵਾਈ",
        "citations": "ਹਵਾਲੇ",
        "shift": "ਸ਼ਿਫਟ",
        "draft": "ਡਰਾਫਟ",
    },
    "or-IN": {
        "alert_prefix": "ସତର୍କତା",
        "handover_title": "ଶିଫ୍ଟ ହ୍ୟାଣ୍ଡଓଭର ସାରାଂଶ",
        "monitor_only": "କ୍ରିୟଣ୍ଟ କେବଳ ପ୍ରମାଣ ନିରୀକ୍ଷଣ କରେ; ମେସିନ୍ ନିୟନ୍ତ୍ରଣ କରେ ନାହିଁ।",
        "check_maintenance": "ରକ୍ଷଣାବେକ୍ଷଣ ଯାଞ୍ଚ ସ୍ଥିତି ନିଶ୍ଚିତ କରନ୍ତୁ",
        "spare_parts": "ସ୍ପେୟାର ପାର୍ଟସ୍",
        "vibration": "କମ୍ପନ",
        "temperature": "ତାପମାତ୍ରା",
        "pressure": "ଚାପ",
        "bearing": "ବେୟାରିଂ",
        "safety_warning": "ସୁରକ୍ଷା ସତର୍କତା",
        "pending_approval": "ଇଞ୍ଜିନିୟର ଅନୁମୋଦନ ବାକି ଅଛି",
        "unresolved_incidents": "ଅସମାହିତ ଘଟଣା",
        "no_open_incidents": "କୌଣସି ଖୋଲା ଘଟଣା ନାହିଁ",
        "translated_note": "ଓଡ଼ିଆ ଅନୁବାଦ",
        "ticket": "ଟିକେଟ୍",
        "next_action": "ପରବର୍ତ୍ତୀ ପଦକ୍ଷେପ",
        "citations": "ଆଧାର",
        "shift": "ଶିଫ୍ଟ",
        "draft": "ଡ୍ରାଫ୍ଟ",
    },
    "en-IN": {
        "alert_prefix": "Alert",
        "handover_title": "Shift Handover Briefing",
        "monitor_only": "Kriyant monitors evidence only and never controls PLC actuators.",
        "check_maintenance": "Verify maintenance inspection status",
        "spare_parts": "spare parts",
        "vibration": "vibration",
        "temperature": "temperature",
        "pressure": "pressure",
        "bearing": "bearing",
        "safety_warning": "Safety Warning",
        "pending_approval": "Pending engineer approval",
        "unresolved_incidents": "unresolved incident(s)",
        "no_open_incidents": "no open incidents",
        "translated_note": "English",
        "ticket": "ticket",
        "next_action": "Next action",
        "citations": "Citations",
        "shift": "shift",
        "draft": "draft",
    },
}

_GLOSSARY_SOURCE_TERMS: list[tuple[str, str]] = [
    ("safety warning", "safety_warning"),
    ("pending engineer approval", "pending_approval"),
    ("pending approval", "pending_approval"),
    ("unresolved incidents", "unresolved_incidents"),
    ("no open incidents", "no_open_incidents"),
    ("spare parts", "spare_parts"),
    ("vibration", "vibration"),
    ("temperature", "temperature"),
    ("pressure", "pressure"),
    ("bearing", "bearing"),
    ("ticket", "ticket"),
    ("shift", "shift"),
    ("draft", "draft"),
]

_LANG_PITCH_HZ: dict[str, float] = {
    "ta-IN": 261.63,
    "hi-IN": 293.66,
    "kn-IN": 311.13,
    "te-IN": 329.63,
    "ml-IN": 349.23,
    "mr-IN": 369.99,
    "bn-IN": 392.00,
    "gu-IN": 415.30,
    "pa-IN": 440.00,
    "or-IN": 466.16,
    "en-IN": 277.18,
}


def generate_playable_wav_base64(text: str, language_code: str = "en-IN") -> tuple[str, int]:
    """Generate a lightweight, valid PCM WAV chime/cadence playable in browsers.

    Uses pure Python stdlib ``wave`` + ``struct`` + ``math`` (no external audio libs).
    """
    sample_rate = 16000
    duration_ms = max(480, min(1400, 380 + len(text or "") * 6))
    num_samples = int(sample_rate * duration_ms / 1000)
    base_freq = _LANG_PITCH_HZ.get(language_code, 300.0)
    tones = (base_freq, base_freq * 1.25, base_freq * 1.5)

    frames = bytearray()
    seg = max(1, num_samples // len(tones))
    for i in range(num_samples):
        tone_idx = min(len(tones) - 1, i // seg)
        local_pos = (i % seg) / seg
        freq = tones[tone_idx]
        # Smooth attack/release envelope to avoid clicking
        envelope = math.sin(math.pi * local_pos) ** 0.7
        sample = 0.22 * envelope * (
            0.75 * math.sin(2.0 * math.pi * freq * i / sample_rate)
            + 0.25 * math.sin(2.0 * math.pi * freq * 2.0 * i / sample_rate)
        )
        pcm = max(-32767, min(32767, int(sample * 32767)))
        frames.extend(struct.pack("<h", pcm))

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(bytes(frames))

    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return b64, duration_ms


def _extract_json_object(text: str) -> dict[str, Any] | None:
    raw = (text or "").strip()
    if not raw:
        return None
    try:
        obj = json.loads(raw)
        return obj if isinstance(obj, dict) else None
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", raw, flags=re.DOTALL)
        if not match:
            return None
        try:
            obj = json.loads(match.group(0))
            return obj if isinstance(obj, dict) else None
        except json.JSONDecodeError:
            return None


def _extract_responses_text(data: dict[str, Any]) -> str:
    if isinstance(data.get("output_text"), str) and data["output_text"].strip():
        return data["output_text"].strip()
    output = data.get("output")
    if isinstance(output, list):
        chunks: list[str] = []
        for item in output:
            if not isinstance(item, dict):
                continue
            for content in item.get("content", []):
                if isinstance(content, dict) and isinstance(content.get("text"), str):
                    chunks.append(content["text"])
        return " ".join(chunks).strip()
    return ""


def _extract_text_from_pdf_bytes(raw: bytes) -> str:
    """Pure-Python heuristic text extraction from PDF bytes (handles uncompressed & FlateDecode)."""
    if not raw.startswith(b"%PDF"):
        return raw.decode("utf-8", errors="ignore")

    extracted_chunks: list[str] = []

    def _pull_pdf_strings(chunk: bytes) -> None:
        text = chunk.decode("latin-1", errors="ignore")
        # Extract PDF literal strings inside parentheses in text blocks
        for match in re.finditer(r"\(([^()\\]*(?:\\.[^()\\]*)*)\)", text):
            candidate = match.group(1)
            candidate = (
                candidate.replace(r"\(", "(")
                .replace(r"\)", ")")
                .replace(r"\n", "\n")
                .replace(r"\r", " ")
                .replace(r"\\", "\\")
            )
            cleaned = "".join(ch if (ch.isprintable() or ch in "\n\t") else " " for ch in candidate).strip()
            if len(cleaned) >= 2:
                extracted_chunks.append(cleaned)

    for stream_match in re.finditer(rb"stream\r?\n(.*?)\r?\nendstream", raw, flags=re.DOTALL):
        stream_data = stream_match.group(1)
        decompressed = None
        try:
            decompressed = zlib.decompress(stream_data)
        except zlib.error:
            decompressed = stream_data
        _pull_pdf_strings(decompressed)

    if not extracted_chunks:
        _pull_pdf_strings(raw)

    if not extracted_chunks:
        # Final fallback: pull readable ASCII lines
        ascii_text = raw.decode("latin-1", errors="ignore")
        lines = [
            line.strip()
            for line in re.findall(r"[A-Za-z0-9][A-Za-z0-9 \-:.,/()\[\]]{5,}", ascii_text)
            if not line.startswith(("obj", "endobj", "xref", "trailer", "startxref", "Filter", "Length"))
        ]
        return "\n".join(lines)

    return "\n".join(extracted_chunks)


def heuristic_extract_document(text: str, filename: str = "manual.txt") -> dict[str, Any]:
    """Extract fault codes, repair steps, safety warnings, and spare parts from manual/SOP text."""
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in (text or "").splitlines()]
    lines = [ln for ln in lines if ln]

    fault_codes: list[dict[str, str]] = []
    seen_faults: set[str] = set()
    fault_pattern = re.compile(
        r"\b((?:E|ERR|ALM|ALARM|FLT|FAULT|WARN|W)[-_]?\d{2,5}|[A-Z]{2,4}-\d{3,4})\b"
    )
    # Exclude obvious part number prefixes from fault code list
    part_prefixes = ("SKF-", "BRG-", "PN-", "SEAL-", "OIL-", "FLT-KIT", "BELT-", "VLV-", "GSK-", "IMP-", "NSK-")

    for line in lines:
        for m in fault_pattern.finditer(line.upper()):
            code = m.group(1)
            if code in seen_faults or code.startswith(part_prefixes):
                continue
            # Also skip obvious ISO/SAP/machine IDs if line only references them as part/order
            if re.search(rf"\b(?:part|p/n|pn|sku|qty|quantity)\s*[:#]?\s*{re.escape(code)}", line, re.I):
                continue
            if code.startswith(("ISO-", "SAP-", "EXP-", "WO-", "PO-")):
                continue
            seen_faults.add(code)
            severity = "critical" if any(k in line.lower() for k in ("critical", "stop", "trip", "danger", "overheat", "shutdown")) else (
                "warning" if any(k in line.lower() for k in ("warn", "high", "drift", "excess", "elevated")) else "info"
            )
            fault_codes.append({"code": code, "description": line[:220], "severity": severity})

    safety_keywords = (
        "warning",
        "caution",
        "danger",
        "loto",
        "lockout",
        "tagout",
        "ppe",
        "high voltage",
        "hot surface",
        "de-energize",
        "isolat",
        "glove",
        "goggles",
        "hazard",
        "do not touch",
        "pressure relief",
        "guard",
    )
    safety_warnings: list[str] = []
    seen_safety: set[str] = set()
    for line in lines:
        low = line.lower()
        if any(k in low for k in safety_keywords):
            if line not in seen_safety:
                seen_safety.add(line)
                safety_warnings.append(line[:240])

    repair_steps: list[dict[str, Any]] = []
    step_num = 1
    action_verbs = (
        "inspect",
        "check",
        "verify",
        "replace",
        "clean",
        "lubricate",
        "tighten",
        "align",
        "torque",
        "measure",
        "isolate",
        "remove",
        "install",
        "reset",
        "calibrate",
        "flush",
        "re-grease",
        "grease",
        "test",
    )
    for line in lines:
        low = line.lower()
        is_numbered = bool(re.match(r"^(?:step\s*\d+[\).:\-]?|\d+[\).:\-])\s+", line, re.I))
        is_bullet_action = line.startswith(("-", "*", "•")) and any(v in low for v in action_verbs)
        is_imperative = any(low.startswith(v + " ") for v in action_verbs)
        if is_numbered or is_bullet_action or is_imperative:
            cleaned_step = re.sub(r"^(?:step\s*\d+[\).:\-]?|\d+[\).:\-]|[-*•])\s+", "", line, flags=re.I).strip()
            if len(cleaned_step) >= 8:
                repair_steps.append({"step": step_num, "instruction": cleaned_step[:240]})
                step_num += 1

    spare_parts: list[dict[str, Any]] = []
    seen_parts: set[str] = set()
    part_pattern = re.compile(
        r"\b((?:SKF|NSK|FAG|BRG|PN|P/N|SEAL|GSK|BELT|VLV|IMP|MTR|SNR|FILT|OIL|GRS)[-_][A-Z0-9\-]{2,14})\b",
        re.I,
    )
    part_keywords = ("bearing", "seal", "gasket", "belt", "grease", "filter", "coupler", "coupling", "impeller", "valve", "sensor", "o-ring", "bolt", "spare", "part")
    for line in lines:
        matches = list(part_pattern.finditer(line))
        if matches:
            for m in matches:
                part_no = m.group(1).upper()
                if part_no in seen_parts:
                    continue
                seen_parts.add(part_no)
                qty_match = re.search(r"(?:qty|quantity|x)\s*[:=]?\s*(\d+)", line, re.I)
                qty = int(qty_match.group(1)) if qty_match else 1
                spare_parts.append(
                    {
                        "part_number": part_no,
                        "description": line[:180],
                        "recommended_qty": qty,
                    }
                )
        elif any(k in line.lower() for k in part_keywords) and re.search(r"\b(?:part|spare|qty|replace with)\b", line, re.I):
            code_guess = f"REF-{len(spare_parts) + 1:03d}"
            if line not in seen_parts:
                seen_parts.add(line)
                spare_parts.append(
                    {
                        "part_number": code_guess,
                        "description": line[:180],
                        "recommended_qty": 1,
                    }
                )

    return {
        "filename": filename,
        "fault_codes": fault_codes,
        "repair_steps": repair_steps,
        "safety_warnings": safety_warnings,
        "spare_parts": spare_parts,
        "summary": (
            f"Extracted {len(fault_codes)} fault code(s), {len(repair_steps)} repair step(s), "
            f"{len(safety_warnings)} safety warning(s), and {len(spare_parts)} spare part reference(s) "
            f"from {filename}."
        ),
    }


class SarvamUnifiedClient:
    """Unified client across all 6 Sarvam capabilities with live & deterministic mock modes."""

    def __init__(self, settings: SarvamSettings | None = None):
        self.settings = settings or SarvamSettings.from_env()

    @property
    def active_provider(self) -> str:
        return "sarvam_live" if self.settings.is_live else "sarvam_mock"

    def _headers(self, json_content: bool = True) -> dict[str, str]:
        headers = {"api-subscription-key": self.settings.api_key}
        if json_content:
            headers["Content-Type"] = "application/json"
        return headers

    def capabilities_status(self) -> dict[str, Any]:
        return {
            "provider": self.active_provider,
            "live_enabled": self.settings.is_live,
            "demo_mock_ai": self.settings.demo_mock_ai,
            "models": {
                "saaras_stt": self.settings.saaras_model,
                "bulbul_tts": self.settings.bulbul_model,
                "translate": self.settings.translate_model,
                "sarvam_105b": self.settings.reasoning_model,
                "token_factory": self.settings.token_factory_model,
                "document_intelligence": "sarvam-doc-intel:v1" if self.settings.is_live else "local-heuristic-fallback",
            },
            "supported_languages": list(SUPPORTED_LANGUAGES.keys()),
        }

    # 1. Saaras (STT)
    def transcribe(
        self,
        *,
        language_code: str = "en-IN",
        audio_bytes: bytes | None = None,
        filename: str = "command.wav",
        content_type: str = "audio/wav",
        override_transcript: str | None = None,
    ) -> dict[str, Any]:
        lang = normalize_language_code(language_code)
        if override_transcript and override_transcript.strip():
            return {
                "transcript": override_transcript.strip(),
                "language_code": lang,
                "provider": self.active_provider,
                "capability": "saaras_stt",
                "model": self.settings.saaras_model,
                "input_mode": "text_transcript",
                "confidence": 1.0,
            }

        fallback_reason: str | None = None
        if audio_bytes and self.settings.is_live:
            try:
                url = f"{self.settings.base_url}/speech-to-text"
                files = {"file": (filename, audio_bytes, content_type)}
                data = {"model": self.settings.saaras_model, "language_code": "od-IN" if lang == "or-IN" else lang}
                with httpx.Client(timeout=self.settings.timeout_seconds) as client:
                    resp = client.post(url, headers=self._headers(json_content=False), files=files, data=data)
                    resp.raise_for_status()
                    payload = resp.json()
                transcript = (payload.get("transcript") or "").strip()
                if transcript:
                    return {
                        "transcript": transcript,
                        "language_code": normalize_language_code(payload.get("language_code") or lang),
                        "provider": "sarvam_live",
                        "capability": "saaras_stt",
                        "model": self.settings.saaras_model,
                        "input_mode": "audio",
                        "confidence": 0.96,
                    }
                fallback_reason = "empty_live_transcript"
            except Exception as exc:
                fallback_reason = f"live_stt_error:{type(exc).__name__}"

        transcript = SAMPLE_VOICE_TRANSCRIPTS.get(lang, SAMPLE_VOICE_TRANSCRIPTS["en-IN"])
        result: dict[str, Any] = {
            "transcript": transcript,
            "language_code": lang,
            "provider": "sarvam_mock",
            "capability": "saaras_stt",
            "model": self.settings.saaras_model,
            "input_mode": "audio_mock" if audio_bytes else "sample_mock",
            "confidence": 0.94,
        }
        if fallback_reason:
            result["fallback_reason"] = fallback_reason
        return result

    # 2. Bulbul (TTS)
    def synthesize_speech(
        self,
        *,
        text: str,
        language_code: str = "en-IN",
        speaker: str | None = None,
    ) -> dict[str, Any]:
        lang = normalize_language_code(language_code)
        clipped = (text or "").strip()[:500]
        chosen_speaker = speaker or self.settings.bulbul_speaker
        fallback_reason: str | None = None

        if clipped and self.settings.is_live:
            try:
                url = f"{self.settings.base_url}/text-to-speech"
                payload = {
                    "text": clipped,
                    "target_language_code": "od-IN" if lang == "or-IN" else lang,
                    "speaker": chosen_speaker,
                    "model": self.settings.bulbul_model,
                }
                with httpx.Client(timeout=self.settings.timeout_seconds) as client:
                    resp = client.post(url, headers=self._headers(), json=payload)
                    resp.raise_for_status()
                    audios = resp.json().get("audios") or []
                if audios:
                    b64 = audios[0]
                    return {
                        "text": clipped,
                        "language_code": lang,
                        "speaker": chosen_speaker,
                        "audio_base64": b64,
                        "audio_format": "wav",
                        "audio_data_url": f"data:audio/wav;base64,{b64}",
                        "duration_ms": None,
                        "provider": "sarvam_live",
                        "capability": "bulbul_tts",
                        "model": self.settings.bulbul_model,
                    }
                fallback_reason = "empty_live_audio"
            except Exception as exc:
                fallback_reason = f"live_tts_error:{type(exc).__name__}"

        b64, duration_ms = generate_playable_wav_base64(clipped, lang)
        result: dict[str, Any] = {
            "text": clipped,
            "language_code": lang,
            "speaker": chosen_speaker,
            "audio_base64": b64,
            "audio_format": "wav",
            "audio_data_url": f"data:audio/wav;base64,{b64}",
            "duration_ms": duration_ms,
            "provider": "sarvam_mock",
            "capability": "bulbul_tts",
            "model": self.settings.bulbul_model,
        }
        if fallback_reason:
            result["fallback_reason"] = fallback_reason
        return result

    # 3. Sarvam Translate (10 Indian languages + English)
    def translate(
        self,
        *,
        text: str,
        source_language_code: str = "en-IN",
        target_language_code: str = "ta-IN",
    ) -> dict[str, Any]:
        src = normalize_language_code(source_language_code)
        tgt = normalize_language_code(target_language_code)
        raw_text = (text or "").strip()

        if not raw_text:
            return {
                "source_text": "",
                "translated_text": "",
                "source_language_code": src,
                "target_language_code": tgt,
                "target_language_name": SUPPORTED_LANGUAGES[tgt]["name"],
                "provider": self.active_provider,
                "capability": "sarvam_translate",
                "model": self.settings.translate_model,
            }

        if src == tgt:
            return {
                "source_text": raw_text,
                "translated_text": raw_text,
                "source_language_code": src,
                "target_language_code": tgt,
                "target_language_name": SUPPORTED_LANGUAGES[tgt]["name"],
                "provider": self.active_provider,
                "capability": "sarvam_translate",
                "model": self.settings.translate_model,
            }

        fallback_reason: str | None = None
        if self.settings.is_live:
            try:
                url = f"{self.settings.base_url}/translate"
                body = {
                    "input": raw_text,
                    "source_language_code": "od-IN" if src == "or-IN" else src,
                    "target_language_code": "od-IN" if tgt == "or-IN" else tgt,
                    "model": self.settings.translate_model,
                }
                with httpx.Client(timeout=self.settings.timeout_seconds) as client:
                    resp = client.post(url, headers=self._headers(), json=body)
                    resp.raise_for_status()
                    translated = (resp.json().get("translated_text") or "").strip()
                if translated:
                    return {
                        "source_text": raw_text,
                        "translated_text": translated,
                        "source_language_code": src,
                        "target_language_code": tgt,
                        "target_language_name": SUPPORTED_LANGUAGES[tgt]["name"],
                        "provider": "sarvam_live",
                        "capability": "sarvam_translate",
                        "model": self.settings.translate_model,
                    }
                fallback_reason = "empty_live_translation"
            except Exception as exc:
                fallback_reason = f"live_translate_error:{type(exc).__name__}"

        # Deterministic native-script mock localization preserving IDs, citations, and numbers
        phrases = _PHRASE_TRANSLATIONS[tgt]
        if tgt == "en-IN":
            translated = raw_text
            for lang_code, pdict in _PHRASE_TRANSLATIONS.items():
                if lang_code == "en-IN":
                    continue
                for k, localized_val in pdict.items():
                    if localized_val and localized_val in translated:
                        translated = translated.replace(localized_val, _PHRASE_TRANSLATIONS["en-IN"].get(k, localized_val))
            # Strip mock prefix tags if translating back to English
            translated = re.sub(r"^\[[^\]]+\]\s*", "", translated)
        else:
            body_text = raw_text
            for src_term, key in _GLOSSARY_SOURCE_TERMS:
                body_text = re.sub(
                    rf"\b{re.escape(src_term)}\b",
                    phrases[key],
                    body_text,
                    flags=re.IGNORECASE,
                )
            translated = f"[{phrases['translated_note']}] {body_text}"

        result: dict[str, Any] = {
            "source_text": raw_text,
            "translated_text": translated,
            "source_language_code": src,
            "target_language_code": tgt,
            "target_language_name": SUPPORTED_LANGUAGES[tgt]["name"],
            "target_native_name": SUPPORTED_LANGUAGES[tgt]["native"],
            "provider": "sarvam_mock",
            "capability": "sarvam_translate",
            "model": self.settings.translate_model,
        }
        if fallback_reason:
            result["fallback_reason"] = fallback_reason
        return result

    # 4. Sarvam 105B (reasoning, planning, workflow DAG generation)
    def reason_json(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        fallback_payload: dict[str, Any],
    ) -> dict[str, Any]:
        fallback_reason: str | None = None
        if self.settings.is_live:
            try:
                url = f"{self.settings.token_factory_base_url}/chat/completions"
                body = {
                    "model": self.settings.reasoning_model,
                    "reasoning_effort": "none",
                    "max_tokens": 1024,
                    "temperature": 0.0,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                }
                with httpx.Client(timeout=max(self.settings.timeout_seconds, 30.0)) as client:
                    resp = client.post(url, headers=self._headers(), json=body)
                    resp.raise_for_status()
                    content = resp.json()["choices"][0]["message"]["content"]
                parsed = _extract_json_object(content)
                if parsed is not None:
                    return {
                        "data": parsed,
                        "provider": "sarvam_live",
                        "capability": "sarvam_105b",
                        "model": self.settings.reasoning_model,
                    }
                fallback_reason = "invalid_live_json"
            except Exception as exc:
                fallback_reason = f"live_105b_error:{type(exc).__name__}"

        result: dict[str, Any] = {
            "data": fallback_payload,
            "provider": "sarvam_mock",
            "capability": "sarvam_105b",
            "model": self.settings.reasoning_model,
        }
        if fallback_reason:
            result["fallback_reason"] = fallback_reason
        return result

    # 5. Token Factory (Gemma grounded summaries & handovers)
    def summarize_grounded(
        self,
        *,
        asset_id: str,
        asset_name: str,
        from_shift: str,
        to_shift: str,
        outgoing_owner: str,
        incoming_owner: str,
        language_code: str,
        incidents: list[dict[str, Any]],
        tickets: list[dict[str, Any]],
        citations: list[dict[str, Any]],
    ) -> dict[str, Any]:
        lang = normalize_language_code(language_code)
        lang_meta = SUPPORTED_LANGUAGES[lang]
        fallback_reason: str | None = None

        facts = {
            "asset": {"id": asset_id, "name": asset_name},
            "shift_transition": {
                "from": from_shift,
                "to": to_shift,
                "outgoing_owner": outgoing_owner,
                "incoming_owner": incoming_owner,
            },
            "incidents": incidents,
            "tickets": tickets,
            "citations": citations,
        }

        if self.settings.is_live:
            try:
                prompt = (
                    f"Write a concise, grounded 3-sentence factory shift handover briefing in {lang_meta['name']} "
                    f"({lang_meta['script']} script). Preserve asset IDs, ticket numbers, and citation tags like [EXP-101] verbatim. "
                    "Never invent limits, never recommend PLC writes, and explicitly state Kriyant monitors evidence only.\n"
                    f"FACTS:\n{json.dumps(facts, indent=2)}"
                )
                with httpx.Client(timeout=max(self.settings.timeout_seconds, 30.0)) as client:
                    resp = client.post(
                        f"{self.settings.token_factory_base_url}/responses",
                        headers=self._headers(),
                        json={"model": self.settings.token_factory_model, "input": prompt},
                    )
                    if resp.status_code < 400:
                        text = _extract_responses_text(resp.json())
                        if text:
                            return {
                                "summary": text,
                                "language_code": lang,
                                "provider": "sarvam_live",
                                "capability": "token_factory",
                                "model": self.settings.token_factory_model,
                            }
                    chat_resp = client.post(
                        f"{self.settings.token_factory_base_url}/chat/completions",
                        headers=self._headers(),
                        json={
                            "model": self.settings.token_factory_model,
                            "temperature": 0.2,
                            "messages": [
                                {"role": "system", "content": "Write strictly grounded shift handovers citing only supplied facts."},
                                {"role": "user", "content": prompt},
                            ],
                        },
                    )
                    chat_resp.raise_for_status()
                    text = (chat_resp.json()["choices"][0]["message"]["content"] or "").strip()
                    if text:
                        return {
                            "summary": text,
                            "language_code": lang,
                            "provider": "sarvam_live",
                            "capability": "token_factory",
                            "model": self.settings.token_factory_model,
                        }
                fallback_reason = "empty_live_summary"
            except Exception as exc:
                fallback_reason = f"live_token_factory_error:{type(exc).__name__}"

        # Deterministic grounded multilingual handover briefing
        p = _PHRASE_TRANSLATIONS[lang]
        cite_str = ", ".join(
            f"[{c.get('id') or c.get('record_id') or 'EXP'}] {c.get('title', '')}".strip()
            for c in citations
        ) or "None"
        ticket_str = ", ".join(
            str(t.get("ticket_number") or t.get("id") or "DRAFT")
            for t in tickets
        ) or "None"

        if incidents:
            top = incidents[0]
            metric = top.get("metric") or top.get("signal") or "telemetry"
            peak = top.get("peak_value", "N/A")
            dur = top.get("sustained_seconds", "N/A")
            summary = (
                f"{p['handover_title']} ({from_shift} → {to_shift}) — {asset_name} ({asset_id}): "
                f"{outgoing_owner} → {incoming_owner}. "
                f"{len(incidents)} {p['unresolved_incidents']} ({metric}, peak={peak}, {dur}s); "
                f"{p['ticket']}: {ticket_str}. "
                f"{p['citations']}: {cite_str}. "
                f"{p['next_action']}: {p['check_maintenance']}. "
                f"{p['monitor_only']}"
            )
        else:
            summary = (
                f"{p['handover_title']} ({from_shift} → {to_shift}) — {asset_name} ({asset_id}): "
                f"{outgoing_owner} → {incoming_owner}. "
                f"{p['no_open_incidents']}. "
                f"{p['ticket']}: {ticket_str}. "
                f"{p['citations']}: {cite_str}. "
                f"{p['monitor_only']}"
            )

        result: dict[str, Any] = {
            "summary": summary,
            "language_code": lang,
            "language_name": lang_meta["name"],
            "provider": "sarvam_mock",
            "capability": "token_factory",
            "model": self.settings.token_factory_model,
        }
        if fallback_reason:
            result["fallback_reason"] = fallback_reason
        return result

    # 6. Document Intelligence (manual/SOP extraction with local fallback)
    def extract_document(
        self,
        *,
        text: str | None = None,
        file_bytes: bytes | None = None,
        filename: str = "manual.txt",
    ) -> dict[str, Any]:
        raw_text = (text or "").strip()
        extraction_method = "text_heuristic"
        if not raw_text and file_bytes:
            if file_bytes.startswith(b"%PDF") or filename.lower().endswith(".pdf"):
                raw_text = _extract_text_from_pdf_bytes(file_bytes)
                extraction_method = "pdf_heuristic"
            else:
                raw_text = file_bytes.decode("utf-8", errors="ignore")
                extraction_method = "bytes_utf8_heuristic"

        fallback_reason: str | None = None
        if raw_text and self.settings.is_live:
            try:
                system_prompt = (
                    "Extract structured maintenance knowledge from this industrial manual/SOP. "
                    "Return JSON ONLY with keys: fault_codes (list of {code, description, severity}), "
                    "repair_steps (list of {step, instruction}), safety_warnings (list of strings), "
                    "spare_parts (list of {part_number, description, recommended_qty}), summary (string). "
                    "Do NOT invent operating limits or PLC write commands."
                )
                url = f"{self.settings.token_factory_base_url}/chat/completions"
                body = {
                    "model": self.settings.reasoning_model,
                    "temperature": 0.0,
                    "max_tokens": 1200,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": f"Filename: {filename}\n\n{raw_text[:8000]}"},
                    ],
                }
                with httpx.Client(timeout=max(self.settings.timeout_seconds, 30.0)) as client:
                    resp = client.post(url, headers=self._headers(), json=body)
                    resp.raise_for_status()
                    parsed = _extract_json_object(resp.json()["choices"][0]["message"]["content"])
                if parsed and isinstance(parsed, dict):
                    return {
                        "filename": filename,
                        "fault_codes": parsed.get("fault_codes") or [],
                        "repair_steps": parsed.get("repair_steps") or [],
                        "safety_warnings": parsed.get("safety_warnings") or [],
                        "spare_parts": parsed.get("spare_parts") or [],
                        "summary": parsed.get("summary") or f"Extracted structured data from {filename}.",
                        "extraction_method": "sarvam_doc_intelligence_live",
                        "provider": "sarvam_live",
                        "capability": "document_intelligence",
                        "model": self.settings.reasoning_model,
                        "source_chars": len(raw_text),
                    }
                fallback_reason = "invalid_live_doc_json"
            except Exception as exc:
                fallback_reason = f"live_doc_intel_error:{type(exc).__name__}"

        extracted = heuristic_extract_document(raw_text, filename=filename)
        extracted.update(
            {
                "extraction_method": extraction_method,
                "provider": "sarvam_mock",
                "capability": "document_intelligence",
                "model": "local-heuristic-fallback",
                "source_chars": len(raw_text),
            }
        )
        if fallback_reason:
            extracted["fallback_reason"] = fallback_reason
        return extracted
