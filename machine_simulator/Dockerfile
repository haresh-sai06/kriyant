FROM python:3.11-slim

WORKDIR /opt/machine-simulator

COPY machine_simulator/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

COPY machine_simulator/ /opt/machine-simulator/machine_simulator/

ENV PYTHONUNBUFFERED=1
ENV MODBUS_HOST=0.0.0.0
ENV MODBUS_PORT=5020

EXPOSE 8030 5020

CMD ["uvicorn", "machine_simulator.main:app", "--host", "0.0.0.0", "--port", "8030"]
