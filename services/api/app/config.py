"""Runtime settings, read from env vars and the repo-root / local `.env` files."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

_API_DIR = Path(__file__).resolve().parent.parent
_REPO_ROOT = _API_DIR.parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        # Later files win: a local services/api/.env overrides the repo-root one.
        env_file=(_REPO_ROOT / ".env", _API_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    web_origin: str = "http://localhost:3000"

    supabase_url: str = ""
    supabase_service_role_key: str = ""

    stt_provider: Literal["groq", "deepgram", "fake"] = "groq"
    groq_api_key: str = ""
    deepgram_api_key: str = ""

    llm_provider: Literal["gemini", "anthropic", "fake"] = "gemini"
    gemini_api_key: str = ""
    anthropic_api_key: str = ""
    gate_model: str = ""
    agent_model: str = ""

    ocr_provider: Literal["gemini", "mathpix", "fake"] = "gemini"
    mathpix_app_id: str = ""
    mathpix_app_key: str = ""

    tts_provider: Literal["browser", "openai", "elevenlabs"] = "browser"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
