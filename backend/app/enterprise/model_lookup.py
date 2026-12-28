"""Resolve supported equipment models from text or a photographed nameplate."""

import base64
import re

import httpx

from app.config import get_settings


HAAS_VF2 = {
    "model": "Haas VF-2",
    "source_url": "https://www.haascnc.com/machines/vertical-mills/vf-series/models/small/vf-2.html",
    "travel_mm": [762, 406, 508],
}


async def resolve_cnc_model(description: str, image: str | None) -> dict | None:
    evidence = description
    if image and not re.search(r"\bVF[ -]?2\b", evidence, re.I):
        settings = get_settings()
        if not settings.has_live_sarvam_key:
            raise ValueError("Image model lookup requires live Sarvam.")
        header, _, image_bytes = image.partition(",")
        if header not in {"data:image/png;base64", "data:image/jpeg;base64", "data:image/webp;base64"}:
            raise ValueError("Upload a PNG, JPEG or WebP nameplate photo.")
        base64.b64decode(image_bytes, validate=True)
        async with httpx.AsyncClient(timeout=25) as client:
            response = await client.post(
                f"{settings.sarvam_token_factory_base_url.rstrip('/')}/chat/completions",
                headers={"api-subscription-key": settings.sarvam_api_key},
                json={
                    "model": settings.sarvam_token_factory_model,
                    "max_tokens": 80,
                    "messages": [{"role": "user", "content": [
                        {"type": "text", "text": "Transcribe manufacturer and exact model printed on the equipment nameplate. If unreadable, return UNKNOWN. Do not guess."},
                        {"type": "image_url", "image_url": {"url": image}},
                    ]}],
                },
            )
            response.raise_for_status()
            evidence += " " + response.json()["choices"][0]["message"]["content"]
    if re.search(r"\bhaas\b", evidence, re.I) and re.search(r"\bVF[ -]?2\b(?![ -]?(?:SS|YT))", evidence, re.I):
        return HAAS_VF2.copy()
    return None
