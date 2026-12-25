# Kriyant

Kriyant is a Sarvam Year-End Hackathon demo for multilingual shift handovers. Use a fictional machine to try a voice instruction, review a proposed monitoring rule, and listen to a handover grounded in the demo records.

- **Saaras** transcribes a microphone clip or upload.
- **Sarvam 105B** drafts structured rule fields for review.
- **Token Factory** runs Gemma 4 for a cited shift summary.
- **Bulbul** reads the rule and handover aloud.

The demo uses synthetic readings and tickets. Its role selector simulates approval for the demo. Use fictional inputs only.

## Run locally

Prerequisites are Docker Desktop with Compose, or Python 3.11+, PostgreSQL and Node.js 22+.

1. Copy `.env.example` to `.env`. To use the live Sarvam features, set `SARVAM_API_KEY` and `DEMO_MOCK_AI=false` in that local file.
2. Run `docker compose up --build`.
3. Open [http://localhost:3000](http://localhost:3000). The API health check is at [http://localhost:8000/api/health](http://localhost:8000/api/health).

For local development without Docker, create a PostgreSQL database and update `DATABASE_URL`. Install `backend/requirements.txt` in a virtual environment, then run `uvicorn app.main:app --env-file ../.env --port 8000` from `backend`. Set `EMBEDDED_WORKER=true` in `.env` to run the queue consumer alongside FastAPI. From `frontend`, run `npm ci` followed by `npm run dev`.

Run the backend regression suite with `python -m pytest -q` from `backend`. Run `npm run build` from `frontend` to verify the frontend.

## Try the demo

Record or upload a short voice clip, or load the built-in sample transcript. Verify the rule fields, run replay, and approve the rule in the supervisor view. Compare a brief spike with a sustained signal, then generate a spoken shift handover. The app displays which features use a live Sarvam provider.

## Hosting

Deploy the root `render.yaml` as a Render Blueprint. It provisions FastAPI and PostgreSQL. The web service runs the durable queue consumer while the service is awake, so the free demo can resume after an idle cold start. Set `SARVAM_API_KEY` as a Render secret and `CORS_ORIGINS` to the Vercel production origin.

Deploy the `frontend` directory as a Next.js project on Vercel. Set `NEXT_PUBLIC_API_BASE_URL` to the Render service origin. Keep the Sarvam key on Render. The hosted demo uses shared fictional state.
