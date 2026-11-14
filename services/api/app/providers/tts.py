"""Server-side text-to-speech (optional). Default 'browser' means the client speaks itself."""

from typing import Protocol

from app.config import Settings
from app.providers import ProviderNotConfiguredError


class TextToSpeech(Protocol):
    async def synthesize(self, text: str) -> bytes:
        """Return encoded audio (e.g. MP3) for the text."""
        ...


def make_tts(settings: Settings) -> TextToSpeech | None:
    """None means: no server TTS, the browser uses speechSynthesis."""
    if settings.tts_provider == "browser":
        return None
    raise ProviderNotConfiguredError(f"TTS provider '{settings.tts_provider}' is not wired yet")
