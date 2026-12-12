# Quizverse 3D

LAN multiplayer quiz that **runs its own server on the professor's phone**. No PC, no
cloud, no accounts: open the app, host, and students scan the QR from any phone or
computer on the same Wi-Fi.

<p align="center">
  <a href="https://github.com/Rami-maalej/quizverse/releases/latest/download/Quizverse.apk">
    <img src="docs/screenshots/06-lobby.png" width="240" alt="Host lobby with QR code" />
  </a>
</p>

<p align="center">
  <b><a href="https://github.com/Rami-maalej/quizverse/releases/latest/download/Quizverse.apk">Download the Android APK</a></b>
  &nbsp;·&nbsp;
  <a href="https://github.com/Rami-maalej/quizverse/releases">All releases</a>
</p>

## Download & install

1. Open the [APK download link](https://github.com/Rami-maalej/quizverse/releases/latest/download/Quizverse.apk)
   on the phone that will host the quiz.
2. Allow installs from your browser when Android asks ("Install unknown apps").
3. Connect the phone to the Wi-Fi (or hotspot) the students will use.
4. Open Quizverse → **Host a game** → **Play**. The lobby shows the PIN and a QR code;
   keep the app open while the game runs.

Students install nothing: they scan the QR (or type the shown URL) and play in the
browser. The phone serves the game server *and* the web app, so a laptop on the same
Wi-Fi can join the same way. If a device cannot connect, the Wi-Fi is blocking
device-to-device traffic (guest networks / AP isolation) — use the phone's hotspot.

## Screenshots

| Host lobby (QR + PIN) | Your quizzes | Join (pick an avatar) |
| --- | --- | --- |
| ![Host lobby](docs/screenshots/06-lobby.png) | ![Host quiz library](docs/screenshots/02-host.png) | ![Join screen](docs/screenshots/03-join.png) |

| Home | CSV import editor | Game reports |
| --- | --- | --- |
| ![Quizverse home](docs/screenshots/01-home.png) | ![CSV import editor](docs/screenshots/04-csv-editor.png) | ![Game reports](docs/screenshots/05-reports.png) |

A Kahoot spreadsheet becomes editable question cards instantly (CSV import/export).

## Run

    npm install
    npm run go          # build + start (single command)

Then open http://localhost:3000/host on the host computer. The lobby shows the LAN
address, PIN and a QR code. Players scan it or open http://<host-ip>:3000/join.

Other scripts: `npm run dev` (Vite on :5173 + API on :3000, both LAN-reachable),
`npm run build`, `npm start`, `npm test`. Change the port with `PORT=4000 npm start`.

## Firewall

- Windows: allow Node.js on Private networks when prompted, or run
  `netsh advfirewall firewall add rule name="Quizverse" dir=in action=allow protocol=TCP localport=3000`
- macOS: System Settings > Network > Firewall > allow incoming for Node.
- Linux (ufw): `sudo ufw allow 3000/tcp`

If devices can't connect: confirm they're on the same network. Guest Wi-Fi and
"AP/client isolation" block device-to-device traffic. The server is not exposed to
the internet unless you forward a port on your router (don't).

## Professor workspace

The host page has a **Professor** field (saved locally in the browser). Quizzes you
create are tagged with that name; quizzes with no name stay visible to everyone.
There are no accounts — this is a local label, not security.

The quiz editor supports:

- **Question types:** Quiz (multiple choice), True / false, Poll (no correct answer,
  no points), and Type answer (case-insensitive exact match).
- **Points:** 0 / 1000 / 2000 per question. Classic mode adds a speed bonus and a
  streak bonus; Accuracy mode awards the full point value.
- **Timer:** per-question on/off, with 10–60 second limits when on.
- **Question bank:** save a question to the bank and reuse it in other quizzes.
- **Spreadsheet:** choose a `.csv` file or paste CSV, then **Import CSV** — imported
  questions appear as editable cards in the editor (one by one) and are saved with the quiz.
  Both Quizverse's own header (`question,option1,...,correct,seconds,points,type,typedAnswer`)
  and Kahoot's spreadsheet format work, e.g.:
  `Question,Answer 1,Answer 2,Answer 3,Answer 4,Time limit (sec),Correct answer(s)`
  where the last column is the 1-based answer position (or the answer text). Headerless
  rows like `Question?,a,b,c,d,20,2` work too. **Export CSV** works on saved or unsaved quizzes.

## Reports

Every finished game stores one answer row per player per question in `quizverse.db`.
Open **Reports** on the host page to pick a PIN, inspect the per-question breakdown,
and download the report as CSV (`GET /api/reports.csv?pin=...`). Reports survive
server restarts because they live in SQLite, not in game memory.

## Add a quiz via API

    curl -X POST http://localhost:3000/api/quizzes -H 'Content-Type: application/json' -d '{"title":"My quiz","questions":[{"text":"2+2?","options":["3","4"],"correct":1,"limit":15}]}'

Data lives in `quizverse.db` (SQLite). Final scores are saved to the `results` table,
per-question answers to `answers`, and reusable questions to `question_bank`.
