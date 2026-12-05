# CSV auto-import editor UX — short design (2026-12-05)

## Intent

When a professor picks a `.csv` file in the quiz editor, the questions should
appear immediately as the same editable cards used for manual entry — not as raw
text in a textarea that still requires a second "Import CSV" click.

## What I found

- `QuizEditor.tsx` file picker currently only writes the file text into the
  textarea; `Import CSV` must be pressed separately.
- The import section is always expanded and takes a lot of vertical space on the
  phone-sized viewport.
- The bank "Add" button renders as a bare disabled-looking label when nothing is
  selected, which reads like a broken control.
- A header-only CSV produces no questions; the UI now hints about that but the
  flow still asks for an extra click.

## Approaches

1. **Auto-import + collapsible panel (chosen).** Picking a file parses immediately,
   replaces the question cards, clears the text, collapses the panel, and shows a
   success banner. Manual paste still lives behind an "Import / export CSV" toggle.
2. **One-step inline preview.** Keep the panel open and show a compact chip with
   file name and question count. More text on a small screen; does not solve the
   "looks like raw text" complaint.
3. **Drag-and-drop zone.** Attractive but more code and no advantage over the
   existing native file picker on mobile.

## The chosen design

- File selection → `parseCsvPreview(text)` → `questions` replaced with parsed
  questions → textarea cleared → panel collapsed → banner
  "`N questions imported — edit them below`".
- `Import / export CSV` button toggles the paste panel (hidden by default).
  `Choose .csv file` and `Export CSV` stay visible all the time.
- Bank "Add" button only renders when a bank question is selected.
- Errors still appear in a styled inline alert; no other behavior changes.

## Constraints

- No new dependencies; reuse `/api/quizzes/import` and the pinned CSV formats.
- Imported questions remain fully editable (types, answers, points, timer).
- `npm test`, `tsc --noEmit`, `npm run build` must stay green.
