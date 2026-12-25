# Architecture

## Diagram
Client (mobile-first HTML/JS)
│ HTTP /api/* WS /ws?since=seq
▼
Express + ws server
├── SQLite (users, balls, predictions, chat, match_state)
├── Simulator (setInterval 2500ms → insert ball → broadcast)
└── Gemini API (async commentary, Q&A, moderation)

## Data Model

- `users(id, email, password, name, role)`
- `balls(seq PK, match_id, innings, over, ball, runs, wicket, commentary)`
- `predictions(user_id, match_id, innings, over, bucket)` — unique per over
- `chat(id, user_id, match_id, text)`
- `match_state(match_id PK, innings, over, ball, score, wickets, target)`

## Trade-offs

1. **SQLite over PostgreSQL** — zero config, single file, fast for demo. Trade-off: single writer, not horizontally scalable.
2. **`seq` + replay over snapshot** — client sends `since=lastSeq` on WS connect; server replays `seq > since` in order. Guarantees no missed balls on reconnect.
3. **Async commentary** — ball persisted + broadcast immediately; Gemini call runs after, pushed as separate `commentary` event. Live feed never blocked by LLM latency.
4. **Grounded Ask** — facts computed from DB in code, passed to LLM with "answer only from facts". Fallback returns facts summary.
5. **Moderation before persist** — blocklist + LLM classification before insert; blocked messages return 422 and never hit DB.