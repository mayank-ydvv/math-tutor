"""WS /audio: utterance audio in, transcript + gate decision out (spec §7)."""

import json
from collections import deque

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

from app.agent.gate import GateDecision, classify
from app.deps import Providers
from app.errors import friendly
from app.logs import log_event, timed
from app.providers import ProviderError, ProviderNotConfiguredError

router = APIRouter()

SAMPLE_RATE = 16_000
BYTES_PER_SECOND = SAMPLE_RATE * 2  # 16-bit mono
MAX_UTTERANCE_BYTES = 60 * BYTES_PER_SECOND  # one utterance never needs more than a minute
MIN_UTTERANCE_BYTES = BYTES_PER_SECOND // 4  # shorter than 250 ms is a click, not speech


RECENT = 3  # sentences of context for the gate and the agent


async def decide(
    providers: Providers, text: str, mode: str, recent: deque[str], require_wake_word: bool
) -> GateDecision:
    if mode == "ptt":
        # Push-to-talk: the student pressed the button, so they are addressing the tutor.
        # "stop" still works as a command.
        ruled = (
            await classify(providers.llm, "", text)
            if text.strip().lower().startswith("stop")
            else None
        )
        if ruled is not None and ruled.command:
            return ruled
        return GateDecision(bool(text), reason="push-to-talk")
    with timed("gate"):
        return await classify(
            providers.llm,
            providers.settings.gate_model_name(),
            text,
            list(recent),
            require_wake_word,
        )


async def handle_utterance(
    ws: WebSocket,
    providers: Providers,
    audio: bytes,
    mode: str,
    recent: deque[str],
    require_wake_word: bool = False,
) -> None:
    if len(audio) < MIN_UTTERANCE_BYTES:
        await ws.send_json({"type": "final", "text": ""})
        await ws.send_json({"type": "gate", "ask": False})
        return
    try:
        with timed("stt", seconds=round(len(audio) / BYTES_PER_SECOND, 2)):
            text = await providers.stt.transcribe(audio, SAMPLE_RATE)
    except (ProviderError, ProviderNotConfiguredError) as e:
        log_event("stt_failed", error=str(e))
        await ws.send_json(friendly(e))
        return
    await ws.send_json({"type": "final", "text": text})
    decision = await decide(providers, text, mode, recent, require_wake_word)
    if text:
        recent.append(text)
    if decision.command:
        await ws.send_json({"type": "command", "name": decision.command})
    log_event("gate_decision", ask=decision.ask, reason=decision.reason, mode=mode)
    await ws.send_json({"type": "gate", "ask": decision.ask})


@router.websocket("/audio")
async def audio(ws: WebSocket, sessionId: str = Query(min_length=1, max_length=64)) -> None:
    await ws.accept()
    providers: Providers = ws.app.state.providers
    buf = bytearray()
    overflow = False
    recent: deque[str] = deque(maxlen=RECENT)  # O(1) memory per connection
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
                await handle_utterance(
                    ws,
                    providers,
                    utterance,
                    str(data.get("mode", "auto")),
                    recent,
                    bool(data.get("requireWakeWord", False)),
                )
            elif kind == "cancel":
                buf.clear()
                overflow = False
    except WebSocketDisconnect:
        pass
