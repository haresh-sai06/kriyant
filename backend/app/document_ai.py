"""Import page-attributed text from Sarvam Document AI."""

import asyncio
from time import monotonic
from urllib.parse import quote

import httpx

from app.config import get_settings


async def parse_pdf(filename: str, content: bytes, language_code: str) -> dict:
    settings = get_settings()
    base = f"{settings.sarvam_base_url.rstrip('/')}/doc-ai/v1/job"
    headers = {"api-subscription-key": settings.sarvam_api_key}
    async with httpx.AsyncClient(headers=headers, timeout=10) as client:
        response = await client.post(
            f"{base}/parse",
            files={"file": (filename, content, "application/pdf")},
            data={
                "language": "od-IN" if language_code == "or-IN" else language_code,
                "output_format": "json",
            },
        )
        response.raise_for_status()
        job_id = response.json()["job_id"]
        job_url = f"{base}/{quote(job_id, safe='')}"
        deadline = monotonic() + 25
        while monotonic() < deadline:
            response = await client.get(f"{job_url}/status")
            response.raise_for_status()
            status = response.json()["status"]
            if status in {"completed", "partially_completed"}:
                break
            if status in {"failed", "rejected"}:
                raise ValueError("Document AI could not parse the PDF")
            await asyncio.sleep(1)
        else:
            raise ValueError("Document AI result did not arrive in time")

        response = await client.get(f"{job_url}/results")
        response.raise_for_status()
        pages = [
            {"page": page["page_num"], "text": "\n".join(
                block["text"] for block in page.get("blocks", []) if block.get("text")
            )}
            for document in response.json()["documents"] for page in document.get("pages", [])
        ]
    pages = [page for page in pages if page["text"].strip()]
    if not pages:
        raise ValueError("Document AI returned no readable pages")
    return {"provider": "sarvam_document_ai_live", "job_id": job_id, "status": status, "pages": pages}
