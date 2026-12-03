from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.deps import Providers
from app.main import app
from app.providers.llm import FakeLLM
from app.providers.ocr import FakeOCR
from app.providers.stt import FakeSTT


@pytest.fixture
def default_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Hide provider choices from the shell or CI, so a test sees the shipped defaults."""
    for k in ("STT_PROVIDER", "LLM_PROVIDER", "OCR_PROVIDER", "TTS_PROVIDER", "GATE_PROVIDER"):
        monkeypatch.delenv(k, raising=False)


@pytest.fixture
def fakes() -> Providers:
    settings = Settings(
        _env_file=None, stt_provider="fake", llm_provider="fake", ocr_provider="fake"
    )
    return Providers(settings=settings, stt=FakeSTT(), llm=FakeLLM(), ocr=FakeOCR())


@pytest.fixture
def client(fakes: Providers, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    # Startup builds real providers from env; force fakes so no test touches the network.
    for k in ("STT_PROVIDER", "LLM_PROVIDER", "OCR_PROVIDER"):
        monkeypatch.setenv(k, "fake")
    monkeypatch.setenv("CHECK_WORKERS", "0")
    get_settings.cache_clear()
    with TestClient(app) as c:
        app.state.providers = fakes
        yield c
