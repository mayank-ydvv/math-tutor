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

    # Comma-separated origins allowed by CORS (e.g. add http://192.168.1.20:3000 for a phone).
    web_origin: str = "http://localhost:3000,http://127.0.0.1:3000"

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
    ocr_model: str = ""
    mathpix_app_id: str = ""
    mathpix_app_key: str = ""

    tts_provider: Literal["browser", "openai", "elevenlabs"] = "browser"

    # SymPy step checks run in this many worker processes (0 = inline, for tests).
    check_workers: int = 2
    check_timeout_s: float = 2.0

    # Per client per minute. A question costs one /ask; checks run after each pen pause.
    rate_ask_per_min: int = 20
    rate_check_per_min: int = 60
    # Behind a reverse proxy (Render, Fly): trust X-Forwarded-For for the client IP.
    trust_proxy: bool = False

    def web_origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.web_origin.split(",") if o.strip()]

    # Defaults per provider when GATE_MODEL / AGENT_MODEL / OCR_MODEL are empty.
    # Gemini ids checked against https://aistudio.google.com/docs/models (Nov 2026).
    def agent_model_name(self) -> str:
        return self.agent_model or _DEFAULT_MODELS[self.llm_provider][0]

    def gate_model_name(self) -> str:
        return self.gate_model or _DEFAULT_MODELS[self.llm_provider][1]

    def ocr_model_name(self) -> str:
        return self.ocr_model or _DEFAULT_MODELS["gemini"][0]


_DEFAULT_MODELS: dict[str, tuple[str, str]] = {
    # provider: (agent / OCR model, gate model)
    "gemini": ("gemini-3.8-flash", "gemini-3.5-flash-lite"),
    "anthropic": ("", ""),  # filled in when the Claude provider is wired
    "fake": ("fake-agent", "fake-gate"),
}


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
