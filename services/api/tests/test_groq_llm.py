import json

import httpx
import pytest

from app.config import Settings
from app.providers import ProviderError, ProviderNotConfiguredError
from app.providers.groq_llm import GroqLLM
from app.providers.llm import FakeLLM, make_gate_llm
from tests.helpers import mock_http


async def test_groq_gate_sends_json_mode_and_parses_the_reply() -> None:
    seen: dict[str, object] = {}

    def handler(req: httpx.Request) -> httpx.Response:
        seen["auth"] = req.headers["authorization"]
        seen["body"] = json.loads(req.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": '{"ask": true}'}}]})

    out = await GroqLLM(mock_http(handler), "gk").complete_json(
        system="sys", user="why", model="openai/gpt-oss-20b", schema={}
    )
    assert out == {"ask": True}
    body = seen["body"]
    assert isinstance(body, dict)
    assert body["response_format"] == {"type": "json_object"}
    assert body["reasoning_effort"] == "low" and body["temperature"] == 0
    assert seen["auth"] == "Bearer gk"


async def test_groq_errors() -> None:
    with pytest.raises(ProviderNotConfiguredError):
        await GroqLLM(mock_http(lambda r: httpx.Response(200)), "").complete_json(
            system="", user="", model="m", schema={}
        )
    bad = GroqLLM(mock_http(lambda r: httpx.Response(429, text="slow down")), "gk")
    with pytest.raises(ProviderError, match="429"):
        await bad.complete_json(system="", user="", model="m", schema={})
    junk = GroqLLM(
        mock_http(
            lambda r: httpx.Response(200, json={"choices": [{"message": {"content": "no"}}]})
        ),
        "gk",
    )
    with pytest.raises(ProviderError):
        await junk.complete_json(system="", user="", model="m", schema={})


@pytest.mark.usefixtures("default_env")
def test_gate_uses_groq_only_when_a_key_is_set() -> None:
    http = mock_http(lambda r: httpx.Response(500))
    main = FakeLLM()
    assert isinstance(
        make_gate_llm(Settings(_env_file=None, groq_api_key="gk"), http, main), GroqLLM
    )
    assert make_gate_llm(Settings(_env_file=None, groq_api_key=""), http, main) is main
    assert (
        make_gate_llm(Settings(_env_file=None, groq_api_key="gk", llm_provider="fake"), http, main)
        is main
    )


async def test_a_short_rate_limit_is_retried_once() -> None:
    calls: list[int] = []

    def handler(req: httpx.Request) -> httpx.Response:
        calls.append(1)
        if len(calls) == 1:
            return httpx.Response(429, headers={"retry-after": "0.01"}, text="slow down")
        return httpx.Response(200, json={"choices": [{"message": {"content": '{"ask": true}'}}]})

    out = await GroqLLM(mock_http(handler), "gk").complete_json(
        system="", user="", model="m", schema={}
    )
    assert out == {"ask": True} and len(calls) == 2


async def test_a_long_rate_limit_is_not_waited_out() -> None:
    llm = GroqLLM(
        mock_http(lambda r: httpx.Response(429, headers={"retry-after": "30"}, text="wait")), "gk"
    )
    with pytest.raises(ProviderError, match="429"):
        await llm.complete_json(system="", user="", model="m", schema={})
