# Notebook Tutor: an AI math tutor in your notebook

Write math on a canvas, or photograph paper homework, and ask questions out loud. The tutor answers only when you are talking to it. It gives Socratic hints by voice and acts on the page: it circles mistakes, writes the next line in handwriting, and draws graphs. It ships as one installable PWA for tablets, laptops and phones.

| Part | Path | Stack |
|---|---|---|
| Web app (PWA) | `apps/web` | Next.js (App Router), TypeScript strict |
| API | `services/api` | FastAPI, Python 3.11, uv |
| Database | `supabase/migrations` | Postgres + RLS (Supabase) |

Design rules, data model and API contracts are in the build spec. Choices the spec left open are in [DECISIONS.md](DECISIONS.md).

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

- **Web:** Vercel, root directory `apps/web`. Set `NEXT_PUBLIC_TLDRAW_LICENSE_KEY`: tldraw stops rendering on a real domain without a license key (a hobby license is free).
- **API:** `docker build -t math-tutor-api services/api`, then run it on Render or Fly.io with the env vars from `.env.example`. Set `WEB_ORIGIN` to your site and `TRUST_PROXY=true`. The image listens on `$PORT` (default 8000).

## Status

| Phase | What | State |
|---|---|---|
| 0 | Scaffold: monorepo, web, API, CI, schema | done |
| 1 | Canvas, PDF import, paper mode, coordinates | done |
| 2 | Push-to-talk loop | built; live test needs API keys |
| 3 | OCR, line ids, mistake flagging | built; live test needs API keys |
| 4 | Handwriting, graphs, roast mode | built; live test needs API keys |
| 5 | Always-on listening | built; gate accuracy test needs a Gemini key |
| 6 | Cross-device sync | done (verified on local Supabase) |
| 7 | Hardening | done; latency target needs a run with real keys |
