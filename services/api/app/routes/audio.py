"""WS /audio: utterance audio in, transcript + gate decision out (spec §7)."""

import json

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from app.deps import Providers
from app.logs import log_event, timed
from app.providers import ProviderError, ProviderNotConfiguredError

router = APIRouter()

SAMPLE_RATE = 16_000
BYTES_PER_SECOND = SAMPLE_RATE * 2  # 16-bit mono
MAX_UTTERANCE_BYTES = 60 * BYTES_PER_SECOND  # one utterance never needs more than a minute
MIN_UTTERANCE_BYTES = BYTES_PER_SECOND // 4  # shorter than 250 ms is a click, not speech


async def handle_utterance(ws: WebSocket, providers: Providers, audio: bytes, mode: str) -> None:
    if len(audio) < MIN_UTTERANCE_BYTES:
        await ws.send_json({"type": "final", "text": ""})
        await ws.send_json({"type": "gate", "ask": False})
        return
    try:
        with timed("stt", seconds=round(len(audio) / BYTES_PER_SECOND, 2)):
            text = await providers.stt.transcribe(audio, SAMPLE_RATE)
    except (ProviderError, ProviderNotConfiguredError) as e:
        log_event("stt_failed", error=str(e))
        await ws.send_json({"type": "error", "message": str(e)})
        return
    await ws.send_json({"type": "final", "text": text})
    # Push-to-talk means the student is addressing the tutor; always-on mode goes
    # through the intent gate (Phase 5).
    ask = bool(text) and mode == "ptt"
    await ws.send_json({"type": "gate", "ask": ask})


@router.websocket("/audio")
async def audio(ws: WebSocket, sessionId: str = Query(min_length=1, max_length=64)) -> None:
    await ws.accept()
    providers: Providers = ws.app.state.providers
    buf = bytearray()
    overflow = False
    try:
        while True:
            msg = await ws.receive()
            if msg["type"] == "websocket.disconnect":
                break
            chunk = msg.get("bytes")
            if chunk:
                # O(new bytes): frames are appended; audio is never written to disk.
                if len(buf) + len(chunk) > MAX_UTTERANCE_BYTES:
                    overflow = True
                else:
                    buf.extend(chunk)
                continue
            text = msg.get("text")
            if not text:
                continue
            try:
                data = json.loads(text)
            except json.JSONDecodeError:
                continue
            kind = data.get("type")
            if kind == "speech_end":
                utterance, overflow_seen = bytes(buf), overflow
                buf.clear()
                overflow = False
                if overflow_seen:
                    log_event("utterance_truncated", session=sessionId)
                await handle_utterance(ws, providers, utterance, str(data.get("mode", "auto")))
            elif kind == "cancel":
                buf.clear()
                overflow = False
    except WebSocketDisconnect:
        pass
