import base64
import json
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.deps import Providers
from app.providers import ProviderError, ProviderNotConfiguredError
from app.providers.llm import FakeLLM
from app.providers.ocr import FakeOCR, OcrLine

SNAPSHOT = base64.b64encode(b"RIFF....WEBPfake").decode()


def events(client: TestClient, body: dict[str, Any]) -> list[dict[str, Any]]:
    res = client.post("/ask", json=body)
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/event-stream")
    return [json.loads(line[6:]) for line in res.text.splitlines() if line.startswith("data: ")]


def body(**over: Any) -> dict[str, Any]:
    return {
        "sessionId": "s1",
        "pageId": "p1",
        "transcript": "how do I start the first problem",
        "recentTranscript": ["ok", "hmm"],
        "snapshot": SNAPSHOT,
        "lines": [{"id": "L1", "latex": "x(t)=e^{-2t}u(t)"}],
        **over,
    }


def test_streams_validated_tool_calls_in_order(client: TestClient, fakes: Providers) -> None:
    assert isinstance(fakes.llm, FakeLLM)
    fakes.llm.tool_calls = [
        {"tool": "highlight", "lineId": "L1"},
        {"tool": "highlight", "lineId": "L7"},  # unknown line: dropped
        {"tool": "speak", "text": "Start by recalling what right-sided means."},
    ]
    assert events(client, body()) == [
        {"tool": "highlight", "lineId": "L1"},
        {"tool": "speak", "text": "Start by recalling what right-sided means."},
        {"type": "done"},
    ]
    assert "L1: x(t)=e^{-2t}u(t)" in fakes.llm.last_user
    assert "Roast level 0" in fakes.llm.last_system


def test_ocr_runs_when_the_client_has_no_lines(client: TestClient, fakes: Providers) -> None:
    fakes.ocr = FakeOCR([OcrLine("1. Find X(s)", (80, 150, 520, 180))])
    assert isinstance(fakes.llm, FakeLLM)
    fakes.llm.tool_calls = [{"tool": "highlight", "lineId": "L1"}]
    out = events(client, body(lines=[]))
    assert out[0] == {
        "type": "lines",
        "lines": [{"id": "L1", "latex": "1. Find X(s)", "bbox": [80, 150, 520, 180]}],
    }
    assert out[1] == {"tool": "highlight", "lineId": "L1"}


def test_exam_mode_blocks_handwriting(client: TestClient, fakes: Providers) -> None:
    assert isinstance(fakes.llm, FakeLLM)
    fakes.llm.tool_calls = [
        {"tool": "write_handwriting", "afterLineId": "L1", "latex": "X(s)=1/(s+2)"}
    ]
    assert events(client, body(examMode=True)) == [{"type": "done"}]
    assert "Exam-practice mode is ON" in fakes.llm.last_system


def test_roast_level_reaches_the_prompt(client: TestClient, fakes: Providers) -> None:
    events(client, body(roastLevel=2))
    assert isinstance(fakes.llm, FakeLLM)
    assert "Roast level 2" in fakes.llm.last_system


def test_rejects_bad_input(client: TestClient) -> None:
    assert client.post("/ask", json=body(snapshot="%%%not-base64")).status_code == 422
    assert client.post("/ask", json=body(transcript="")).status_code == 422
    assert client.post("/ask", json=body(roastLevel=4)).status_code == 422


def test_accepts_data_url_snapshot(client: TestClient) -> None:
    out = events(client, body(snapshot=f"data:image/webp;base64,{SNAPSHOT}"))
    assert out[-1] == {"type": "done"}


def test_ask_reuses_line_ids_from_check(client: TestClient, fakes: Providers) -> None:
    # Another device ran /check on this page; this client has no lines yet.
    fakes.ocr = FakeOCR([OcrLine("2x + 3 = 7", (100, 200, 500, 240))])
    region = base64.b64encode(b"img").decode()
    client.post("/check", json={"pageId": "shared", "region": region, "bbox": [0, 0, 1000, 1000]})
    calls: list[int] = []

    class Counting(FakeOCR):
        async def read_lines(
            self, image_webp: bytes, region: tuple[int, int, int, int]
        ) -> list[OcrLine]:
            calls.append(1)
            return []

    fakes.ocr = Counting()
    assert isinstance(fakes.llm, FakeLLM)
    fakes.llm.tool_calls = [{"tool": "highlight", "lineId": "L1"}]
    out = events(client, body(pageId="shared", lines=[]))
    assert out[0]["lines"] == [{"id": "L1", "latex": "2x + 3 = 7", "bbox": [100, 200, 500, 240]}]
    assert out[1] == {"tool": "highlight", "lineId": "L1"}
    assert calls == []  # served from the cache: no OCR


class Failing(FakeLLM):
    def __init__(self, exc: Exception) -> None:
        super().__init__()
        self.exc = exc

    async def stream_tool_calls(self, **kw: Any) -> Any:
        raise self.exc
        yield {}


@pytest.mark.parametrize(
    ("exc", "code"),
    [
        (ProviderNotConfiguredError("GEMINI_API_KEY is not set"), "not_configured"),
        (ProviderError("Gemini HTTP 500: secret detail"), "provider_down"),
    ],
)
def test_provider_errors_are_friendly_and_coded(
    client: TestClient, fakes: Providers, exc: Exception, code: str
) -> None:
    fakes.llm = Failing(exc)
    out = events(client, body())
    assert out[0]["type"] == "error" and out[0]["code"] == code
    assert "secret detail" not in out[0]["message"] and "GEMINI" not in out[0]["message"]
    assert out[-1] == {"type": "done"}
