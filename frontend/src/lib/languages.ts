export type SupportedLanguage = {
  code: string;
  name: string;
  nativeName: string;
  script: string;
  sttSupported: boolean;
  llmSupported: boolean;
  translateSupported: boolean;
  ttsNative: boolean;
  ttsFallbackCode: string;
};

function language(
  code: string,
  name: string,
  nativeName: string,
  script: string,
  ttsNative: boolean,
  ttsFallbackCode: string,
): SupportedLanguage {
  return {
    code,
    name,
    nativeName,
    script,
    sttSupported: true,
    llmSupported: true,
    translateSupported: true,
    ttsNative,
    ttsFallbackCode,
  };
}

/** 22 scheduled Indian languages plus Indian English. Bulbul v3 speaks 11 natively. */
export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  language("en-IN", "English (India)", "English (India)", "Latin", true, "en-IN"),
  language("hi-IN", "Hindi", "हिन्दी", "Devanagari", true, "hi-IN"),
  language("ta-IN", "Tamil", "தமிழ்", "Tamil", true, "ta-IN"),
  language("te-IN", "Telugu", "తెలుగు", "Telugu", true, "te-IN"),
  language("kn-IN", "Kannada", "ಕನ್ನಡ", "Kannada", true, "kn-IN"),
  language("ml-IN", "Malayalam", "മലയാളം", "Malayalam", true, "ml-IN"),
  language("mr-IN", "Marathi", "मराठी", "Devanagari", true, "mr-IN"),
  language("gu-IN", "Gujarati", "ગુજરાતી", "Gujarati", true, "gu-IN"),
  language("bn-IN", "Bengali", "বাংলা", "Bengali", true, "bn-IN"),
  language("pa-IN", "Punjabi", "ਪੰਜਾਬੀ", "Gurmukhi", true, "pa-IN"),
  language("od-IN", "Odia", "ଓଡ଼ିଆ", "Odia", true, "od-IN"),
  language("as-IN", "Assamese", "অসমীয়া", "Bengali-Assamese", false, "bn-IN"),
  language("ur-IN", "Urdu", "اردو", "Perso-Arabic", false, "hi-IN"),
  language("ne-IN", "Nepali", "नेपाली", "Devanagari", false, "hi-IN"),
  language("kok-IN", "Konkani", "कोंकणी", "Devanagari", false, "hi-IN"),
  language("ks-IN", "Kashmiri", "کٲشُر", "Perso-Arabic", false, "hi-IN"),
  language("sd-IN", "Sindhi", "سنڌي", "Perso-Arabic", false, "hi-IN"),
  language("sa-IN", "Sanskrit", "संस्कृतम्", "Devanagari", false, "hi-IN"),
  language("sat-IN", "Santali", "ᱥᱟᱱᱛᱟᱲᱤ", "Ol Chiki", false, "hi-IN"),
  language("mni-IN", "Manipuri", "মৈতৈলোন্", "Bengali-Assamese", false, "bn-IN"),
  language("brx-IN", "Bodo", "बड़ो", "Devanagari", false, "hi-IN"),
  language("mai-IN", "Maithili", "मैथिली", "Devanagari", false, "hi-IN"),
  language("doi-IN", "Dogri", "डोगरी", "Devanagari", false, "hi-IN"),
];

export const LANGUAGE_LABELS: Record<string, string> = Object.fromEntries(
  SUPPORTED_LANGUAGES.map((item) => [
    item.code,
    item.code === "en-IN" ? "English (India)" : `${item.name} (${item.nativeName})`,
  ]),
);

export const INDIAN_LANGUAGE_COUNT = 22;
export const TOTAL_LANGUAGE_COUNT = 23;
