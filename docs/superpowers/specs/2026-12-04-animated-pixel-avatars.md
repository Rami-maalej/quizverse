# Quizverse — animated pixel avatars (2026-12-04)

## Intent

Give every player a visible, animated pixel avatar. On the join screen they pick
one of 20 avatars; it follows them through lobby, answering, reveal, leaderboard
and podium, so the host and other players can identify them visually.

## Decisions

- **No new dependencies, no image files, no AI generation.** Avatars are
  deterministic 8×8 pixel sprites rendered as inline SVG from a data module.
- **20 avatars** = 4 palettes × 5 hair styles, indexed `0..19`, with names.
- **Animated in CSS only:** idle bob, blink, and a bounce on a correct answer.
  `@media (prefers-reduced-motion: reduce)` disables the motion.
- **No accounts.** The chosen avatar is stored in `localStorage['qv_avatar']`
  and sent with `player:join`; the server validates `0..19` and echoes it in
  every player view and in `me`.

## Goals

1. `src/avatars.ts`: 20 deterministic sprites + `<PixelAvatar>` component.
2. `Join` screen: 4×5 avatar picker, persisted locally, sent on join.
3. Server: validated `avatar` field on join, in `state.players` and `state.me`.
4. Avatars displayed in lobby, reveal, leaderboard and podium; CSS animations.
5. Tests for validation/propagation, plus `tsc --noEmit` and `npm run build`.

## Non-goals

Custom uploads, generated art, avatar-based accounts, sound effects.

## Constraints

- Keep the LAN/no-cloud design; no external asset URLs.
- Additive protocol change: old clients that omit `avatar` default to `0`.
- Existing `qv_session` reconnect flow unchanged.
