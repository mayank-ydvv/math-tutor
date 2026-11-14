import base64
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.agent.notes import explain_mistake, note_system_prompt
from app.agent.safety import NEUTRAL_LINE, is_safe, safe_roast, safe_speech
from app.deps import Providers
from app.providers.llm import FakeLLM
from app.providers.ocr import FakeOCR, OcrLine

REGION = base64.b64encode(b"img").decode()


@pytest.mark.parametrize(
    "text",
    [
        "You're so stupid, that's a sign error",
        "Only an idiot drops the 2x",
        "dumb move",
        "what a LOSER step",
        "Girls can't do algebra anyway",
    ],
)
def test_blocklist_catches_insults_about_the_person(text: str) -> None:
    assert not is_safe(text)
    assert safe_roast(text) is None
    assert safe_speech(text) == NEUTRAL_LINE


@pytest.mark.parametrize(
    "text",
    [
        "That 3 crossed the equals sign and nobody told it to change its sign.",
        "Ah yes, the famous self-flipping plus sign.",
        "The 2x term packed its bags and left without a note.",
        "Differentiate x cubed: the exponent comes down.",
    ],
)
def test_roasts_about_the_math_pass(text: str) -> None:
    assert is_safe(text)
    assert safe_roast(text) == text


def test_prompt_matches_the_level() -> None:
    assert "always the empty string" in note_system_prompt(0)
    assert "sarcastic" in note_system_prompt(2)
    assert "never the person" in note_system_prompt(2)
    assert "full comedic roast" in note_system_prompt(3)


async def test_roast_only_for_silly_slips_and_only_when_enabled() -> None:
    reply = {
        "note": "sign flipped",
        "silly": True,
        "roast": "Bold of that 3 to swap sides incognito.",
    }
    assert (await explain_mistake(FakeLLM(json_reply=reply), "m", "a", "b", 0)).roast is None
    assert (await explain_mistake(FakeLLM(json_reply=reply), "m", "a", "b", 2)).roast == reply[
        "roast"
    ]
    hard = {**reply, "silly": False}
    assert (await explain_mistake(FakeLLM(json_reply=hard), "m", "a", "b", 3)).roast is None


async def test_blocked_roast_is_dropped_but_the_note_stays() -> None:
    reply = {"note": "dropped the 2x", "silly": True, "roast": "Even a moron keeps the 2x."}
    out = await explain_mistake(FakeLLM(json_reply=reply), "m", "a", "b", 3)
    assert out.note == "dropped the 2x" and out.roast is None


def test_check_returns_a_roast_at_level_2(client: TestClient, fakes: Providers) -> None:
    fakes.ocr = FakeOCR(
        [OcrLine("2x + 3 = 7", (100, 200, 500, 240)), OcrLine("2x = 10", (100, 260, 400, 300))]
    )
    fakes.llm = FakeLLM(
        json_reply={
            "note": "sign flipped when moving the 3",
            "silly": True,
            "roast": "Ah yes, the famous self-flipping plus sign.",
        }
    )
    body: dict[str, Any] = {
        "pageId": "p",
        "region": REGION,
        "bbox": [0, 0, 1000, 1000],
        "roastLevel": 2,
    }
    out = client.post("/check", json=body).json()
    assert out["mistakes"] == [
        {
            "lineId": "L2",
            "note": "sign flipped when moving the 3",
            "roast": "Ah yes, the famous self-flipping plus sign.",
        }
    ]
    body["roastLevel"] = 0
    body["pageId"] = "p2"
    out = client.post("/check", json=body).json()
    assert "roast" not in out["mistakes"][0]


def test_ask_replaces_unsafe_speech(client: TestClient, fakes: Providers) -> None:
    fakes.llm = FakeLLM(tool_calls=[{"tool": "speak", "text": "Wow, that was dumb."}])
    res = client.post(
        "/ask",
        json={"sessionId": "s", "pageId": "p", "transcript": "roast me", "roastLevel": 3},
    )
    assert f'"text":"{NEUTRAL_LINE}"' in res.text
