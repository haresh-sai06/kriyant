FROM python:3.11-slim

WORKDIR /opt/edge-gateway

COPY edge_gateway/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

COPY edge_gateway/ /opt/edge-gateway/edge_gateway/

ENV PYTHONUNBUFFERED=1
ENV CORE_API_URL=http://backend:8000
ENV SIMULATOR_URL=http://machine-simulator:8030
ENV SIMULATOR_MODBUS_HOST=machine-simulator
ENV SIMULATOR_MODBUS_PORT=5020

EXPOSE 8040

CMD ["uvicorn", "edge_gateway.main:app", "--host", "0.0.0.0", "--port", "8040"]
