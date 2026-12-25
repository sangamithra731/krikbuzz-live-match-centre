# Architecture

## Diagram

Client (mobile-first HTML/JS)
│ HTTP /api/*   WS /ws?since=seq
▼
Express + ws server
├── SQLite (users, balls, predictions, chat, match_state, game_scores)
├── Simulator (setInterval 2500ms → insert ball → broadcast)
├── Gemini API (async commentary, Q&A, moderation)
└── Super Over mini game (client-side timing, scores persisted via API)

## Data Model

- `users(id, email, password, name, role)`
- `balls(seq PK, match_id, innings, over, ball, runs, wicket, commentary)`
- `predictions(user_id, match_id, innings, over, bucket, correct)` — unique per over
- `chat(id, user_id, match_id, text)`
- `match_state(match_id PK, innings, over, ball, score, wickets, target)`
- `game_scores(id, user_id, match_id, runs, sixes, fours, balls)`

## Trade-offs

1. **SQLite over PostgreSQL** — zero config, single file, fast for a demo. Trade-off: single writer, not horizontally scalable.
2. **`seq` + replay over snapshot** — client sends `since=lastSeq` on WS connect; server replays `seq > since` in order. Guarantees no missed balls on reconnect.
3. **Async commentary** — ball persisted + broadcast immediately; Gemini call runs after, pushed as a separate `commentary` event. Live feed never blocked by LLM latency.
4. **Grounded Ask** — facts computed from DB in code, passed to LLM with "answer only from facts". Fallback returns facts summary.
5. **Moderation before persist** — blocklist + LLM classification before insert; blocked messages return 422 and never hit DB.
6. **Server-authoritative state** — server broadcasts a `state` event on WS connect and after every ball. Client never computes score locally, so refresh/reconnect cannot drift.
7. **Prediction scoring** — when an over completes, simulator sums runs for that over, maps to bucket (0-5 / 6-10 / 11+), updates `predictions.correct`. Leaderboard orders by `correct DESC, predictions DESC`.
8. **Rate limiting + body limits** — in-memory per-IP limiter (60 POSTs/min) and `express.json({ limit: '10kb' })`.
9. **WS heartbeat** — 30s ping/pong terminates dead connections.
10. **Client-side hash router** — `#/live`, `#/feed`, … keeps every view in one HTML document; no extra server routes beyond `/login`.
11. **Super Over game runs client-side** — timing loop via `requestAnimationFrame`, no server round-trip per ball. Only the final score is persisted, so the game is playable offline and doesn't load the server. Trade-off: scores are client-claimed (acceptable for a demo; a production version would sign each score).