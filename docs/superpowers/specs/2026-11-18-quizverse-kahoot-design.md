# Quizverse — Kahoot-style update (2026-11-18)

## Intent

Make the existing LAN quiz app feel like a real Kahoot: a host authors quizzes in the
browser, starts a game with a PIN, players join on their phones, answer against a
timer, and everyone sees a leaderboard and winner podium. Ship a small version now,
with the larger platform ideas captured as later phases.

## Decisions (approved)

- **Stack:** keep Node/Express/Socket.IO/SQLite/React/Vite. The live game engine already
  works; a Flask/PostgreSQL rewrite is explicitly out of scope for v1.
- **Design:** Kahoot-inspired but original. Deep purple stage, white cards, Montserrat
  with graceful fallback, four answer shapes (red triangle, blue diamond, yellow circle,
  green square), winner podium. No Kahoot logo or brand assets.
- **Approach:** A — extend in place.

## Goals (v1)

1. In-app quiz editor: create/edit/delete quizzes, questions, 2–4 options, correct
   answer, per-question timer, and speed vs accuracy mode.
2. Visual overhaul of every screen to the Kahoot-inspired identity.
3. Leaderboard and podium visible to players as well as the host.
4. Results history endpoint and a read-only view in the host UI.

## Non-goals (later phases, not built now)

- Self-paced challenges/assignments with deadlines.
- Accounts, teacher dashboard, analytics.
- Flutter mobile app.
- PostgreSQL / Flask / Docker migration.

## Constraints

- Node 22.13+ (built-in `node:sqlite`); no new runtime dependencies.
- Existing `quizverse.db` must keep working — schema changes are additive migrations.
- Sessions still reconnect via `localStorage['qv_session']`.
- Game state remains in memory; only quizzes and final results persist.

## Design details

### Backend (`server/index.ts`)

- Add `mode` (`speed` | `accuracy`, default `speed`) to quizzes, migrated additively.
- Quiz CRUD: `GET /api/quizzes/:id`, `PUT /api/quizzes/:id`, `DELETE /api/quizzes/:id`.
- `GET /api/results` returns recent final scores joined with quiz titles.
- Speed mode keeps the existing Kahoot curve: `500 + 500 * remainingFraction`, plus
  up to `+250` streak bonus. Accuracy mode gives a flat `1000` for a correct answer.
- No change to the socket protocol; the existing `state` payload already carries
  sorted players and everything needed for player-side leaderboards.

### Frontend

Split the single `App.tsx` into `Home`, `QuizEditor`, `Host`, `Player` components plus
shared `ui` pieces and a `lib` module for socket/session/countdown helpers.

- Purple `#46178f` stage, white `#ffffff` cards, `#28164c` ink, shape colors
  `#e21b3c`, `#1368ce`, `#d89e00`, `#26890c`.
- Host: quiz library → editor → lobby → question → reveal → final podium.
- Player: join by PIN/nickname → waiting → shape-only answer buttons → result with
  rank and leaderboard → final podium.
- Remove the 3D background; Kahoot's visual language is flat and graphic.

## What is left to the builder

- Verify the full flow in a browser after building (two tabs: host + player).
