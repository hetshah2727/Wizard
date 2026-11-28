"""Central application configuration.

All settings come from environment variables (or a `.env` file in the project
root / backend folder). Secrets such as the Gemini API key are never hardcoded.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import AliasChoices, Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(PROJECT_ROOT / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # ------------------------------------------------------------------ server
    app_name: str = "Voice-to-Visual Agent"
    host: str = "127.0.0.1"
    port: int = 8000
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    log_level: str = "INFO"
    # Deployed on the internet? Set a password: the app then asks for it (login page) and the
    # Wizard pen sends it as its access key. Empty = no login (local use).
    access_password: SecretStr | None = None

    # ----------------------------------------------------------------- storage
    storage_dir: Path = PROJECT_ROOT / "storage"
    models_dir: Path = PROJECT_ROOT / "storage" / "models"
    database_url: str = ""  # empty => sqlite file inside storage_dir
    # where screenshots go: "local" = files in storage_dir; "database" = rows in the database
    # (for hosts that wipe their disk on restart, e.g. a free Hugging Face Space + Neon Postgres)
    storage_backend: Literal["local", "database"] = "local"
    draft_ttl_hours: int = 24

    # optional SSH tunnel for a remote PostgreSQL (see ssh_tunnel.py)
    ssh_tunnel_host: str = ""
    ssh_tunnel_port: int = 22
    ssh_tunnel_user: str = "root"
    ssh_tunnel_password: SecretStr | None = None  # blank => use SSH keys/agent
    ssh_tunnel_remote_db_host: str = "127.0.0.1"
    ssh_tunnel_remote_db_port: int = 5432
    ssh_tunnel_local_port: int = 15432
    retain_audio: bool = False  # keep raw command audio only if explicitly enabled

    # ------------------------------------------------------------ image limits
    max_image_bytes: int = 15 * 1024 * 1024
    max_image_pixels: int = 40_000_000  # ~8K x 5K
    allowed_image_types: str = "image/png,image/jpeg,image/webp"

    # ------------------------------------------------------- speech-to-text
    whisper_model: str = "small"  # tiny | base | small | medium | large-v3 | path
    wake_whisper_model: str = "base"  # fast model used only for "Hey Wizard" spotting
    whisper_compute_type: str = "int8"
    whisper_cpu_threads: int = 0  # 0 => ctranslate2 default
    whisper_language: str = "en"  # "en", "hi", or "auto"
    whisper_task: Literal["transcribe", "translate"] = "transcribe"
    whisper_beam_size: int = 3  # 5 is marginally more accurate but ~40% slower on CPU
    whisper_initial_prompt: str = (
        "A developer is reporting UI bugs on a web app. Capture this screen and circle the login button, "
        "it should be green. Highlight this section. The heading should be bigger. This input field is too "
        "small. Remove this card, I don't want it. Fix the spacing and alignment of the navbar, sidebar, "
        "dropdown, modal, dashboard, invoice table, Save this report."
    )

    # --------------------------------------------- Groq (cloud STT/TTS, optional)
    # Accepts GROQ_API_KEY or the shorter groq_api name used in .env.
    groq_api_key: SecretStr | None = Field(default=None, validation_alias=AliasChoices("groq_api_key", "groq_api"))
    stt_provider: Literal["groq", "local"] = "groq"  # groq => falls back to local Whisper on failure
    groq_stt_model: str = "whisper-large-v3-turbo"
    tts_provider: Literal["groq", "browser", "off"] = "groq"  # groq => falls back to the browser voice
    groq_tts_model: str = "canopylabs/orpheus-v1-english"
    groq_tts_voice: str = "hannah"
    groq_timeout_seconds: float = 20.0
    share_greeting: str = "Hey! Wizard this side. Tell me what you want me to mark."  # spoken when tab sharing starts ("" = off)
    share_greeting_reply_seconds: float = 12.0  # how long to wait for an answer to the greeting
    voice_followup_seconds: float = 6.0  # after the agent asks a question, listen this long without wake word

    # ------------------------------------------------------------- wake word
    # Comma separated list of engines: "openwakeword", "transcript".
    #   openwakeword -> neural wake word models (pretrained or custom .onnx)
    #   transcript   -> local Whisper keyword spotting of WAKE_PHRASE on short
    #                   VAD speech segments (works for any phrase, no training)
    # "Hey Wizard" has no pretrained openWakeWord model, so it runs on the transcript engine alone.
    # To add the neural engine, train a hey_wizard .onnx and list it in WAKE_WORD_MODELS.
    wake_word_engines: str = "transcript"
    wake_phrase: str = "hey wizard"
    # how Whisper tends to hear "hey wizard" (fuzzy matching covers small slips on top of these)
    wake_phrase_aliases: str = ("hi wizard,hey wizards,hey wizard's,ok wizard,okay wizard,"
                                "hey whizzard,hey wizzard,hey vizard,hey wizar,hey wizerd")
    wake_word_models: str = "hey_jarvis"  # only used if "openwakeword" is added to WAKE_WORD_ENGINES
    wake_word_threshold: float = 0.4  # openWakeWord score; lower = catches softer voices, more false wakes
    wake_transcript_min_ratio: float = 0.78

    # Boost quiet microphone input (max gain, 1 = off) before wake-word/VAD/recording so a soft
    # "hey wizard" still triggers. Only boosts; loud speech is unchanged.
    input_max_gain: float = 4.0

    # ------------------------------------------------------------------- VAD
    vad_threshold: float = 0.5
    vad_neg_threshold: float = 0.3
    vad_min_speech_ms: int = 160
    command_silence_ms: int = 1500  # silence that ends a spoken command (natural pauses are kept)
    wake_segment_silence_ms: int = 500  # silence that ends a wake-word segment
    command_max_seconds: float = 15.0
    command_no_speech_timeout_seconds: float = 10.0
    speech_pad_ms: int = 400

    # ---------------------------------------------------------------- vision
    vision_provider: Literal["gemini", "ocr", "none"] = "gemini"
    require_cloud_consent: bool = True
    gemini_api_key: SecretStr | None = Field(default=None)
    gemini_model: str = ""  # required when vision_provider=gemini; no silent fallback
    gemini_timeout_seconds: float = 45.0
    gemini_max_retries: int = 1
    # Backup models used (and reported) when GEMINI_MODEL is overloaded/unavailable. Comma separated.
    gemini_fallback_models: str = ""
    gemini_thinking_budget: int | None = None
    vision_min_confidence: float = 0.55
    vision_refine: bool = True  # snap AI boxes onto real UI edges / on-screen text (local OCR + OpenCV)
    vision_max_image_side: int = 2560  # downscale before upload (coords are normalised)
    ocr_fallback_enabled: bool = True
    ocr_language: str = "en"

    @field_validator("gemini_thinking_budget", mode="before")
    @classmethod
    def _empty_to_none(cls, v):  # allow GEMINI_THINKING_BUDGET= (blank)
        if v in ("", None):
            return None
        return v

    # ---------------------------------------------------------------- helpers
    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def gemini_fallback_model_list(self) -> list[str]:
        return [m.strip() for m in self.gemini_fallback_models.split(",") if m.strip()]

    @property
    def wake_engine_list(self) -> list[str]:
        return [e.strip().lower() for e in self.wake_word_engines.split(",") if e.strip()]

    @property
    def wake_model_list(self) -> list[str]:
        return [m.strip() for m in self.wake_word_models.split(",") if m.strip()]

    @property
    def wake_phrases(self) -> list[str]:
        phrases = [self.wake_phrase] + self.wake_phrase_aliases.split(",")
        return [p.strip().lower() for p in phrases if p.strip()]

    @property
    def allowed_image_type_list(self) -> list[str]:
        return [t.strip() for t in self.allowed_image_types.split(",") if t.strip()]

    @property
    def resolved_database_url(self) -> str:
        if self.database_url:
            url = self.database_url.strip()
            # Neon/Supabase/Heroku give "postgres(ql)://": use the psycopg 3 driver this app ships with
            for plain in ("postgresql://", "postgres://"):
                if url.startswith(plain):
                    return "postgresql+psycopg://" + url[len(plain):]
            return url
        return f"sqlite:///{(self.storage_dir / 'voice_visual.db').as_posix()}"

    @property
    def gemini_configured(self) -> bool:
        return bool(self.gemini_api_key and self.gemini_api_key.get_secret_value() and self.gemini_model)


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    s.storage_dir.mkdir(parents=True, exist_ok=True)
    s.models_dir.mkdir(parents=True, exist_ok=True)
    return s


settings = get_settings()
