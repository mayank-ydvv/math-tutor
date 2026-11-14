import json

import httpx
import pytest

from app.providers import ProviderError, ProviderNotConfiguredError
from app.providers.gemini import GeminiClient, StepAssembler
from app.providers.llm import GeminiLLM
from tests.helpers import mock_http, sse


async def test_missing_key_raises_at_call_time() -> None:
    llm = GeminiLLM(GeminiClient(mock_http(lambda r: httpx.Response(500)), api_key=""))
    with pytest.raises(ProviderNotConfiguredError):
        await llm.complete_json(system="s", user="u", model="m", schema={})


def test_step_assembler_joins_streamed_arguments() -> None:
    asm = StepAssembler()
    events = [
        {
            "event_type": "step.start",
            "index": 0,
            "step": {"type": "function_call", "name": "highlight", "id": "c1"},
        },
        {
            "event_type": "step.delta",
            "index": 0,
            "delta": {"type": "arguments_delta", "arguments": '{"line'},
        },
        {
            "event_type": "step.delta",
            "index": 0,
            "delta": {"type": "arguments_delta", "arguments": 'Id": "L1"}'},
        },
        {"event_type": "step.stop", "index": 0},
    ]
    out = [asm.feed(e) for e in events]
    assert out[-1] == {"tool": "highlight", "lineId": "L1"}
    assert out[:-1] == [None, None, None]


def test_step_assembler_accepts_inline_arguments_and_text() -> None:
    asm = StepAssembler()
    start = {"type": "function_call", "name": "speak", "id": "c", "arguments": {"text": "Hi."}}
    asm.feed({"event_type": "step.start", "index": 1, "step": start})
    assert asm.feed({"event_type": "step.stop", "index": 1}) == {"tool": "speak", "text": "Hi."}
    asm.feed({"event_type": "step.delta", "index": 2, "delta": {"type": "text", "text": "ok"}})
    assert asm.text == ["ok"]


async def test_gemini_streams_tool_calls_and_sends_stateless_request() -> None:
    seen: dict[str, object] = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen["url"] = str(req.url)
        seen["key"] = req.headers["x-goog-api-key"]
        seen["body"] = json.loads(req.content)
        body = sse(
            {"event_type": "interaction.created", "interaction": {}},
            {
                "event_type": "step.start",
                "index": 0,
                "step": {
                    "type": "function_call",
                    "name": "highlight",
                    "id": "a",
                    "arguments": {"lineId": "L1"},
                },
            },
            {"event_type": "step.stop", "index": 0},
            {
                "event_type": "step.start",
                "index": 1,
                "step": {"type": "function_call", "name": "speak", "id": "b"},
            },
            {
                "event_type": "step.delta",
                "index": 1,
                "delta": {
                    "type": "arguments_delta",
                    "arguments": '{"text": "Recall right-sided signals."}',
                },
            },
            {"event_type": "step.stop", "index": 1},
            {"event_type": "interaction.completed", "interaction": {"status": "completed"}},
        )
        return httpx.Response(200, content=body, headers={"content-type": "text/event-stream"})

    llm = GeminiLLM(GeminiClient(mock_http(handler), "k"))
    calls = [
        c
        async for c in llm.stream_tool_calls(
            system="sys",
            user="how",
            model="gemini-3.8-flash",
            image_webp=b"img",
            tools=[{"name": "speak"}],
        )
    ]
    assert calls == [
        {"tool": "highlight", "lineId": "L1"},
        {"tool": "speak", "text": "Recall right-sided signals."},
    ]
    body = seen["body"]
    assert isinstance(body, dict)
    assert body["store"] is False and body["stream"] is True
    assert body["system_instruction"] == "sys"
    assert body["tools"] == [{"type": "function", "name": "speak"}]
    assert body["input"][0]["content"][1]["mime_type"] == "image/webp"
    assert "alt=sse" in str(seen["url"]) and seen["key"] == "k"


async def test_gemini_falls_back_to_speak_when_model_answers_in_text() -> None:
    body = sse(
        {
            "event_type": "step.delta",
            "index": 0,
            "delta": {"type": "text", "text": "Try factoring."},
        }
    )
    llm = GeminiLLM(GeminiClient(mock_http(lambda r: httpx.Response(200, content=body)), "k"))
    calls = [
        c
        async for c in llm.stream_tool_calls(
            system="", user="", model="m", image_webp=None, tools=[]
        )
    ]
    assert calls == [{"tool": "speak", "text": "Try factoring."}]


async def test_gemini_json_and_errors() -> None:
    ok = sse(
        {"event_type": "step.delta", "index": 0, "delta": {"type": "text", "text": '{"ask": true}'}}
    )
    llm = GeminiLLM(GeminiClient(mock_http(lambda r: httpx.Response(200, content=ok)), "k"))
    assert await llm.complete_json(system="", user="", model="m", schema={}) == {"ask": True}

    bad = GeminiLLM(GeminiClient(mock_http(lambda r: httpx.Response(429, text="quota")), "k"))
    with pytest.raises(ProviderError, match="429"):
        await bad.complete_json(system="", user="", model="m", schema={})

    err = sse({"event_type": "error", "error": {"code": 500, "message": "boom"}})
    broken = GeminiLLM(GeminiClient(mock_http(lambda r: httpx.Response(200, content=err)), "k"))
    with pytest.raises(ProviderError, match="boom"):
        await broken.complete_json(system="", user="", model="m", schema={})
