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

## Phase 4 — Handwriting, graphs, roast

- **Handwriting font:** Kalam (OFL, via `@fontsource/kalam`, about 0.74 MB) stands in until you make your Calligraphr font. Put yours in `apps/web/public/fonts/` and set `NEXT_PUBLIC_HANDWRITING_FONT_URL`; it becomes the first choice in `--hand-font`. Caveat was rejected because it is over the 1 MB dependency limit.
- **Which renderer:** a line with no `\`, `^`, `_`, `{` or `}` is written with the font, as SVG `<text>` with per-glyph `rotate` and `dy`. Anything with TeX goes through MathJax paths, with one rotation and shift for the whole group. If MathJax can't parse it, the line falls back to the font with the TeX characters stripped.
- **Jitter** comes from a seeded PRNG (FNV-1a + mulberry32) keyed by the mark id, so every device draws the same jitter. Limits: ±2° rotation, and ±1.5 px absolute baseline shift. `dy` is relative in SVG, so it is stored as differences.
- **MathJax 3 (`mathjax-full`), not 4.** MathJax 4's SVG fonts are loaded at runtime from a URL, which is fragile in a bundled app; v3 bundles its TeX fonts. It loads on first use (dynamic import) with only the `base`, `ams` and `newcommand` packages, so no `\href` or HTML extensions. Output uses `fontCache: "none"` (inline paths).
- **Known gap:** MathJax glyphs still look typeset. A per-stroke "wobble" filter or neural stroke synthesis is a stretch goal (report §6).
- **Reveal:** a CSS `clip-path` animation, 300–600 ms depending on length. It is turned off under `prefers-reduced-motion`.
- **Handwriting placement:** directly below the anchor line, left-aligned, same height, with a gap of 0.35 × line height. Further lines on the same anchor stack below. Colour is the student's current tldraw pen colour; white maps to black.
- **Graphs:** function-plot (`polyline`, zoom off), with a default x range of [-5, 5]. A graph is 360 page units wide with a 4:3 shape on the page, placed right of the line if it fits, otherwise below. It is drawn in world units, so it scales with the page.
- **Graph expressions are normalized and allowlisted on the server** (`app/agent/graph.py`):
  - `y =` and `f(x) =` are stripped; `ln` → `log`, `pi` → `PI`, `e` → `E`.
  - Implicit multiplication becomes explicit.
  - Only `x`, `PI`, `E` and 15 Math functions are allowed; anything else drops the call.
- **Roast:** the note call returns `{note, silly, roast}`.
  - A roast is kept only when roast level > 0 *and* `silly` is true (careless slips only, never genuinely hard steps).
  - It is clamped to 160 chars, then passed through the blocklist (`app/agent/safety.py`).
  - Blocked roasts are dropped and the plain note stays. In `/ask`, any `speak` or `mark_mistake` text that matches the blocklist is replaced with a neutral line, whatever the roast level.
- **A roast is spoken unprompted** when it comes with a pen-idle mistake. This is the one exception to "speak only when addressed", and it applies only because roast mode is opt-in.
- **Settings** (roast level, exam-practice mode, chime) live in `localStorage` for now, are sent with `/ask` (`roastLevel`, `examMode`) and `/check` (`roastLevel`), and move to the `sessions` row in Phase 6. Exam mode removes `write_handwriting` from the agent's tools and adds a "hints only" rule to its prompt.

## Phase 5 — Always-on listening

- **The gate runs rules first, then the model** (`app/agent/gate.py`).
  - Rules (regex, O(n)): `stop` / `be quiet` / `never mind` → a stop command; `hey tutor` → ask; filler (`um`, `okay`, single words) → no.
  - Everything else goes to the gate model with the last 3 sentences from the same WebSocket connection.
  - Only an explicit JSON `true` counts. Garbled output, errors or missing keys mean "don't answer".
- **The gate prompt** contains the spec's four examples plus four more (reading the problem aloud, small talk).
- **Acceptance test (spec §13):** `tests/fixtures/gate_utterances.json` holds 10 background sentences and 10 questions, with context.
  - Offline CI uses a perfect "oracle" model. That proves the rules never override the model wrongly and that failures stay silent; it can't measure model quality.
  - The real bar (0 false triggers, ≥ 9/10 questions) is `uv run pytest -m live` with `GEMINI_API_KEY` set. Live tests are deselected by default.
- **WS `/audio` additions (both additive):** `speech_end` may carry `requireWakeWord`, and the server may send `{"type":"command","name":"stop"}` before the gate result. Push-to-talk skips the model, but "stop" still works there.
- **VAD:** `@ricky0123/vad-web` with Silero v5, single-threaded wasm because the app has no cross-origin isolation.
  - Assets (worklet, model, onnxruntime wasm, about 17 MB) are copied into `public/vad/` before dev and build, and not committed. The service worker caches them after first use.
  - protobufjs's install script is denied; it isn't needed.
- **VAD tuning:** positive 0.6 / negative 0.45, min speech 400 ms, 300 ms pre-speech pad, and 450 ms of silence to end an utterance. The spec budgets ~300 ms for VAD end-of-speech; 450 ms is a deliberate trade so a student pausing mid-sentence isn't cut off. Phase 7 measures it.
- **Utterances are sent whole when the VAD ends them** (in 100 ms frames, then `speech_end`), not streamed during speech. Groq transcribes whole files anyway, and this keeps the VAD's pre-speech pad. Audio still only leaves the device for detected speech.
- **The client pairs server replies with utterances in a FIFO queue** (the server answers in order per connection; an STT failure answers with `error` instead of final + gate).
- **Only sentences that pass the gate enter the transcript.** Background talk is never shown or kept.
- **Echo guard:** browser `speechSynthesis` isn't echo-cancelled, so with speakers the mic hears the tutor. Speech heard *while the tutor is talking* can trigger "stop" but never a new answer. A **"using headphones"** setting turns on true barge-in instead (talking over the tutor stops it). Push-to-talk always barges in.
- **Wake-word-only mode** (setting): in noisy rooms, only sentences with "hey tutor" are answered.
- **Background tabs:** listening pauses when the tab is hidden. On visible, desktop and Android resume automatically. iOS (including iPadOS reporting as a Mac) shows "Paused · tap to resume", because resuming audio needs a tap there. A screen wake lock is held while listening and re-acquired on return.
- **Verified in the browser pane** with a synthetic speech clip played into a stubbed `getUserMedia` (the pane blocks real mics): VAD heard it 63 ms after it began, ended the utterance when it stopped, and the 5.15 s clip went through WS `/audio`, STT and the gate.

## Phase 6 — Cross-device and sync

- **`/ask` reads lines from the shared server line cache** when the client sends none. If the page is already cached, there's no OCR; otherwise the snapshot is OCR'd *into* the cache. Line ids therefore match `/check` on every device. The ad-hoc ids from Phase 2 are gone.
- **Layouts** (`lib/layout.ts`):
  - phone: width < 640;
  - tablet: any coarse (touch) pointer, or a window narrower than 1024;
  - laptop: everything else.
  So an iPad Pro in landscape stays voice-first. The laptop gets a 360 px side panel (conversation, sync status, typed math, typed questions). The phone gets a bottom sheet (latest reply when collapsed; conversation and ask box when expanded) plus a photo-first start card on a fresh notebook. Pinch-zoom is tldraw's own.
- **Typed questions** skip the gate, like push-to-talk.
- **Typed math (MathLive 0.111):**
  - Enter renders the LaTeX with MathJax, in the pen colour, as an SVG image shape (`meta.typedMath`) placed below the student's lowest work on the current page.
  - The ink watcher treats it as a finished stroke, so pen-pause checking covers typed lines too.
  - MathLive's fonts are copied into `public/mathlive/fonts` with the other runtime assets, and its sounds are off.
  - Browser automation's synthetic keys don't reach MathLive's hidden input, so this was tested by setting the field's value directly.
- **Sync is optional.** Without `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`, everything stays on the device and the UI says so. Only real session ids (UUIDs from "Start session") sync.
- **Auth:** Supabase email magic links (passwordless, free). Signed-in users see their recent sessions on the home page on every device.
- **What syncs:**
  - page backgrounds: WebP in a private `pages` bucket under `<user>/<session>/<page>.webp`, plus a `pages` row with `kind`;
  - pen strokes: page-coordinate points with pressure, plus pen colour and size in `style`;
  - lasting tutor marks (mistakes, handwriting, graphs) in `annotations`, with the whole mark as `payload`.
  Highlights (per question) and debug outlines don't sync. Typed-math images don't sync yet.
- **How it stays consistent:**
  - Local changes are written as they happen. Other devices get Realtime `postgres_changes`, filtered by `session_id=eq.…`.
  - Each row id is generated on the device that made the change, so its own echo is ignored. Remote changes are applied with `mergeRemoteChanges`, so local watchers (source `user`) never re-upload them.
  - A page row is inserted before any ink or mark that references it (per-page promise).
  - Strokes keep their row id in `meta.syncId`, so a reload doesn't duplicate them.
  - A synced session loads its remote pages *before* deciding whether to add a starter page.
- **Schema additions** (`20261114120000_sync.sql`, all additive):
  - `session_id` on `strokes` and `annotations`: one realtime filter, and a one-column RLS check through `owns_session()`;
  - `strokes.style`, `pages.kind`;
  - the `ocr_lines (page_id, line_hash)` uniqueness relaxed to an index;
  - `pages`, `strokes` and `annotations` added to the `supabase_realtime` publication;
  - the storage bucket and its per-user policies.
  Realtime `DELETE` events can't be filtered and carry only the primary key under RLS, so clients ignore ids they don't know.
- **Not synced yet:** the server's OCR line cache is in memory (a restart re-reads pages on demand); a session's chat transcript; pages created while signed out are uploaded on the next signed-in open (best effort, through tldraw's asset resolver).
- **Local Supabase for development.** The account's hosted free plan was full (2 active projects, and one was stuck "hibernating"), so development uses the Supabase CLI stack in Docker.
  - The CLI comes from the `supabase` npm package, because Homebrew needed an Xcode update.
  - Ports are shifted to 553xx so it runs alongside another project's local stack on 543xx.
  - Analytics and edge functions are off. Both migrations apply cleanly, `db lint` is clean, RLS is on for all 5 tables, the publication covers pages/strokes/annotations, and the `pages` bucket is private.
- **Acceptance (spec §13, Phase 6) passed on the local stack.** Phone = `localhost:3000` at 375×812; laptop = `127.0.0.1:3000` at 1280×800. Different origins have separate storage, so nothing could leak between them except through Supabase. Both were signed in as a local test user.
  - A mistake flagged on the phone reached the laptop, same page-coordinate box and note, in **491, 381, 440, 487, 31 and 61 ms** (target ≤ 2 s).
  - Deleting a mark on the phone removed it on the laptop.
  - A stroke drawn on the phone appeared on the laptop live, on the same line.
  - The laptop loaded the phone's page from Storage under the same id, and didn't add its own starter page.
  - The mark was injected through the same store path `/check` results use, because live OCR needs a Gemini key.
- **Dev hosts:** `allowedDevOrigins` includes `127.0.0.1` plus `DEV_ALLOWED_ORIGINS`. The API's `WEB_ORIGIN` is now a comma-separated list.
- **Bug found by the sync test:** the phone's photo prompt reappeared over existing ink when a synced session was reopened. It now shows only on an untouched notebook.

## Phase 7 — Hardening

- **Rate limits:** an in-memory token bucket per client IP and route. `/ask` gets 20 per minute, `/check` 60 per minute (`RATE_ASK_PER_MIN`, `RATE_CHECK_PER_MIN`). Over the limit, the API returns 429 with `Retry-After`. Memory is bounded by an LRU of 10,000 clients. `X-Forwarded-For` is only trusted with `TRUST_PROXY=true` (behind Render or Fly); otherwise anyone could fake it to dodge the limit. A multi-instance deploy would move the buckets to Redis.
- **Errors:** provider failures reach the student as `{"type":"error","code":"not_configured"|"provider_down","message":…}` in plain words. The raw provider error goes only to the server logs. The client maps failed fetches ("can't reach the tutor server"), 429 and 5xx to short messages, and clears an old error once the tutor answers again.
- **Offline:** a banner says writing still works and is saved locally. Pen-pause checks that failed while offline run again on the `online` event.
- **Deleting a session (spec §12):**
  - The signed-in client deletes the `sessions` row through Supabase; RLS proves ownership and the delete cascades to pages, strokes, annotations and OCR lines.
  - The client also removes the page images and this device's IndexedDB copy (`TLDRAW_DOCUMENT_v2notebook-<id>`).
  - `DELETE /sessions/{id}?pageId=…` on the API purges the in-memory OCR text for those pages. The API holds no database credentials and never stores audio.
  - Verified end to end on the local stack: every row, image and the local copy were gone.
- **`LLM_PROVIDER=fake`** now behaves like a small demo tutor (the gate says yes, the agent highlights and gives a hint), so the app and the latency script run end to end offline. Tests still configure their own fakes.
- **Latency script** (`services/api/tests/latency.py`, spec §13):
  - It sends a `say`-generated question over WS `/audio` in auto mode (so the gate is included), then calls `/ask` with cached lines.
  - VAD end-of-speech (450 ms) and TTS start (300 ms) are added as fixed client budgets, since they can't run headlessly.
  - Output: per-stage median and p90 over 20 runs, and pass/fail at a 2.5 s median.
  - With fake providers, 20/20 runs succeed, and the server's own overhead (WebSocket, gate plumbing, SSE) is under 10 ms. So STT + gate + agent have about 1.75 s of the budget.
  - **The real-provider run needs `GEMINI_API_KEY` and `GROQ_API_KEY` and hasn't been run yet.**
- **Playwright smoke test** (`apps/web/e2e/push-to-talk.spec.ts`, spec §14):
  - Uses Chrome's fake microphone and mocks WS `/audio`, `/ask`, `/check` and `/health`.
  - Checks the transcript, the spoken hint in the panel, the highlighted line, and the snapshot sent to `/ask`, and that at least 0.5 s of a 1.2 s first press and at least 0.8 s of a 1 s later press are sent.
  - Locally it uses the installed Chrome; CI installs Chromium (Playwright 1.65.0, held back from 1.65.1 by pnpm's release-age policy).
- **Bugs this test found:**
  - The capture worklet sized each new batch from the previous one *after* transferring its buffer, so `length` read 0 and only the first 100 ms of every push-to-talk press was ever sent.
  - The mic's `MediaStreamAudioSourceNode` was only held locally (it could be garbage-collected), and the worklet wasn't connected to the destination.
  - All three are fixed. The worklet file is now prefetched when a session opens; the mic itself still waits for the press.
- **PWA (spec §13):** Lighthouse 12+ no longer has a PWA category. `e2e/pwa.spec.ts` instead asks Chrome's own installability check (`Page.getInstallabilityErrors`), and confirms the service worker activates and controls the page and the shell loads offline. It passes on a production build (`PWA_BASE_URL=…`). The only Chrome note was `in-incognito`, which every Playwright context gets.
- **Lighthouse 13** (production build, simulated mid-range phone):
  - Home: performance 98, accessibility 100, best practices 96, SEO 100, CLS 0. The account card moved below the feature list, which brought CLS from 0.11 to 0. The best-practices point is a local CORS log from serving on an unlisted port.
  - Session page: accessibility, best practices and SEO all 100, but **performance 40**. The tldraw canvas and its JavaScript dominate the first load under 4× CPU throttling.
  - **Known gap:** splitting or deferring the canvas bundle and preloading the starter page are the next steps if this matters on low-end phones.
