import wave
from io import BytesIO

import httpx
import pytest

from app.providers import ProviderError
from app.providers.stt import GroqSTT, pcm16_to_wav
from tests.helpers import mock_http


def test_pcm_is_wrapped_as_wav() -> None:
    wav = pcm16_to_wav(b"\x00\x00" * 160, 16000)
    with wave.open(BytesIO(wav)) as w:
        assert (w.getnchannels(), w.getsampwidth(), w.getframerate(), w.getnframes()) == (
            1,
            2,
            16000,
            160,
        )


async def test_groq_posts_multipart_wav() -> None:
    seen: dict[str, object] = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen["auth"] = req.headers["authorization"]
        seen["body"] = req.content
        return httpx.Response(200, json={"text": " Wait, why is this negative? "})

    stt = GroqSTT(mock_http(handler), "gk")
    assert await stt.transcribe(b"\x00\x00" * 1600, 16000) == "Wait, why is this negative?"
    assert seen["auth"] == "Bearer gk"
    body = seen["body"]
    assert isinstance(body, bytes)
    assert b"whisper-large-v3-turbo" in body and b"RIFF" in body


async def test_groq_error_raises() -> None:
    stt = GroqSTT(mock_http(lambda r: httpx.Response(401, text="bad key")), "gk")
    with pytest.raises(ProviderError, match="401"):
        await stt.transcribe(b"\x00\x00", 16000)
