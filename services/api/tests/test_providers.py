import httpx
import pytest

from app.config import Settings
from app.providers import ProviderNotConfiguredError
from app.providers.llm import FakeLLM, make_llm
from app.providers.ocr import FakeOCR, make_ocr
from app.providers.stt import FakeSTT, make_stt
from tests.helpers import mock_http


@pytest.mark.usefixtures("default_env")
def test_defaults_are_free_tier() -> None:
    s = Settings(_env_file=None)
    assert (s.stt_provider, s.llm_provider, s.ocr_provider, s.tts_provider) == (
        "groq",
        "gemini",
        "gemini",
        "browser",
    )
    assert s.agent_model_name() == "gemini-3.5-flash-lite"
    assert s.ocr_model_name() == "gemini-3.5-flash-lite"
    assert s.gate_model_name() == "gemini-3.5-flash-lite"  # no Groq key: the gate uses Gemini
    with_groq = Settings(_env_file=None, groq_api_key="gk")
    assert with_groq.gate_uses_groq() and with_groq.gate_model_name() == "openai/gpt-oss-20b"
    assert not Settings(_env_file=None, groq_api_key="gk", gate_provider="llm").gate_uses_groq()
    assert Settings(_env_file=None, agent_model="x").agent_model_name() == "x"


def test_fake_providers_selected_by_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for k in ("STT_PROVIDER", "LLM_PROVIDER", "OCR_PROVIDER"):
        monkeypatch.setenv(k, "fake")
    s = Settings(_env_file=None)
    http = mock_http(lambda r: httpx.Response(500))
    assert isinstance(make_stt(s, http), FakeSTT)
    assert isinstance(make_llm(s, http), FakeLLM)
    assert isinstance(make_ocr(s, http), FakeOCR)


def test_unwired_provider_raises() -> None:
    s = Settings(_env_file=None, stt_provider="deepgram")
    with pytest.raises(ProviderNotConfiguredError):
        make_stt(s, mock_http(lambda r: httpx.Response(500)))
