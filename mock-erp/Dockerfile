FROM python:3.11-slim

WORKDIR /opt/mock-erp

COPY mock-erp/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

COPY mock-erp/ /opt/mock-erp/

ENV PYTHONUNBUFFERED=1

EXPOSE 8010

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8010"]
