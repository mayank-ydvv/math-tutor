"""Speech-to-text. Default: Groq Whisper (free tier). Alt: Deepgram. Selected by STT_PROVIDER."""

import io
import wave
from typing import Protocol

import httpx

from app.config import Settings
from app.providers import ProviderError, ProviderNotConfiguredError

GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions"
GROQ_MODEL = "whisper-large-v3-turbo"
# Biases spelling toward math words; Whisper's prompt is limited to 224 tokens.
MATH_PROMPT = (
    "A student talking to a math tutor about algebra, calculus, signals: integral, derivative, "
    "x squared, sine, cosine, Laplace transform, u of t, e to the minus 2t, factor, solve."
)


class SpeechToText(Protocol):
    async def transcribe(self, pcm16: bytes, sample_rate: int) -> str:
        """Transcribe one utterance of 16-bit little-endian mono PCM audio."""
        ...


def pcm16_to_wav(pcm16: bytes, sample_rate: int) -> bytes:
    """Wrap raw PCM in a WAV header. O(n) copy."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(pcm16)
    return buf.getvalue()


class GroqSTT:
    def __init__(self, http: httpx.AsyncClient, api_key: str) -> None:
        self.http = http
        self.api_key = api_key

    async def transcribe(self, pcm16: bytes, sample_rate: int) -> str:
        if not self.api_key:
            raise ProviderNotConfiguredError("GROQ_API_KEY is not set")
        res = await self.http.post(
            GROQ_URL,
            headers={"Authorization": f"Bearer {self.api_key}"},
            files={"file": ("speech.wav", pcm16_to_wav(pcm16, sample_rate), "audio/wav")},
            data={
                "model": GROQ_MODEL,
                "language": "en",
                "temperature": "0",
                "response_format": "json",
                "prompt": MATH_PROMPT,
            },
        )
        if res.status_code >= 400:
            raise ProviderError(f"Groq HTTP {res.status_code}: {res.text[:300]}")
        return str(res.json().get("text", "")).strip()


class FakeSTT:
    """Returns a fixed transcript; used in tests and offline dev."""

    def __init__(self, text: str = "how do I start problem one") -> None:
        self.text = text

    async def transcribe(self, pcm16: bytes, sample_rate: int) -> str:
        return self.text


def make_stt(settings: Settings, http: httpx.AsyncClient) -> SpeechToText:
    match settings.stt_provider:
        case "fake":
            return FakeSTT()
        case "groq":
            return GroqSTT(http, settings.groq_api_key)
        case _:
            raise ProviderNotConfiguredError(
                f"STT provider '{settings.stt_provider}' is not wired yet"
            )
