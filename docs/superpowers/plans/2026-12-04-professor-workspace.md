# Professor Workspace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a local professor author richer Kahoot-style quizzes (question bank, four question types, Kahoot points, CSV import/export) and read per-question reports, with no accounts or cloud.

**Architecture:** Extend the existing Express/Socket.IO/SQLite/React app in place. Pure helpers (question validation, CSV parse/serialize, scoring) go in one new backend module so they can be tested without a server; additive SQLite migrations keep `quizverse.db` working. The frontend gains a professor bar, extended editor, bank controls, and a separate reports view.

**Tech Stack:** Node 22.13+ (`node:sqlite`), Express, Socket.IO, SQLite, React/Vite, TypeScript, `node:test` + existing `tsx` for tests.

**Spec:** `docs/superpowers/specs/2026-12-04-professor-workspace-design.md`

## Global Constraints

- Node 22.13+ with built-in `node:sqlite`; **no new runtime dependencies**.
- Schema changes additive only (`ALTER TABLE ... ADD COLUMN`, `CREATE TABLE IF NOT EXISTS`); existing `quizverse.db` must keep working.
- No accounts, no login, no cloud calls; professor name is local in `localStorage` and is display/filter metadata only.
- Keep sessions reconnects via `localStorage['qv_session']`; keep the PIN/nickname join flow.
- Question `type` values: `quiz` | `truefalse` | `poll` | `type`. Point values: `0` | `1000` | `2000`.
- CSV header exactly: `question,option1,option2,option3,option4,correct,seconds,points,type,typedAnswer` (last two optional on import).
- All new tests run with `node --import tsx --test tests/*.test.ts`; add `"test": "node --import tsx --test tests/*.test.ts"` to `package.json` scripts.

## Review Focus

- **Legacy questions without `type`/`points`/`timer`** must behave exactly as before (quiz, 1000 base, timer on). Test: Task 1 `normalizeQuestion` defaults + Task 4 legacy scoring assertion.
- **CSV cells containing commas, quotes, or newlines** must round-trip. Test: Task 1 quoted-field parse/serialize test.
- **`poll` and 0-point answers** must award 0 and reveal no correct answer, never crash. Test: Task 1 validation test + Task 4 scoring test.
- **Professor name switching / legacy unassigned quizzes** must filter correctly and still show old quizzes. Test: Task 2 professor filter test.
- **Reports after server restart and for a PIN with no answers** must return 200 with correct rows (empty if none). Test: Task 4 report endpoint test.

---

### Task 1: Pure question + CSV helpers

**Files:**
- Create: `server/lib.ts`
- Create: `tests/lib.test.ts`
- Modify: `package.json` (add `test` script)

**Interfaces:**
- Consumes: nothing.
- Produces: `QuestionType = 'quiz' | 'truefalse' | 'poll' | 'type'`; `Question = { text: string; options: string[]; correct: number | null; limit: number; type: QuestionType; points: 0 | 1000 | 2000; timer: boolean; typedAnswer?: string }`; `normalizeQuestion(raw: unknown): Question` (defaults `type: 'quiz'`, `points: 1000`, `timer: true`, keeps `correct: null` for poll); `parseQuizCsv(csv: string): { title: string; questions: Question[] }` (throws `Error` with a readable message); `serializeQuizCsv(quiz: { title: string; questions: Question[] }): string`; `scoreAnswer(q: Question, correct: boolean, remainingFraction: number, streak: number, mode: 'speed' | 'accuracy'): number`.

- [ ] **Step 1: Write the failing test** in `tests/lib.test.ts` using `node:test` + `assert`. Cases: `normalizeQuestion({ text:'x', options:['a','b'], correct:0, limit:20 })` returns `type:'quiz'`, `points:1000`, `timer:true`; a poll with `correct:null` stays null; `parseQuizCsv` round-trips a question whose option contains a comma and a quoted newline; `parseQuizCsv` throws on a missing `question` column; `scoreAnswer` gives `Math.round(1000*(0.5+0.5*left)) + min(streak,5)*50` for legacy quiz in speed mode, `1000` in accuracy mode, `0` for poll and for zero-point questions.
- [ ] **Step 2: Run `npm test` and confirm it fails** with "Cannot find module .../server/lib.ts".
- [ ] **Step 3: Implement `server/lib.ts`** with the exact signatures above. CSV parser is RFC4180-style: quoted fields, `""` escape, CRLF/LF, trimmed header names; ignore blank lines. `scoreAnswer`: `poll` or `points===0` → 0; accuracy → `points`; speed → the formula in the test.
- [ ] **Step 4: Run `npm test` — all tests pass.**
- [ ] **Step 5: Commit** `git add package.json server/lib.ts tests/lib.test.ts && git commit -m "feat: add pure question, CSV and scoring helpers"`.

### Task 2: Additive migrations, professor column, question bank API

**Files:**
- Modify: `server/index.ts`
- Create: `tests/api.test.ts`

**Interfaces:**
- Consumes: `normalizeQuestion` from Task 1.
- Produces: `GET /api/question-bank` → `{ id: number; professor: string; question: Question }[]`; `POST /api/question-bank` body `{ professor: string; question: Question }` → `{ id: number }`; `DELETE /api/question-bank/:id` → `{ ok: true }`; `GET /api/quizzes` items gain `professor: string`; `GET /api/results` rows gain `professor: string | null`.

- [ ] **Step 1: Write a failing test helper** in `tests/api.test.ts`: spawn `node --import tsx server/index.ts` with `PORT=4311`, `DB_PATH=<tmp dir>/quizverse.db`, wait for `/api/info`, and kill in `after()`. Test: POST a quiz with `professor: 'Dr. A'`, POST another with `''`, GET `/api/quizzes` and assert both returned with correct `professor` values and the legacy unassigned one still present. This pins Review Focus #4.
- [ ] **Step 2: Run `npm test` and confirm the new test fails.**
- [ ] **Step 3: Implement in `server/index.ts`:** additive `ALTER TABLE quizzes ADD COLUMN professor text not null default ''` (guarded by checking `pragma table_info`, same pattern as the existing `mode` migration); `CREATE TABLE IF NOT EXISTS question_bank(id integer primary key autoincrement, professor text not null default '', question text not null, created_at text default current_timestamp)`; include `professor` in quiz insert/update/get and list; add the three bank endpoints using `normalizeQuestion` validation; add `q.professor` to the results join.
- [ ] **Step 4: Run `npm test` — all tests pass.**
- [ ] **Step 5: Commit** `git add server/index.ts tests/api.test.ts && git commit -m "feat: professor tag and question bank API"`.

### Task 3: CSV import/export endpoints

**Files:**
- Modify: `server/index.ts`
- Modify: `tests/api.test.ts`

**Interfaces:**
- Consumes: `parseQuizCsv`, `serializeQuizCsv`, `normalizeQuestion` from Task 1.
- Produces: `POST /api/quizzes/import` body `{ csv: string }` → `{ quiz: { title: string; mode: Mode; questions: Question[] } }` (preview only, **no DB write**); `GET /api/quizzes/:id/export.csv` → `text/csv` with `Content-Disposition: attachment; filename="<slug>.csv"`.

- [ ] **Step 1: Write failing tests:** POST CSV with a comma-containing quoted option and assert the previewed question round-trips; POST invalid CSV and assert 400 with a readable `error`; GET export of the seeded quiz and assert the first header line equals the exact CSV header from Global Constraints.
- [ ] **Step 2: Run `npm test` and confirm the new cases fail.**
- [ ] **Step 3: Implement both endpoints** in `server/index.ts`; import uses existing `Quiz` validation via `Quiz.safeParse` on the parsed object before returning; export builds via `serializeQuizCsv`.
- [ ] **Step 4: Run `npm test` — all tests pass.**
- [ ] **Step 5: Commit** `git add server/index.ts tests/api.test.ts && git commit -m "feat: CSV quiz import and export"`.

### Task 4: Per-question answers + reports endpoints

**Files:**
- Modify: `server/index.ts`
- Modify: `tests/api.test.ts`

**Interfaces:**
- Consumes: `scoreAnswer`, `normalizeQuestion` from Task 1.
- Produces: `GET /api/reports/:pin` → `{ pin: string; title: string; professor: string; rows: AnswerRow[] }` where `AnswerRow = { id: number; pin: string; question_index: number; name: string; choice: number | null; typed: string | null; correct: boolean; points: number }`; `GET /api/reports.csv?pin=...` → CSV with header `pin,question,player,choice,typed,correct,points`. Socket `state` gains `questionType: QuestionType` and `pointsAllowed: 0|1000|2000`; `player:answer` accepts `{ choice?: number; typed?: string }`.

- [ ] **Step 1: Write failing tests.** (a) Insert rows directly through a finished game via socket.io-client: host:create → player:join → host:next → player:answer → host:skip (reveal) → host:next to final; then GET `/api/reports/:pin` and assert one row with `correct: true` and `points > 0`. (b) GET `/api/reports/:pin` for an unknown PIN returns 200 with `rows: []`. (c) GET after killing and respawning the server with the same `DB_PATH` still returns the row — pins Review Focus #5.
- [ ] **Step 2: Run `npm test` and confirm the new cases fail.**
- [ ] **Step 3: Implement in `server/index.ts`:** additive `CREATE TABLE IF NOT EXISTS answers(...)`; in `reveal()` insert one row per player using the stored answer (for `type`, compare `typed.trim().toLowerCase()` to `q.typedAnswer.trim().toLowerCase()` before scoring; for `poll`, `correct=false`, `points=0`); use `scoreAnswer` for `quiz`/`truefalse`/`type` with the existing remaining-time fraction; add the two report endpoints; extend `view(g)` and the answer handler as per Interfaces.
- [ ] **Step 4: Run `npm test` — all tests pass.**
- [ ] **Step 5: Commit** `git add server/index.ts tests/api.test.ts && git commit -m "feat: persist per-question answers and expose reports"`.

### Task 5: Frontend types, professor storage and CSV helpers

**Files:**
- Modify: `src/types.ts`, `src/lib.ts`
- Create: `tests/frontend-helpers.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `QuestionType`, `Question`, `AnswerRow` mirrored in `src/types.ts` with the exact shapes from Tasks 1 and 4; `loadProfessor(): string`, `saveProfessor(name: string): void` (localStorage key `qv_professor`); `downloadCsv(filename: string, text: string): void`; `parseCsvPreview(csv: string): Promise<{ title: string; questions: Question[] }>` calling `POST /api/quizzes/import`.

- [ ] **Step 1: Write a failing test** for `loadProfessor()` defaults to `''` and `saveProfessor`/`loadProfessor` round-trip using a minimal localStorage stub.
- [ ] **Step 2: Run `npm test` and confirm it fails.**
- [ ] **Step 3: Implement in `src/types.ts` / `src/lib.ts`** with the exact names above; stub `localStorage` access with `typeof localStorage !== 'undefined'` checks so helpers stay testable under Node.
- [ ] **Step 4: Run `npm test` and `npx tsc --noEmit` — both pass.**
- [ ] **Step 5: Commit** `git add src/types.ts src/lib.ts tests/frontend-helpers.test.ts && git commit -m "feat: frontend professor and CSV helpers"`.

### Task 6: Host professor bar, filtering, and reports view

**Files:**
- Modify: `src/components/Host.tsx`
- Create: `src/components/Reports.tsx`

**Interfaces:**
- Consumes: `loadProfessor`, `saveProfessor`, `downloadCsv` from Task 5; `/api/quizzes`, `/api/results`, `/api/reports/:pin`, `/api/reports.csv?pin=` from Tasks 2 and 4.
- Produces: `Reports` component `({ onDone }: { onDone: () => void })` rendered from `Host`.

- [ ] **Step 1: Verify with `npx tsc --noEmit`** that the current `Host.tsx` compiles before changes (baseline).
- [ ] **Step 2: Implement `Reports.tsx`**: picker of finished PINs from `/api/results`, table of `AnswerRow` from `/api/reports/:pin`, two download buttons calling `downloadCsv` with the endpoint output.
- [ ] **Step 3: Implement professor bar in `Host.tsx`**: input bound to `loadProfessor()`/`saveProfessor()`, quiz list filtered by professor (quizzes with `professor === ''` always visible), and a "Reports" button rendering `Reports`.
- [ ] **Step 4: Run `npx tsc --noEmit` and `npm run build` — both pass.**
- [ ] **Step 5: Commit** `git add src/components/Host.tsx src/components/Reports.tsx && git commit -m "feat: professor bar and reports view"`.

### Task 7: Extended QuizEditor with bank and CSV

**Files:**
- Modify: `src/components/QuizEditor.tsx`

**Interfaces:**
- Consumes: `Question` from Task 5; `parseCsvPreview`, `downloadCsv` from Task 5; `/api/question-bank`, `/api/quizzes/:id/export.csv`.
- Produces: same `QuizEditor({ id, onDone })` signature as today, with added controls; saves through the existing POST/PUT endpoints so Task 2's `professor` column is populated from `loadProfessor()`.

- [ ] **Step 1: Verify baseline `npx tsc --noEmit`.**
- [ ] **Step 2: Implement type picker** (`quiz`/`truefalse`/`poll`/`type`) that reshapes `options` for true/false and hides answer marking for poll; add typed-answer input for `type`.
- [ ] **Step 3: Implement points picker** (0/1000/2000) and a timer on/off switch per question.
- [ ] **Step 4: Implement "Save to bank" and "From bank" controls** using `/api/question-bank`, with the current professor name.
- [ ] **Step 5: Implement Import CSV (textarea + preview) and Export CSV buttons** using `parseCsvPreview` and `/api/quizzes/:id/export.csv`.
- [ ] **Step 6: Run `npx tsc --noEmit` and `npm run build` — both pass; commit** `git commit -am "feat: richer quiz editor with bank and CSV"`.

### Task 8: Player support for new question types

**Files:**
- Modify: `src/components/Player.tsx`, `src/components/ui.tsx`

**Interfaces:**
- Consumes: `GameState.questionType`, `pointsAllowed` from Task 4; `socket` from `src/lib.ts`.
- Produces: `player:answer` emits `{ choice }` for quiz/truefalse, `{}` for poll, `{ typed }` for type.

- [ ] **Step 1: Verify baseline `npx tsc --noEmit`.**
- [ ] **Step 2: Implement rendering**: true/false uses two shaped buttons; poll hides correctness styling and shows answer distribution; type shows a text input with Enter-to-submit.
- [ ] **Step 3: Update answer emits** to match Interfaces; keep the existing waiting/reveal/final screens intact.
- [ ] **Step 4: Run `npx tsc --noEmit` and `npm run build` — both pass; commit** `git commit -am "feat: player support for new question types"`.

### Task 9: Full verification and docs

**Files:**
- Modify: `README.md`

**Interfaces:**
- Consumes: all earlier tasks.

- [ ] **Step 1: Run `npm test`, `npx tsc --noEmit`, `npm run build` — all pass.**
- [ ] **Step 2: Manual two-tab flow** on `PORT=4000`: host creates one quiz per question type → player joins by PIN → answers each → reveal → final → Reports shows per-question rows → CSV downloads work.
- [ ] **Step 3: Restart check** — stop and restart the server with the same `quizverse.db`, confirm the finished game still appears in Reports.
- [ ] **Step 4: Update `README.md`** with professor bar, question types, bank, CSV, and reports; commit `git commit -am "docs: professor workspace workflow"`.
