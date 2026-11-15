import asyncio
import json
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app.agent.gate import classify, gate_user_message, rule_decision
from app.config import Settings
from app.deps import Providers
from app.providers import ProviderError
from app.providers.gemini import GeminiClient
from app.providers.llm import FakeLLM, GeminiLLM, make_gate_llm
from app.providers.stt import FakeSTT
from app.routes.audio import BYTES_PER_SECOND

FIXTURES = json.loads((Path(__file__).parent / "fixtures" / "gate_utterances.json").read_text())
NON_QUESTIONS: list[dict[str, Any]] = FIXTURES["non_questions"]
QUESTIONS: list[dict[str, Any]] = FIXTURES["questions"]
SPEECH = b"\x01\x00" * BYTES_PER_SECOND


# ---------- deterministic rules ----------


@pytest.mark.parametrize(
    "text", ["stop", "Stop.", "stop talking", "hey tutor, stop", "be quiet", "never mind", "shh"]
)
def test_stop_command(text: str) -> None:
    d = rule_decision(text)
    assert d is not None and d.command == "stop" and d.ask is False


@pytest.mark.parametrize("text", ["hey tutor graph this", "OK tutor, what's next", "hi tutor"])
def test_wake_word_forces_ask(text: str) -> None:
    d = rule_decision(text, require_wake_word=True)
    assert d is not None and d.ask is True


@pytest.mark.parametrize("text", ["", "um", "hmm...", "yeah", "okay", "so"])
def test_filler_never_asks(text: str) -> None:
    d = rule_decision(text)
    assert d is not None and d.ask is False


def test_wake_word_only_mode_ignores_unaddressed_questions() -> None:
    d = rule_decision("how do I start this", require_wake_word=True)
    assert d is not None and d.ask is False
    assert rule_decision("how do I start this") is None  # normal mode: the model decides


def test_context_goes_to_the_model() -> None:
    msg = gate_user_message("why is this negative", ["a", "b", "c", "so x = -2"])
    assert '"why is this negative"' in msg and '"so x = -2"' in msg and '"a"' not in msg


# ---------- the fixture set, offline (model replaced by an oracle) ----------


class Oracle(FakeLLM):
    """Answers like a perfect model would, so this test checks everything around it."""

    def __init__(self) -> None:
        super().__init__()
        self.asked: list[str] = []
        self.truth = {f["text"]: True for f in QUESTIONS} | {
            f["text"]: False for f in NON_QUESTIONS
        }

    async def complete_json(
        self, *, system: str, user: str, model: str, schema: Any, image_webp: bytes | None = None
    ) -> dict[str, Any]:
        text = user.split('"')[1]
        self.asked.append(text)
        return {"ask": self.truth[text]}


async def test_fixture_set_rules_never_override_the_model_wrongly() -> None:
    oracle = Oracle()
    fp = [
        f["text"]
        for f in NON_QUESTIONS
        if (await classify(oracle, "m", f["text"], f["recent"])).ask
    ]
    tp = [f["text"] for f in QUESTIONS if (await classify(oracle, "m", f["text"], f["recent"])).ask]
    assert fp == []
    assert len(tp) == 10


@pytest.mark.parametrize("reply", [{}, {"ask": "yes"}, {"ask": 1}, {"answer": True}])
async def test_unclear_model_output_means_no(reply: dict[str, Any]) -> None:
    assert (await classify(FakeLLM(json_reply=reply), "m", "how do I do this one")).ask is False


async def test_model_failure_means_no() -> None:
    class Down(FakeLLM):
        async def complete_json(self, **kw: Any) -> dict[str, Any]:
            raise ProviderError("down")

    assert (await classify(Down(), "m", "how do I start")).ask is False


# ---------- the fixture set against the real gate model (spec §13 Phase 5) ----------


@pytest.mark.live
async def test_live_gate_meets_the_acceptance_bar() -> None:
    # The same gate the server would use, from .env: Groq when a key is set, else Gemini.
    settings = Settings()
    if not (settings.groq_api_key or settings.gemini_api_key):
        pytest.skip("set GROQ_API_KEY or GEMINI_API_KEY to run the live gate test")
    model = settings.gate_model_name()
    async with httpx.AsyncClient(timeout=30) as http:
        llm = make_gate_llm(settings, http, GeminiLLM(GeminiClient(http, settings.gemini_api_key)))
        print(f"live gate: {type(llm).__name__} {model}")

        async def decide(f: dict[str, Any]) -> bool:
            await asyncio.sleep(0.5)  # real speech is never 20 sentences a second
            return (await classify(llm, model, f["text"], f["recent"])).ask

        fp = [f["text"] for f in NON_QUESTIONS if await decide(f)]
        tp = [f["text"] for f in QUESTIONS if await decide(f)]
    assert fp == [], f"answered background speech: {fp}"
    assert len(tp) >= 9, (
        f"missed questions: {[f['text'] for f in QUESTIONS if f['text'] not in tp]}"
    )


# ---------- over the WebSocket ----------


def run_auto(
    client: TestClient, fakes: Providers, transcript: str, **speech_end: Any
) -> list[dict[str, Any]]:
    fakes.stt = FakeSTT(transcript)
    out: list[dict[str, Any]] = []
    with client.websocket_connect("/audio?sessionId=s") as ws:
        ws.send_bytes(SPEECH)
        ws.send_json({"type": "speech_end", "mode": "auto", **speech_end})
        while True:
            msg = ws.receive_json()
            out.append(msg)
            if msg["type"] == "gate":
                return out


def test_auto_mode_question_passes_the_gate(client: TestClient, fakes: Providers) -> None:
    fakes.llm = FakeLLM(json_reply={"ask": True})
    assert run_auto(client, fakes, "why is this negative")[-1] == {"type": "gate", "ask": True}


def test_stop_sends_a_command(client: TestClient, fakes: Providers) -> None:
    out = run_auto(client, fakes, "stop")
    assert {"type": "command", "name": "stop"} in out and out[-1]["ask"] is False


def test_wake_word_mode(client: TestClient, fakes: Providers) -> None:
    fakes.llm = FakeLLM(json_reply={"ask": True})
    assert run_auto(client, fakes, "how do I start", requireWakeWord=True)[-1]["ask"] is False
    assert (
        run_auto(client, fakes, "hey tutor how do I start", requireWakeWord=True)[-1]["ask"] is True
    )


def test_gate_sees_earlier_sentences_on_the_same_connection(
    client: TestClient, fakes: Providers
) -> None:
    fakes.llm = FakeLLM(json_reply={"ask": False})
    llm = fakes.llm
    with client.websocket_connect("/audio?sessionId=s") as ws:
        for text in ("so x equals minus two", "wait why is this negative"):
            fakes.stt = FakeSTT(text)
            ws.send_bytes(SPEECH)
            ws.send_json({"type": "speech_end", "mode": "auto"})
            ws.receive_json(), ws.receive_json()
    assert '"so x equals minus two"' in llm.last_user


def test_push_to_talk_stop_needs_no_model(client: TestClient, fakes: Providers) -> None:
    class Exploding(FakeLLM):
        async def complete_json(self, **kw: Any) -> dict[str, Any]:
            raise AssertionError("push-to-talk must not call the gate model")

    fakes.llm = Exploding()
    fakes.stt = FakeSTT("stop")
    with client.websocket_connect("/audio?sessionId=s") as ws:
        ws.send_bytes(SPEECH)
        ws.send_json({"type": "speech_end", "mode": "ptt"})
        msgs = [ws.receive_json() for _ in range(3)]
    assert {"type": "command", "name": "stop"} in msgs and msgs[-1] == {
        "type": "gate",
        "ask": False,
    }


def test_auto_mode_uses_the_dedicated_gate_classifier(client: TestClient, fakes: Providers) -> None:
    gate = FakeLLM(json_reply={"ask": True})
    fakes.gate_llm = gate
    fakes.llm = FakeLLM(json_reply={"ask": False})
    assert run_auto(client, fakes, "why is this negative")[-1] == {"type": "gate", "ask": True}
    assert "why is this negative" in gate.last_user
