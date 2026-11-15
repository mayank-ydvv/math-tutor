"""Speech-end → first-spoken-word latency (spec §11, §13 Phase 7).

Drives a running API the way the web client does, N times:

  speech_end ──WS /audio──► final transcript ──► gate ──POST /ask──► first `speak` call

and adds the two browser stages that can't run headlessly as fixed budgets: VAD
end-of-speech (the client's `redemptionMs`) and TTS first audio. Reports median and p90
per stage and checks the spec's bar: median total ≤ 2.5 s.

Usage (with the API running and real keys in .env):
    uv run python tests/latency.py                    # 20 runs against http://localhost:8000
    uv run python tests/latency.py --runs 5 --api http://localhost:8000

Not collected by pytest (no test_ prefix): it needs a live API and real providers.
"""

import argparse
import asyncio
import json
import os
import statistics
import subprocess
import sys
import tempfile
import time
import wave
from dataclasses import dataclass, field
from pathlib import Path

import httpx
import websockets

SAMPLE_RATE = 16_000
FRAME_BYTES = 3200  # 100 ms of 16-bit mono, like the client
VAD_END_MS = 450.0  # apps/web/lib/audio/listener.ts VAD_TUNING.redemptionMs
TTS_START_MS = 300.0  # spec §11 budget for browser speechSynthesis to start
TARGET_MS = 2500.0
QUESTION = "How do I start the first problem?"
# OCR is already cached from pen-idle checks when a question arrives (spec §11).
LINES = [
    {"id": "L1", "latex": "1.\\ \\text{Find } X(s) \\text{ for } x(t)=e^{-2t}u(t)"},
    {"id": "L2", "latex": "2.\\ \\text{Solve } 2x+3=7"},
]


@dataclass
class Run:
    stt_ms: float = 0.0
    gate_ms: float = 0.0
    first_speak_ms: float = 0.0
    ok: bool = False
    note: str = ""
    stages: dict[str, float] = field(default_factory=dict)

    @property
    def total_ms(self) -> float:
        return VAD_END_MS + self.stt_ms + self.gate_ms + self.first_speak_ms + TTS_START_MS


def spoken_question(path: Path | None) -> bytes:
    """16 kHz mono PCM of the question: from --wav, or synthesized with macOS `say`."""
    if path is None:
        tmp = Path(tempfile.mkdtemp())
        aiff, wav = tmp / "q.aiff", tmp / "q.wav"
        try:
            subprocess.run(["say", "-o", str(aiff), QUESTION], check=True)
            subprocess.run(
                ["afconvert", "-f", "WAVE", "-d", "LEI16@16000", "-c", "1", str(aiff), str(wav)],
                check=True,
            )
        except (FileNotFoundError, subprocess.CalledProcessError):
            sys.exit("No --wav given and macOS `say`/`afconvert` aren't available.")
        path = wav
    with wave.open(str(path)) as w:
        if (w.getframerate(), w.getnchannels(), w.getsampwidth()) != (SAMPLE_RATE, 1, 2):
            sys.exit("--wav must be 16 kHz mono 16-bit PCM")
        frames: bytes = w.readframes(w.getnframes())
        return frames


async def one_run(api: str, pcm: bytes, http: httpx.AsyncClient) -> Run:
    run = Run()
    ws_url = api.replace("http", "ws", 1) + "/audio?sessionId=latency"
    async with websockets.connect(ws_url, max_size=None) as ws:
        for i in range(0, len(pcm), FRAME_BYTES):
            await ws.send(pcm[i : i + FRAME_BYTES])
        t0 = time.perf_counter()
        # Push-to-talk skips the gate; "auto" includes it, which is the always-on path.
        await ws.send(json.dumps({"type": "speech_end", "mode": "auto"}))
        transcript = ""
        while True:
            msg = json.loads(await ws.recv())
            if msg["type"] == "final":
                run.stt_ms = (time.perf_counter() - t0) * 1000
                transcript = msg["text"]
            elif msg["type"] == "error":
                run.note = msg.get("message", "error")
                return run
            elif msg["type"] == "gate":
                run.gate_ms = (time.perf_counter() - t0) * 1000 - run.stt_ms
                if not msg["ask"]:
                    run.note = f"gate said no to {transcript!r}"
                    return run
                break

    t1 = time.perf_counter()
    body = {
        "sessionId": "latency",
        "pageId": "latency-page",
        "transcript": transcript or QUESTION,
        "recentTranscript": [],
        "snapshot": "",
        "lines": LINES,
    }
    async with http.stream("POST", f"{api}/ask", json=body) as res:
        if res.status_code != 200:
            run.note = f"/ask HTTP {res.status_code}"
            return run
        async for line in res.aiter_lines():
            if not line.startswith("data: "):
                continue
            event = json.loads(line[6:])
            if event.get("tool") == "speak":
                run.first_speak_ms = (time.perf_counter() - t1) * 1000
                run.ok = True
                return run
            if event.get("type") == "error":
                run.note = event.get("message", "error")
                return run
    run.note = "no speak call in the answer"
    return run


def pct(values: list[float], p: float) -> float:
    s = sorted(values)
    return s[min(len(s) - 1, round(p * (len(s) - 1)))]


async def main() -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--api", default=os.environ.get("API_URL", "http://localhost:8000"))
    ap.add_argument("--runs", type=int, default=20)
    ap.add_argument("--wav", type=Path, default=None, help="16 kHz mono 16-bit WAV of a question")
    ap.add_argument(
        "--pause", type=float, default=3.5, help="seconds between runs (free-tier rate limits)"
    )
    args = ap.parse_args()

    pcm = spoken_question(args.wav)
    print(f"{args.runs} runs against {args.api}, utterance {len(pcm) / (2 * SAMPLE_RATE):.1f} s\n")
    runs: list[Run] = []
    async with httpx.AsyncClient(timeout=30) as http:
        for i in range(args.runs):
            r = await one_run(args.api, pcm, http)
            runs.append(r)
            status = f"{r.total_ms:7.0f} ms" if r.ok else f"FAILED: {r.note}"
            print(f"run {i + 1:2d}: {status}")
            if i + 1 < args.runs:
                await asyncio.sleep(args.pause)

    ok = [r for r in runs if r.ok]
    if not ok:
        print("\nNo successful runs.")
        return 1
    rows = [
        ("VAD end of speech (client budget)", [VAD_END_MS] * len(ok)),
        ("speech end → final transcript", [r.stt_ms for r in ok]),
        ("intent gate", [r.gate_ms for r in ok]),
        ("agent → first speak call", [r.first_speak_ms for r in ok]),
        ("TTS first audio (client budget)", [TTS_START_MS] * len(ok)),
        ("TOTAL speech end → first word", [r.total_ms for r in ok]),
    ]
    print(f"\n{'stage':38} {'median':>8} {'p90':>8}")
    for name, values in rows:
        print(f"{name:38} {statistics.median(values):8.0f} {pct(values, 0.9):8.0f}")
    median = statistics.median([r.total_ms for r in ok])
    verdict = "PASS" if median <= TARGET_MS and len(ok) == len(runs) else "FAIL"
    print(
        f"\n{len(ok)}/{len(runs)} runs succeeded. "
        f"Median {median:.0f} ms vs target {TARGET_MS:.0f} ms: {verdict}"
    )
    return 0 if verdict == "PASS" else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
