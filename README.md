# Krikbuzz Live

Real-time cricket match centre with live scoreboard, ball-by-ball feed, predictions, leaderboard, fan chat, grounded Ask-the-Match, and a playable **Super Over Challenge** mini game — powered by WebSockets, SQLite and Gemini.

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
| **Super Over Challenge mini game** | ✅ |
| Game leaderboard (persistent) | ✅ |
| Profile stats (predictions, accuracy, games) | ✅ |
| Admin simulator controls | ✅ |
| Rate limiting, body limits, WS heartbeat | ✅ |
| Mobile sidebar + responsive layout | ✅ |
| Night Stadium Neon theme | ✅ |

## AI Usage Log

- **Commentary** — Gemini 2.0 Flash Lite, one short sentence per ball. Async after persist + broadcast so the feed is never blocked. 4s timeout, template fallback.
- **Ask the Match** — facts computed from SQLite in code, passed to Gemini with "answer only from facts". Fallback returns a factual summary.
- **Moderation** — regex blocklist first, then Gemini YES/NO. Runs before the chat row is inserted; blocked returns 422 and never hits DB.

## Super Over Challenge

A timing-based mini cricket game. 6 balls. A marker sweeps across a track; hit SPACE or tap HIT when it crosses the green zone:
- Perfect zone → 6 runs
- Near zone → 4 runs
- Outer zone → 2 runs
- Else → dot ball

Scores are saved to SQLite (`game_scores`) and ranked on the game leaderboard. Works on desktop (SPACE) and mobile (HIT button).

## Architecture

See `ARCHITECTURE.md` for the diagram, data model and trade-offs.

## What I'd do next

- Multi-match support with per-match WS rooms.
- Move commentary generation to a job queue with retries.
- Replace SQLite with Postgres + Redis pub/sub for horizontal scaling.
- Per-user prediction history + accuracy charts.
- WebRTC watch-party rooms for fans.