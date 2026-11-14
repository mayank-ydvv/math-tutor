# Decisions

Choices the spec left open, and the reason for each. Newest at the bottom of each phase.

## Phase 0 — Scaffold

- **TypeScript 6.0, not 7.** `typescript-eslint` (used by `eslint-config-next`) supports `<6.1`. Revisit when it supports 7.
- **ESLint 9.** `eslint-config-next` 16 is tested on 9; 10 is not needed.
- **jsdom 30.** pnpm's release-age policy rejects packages published in the last day; jsdom 31 was too new. Don't bypass the policy.
- **The API is a pnpm workspace package** (`services/api/package.json` wraps `uv`) so one `pnpm dev` / `pnpm lint` / `pnpm test` runs both apps.
- **Python 3.11 via uv**, pinned in `services/api/.python-version`. mypy runs with `--strict` plus the pydantic plugin.
- **`fake` is an extra value for `STT_PROVIDER`, `LLM_PROVIDER` and `OCR_PROVIDER`.** CI sets it so no test can reach the network.
- **Provider factories raise `ProviderNotConfiguredError`** for providers not wired yet, instead of falling back silently to a fake.
- **`WEB_ORIGIN` env var** (default `http://localhost:3000`) is the only CORS origin the API allows.
- **One `.env` at the repo root.** The API reads it via pydantic-settings; `next.config.ts` copies it into `process.env` with `node:util.parseEnv` (no dependency). Values already set win.
- **Service worker registers in production builds only**, so `next dev` never serves stale cached pages.
- **Migration file name uses the Supabase CLI timestamp format** (`20261114000000_init.sql`).
- **Schema additions beyond the spec (additive only):** a length-4 check on `ocr_lines.bbox` (Postgres ignores `int[4]`), and indexes on `sessions(user_id, created_at)` and `pages(session_id)` for RLS lookups.
- **RLS on child tables uses a `security definer` function `owns_page(page_id)`.** That is one indexed lookup per row check instead of nested RLS on `pages` and `sessions`.
- **`httpx2` for FastAPI's TestClient.** Starlette deprecated plain `httpx` for the test client.
- **Product name in the UI: "Notebook Tutor".**

## Phase 1 — Canvas and pages

- **Three coordinate spaces.** *Page* (0–1000 per axis, what we store), *world* (tldraw's canvas; tldraw calls it "page space", so we say "world" to avoid the clash) and *screen*. Every notebook page is 1000 world units wide, so world x and page x line up.
- **Notebook pages are locked image shapes at the back of the tldraw document.** Each one carries `meta.notebookPage`. PDFs, photos and blank sheets all work this way, so region export always includes the background.
- **Pages stack vertically with a 48-unit gap.** `pageAt` uses binary search on y: O(log P).
- **Blank pages are a generated ruled sheet** (1000×1414, A4), not an empty rectangle. That way OCR and the vision model see the same paper as the student.
- **Importing into a fresh notebook replaces the untouched starter page.** If anything has been drawn, the import appends instead.
- **Tutor layer = tldraw's `OnTheCanvas` slot.** That slot sits inside the camera-transformed HTML layer, so pan and zoom cost one CSS transform (O(1)) instead of re-rendering marks. Mark outlines divide by `--tl-zoom` to keep a constant screen thickness. No per-mark viewport culling yet; the browser skips painting offscreen elements.
- **Palm rejection uses tldraw's pen mode.** We switch pen mode on for *any* `pen` pointer (tldraw itself only does so for direct-display pens). While it is on, tldraw ignores touch drawing, but two-finger pinch still zooms. We don't swallow touch events ourselves, because that would break pinch.
- **Stroke capture is left to tldraw.** It already uses coalesced pointer events and batches rendering per animation frame (spec §8.6).
- **Dirty bbox per stroke is read once, when the stroke completes** (`isComplete` false → true): O(points drawn). Erased strokes don't mark a region dirty yet; revisit in Phase 3.
- **Check padding is 16 page units** (≈16 world px at zoom 1), clamped to the page.
- **Region export** uses `editor.toImage` with explicit bounds, `padding: 0` and light mode. Its pixel ratio caps the long edge at 1600 px. The real size is read back from the encoded image.
- **The photo input has no `capture` attribute**, so phones offer both camera and library. Laptops get a separate Webcam button (`getUserMedia`).
- **pdf.js is imported on demand** and its worker is bundled via `new URL(..., import.meta.url)`. Rendering pauses while the tab is hidden (pdf.js waits on animation frames) and resumes when the tab is shown again.
- **Local persistence uses tldraw's `persistenceKey`** (IndexedDB, per session id) until Supabase sync lands in Phase 6.
- **`?debug=1`** outlines each pen-idle region and exposes `window.__tutor` for manual testing.
- **tldraw license:** the SDK runs without a key on localhost, but on a real HTTPS domain it stops rendering after 5 s without one. `NEXT_PUBLIC_TLDRAW_LICENSE_KEY` is read automatically. A hobby license is free (with watermark); a trial lasts 100 days.

## Phase 2 — Push-to-talk loop

- **Gemini through the Interactions API** (`POST /v1beta/interactions?alt=sse`), not `generateContent`. Google recommends it for new work (GA June 2026); `generateContent` still works. Requests are stateless (`store: false`). Calls go over plain REST with `httpx`, no SDK, which keeps dependencies small.
- **Default models** (checked against Google's model list, Nov 2026): agent and OCR use `gemini-3.8-flash`, the gate uses `gemini-3.5-flash-lite`. Both are stable and have a free tier. Override with `AGENT_MODEL` / `GATE_MODEL` / `OCR_MODEL`.
- **No `temperature: 0`.** Gemini 3.6+ ignores custom temperature, so the gate's determinism comes from a strict JSON `response_format` plus `thinking_level: "minimal"`.
- **`tool_choice: "any"`** makes the agent answer only through tools. If it still replies with plain text, that text becomes a `speak` call.
- **Tool calls stream:** `step.start` (function_call) → `arguments_delta` fragments → `step.stop`. Each call is validated and sent the moment its step stops.
- **Groq Whisper `whisper-large-v3-turbo`** gets one WAV upload per utterance, with a short math vocabulary prompt. Groq has no streaming, so there are no `partial` messages with Groq. The client already accepts them for Deepgram later.
- **`speech_end` takes an optional `mode`** (`"ptt"` | `"auto"`, default `"auto"`). This is additive. In push-to-talk mode the student is clearly addressing the tutor, so the gate always says yes. `"auto"` waits for the intent gate (Phase 5).
- **`{"type":"cancel"}` on WS /audio** drops a half-sent utterance (additive).
- **`/ask` OCRs the snapshot when the client sends no lines** and sends them first as a `{"type":"lines"}` event (additive). Without this the agent would have no line ids to highlight before Phase 3's pen-idle checks. The snapshot is always the whole current page, so OCR boxes map straight to page coords.
- **`/ask` also takes optional `roastLevel` and `examMode`** until session settings live in Supabase (Phase 6).
- **Provider failures stream as `{"type":"error","message":...}` then `done`** instead of breaking the stream.
- **Mic:** opened on the first press (that press is the gesture iOS needs) and then kept open. Frames go out only while the button is held. An AudioWorklet batches about 100 ms; a box-filter downsampler produces 16 kHz Int16.
- **Each utterance is capped at 60 s** server-side, and anything under 250 ms is ignored. Audio is never written to disk.
- **TTS is browser `speechSynthesis`.** It prefers a local English voice and is cancelled when the mic is pressed (barge-in).
- **The "current page"** is the page under the viewport centre (binary search), falling back to the nearest one.

## Phase 3 — OCR, line ids, mistake flagging

- **LaTeX parsing: latex2sympy2** (the spec's choice), with each side of `=` parsed separately. Called on a whole equation, latex2sympy2 solves it on its own (`2x+3=7` → `x=2`), which hides the step the student wrote. SymPy's built-in lark parser was tried and rejected: it fails on `2 \cdot 3x` and `\frac{d}{dx}`, and is ambiguous on `\sin^2 x`.
- **latex2sympy2 workaround:** one of its code paths overwrites its module-global `var` dict with a Symbol, which breaks every later parse. We reset it before each parse; a regression test covers this.
- **Python is pinned to 3.11.** latex2sympy2 pins `antlr4-python3-runtime==4.7.2`, which imports `typing.io`, removed in 3.12. Revisit if a maintained fork drops the pin.
- **Verification rules** (`app/math/verify.py`):
  - Expressions: `simplify(prev − curr) == 0`, then numeric sampling at 5 points. Sampling only decides when ≥ 2 points evaluate.
  - Equations: compare `solveset` over ℂ when both have one shared variable and finite solution sets; otherwise the step is fine if the two equations differ by a constant factor.
  - A line starting with `=` continues the previous line's last expression. A chain `a = b = c` checks each link.
  - Flags happen only on a definite mismatch. Unparseable lines, text, inequalities, different variables, and "equation followed by bare expression" are all `unknown`, so never flagged.
  - A two-sided line after an expression is never treated as an identity: it may be a new equation to solve.
- **Predecessor** = the line directly above in reading order (binary search), and only if it sits ≤ 120 page units above. Anything further away counts as a new problem.
- **Re-check scope:** new lines, the line below each new line, and, when a line is erased, the remaining lines in that region. Still O(k).
- **Step checks run in a pool of 2 persistent `spawn` worker processes** with a 2 s per-check timeout. On timeout the worker is killed and replaced, and the step counts as `unknown`. Worker startup (importing SymPy) doesn't count against the timeout, and workers warm up at boot. `CHECK_WORKERS=0` checks inline (tests only).
- **Line ids:** `L1, L2, …` per page, never reused. A cached line matches new OCR when the hash is equal *and* the boxes overlap by at least half the shorter line height. So the same text written in two places is two lines, and the same text re-OCR'd with a jittery box keeps its id.
- **`line_hash` = sha1 of the normalized LaTeX:** whitespace, `\left/\right`, spacing commands and `$` stripped; `\cdot`, `\times` and `*` unified; `\dfrac` → `\frac`; trailing punctuation dropped. The schema's `unique (page_id, line_hash)` can't hold when the same text appears twice on a page; the Phase 6 migration will relax it to `(page_id, id)`.
- **The cache is in memory for now** (LRU over pages, 5,000 lines). Persisting to `ocr_lines` comes with Supabase in Phase 6.
- **`/check` adds `removed`** (erased or rewritten line ids) **and `cleared`** (previously flagged lines that are now fine) to the response. Both are additive.
- **Notes come from the gate model** (`gemini-3.5-flash-lite`), which is fast, and are capped at 80 chars. If the LLM fails, the note is a fixed sentence. Roast lines arrive in Phase 4.
- **Client:** one check per page at a time. A failed check (offline, provider down) keeps its region so the next pause retries it. Erased strokes mark their remembered bbox dirty; strokes restored from storage are indexed once on mount.
- **Mistake chime:** a WebAudio two-note chime, off by default; the settings toggle arrives in Phase 4.
- **Latency vs. the "~3 s" target:** that's 2 s of idle, then OCR and the note in parallel stages. On a slow network the free-tier Gemini round trips can push it past 3 s. Phase 7 measures it.
