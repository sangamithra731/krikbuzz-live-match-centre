# Krikbuzz Live

Real-time cricket match centre with live scoreboard, ball-by-ball feed, predictions (scored!), leaderboard, fan chat, and grounded "Ask the Match" — powered by WebSockets, SQLite and Gemini.

## Setup

1. `cp .env.example .env`
2. Fill `JWT_SECRET` (long random string), `GEMINI_API_KEY` (optional — falls back to templates), and change `ADMIN_PASSWORD`.
3. `npm install`
4. `npm start`
5. Open `http://localhost:3000` (login page at `/login`)

## Test Logins

- Admin: `admin@krikbuzz.live` / value of `ADMIN_PASSWORD` in your `.env`
- Or sign up a new fan account from `/login`

## Feature Status

| Feature | Status |
|---|---|
| Live scoreboard (WebSocket) | ✅ |
| Ball-by-ball feed + AI commentary | ✅ |
| Reconnect replay via `seq` | ✅ |
| State sync on connect | ✅ |
| Auth (JWT) + dedicated login page | ✅ |
| Predictions with per-over scoring | ✅ |
| Leaderboard ranked by correct predictions | ✅ |
| Fan chat + moderation before persist | ✅ |
| Ask the Match (grounded in DB facts) | ✅ |
| Ball simulator (2.5s, loops forever) | ✅ |
| Rate limiting, body limits, WS heartbeat | ✅ |
| Mobile sidebar + responsive layout | ✅ |

## AI Usage Log

- **Commentary** — Gemini 2.0 Flash Lite, one short sentence per ball. Runs async after the ball is persisted + broadcast so the live feed is never blocked by LLM latency. Falls back to a template list when the key is missing or the request times out (4s timeout).
- **Ask the Match** — facts (score, wickets, over, ball, innings, target, recent balls) computed from SQLite in code, passed to Gemini with "answer only from facts". Falls back to a factual summary.
- **Moderation** — regex blocklist first, then Gemini classification ("YES/NO"). Runs before the chat row is inserted; blocked messages return 422 and never hit the DB.

## Architecture

See `ARCHITECTURE.md` for the diagram, data model and trade-offs.

## What I'd do next

- Multi-match support (match list + per-match WS rooms).
- Move commentary generation to a job queue with retries.
- Replace SQLite with Postgres + Redis pub/sub for horizontal scaling.
- Per-user prediction history + accuracy charts.
- Push notifications for wickets.