"""Speech-to-text. Default: Groq Whisper (free tier). Alt: Deepgram. Selected by STT_PROVIDER."""

from typing import Protocol

from app.config import Settings
from app.providers import ProviderNotConfiguredError


class SpeechToText(Protocol):
    async def transcribe(self, pcm16: bytes, sample_rate: int) -> str:
        """Transcribe one utterance of 16-bit mono PCM audio."""
        ...


class FakeSTT:
    """Returns a fixed transcript; used in tests and offline dev."""

    def __init__(self, text: str = "how do I start problem one") -> None:
        self.text = text

    async def transcribe(self, pcm16: bytes, sample_rate: int) -> str:
        return self.text


def make_stt(settings: Settings) -> SpeechToText:
    if settings.stt_provider == "fake":
        return FakeSTT()
    raise ProviderNotConfiguredError(f"STT provider '{settings.stt_provider}' is not wired yet")
