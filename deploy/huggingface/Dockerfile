# Wizard backend on a free Hugging Face Space (Docker).
# Copy this file and README.md (same folder) into a new Docker Space. On every build it downloads the
# backend from GitHub, so to update the Space: Settings -> "Factory rebuild".
FROM python:3.10-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends git libgomp1 \
 && rm -rf /var/lib/apt/lists/*

# Spaces run the container as user 1000
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    HF_HUB_DISABLE_SYMLINKS_WARNING=1
WORKDIR /home/user

ARG WIZARD_REPO=https://github.com/hetshah2727/Wizard.git
ARG WIZARD_REF=main
RUN git clone --depth 1 --branch "$WIZARD_REF" "$WIZARD_REPO" app

WORKDIR /home/user/app/backend
RUN pip install --no-cache-dir --user -r requirements.txt

# The Space's disk is wiped on restart: reports AND screenshots go to the database (Neon), and the
# speech models are baked into the image so waking up from sleep doesn't re-download them.
ENV MODELS_DIR=/home/user/models \
    STORAGE_DIR=/tmp/wizard-storage \
    STORAGE_BACKEND=database \
    HOST=0.0.0.0 \
    PORT=7860
RUN python -c "from faster_whisper import WhisperModel as W; \
[W(m, device='cpu', compute_type='int8', download_root='/home/user/models/whisper') for m in ('small', 'base')]"

EXPOSE 7860
# The host sets $PORT (Render: 10000, Railway/Koyeb: their own); Hugging Face always expects 7860,
# so that stays the default. Shell form so $PORT expands at container start, not at build time.
CMD python -m uvicorn main:app --host 0.0.0.0 --port ${PORT:-7860} \
    --proxy-headers --forwarded-allow-ips '*' --ws-max-size 1048576
