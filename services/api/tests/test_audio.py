from fastapi.testclient import TestClient

from app.deps import Providers
from app.providers.stt import FakeSTT
from app.routes.audio import BYTES_PER_SECOND

SPEECH = b"\x01\x00" * (BYTES_PER_SECOND // 2)  # one second of 16-bit samples, sent as 2 frames


def test_push_to_talk_returns_final_then_gate(client: TestClient) -> None:
    with client.websocket_connect("/audio?sessionId=s1") as ws:
        ws.send_bytes(SPEECH)
        ws.send_bytes(SPEECH)
        ws.send_json({"type": "speech_end", "mode": "ptt"})
        assert ws.receive_json() == {"type": "final", "text": "how do I start problem one"}
        assert ws.receive_json() == {"type": "gate", "ask": True}


def test_auto_mode_waits_for_the_gate(client: TestClient) -> None:
    with client.websocket_connect("/audio?sessionId=s1") as ws:
        ws.send_bytes(SPEECH)
        ws.send_json({"type": "speech_end"})
        assert ws.receive_json()["type"] == "final"
        assert ws.receive_json() == {"type": "gate", "ask": False}


def test_tiny_utterance_is_ignored(client: TestClient) -> None:
    with client.websocket_connect("/audio?sessionId=s1") as ws:
        ws.send_bytes(b"\x00\x00" * 100)
        ws.send_json({"type": "speech_end", "mode": "ptt"})
        assert ws.receive_json() == {"type": "final", "text": ""}
        assert ws.receive_json() == {"type": "gate", "ask": False}


def test_buffer_resets_between_utterances(client: TestClient, fakes: Providers) -> None:
    seen: list[int] = []

    class Recording(FakeSTT):
        async def transcribe(self, pcm16: bytes, sample_rate: int) -> str:
            seen.append(len(pcm16))
            return "hey"

    fakes.stt = Recording()
    with client.websocket_connect("/audio?sessionId=s1") as ws:
        ws.send_bytes(SPEECH)
        ws.send_json({"type": "speech_end", "mode": "ptt"})
        ws.receive_json(), ws.receive_json()
        ws.send_bytes(SPEECH)
        ws.send_bytes(SPEECH)
        ws.send_json({"type": "cancel"})
        ws.send_bytes(SPEECH)
        ws.send_json({"type": "speech_end", "mode": "ptt"})
        ws.receive_json(), ws.receive_json()
    assert seen == [len(SPEECH), len(SPEECH)]


def test_requires_session_id(client: TestClient) -> None:
    import pytest
    from starlette.websockets import WebSocketDisconnect

    with pytest.raises(WebSocketDisconnect), client.websocket_connect("/audio") as ws:
        ws.receive_json()
