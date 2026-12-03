import json
from collections.abc import AsyncIterator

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


async def test_unsupported_thinking_level_is_retried_once_and_remembered() -> None:
    sent: list[str] = []
    rejection = {
        "error": {
            "message": "Thinking level THINKING_LEVEL_MINIMAL is not supported for this model."
        }
    }
    ok = sse(
        {"event_type": "step.delta", "index": 0, "delta": {"type": "text", "text": '{"ask": true}'}}
    )

    def handler(req: httpx.Request) -> httpx.Response:
        level = json.loads(req.content)["generation_config"]["thinking_level"]
        sent.append(level)
        if level == "minimal":
            return httpx.Response(400, json=rejection)
        return httpx.Response(200, content=ok)

    llm = GeminiLLM(GeminiClient(mock_http(handler), "k"))
    assert await llm.complete_json(system="", user="", model="big", schema={}) == {"ask": True}
    assert await llm.complete_json(system="", user="", model="big", schema={}) == {"ask": True}
    assert sent == ["minimal", "low", "low"]  # second call goes straight to the level that works


async def test_other_400s_are_not_retried() -> None:
    calls: list[int] = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(400, json={"error": {"message": "bad request"}})

    llm = GeminiLLM(GeminiClient(mock_http(handler), "k"))
    with pytest.raises(ProviderError, match="400"):
        await llm.complete_json(system="", user="", model="m", schema={})
    assert calls == [1]


def _speak_stream(text: str) -> bytes:
    return sse(
        {
            "event_type": "step.start",
            "index": 0,
            "step": {
                "type": "function_call",
                "name": "speak",
                "id": "a",
                "arguments": {"text": text},
            },
        },
        {"event_type": "step.stop", "index": 0},
    )


async def test_overloaded_model_falls_back_before_anything_streams() -> None:
    models: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        model = json.loads(req.content)["model"]
        models.append(model)
        if model == "primary":
            return httpx.Response(503, json={"error": {"message": "high demand"}})
        return httpx.Response(200, content=_speak_stream("from fallback"))

    llm = GeminiLLM(GeminiClient(mock_http(handler), "k"), fallbacks={"primary": "backup"})
    calls = [
        c
        async for c in llm.stream_tool_calls(
            system="", user="", model="primary", image_webp=None, tools=[]
        )
    ]
    assert calls == [{"tool": "speak", "text": "from fallback"}]
    assert models == ["primary", "backup"]


async def test_no_fallback_without_one_configured() -> None:
    llm = GeminiLLM(GeminiClient(mock_http(lambda r: httpx.Response(503, text="busy")), "k"))
    with pytest.raises(ProviderError, match="503"):
        [
            c
            async for c in llm.stream_tool_calls(
                system="", user="", model="m", image_webp=None, tools=[]
            )
        ]


async def test_a_stream_that_never_starts_times_out_and_falls_back() -> None:
    import asyncio

    class Slow(httpx.AsyncBaseTransport):
        async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
            if json.loads(request.content)["model"] == "primary":
                await asyncio.sleep(5)
            return httpx.Response(200, content=_speak_stream("quick"))

    http = httpx.AsyncClient(transport=Slow())
    llm = GeminiLLM(
        GeminiClient(http, "k"), fallbacks={"primary": "backup"}, first_event_timeout_s=0.2
    )
    calls = [
        c
        async for c in llm.stream_tool_calls(
            system="", user="", model="primary", image_webp=None, tools=[]
        )
    ]
    assert calls == [{"tool": "speak", "text": "quick"}]


class _Trickle(httpx.AsyncBaseTransport):
    """Per model: send some SSE bytes, then (optionally) go quiet with the stream open."""

    def __init__(self, scripts: dict[str, tuple[bytes, bool]]) -> None:
        self.scripts = scripts
        self.models: list[str] = []

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        import asyncio

        model = json.loads(request.content)["model"]
        self.models.append(model)
        head, hang = self.scripts[model]

        async def body() -> AsyncIterator[bytes]:
            yield head
            if hang:
                await asyncio.sleep(30)

        return httpx.Response(200, content=body())


_BOOKKEEPING = sse(
    {"event_type": "interaction.created", "interaction": {}},
    {"event_type": "interaction.status_update", "status": "in_progress"},
    {"event_type": "step.start", "index": 0, "step": {"type": "thought"}},
)


async def test_bookkeeping_events_alone_do_not_count_as_a_response() -> None:
    # Gemini can open the stream and send "created" at once, then never answer.
    t = _Trickle({"primary": (_BOOKKEEPING, True), "backup": (_speak_stream("rescued"), False)})
    llm = GeminiLLM(
        GeminiClient(httpx.AsyncClient(transport=t), "k"),
        fallbacks={"primary": "backup"},
        first_event_timeout_s=0.2,
    )
    calls = [
        c
        async for c in llm.stream_tool_calls(
            system="", user="", model="primary", image_webp=None, tools=[]
        )
    ]
    assert calls == [{"tool": "speak", "text": "rescued"}]
    assert t.models == ["primary", "backup"]


async def test_a_stream_that_stalls_mid_answer_fails_instead_of_hanging() -> None:
    head = _speak_stream("first part") + sse(
        {
            "event_type": "step.start",
            "index": 1,
            "step": {"type": "function_call", "name": "highlight", "id": "b", "arguments": {}},
        }
    )
    t = _Trickle({"m": (head, True)})
    llm = GeminiLLM(
        GeminiClient(httpx.AsyncClient(transport=t), "k"),
        first_event_timeout_s=1,
        stall_timeout_s=0.2,
    )
    got: list[dict[str, object]] = []
    with pytest.raises(ProviderError, match="stalled"):
        async for c in llm.stream_tool_calls(
            system="", user="", model="m", image_webp=None, tools=[]
        ):
            got.append(c)
    assert got == [{"tool": "speak", "text": "first part"}]  # what arrived was kept
