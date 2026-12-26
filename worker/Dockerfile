# Build from the repository root so the worker can share the v1 schema:
#   docker build -f worker/Dockerfile -t kriyant-worker .
FROM python:3.11-slim

WORKDIR /opt/kriyant

COPY backend/requirements.txt /tmp/backend-requirements.txt
COPY worker/requirements.txt /tmp/worker-requirements.txt
RUN pip install --no-cache-dir -r /tmp/backend-requirements.txt -r /tmp/worker-requirements.txt

COPY backend/app ./backend/app
COPY backend/worker ./backend/worker

ENV PYTHONPATH=/opt/kriyant/backend:/opt/kriyant
ENV PYTHONUNBUFFERED=1

CMD ["python", "-m", "worker.main"]
