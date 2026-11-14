import pytest

from app.config import Settings
from app.providers import ProviderNotConfiguredError
from app.providers.llm import FakeLLM, make_llm
from app.providers.ocr import FakeOCR, make_ocr
from app.providers.stt import FakeSTT, make_stt
from app.providers.tts import make_tts


def test_defaults_are_free_tier() -> None:
    s = Settings(_env_file=None)
    assert (s.stt_provider, s.llm_provider, s.ocr_provider, s.tts_provider) == (
        "groq",
        "gemini",
        "gemini",
        "browser",
    )


def test_fake_providers_selected_by_env(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("STT_PROVIDER", "fake")
    monkeypatch.setenv("LLM_PROVIDER", "fake")
    monkeypatch.setenv("OCR_PROVIDER", "fake")
    s = Settings(_env_file=None)
    assert isinstance(make_stt(s), FakeSTT)
    assert isinstance(make_llm(s), FakeLLM)
    assert isinstance(make_ocr(s), FakeOCR)
    assert make_tts(s) is None


def test_unwired_provider_raises() -> None:
    s = Settings(_env_file=None, stt_provider="deepgram")
    with pytest.raises(ProviderNotConfiguredError):
        make_stt(s)


async def test_fake_llm_streams_scripted_calls() -> None:
    llm = FakeLLM(tool_calls=[{"tool": "speak", "text": "hi"}])
    got = [c async for c in llm.stream_tool_calls("s", "u", model="m", image_webp=None, tools=[])]
    assert got == [{"tool": "speak", "text": "hi"}]
