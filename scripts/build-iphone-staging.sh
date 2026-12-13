#!/usr/bin/env bash
set -euo pipefail

# Canonical iPhone staging build & install script for Hungry.
# Every agent must build from /Users/Siew Hean/Documents/GitHub/Hungry-main
# using this script so all device builds share the exact same branch, bundle ID,
# and staging environment.

ROOT="/Users/Siew Hean/Documents/GitHub/Hungry-main"
cd "$ROOT"

DEVICE_UDID="${1:-00008110-000C3C2E3481401E}"
BUNDLE_ID="com.tohsh17.hungry.perfqa"

if ! xcrun devicectl list devices 2>/dev/null | grep -F "$DEVICE_UDID" >/dev/null; then
  echo "ERROR: Target iPhone ($DEVICE_UDID) not found. Connect and unlock it first." >&2
  exit 1
fi

set -a
# shellcheck source=/dev/null
source "$ROOT/.env.staging"
set +a

if [ -f "$ROOT/.env.local" ]; then
  MAPBOX_TOKEN="$(grep -m1 '^EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN=' "$ROOT/.env.local" | cut -d= -f2- || true)"
  if [ -n "$MAPBOX_TOKEN" ]; then
    export EXPO_PUBLIC_MAPBOX_ACCESS_TOKEN="$MAPBOX_TOKEN"
  fi
fi

NODE22="/Users/Siew Hean/.nvm/versions/node/v22.22.1/bin/node"
ln -sf "$NODE22" /tmp/hungry-node22
trap 'rm -f /tmp/hungry-node22' EXIT

export NODE_BINARY=/tmp/hungry-node22
export SENTRY_DISABLE_AUTO_UPLOAD=true

xcodebuild \
  -workspace "$ROOT/ios/Hungry.xcworkspace" \
  -scheme Hungry \
  -configuration Release \
  -destination "id=$DEVICE_UDID" \
  PRODUCT_BUNDLE_IDENTIFIER="$BUNDLE_ID" \
  -allowProvisioningUpdates \
  build

APP_PATH="/Users/Siew Hean/Library/Developer/Xcode/DerivedData/Hungry-hdrlsvasqbzthfaxfxjusqkcpnkn/Build/Products/Release-iphoneos/Hungry.app"
codesign --verify --deep --strict "$APP_PATH"
xcrun devicectl device install app --device "$DEVICE_UDID" "$APP_PATH"
xcrun devicectl device process launch --device "$DEVICE_UDID" "$BUNDLE_ID" || echo "Note: app installed; unlock iPhone and open Hungry manually if locked."
