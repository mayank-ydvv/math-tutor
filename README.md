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
4. `cp .env.example .env`, then fill in keys as phases need them (none are needed for Phase 0).
5. `pnpm dev`: web on http://localhost:3000, API on http://localhost:8000.
6. Check: `curl localhost:8000/health` returns `{"ok":true}`, and the home page shows "Tutor server online".

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test
```

This runs ESLint, `tsc` and Vitest for the web app, and ruff, `mypy --strict` and pytest for the API. Tests never call real providers.

## Deploy

- **Web:** Vercel, root directory `apps/web`.
- **API:** `docker build -t math-tutor-api services/api`, then run it on Render or Fly.io with the env vars from `.env.example`. The image listens on `$PORT` (default 8000).

## Status

| Phase | What | State |
|---|---|---|
| 0 | Scaffold: monorepo, web, API, CI, schema | done |
| 1 | Canvas, PDF import, paper mode, coordinates | next |
| 2 | Push-to-talk loop | |
| 3 | OCR, line ids, mistake flagging | |
| 4 | Handwriting, graphs, roast mode | |
| 5 | Always-on listening | |
| 6 | Cross-device sync | |
| 7 | Hardening | |
