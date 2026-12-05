# Quizverse — scan QR to join (2026-12-04)

## Intent

On the `/join` screen, let a player scan the host's QR code instead of typing the
6-digit PIN, keeping the exact same card layout and styling.

## Decisions

- Native `BarcodeDetector` + `getUserMedia({ video: { facingMode: 'environment' } })`; no new dependency.
- QR payloads `.../join?pin=123456` (what the host already renders); `pinFromQr()` extracts `?pin=NNNNNN` or any bare 6-digit token.
- Graceful fallback to manual PIN when the API or camera is unavailable, with an inline styled message.
- Android APK needs `<uses-permission android:name="android.permission.CAMERA"/>`; camera secure-context (https or localhost/file) is required.
- No server/protocol changes; `player:join` is unchanged.

## Goals

1. `Scan QR` button in the existing style; in-page scanner sheet with `qv-card`, purple label, `<video>`, Cancel.
2. On detection, fill PIN, close scanner, keep the already-chosen nickname/avatar.
3. `pinFromQr()` exported and unit-tested; verified `tsc --noEmit`, `npm test`, `npm run build`.

## Non-goals

Custom QR parsing, offline QR image import, server changes, avatar or quiz changes.
