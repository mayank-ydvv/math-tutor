# Notebook Tutor: an AI math tutor that lives in your notebook

[![CI](https://github.com/mayank-ydvv/math-tutor/actions/workflows/ci.yml/badge.svg)](https://github.com/mayank-ydvv/math-tutor/actions/workflows/ci.yml)

Write math on a digital page, or photograph paper homework, and talk to it. The tutor listens all the time but **only answers when you're actually asking it something**. It replies by voice with Socratic hints instead of answers, and it **works on the page itself**: it circles the wrong step, writes the next line in handwriting, and draws graphs beside your work.

It's one installable PWA for tablet + stylus, laptop + keyboard, and phone + camera. It runs on free-tier models by default.

**Live demo:** https://math-tutor-mayank-ydvv.vercel.app (the notebook UI, deployed on Vercel). The tutor itself runs on the FastAPI service, which isn't hosted publicly because it uses your own Gemini and Groq keys; to hear it answer, run it locally with the steps below.

## What it does

- **Answers only when you're asking.** An on-device VAD hears speech, Groq Whisper transcribes it, and a fast intent gate decides whether you're talking to the tutor. "Mom, I'll be down in five minutes" gets no reply; "why is this negative?" does. Say "stop" to silence it, or "hey tutor" to be sure.
- **Hints, not answers.** The agent replies through tools only: `speak`, `highlight`, `mark_mistake`, `write_handwriting` and `draw_graph`. In exam-practice mode it only gives hints.
- **Catches mistakes as you write.** Pause for 2 seconds and the changed area is read by OCR into LaTeX lines, and each new step is checked against the one before it with SymPy. A wrong step gets a red circle and a short note.
- **Never guesses positions.** Every page line gets an id and a bounding box. The model can only point at line ids; the client turns those into page coordinates. Graphs are placed so they don't cover your writing or the tutor's own notes.
- **Writes like you.** The "finish this for me" line is drawn in a handwriting font (bring your own via Calligraphr), in your pen colour, under your last line.
- **Roast mode** (0–3) for students who want to be teased about silly mistakes, with a blocklist filter.
- **Syncs across devices** with Supabase (optional): sessions, pages, ink and tutor marks.

## How it works

```mermaid
flowchart LR
  subgraph Browser["Next.js PWA (apps/web)"]
    C[tldraw canvas<br/>+ tutor layer]
    V[VAD / push-to-talk]
  end
  subgraph API["FastAPI (services/api)"]
    A["/audio (WebSocket)"]
    G[intent gate]
    K["/ask (SSE)"]
    H["/check"]
  end
  V -- speech --> A --> STT[Groq Whisper] --> G
  G -- "is it a question?" --> V
  C -- snapshot + line ids --> K --> LLM[Gemini agent<br/>tool calls] --> C
  C -- changed region --> H --> OCR[Gemini OCR] --> S[SymPy check] --> C
  C <-. optional sync .-> DB[(Supabase)]
```

- **Free by default:** Gemini (`gemini-3.5-flash-lite`, falling back to `gemini-3.1-flash-lite` when it is overloaded or doesn't start answering within 6 s), Groq for speech-to-text and the gate, and browser `speechSynthesis` for the voice. Every provider sits behind one interface chosen by an env var; only free ones are on by default.
- **Speculative answering:** when a transcript reads like a question, `/ask` starts in parallel with the gate. Its answer is held until the gate agrees, and dropped if it doesn't.
- **Tested offline:** CI runs ESLint, `tsc --strict` and Vitest for the web app, ruff, `mypy --strict` and pytest for the API, and a Playwright smoke test against a mocked API. No test calls a real provider.

| Part | Path | Stack |
|---|---|---|
| Web app (PWA) | `apps/web` | Next.js 16 (App Router), TypeScript strict, tldraw, MathLive, function-plot |
| API | `services/api` | FastAPI, Python 3.11, uv, SymPy |
| Database | `supabase/migrations` | Postgres + row-level security (Supabase) |

Choices the build spec left open, and why, are in [DECISIONS.md](DECISIONS.md).

## Setup

1. Install Node 22+, pnpm 10+ and [uv](https://docs.astral.sh/uv/).
2. `pnpm install`
3. `cd services/api && uv sync && cd ../..`
4. `cp .env.example .env`, then add a free `GEMINI_API_KEY` ([AI Studio](https://aistudio.google.com/apikey)) and `GROQ_API_KEY` ([Groq console](https://console.groq.com/keys)).
5. `pnpm dev`: web on http://localhost:3000, API on http://localhost:8000.
6. Check: `curl localhost:8000/health` returns `{"ok":true}`, and the home page shows "Tutor server online".

## Optional: sync across devices (Supabase)

**Locally (free, no account):** needs Docker Desktop running.

1. `pnpm db:start` starts Supabase on ports 553xx and applies `supabase/migrations/`.
2. `pnpm db:env` prints the local keys. Put `API_URL` into `NEXT_PUBLIC_SUPABASE_URL` and `ANON_KEY` into `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env`, then restart `pnpm dev`.
3. Sign in from the home page. Sign-in emails never leave your machine: open them in Mailpit at http://127.0.0.1:55324.

To try a second "device" on the same machine, open http://127.0.0.1:3000; it keeps separate browser storage from `localhost`. For a real phone on your Wi-Fi, add your Mac's IP to `DEV_ALLOWED_ORIGINS` and `WEB_ORIGIN` in `.env`, and to `additional_redirect_urls` in `supabase/config.toml`.

**Hosted:** create a Supabase project, apply the migrations (SQL editor or `supabase db push`), add your site URL under Auth → URL configuration, and set the same two `NEXT_PUBLIC_SUPABASE_*` values.

Your sessions, pages, ink and the tutor's marks then follow you across devices.

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test
```

This runs ESLint, `tsc` and Vitest for the web app, and ruff, `mypy --strict` and pytest for the API. Tests never call real providers.

With a Gemini key in `.env`, `cd services/api && uv run pytest -m live` checks the intent gate against 20 recorded-style sentences (spec: 0 false triggers, at least 9/10 questions).

## Privacy

Audio is sent only while you speak (push-to-talk, or speech the on-device VAD detects) and is never stored. Signed-in sessions can be deleted from the home page; that removes their pages, ink, marks and OCR text everywhere.

## Using the notebook

Click **Start session** on the home page. On the canvas:

- **PDF** imports homework; each page becomes a locked background.
- **Photo** and **Webcam** add a photo of a paper page (paper mode).
- **+ Page** adds a blank ruled page.
- On a laptop, the side panel has a **math keyboard** (MathLive): type a line and press Enter to put it on the page. It gets checked like handwriting. Below it you can **type a question** to the tutor.
- On a phone, start by photographing your homework; replies slide up from the bottom.
- **Region** lets you drag a box to export that area as WebP. A preview opens with a download link.
- **Tutor** shows or hides the tutor's layer. Student ink is never changed.

Write your working. When you pause for 2 seconds, the changed area is read and each new step is checked with SymPy. A wrong step gets a red circle and a short note.

Tap **Start listening** (bottom right) and just talk: the tutor answers only when you're asking it something. Say "stop" to silence it, or start with "hey tutor" to be sure. Or hold the blue mic button and ask a question. Release to send. The tutor speaks a hint and highlights the line it means.

Say "finish this for me" and the tutor writes the next line under your last one, in your pen colour. Say "graph it" and a plot appears beside the line. In **Settings** you can turn on roast mode (0–3), exam-practice mode (hints only) and a mistake chime.

To use your own handwriting font (e.g. made with [Calligraphr](https://www.calligraphr.com)), put the `.woff2` in `apps/web/public/fonts/` and set `NEXT_PUBLIC_HANDWRITING_FONT_URL=/fonts/yourfont.woff2`.

Add `?debug=1` to a session URL to log per-stage latency in the console and to outline the region that each pen pause would send for checking.

### More checks

```bash
cd apps/web && pnpm e2e                     # Playwright smoke test (mocked API, fake mic)
cd services/api && uv run pytest -m live    # intent gate vs the real model (needs GEMINI_API_KEY)
cd services/api && uv run python tests/latency.py   # speech end → first word, 20 runs (API running, real keys)
```

PWA check on a production build: `cd apps/web && pnpm build && pnpm exec next start --port 3005`, then `PWA_BASE_URL=http://localhost:3005 pnpm e2e pwa`.

## Deploy

- **Web:** Vercel ([live](https://math-tutor-mayank-ydvv.vercel.app)), root directory `apps/web`, framework Next.js. Point `NEXT_PUBLIC_API_URL` at your hosted API. Set `NEXT_PUBLIC_TLDRAW_LICENSE_KEY`: tldraw stops rendering on a real domain without a license key (a hobby license is free).
- **API:** `docker build -t math-tutor-api services/api`, then run it on Render or Fly.io with the env vars from `.env.example`. Set `WEB_ORIGIN` to your site and `TRUST_PROXY=true`. The image listens on `$PORT` (default 8000).

## Status

| Phase | What | State |
|---|---|---|
| 0 | Scaffold: monorepo, web, API, CI, schema | done |
| 1 | Canvas, PDF import, paper mode, coordinates | done |
| 2 | Push-to-talk loop | done; verified live (hint + highlight) |
| 3 | OCR, line ids, mistake flagging | done; verified live (mistake circled with a note) |
| 4 | Handwriting, graphs, roast mode | done; verified live (roast note, graph placed clear of notes) |
| 5 | Always-on listening | built; gate accuracy test needs a Gemini key |
| 6 | Cross-device sync | done (verified on local Supabase) |
| 7 | Hardening | done; latency target needs a run with real keys |
