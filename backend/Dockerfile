FROM python:3.11-slim-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    PYTHONUNBUFFERED=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    DISPLAY=:99 \
    SCREEN_WIDTH=1920 \
    SCREEN_HEIGHT=1080

RUN apt-get update && apt-get install -y --no-install-recommends \
        xvfb x11vnc fluxbox novnc websockify x11-utils \
        curl gnupg ca-certificates procps \
        fonts-liberation fonts-noto-color-emoji fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    && playwright install --with-deps chrome msedge \
    && rm -rf /var/lib/apt/lists/*

COPY fluxbox/ /root/.fluxbox/
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
COPY app ./app

EXPOSE 8000 6080
ENTRYPOINT ["/entrypoint.sh"]
