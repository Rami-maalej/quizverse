# Quizverse — Professor workspace (2026-12-04)

## Intent

Extend the LAN quiz app so a professor can author and run a richer Kahoot-style
game from the browser: their own quiz library, a question bank, several question
types, Kahoot-style points, spreadsheet import, and real per-question reports.
No accounts, no cloud — the app stays on the professor's machine/LAN as it is now.

This is the "later phase" anticipated in `2026-11-18-quizverse-kahoot-design.md`
(teacher dashboard/analytics), scoped to a single local professor workspace.

## Decisions

- **Stack unchanged:** Node/Express/Socket.IO/SQLite (`node:sqlite`), React/Vite.
  No new runtime dependencies (no auth library, no CSV library — hand-rolled parser).
- **Professor identity is local, not an account:** a name entered on the host page
  and kept in `localStorage`. It tags quizzes and reports for display/filtering only.
  Anyone with access to the LAN box can switch names — deliberately not security.
- **Schema changes are additive:** `ALTER TABLE ... ADD COLUMN` / `CREATE TABLE IF
  NOT EXISTS`; the existing `quizverse.db` keeps working untouched.
- **Live game engine stays as-is**; only the state payload gains additive fields.

## Goals

1. **Professor bar on `/host`**: enter/switch a professor name; quiz list filtered to
   the current professor, with legacy quizzes shown as "Unassigned".
2. **Richer `QuizEditor`**: question types `quiz` (multiple choice), `truefalse`
   (fixed 2 options), `poll` (no correct answer, no points), `type` (typed answer,
   case-insensitive exact match). Per-question points `0 / 1000 / 2000` (Kahoot's
   values); timer can be turned off per question.
3. **Question bank**: save a question from the editor to the bank, and insert bank
   questions into a quiz. Bank entries are tagged with the professor name.
4. **Spreadsheet import/export**: CSV export of a quiz and CSV import into a new quiz
   (columns: question, option1..4, correct index, seconds, points). Editor preview
   before saving.
5. **Reports**: persist one row per player per question (choice, correct, points),
   show a per-question breakdown for a finished PIN, and download reports as CSV.

## Non-goals

- Accounts, passwords, multi-device professor sync, cloud hosting.
- Puzzle, word cloud, open-ended, image/video question types.
- Changing the PIN/nickname join flow or the podium/leaderboard experience.
- Flutter/mobile client work (the Capacitor APK is separate).

## Constraints

- Node 22.13+ with built-in `node:sqlite`; no new runtime deps.
- Keep `quizverse.db` compatible; additive migrations only.
- Sessions keep reconnecting via `localStorage['qv_session']`.
- All data stays on the LAN; no external calls.

## Backend details (`server/index.ts`)

- `quizzes` gains `professor text not null default ''`.
- Question JSON gains optional `type` (default `quiz`), `points` (default `1000`),
  `timer` (default `true`). Old questions keep working via defaults.
- New `question_bank(id, professor, question_json, created_at)`.
- New `answers(id, pin, question_index, name, choice, typed, correct, points)`.
  Written in `reveal()` from each player's stored answer, so reports survive restarts.
- Endpoints:
  - `GET/POST/DELETE /api/question-bank`
  - `POST /api/quizzes/import` (CSV text → validated quiz, returns a preview id or the created quiz)
  - `GET /api/quizzes/:id/export.csv`
  - `GET /api/reports/:pin` (per-question rows), `GET /api/reports.csv?pin=...`
  - `GET /api/results` gains `professor` via quiz join.
- Scoring: `poll` awards 0; `type` awards points only on exact case-insensitive
  match; `quiz`/`truefalse` keep the existing speed/accuracy curve scaled by the
  question's `points` value instead of the hardcoded 500/1000 base.
- Socket `state` payload gains `questionType` and `pointsAllowed` additively;
  player answer validation accepts a `typed` string for `type` questions.

## Frontend details

- `Host.tsx`: professor bar (name input + saved name), quiz cards tagged with
  professor, "Reports" tab listing finished PINs with per-question drill-down.
- `QuizEditor.tsx`: type picker, points picker, timer switch, "Save to bank" and
  "From bank" controls, Import/Export CSV buttons, preview of imported questions.
- `Player.tsx`: render true/false and poll answer shapes; text input for `type`.
- `types.ts` / `lib.ts`: extend `Question`, `GameState`; add professor/import/report
  helpers in `lib.ts`.

## Verification

- `npx tsc --noEmit` and `npm run build` pass.
- Manual two-tab flow: host creates a quiz of each type → player joins by PIN →
  answers → reveal → final → report shows per-question rows → CSV downloads.
- Restart the server mid-game check: reports still present from `quizverse.db`.
