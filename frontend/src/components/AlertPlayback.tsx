"use client";
import { useState } from "react";
import { apiRequest } from "@/lib/api";

export const languages = {
  "ta-IN": "Tamil",
  "hi-IN": "Hindi",
  "kn-IN": "Kannada",
  "te-IN": "Telugu",
  "ml-IN": "Malayalam",
  "mr-IN": "Marathi",
  "bn-IN": "Bengali",
  "gu-IN": "Gujarati",
  "pa-IN": "Punjabi",
  "od-IN": "Odia",
  "en-IN": "English"
};
const post = <T,>(path: string, body: unknown) => apiRequest<T>(path, { method: "POST", body: JSON.stringify(body) });
export function AlertPlayback({ message }: { message: string }) {
  const [language, setLanguage] = useState("ta-IN");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{text: string; audio_base64: string | null}>();
  async function listen() {
    setPending(true);
    setResult(undefined);
    try {
      setResult(await post<{text: string; audio_base64: string | null}>("/api/voice/speak", {
        text: message, translate_from_english: true, language_code: language,
      }));
    } catch {
      setResult({ text: "Translation unavailable. Review the original alert above.", audio_base64: null });
    } finally {
      setPending(false);
    }
  }
  return <div className="stack">
    <div className="inline wrap">
      <select aria-label="Alert language" value={language} disabled={pending}
        onChange={(event) => { setLanguage(event.target.value); setResult(undefined); }}>
        {Object.entries(languages).map(([id, name]) => <option value={id} key={id}>{name}</option>)}
      </select>
      <button type="button" className="button compact" disabled={pending} onClick={listen}>
        {pending ? "Preparing audio…" : "Listen to alert"}
      </button>
    </div>
    {result && <p lang={language}>{result.text}</p>}
    {result?.audio_base64 && <audio controls src={"data:audio/wav;base64," + result.audio_base64} />}
    {result && !result.audio_base64 && <small>Audio unavailable.</small>}
  </div>;
}
