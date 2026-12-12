#!/usr/bin/env bash
# Push the current branch and publish the Android APK as a GitHub release asset.
#
# Needs GitHub auth for the repo owner (Rami-maalej), either:
#   gh auth login -h github.com -p https -w      # browser/device flow, recommended
# or a token in GH_TOKEN with "repo" scope.
#
# Usage: scripts/publish.sh [tag] [apk-path]
set -euo pipefail

TAG="${1:-v1.0.0}"
APK="${2:-$HOME/Downloads/Quizverse.apk}"
REPO="Rami-maalej/quizverse"

cd "$(dirname "$0")/.."

if ! gh auth status >/dev/null 2>&1; then
  echo "Not authenticated. Run: gh auth login -h github.com -p https -w" >&2
  exit 1
fi

echo "==> pushing main"
git push origin main

echo "==> checking APK"
[ -f "$APK" ] || { echo "APK not found: $APK" >&2; exit 1; }
ls -lh "$APK"
shasum -a 256 "$APK" 2>/dev/null || sha256sum "$APK"

echo "==> creating release $TAG"
if gh release view "$TAG" -R "$REPO" >/dev/null 2>&1; then
  gh release upload "$TAG" "$APK" -R "$REPO" --clobber
else
  gh release create "$TAG" "$APK" -R "$REPO" \
    --title "Quizverse $TAG — phone-hosted quiz app" \
    --notes "Android APK. The app runs its own game server on the professor's phone, so no computer or cloud server is needed. Students would join by scanning the lobby QR code on the same Wi-Fi."
fi

gh release view "$TAG" -R "$REPO" --json url,assets \
  --jq '"release: \(.url)  asset: \(.assets[0].name) \(.assets[0].size) bytes"'
