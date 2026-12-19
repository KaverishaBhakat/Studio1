# FRAUDX AI service. Build context: backend/ (needs ai/ and datasets/).
#   docker build -f ai/Dockerfile -t fraudx-ai .
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /srv/ai

COPY ai/requirements.txt .
RUN pip install -r requirements.txt

COPY ai/app ./app
COPY ai/scripts ./scripts
COPY datasets /srv/datasets

RUN useradd --create-home --uid 10001 fraudx
USER fraudx

ENV APP_ENV=production PORT=8000
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --no-server-header"]
