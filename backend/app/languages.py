"""Single source of truth for Sarvam-supported languages in Kriyant.

Covers 22 scheduled Indian languages plus Indian English. Bulbul v3 accepts
only the 11 core codes, so extended languages keep a native-script identity
and a safe Bulbul fallback for speech.
"""
from typing import Literal, TypedDict


class LanguageSpec(TypedDict):
    code: str
    name: str
    native_name: str
    script: str
    stt_supported: bool
    llm_supported: bool
    translate_supported: bool
    tts_native: bool
    tts_fallback_code: str


# Bulbul v3 rejects any target_language_code outside this set with HTTP 400.
BULBUL_TTS_CODES = frozenset({
    "en-IN", "hi-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN",
    "mr-IN", "gu-IN", "bn-IN", "pa-IN", "od-IN",
})

LanguageCode = Literal[
    "en-IN", "hi-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "mr-IN", "gu-IN", "bn-IN", "pa-IN", "od-IN",
    "as-IN", "ur-IN", "ne-IN", "kok-IN", "ks-IN", "sd-IN", "sa-IN", "sat-IN", "mni-IN", "brx-IN", "mai-IN", "doi-IN",
]


def _spec(
    code: str,
    name: str,
    native_name: str,
    script: str,
    *,
    tts_native: bool,
    tts_fallback_code: str,
) -> LanguageSpec:
    return {
        "code": code,
        "name": name,
        "native_name": native_name,
        "script": script,
        "stt_supported": True,
        "llm_supported": True,
        "translate_supported": True,
        "tts_native": tts_native,
        "tts_fallback_code": tts_fallback_code,
    }


SUPPORTED_LANGUAGES: list[LanguageSpec] = [
    _spec("en-IN", "English (India)", "English (India)", "Latin", tts_native=True, tts_fallback_code="en-IN"),
    _spec("hi-IN", "Hindi", "हिन्दी", "Devanagari", tts_native=True, tts_fallback_code="hi-IN"),
    _spec("ta-IN", "Tamil", "தமிழ்", "Tamil", tts_native=True, tts_fallback_code="ta-IN"),
    _spec("te-IN", "Telugu", "తెలుగు", "Telugu", tts_native=True, tts_fallback_code="te-IN"),
    _spec("kn-IN", "Kannada", "ಕನ್ನಡ", "Kannada", tts_native=True, tts_fallback_code="kn-IN"),
    _spec("ml-IN", "Malayalam", "മലയാളം", "Malayalam", tts_native=True, tts_fallback_code="ml-IN"),
    _spec("mr-IN", "Marathi", "मराठी", "Devanagari", tts_native=True, tts_fallback_code="mr-IN"),
    _spec("gu-IN", "Gujarati", "ગુજરાતી", "Gujarati", tts_native=True, tts_fallback_code="gu-IN"),
    _spec("bn-IN", "Bengali", "বাংলা", "Bengali", tts_native=True, tts_fallback_code="bn-IN"),
    _spec("pa-IN", "Punjabi", "ਪੰਜਾਬੀ", "Gurmukhi", tts_native=True, tts_fallback_code="pa-IN"),
    _spec("od-IN", "Odia", "ଓଡ଼ିଆ", "Odia", tts_native=True, tts_fallback_code="od-IN"),
    _spec("as-IN", "Assamese", "অসমীয়া", "Bengali-Assamese", tts_native=False, tts_fallback_code="bn-IN"),
    _spec("ur-IN", "Urdu", "اردو", "Perso-Arabic", tts_native=False, tts_fallback_code="hi-IN"),
    _spec("ne-IN", "Nepali", "नेपाली", "Devanagari", tts_native=False, tts_fallback_code="hi-IN"),
    _spec("kok-IN", "Konkani", "कोंकणी", "Devanagari", tts_native=False, tts_fallback_code="hi-IN"),
    _spec("ks-IN", "Kashmiri", "کٲشُر", "Perso-Arabic", tts_native=False, tts_fallback_code="hi-IN"),
    _spec("sd-IN", "Sindhi", "سنڌي", "Perso-Arabic", tts_native=False, tts_fallback_code="hi-IN"),
    _spec("sa-IN", "Sanskrit", "संस्कृतम्", "Devanagari", tts_native=False, tts_fallback_code="hi-IN"),
    _spec("sat-IN", "Santali", "ᱥᱟᱱᱛᱟᱲᱤ", "Ol Chiki", tts_native=False, tts_fallback_code="hi-IN"),
    _spec("mni-IN", "Manipuri", "মৈতৈলোন্", "Bengali-Assamese", tts_native=False, tts_fallback_code="bn-IN"),
    _spec("brx-IN", "Bodo", "बड़ो", "Devanagari", tts_native=False, tts_fallback_code="hi-IN"),
    _spec("mai-IN", "Maithili", "मैथिली", "Devanagari", tts_native=False, tts_fallback_code="hi-IN"),
    _spec("doi-IN", "Dogri", "डोगरी", "Devanagari", tts_native=False, tts_fallback_code="hi-IN"),
]

_BY_CODE = {item["code"]: item for item in SUPPORTED_LANGUAGES}


def resolve_tts_language(code: str) -> str:
    """Return a Bulbul v3 language code. Extended codes map to their fallback."""
    if code in BULBUL_TTS_CODES:
        return code
    spec = _BY_CODE.get(code)
    fallback = spec["tts_fallback_code"] if spec else "en-IN"
    return fallback if fallback in BULBUL_TTS_CODES else "en-IN"


def get_language_prompt_label(code: str) -> str:
    """Instruction label so the model writes in the requested language and script."""
    spec = _BY_CODE.get(code)
    if spec is None:
        return "English"
    if code == "en-IN":
        return "English (India) in Latin script"
    return f"{spec['name']} in {spec['script']} script"
