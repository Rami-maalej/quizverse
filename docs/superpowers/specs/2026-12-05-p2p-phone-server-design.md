# Quizverse — P2P phone-hosted games (2026-12-05)

## Intent

Let a professor host a live quiz **from their phone only** — no computer, no
cloud server. Players on the same Wi-Fi (classroom/professor hotspot) scan a QR
code and join directly to the host phone over WebRTC. The Node/Express server
becomes unnecessary for live play; the existing LAN server remains only as the
current implementation reference.

## Research summary (verified)

- WebRTC data channels give reliable, ordered, encrypted peer-to-peer transport
  between browsers (`RTCPeerConnection`, `createDataChannel`).
- Direct connections work on the same LAN without public IP or NAT tricks; this
  is the primary target (classroom / hotspot).
- A QR code carrying `?pin=NNNNNN` plus the host's local address is sufficient
  for players to find the host on the same network today (same as the current
  LAN flow). No signaling server is needed for same-Wi-Fi discovery beyond what
  the QR already provides (host URL + PIN).
- `@capacitor-community/barcode-scanner` and `@capacitor-mlkit/barcode-scanning`
  provide native QR scanning in the APK; the web build already scans with
  `BarcodeDetector`. Native scanning is the reliable path for the APK.
- Limits: host phone must stay online and foregrounded; leaving the game ends
  it. Different mobile carriers (CGNAT) without a shared LAN are out of scope
  for v1 (option 2 worldwide was rejected).

## Approaches

1. **Local HTTP server inside the APK (chosen for v1).** The host phone runs a
   tiny embedded HTTP/WebSocket server (Capacitor plugin or a lightweight
   Android service) serving the existing quiz API and Socket.IO-equivalent
   transport on the LAN address shown in the QR. Players connect exactly as
   they do today — same URLs, same PIN flow, same UI. Smallest change; reuses
   the current engine almost verbatim.
2. **True WebRTC mesh.** Host phone is the authority; each player opens a data
   channel to the host. Introduces SDP/ICE handling, data-channel transport
   abstraction, and player-to-host fan-out code. More code, more battery/CPU
   on the host, but no listening socket and no port conflicts.
3. **Embedded server + WebRTC fallback.** Build (1) first, add (2) later for
   cross-network play. Recommended sequencing if worldwide is needed later.

## Chosen design (Approach 1, sequenced toward 3)

- **Host phone runs the server.** A Capacitor plugin starts the existing
  Node-style game engine inside the APK (either an embedded Node runtime or a
  Java/Kotlin port of the room engine — decision during planning; the wire
  protocol and state shape stay identical). It listens on the LAN IP, e.g.
  `http://192.168.x.x:4000`, same as today.
- **Professor flow unchanged:** open app → Host a game → pick quiz → Play →
  lobby shows PIN + QR pointing at the host phone's LAN URL → Start. Players
  scan/join exactly as today.
- **Players need nothing new:** their APK/browser experience is identical;
  `apiBase()` becomes `http://<host-phone-lan>:4000` supplied by the QR.
- **No computer, no cloud, no account** for live play. Quizzes/reports are
  stored in the host phone's local DB (primary-storage SQLite, same schema
  migrations as today) and survive restarts.
- **Wake lock + foreground service** while hosting, so Android doesn't kill
  the process mid-game; a visible "Hosting — keep app open" state.
- **Reconnection** keeps working via tokens/sessions, identical to today.

Out of scope for v1: cross-carrier/worldwide play (needs TURN), background
hosting with the screen off for long periods, multi-host rooms, accounts.

## Constraints

- Existing tests (`npm test`), `tsc --noEmit`, and `npm run build` stay green;
  the web/LAN server under `server/` remains available as a fallback.
- No new runtime dependency in the web bundle; native bits live in `android/`.
- Additive protocol only: players' clients are unchanged.
- Same Wi-Fi or professor hotspot is required; this limitation is stated in-app.

## Verification

- Build APK, install on a phone, hotspot or shared Wi-Fi, host a game, join
  from a second phone/browser, play a full quiz including a timer question,
  a poll, and a typed answer, check scores and the report.
- Airplane-mode-with-Wi-Fi sanity check: same-Wi-Fi play still works (no
  internet needed).
