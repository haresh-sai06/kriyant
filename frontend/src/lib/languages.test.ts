import assert from "node:assert/strict";
import test from "node:test";

import {
  INDIAN_LANGUAGE_COUNT,
  LANGUAGE_LABELS,
  SUPPORTED_LANGUAGES,
  TOTAL_LANGUAGE_COUNT,
} from "./languages.ts";

const NATIVE_BULBUL = new Set([
  "en-IN", "hi-IN", "ta-IN", "te-IN", "kn-IN", "ml-IN", "mr-IN", "gu-IN", "bn-IN", "pa-IN", "od-IN",
]);

test("Sarvam language catalog covers 23 codes", () => {
  assert.equal(TOTAL_LANGUAGE_COUNT, 23);
  assert.equal(INDIAN_LANGUAGE_COUNT, 22);
  assert.equal(SUPPORTED_LANGUAGES.length, 23);
  const codes = SUPPORTED_LANGUAGES.map((item) => item.code);
  assert.equal(new Set(codes).size, 23);
  assert.equal(codes.filter((code) => code !== "en-IN").length, 22);
  assert.equal(codes.includes("en-IN"), true);
  for (const code of codes) assert.match(code, /^[a-z]{2,3}-IN$/);
  assert.equal(SUPPORTED_LANGUAGES.filter((item) => item.ttsNative).length, 11);
  assert.deepEqual(
    new Set(SUPPORTED_LANGUAGES.filter((item) => item.ttsNative).map((item) => item.code)),
    NATIVE_BULBUL,
  );
  for (const item of SUPPORTED_LANGUAGES) {
    assert.equal(item.nativeName.trim().length > 0, true);
    assert.equal(item.sttSupported && item.llmSupported && item.translateSupported, true);
    const label = LANGUAGE_LABELS[item.code];
    assert.equal(typeof label, "string");
    assert.equal(label.length > 0, true);
    if (item.ttsNative) assert.equal(item.ttsFallbackCode, item.code);
    else {
      assert.equal(NATIVE_BULBUL.has(item.code), false);
      assert.equal(NATIVE_BULBUL.has(item.ttsFallbackCode), true);
    }
  }
  assert.equal(LANGUAGE_LABELS["ta-IN"], "Tamil (தமிழ்)");
  assert.equal(LANGUAGE_LABELS["en-IN"], "English (India)");
  assert.equal(LANGUAGE_LABELS["sat-IN"], "Santali (ᱥᱟᱱᱛᱟᱲᱤ)");
  assert.equal(Object.keys(LANGUAGE_LABELS).length, 23);
});
