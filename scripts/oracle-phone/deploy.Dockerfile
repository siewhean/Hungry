FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016 AS base
WORKDIR /app
ENV HOME=/state PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
FROM base AS reader
RUN pip install --no-cache-dir --only-binary=:all: oracledb==26.2.0
COPY --chmod=444 refresh.py approved.sql ./
USER 38991:38991
CMD ["python", "refresh.py"]

FROM base AS web
RUN pip install --no-cache-dir --only-binary=:all: gunicorn==23.0.0
COPY --chmod=444 serve.py deploy_web.py deploy_snapshot.py ./
USER 38991:38991
CMD ["gunicorn", "--bind", "0.0.0.0:51839", "--timeout", "8", "--limit-request-line", "512", "--limit-request-field_size", "1024", "deploy_web:app"]
