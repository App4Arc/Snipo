#!/bin/bash
# On a Mac, after pack-mac.mjs: adds the helper, signs, and makes the DMG.
# Needs only Apple's Command Line Tools. finish-mac.sh <Snipo-mac-unfinished.tar.gz> <version>
set -euo pipefail
TAR="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"; VERSION="$2"
cd "$(dirname "$0")"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
tar -xzf "$TAR" -C "$W"
./keys/build-mac.sh
APP="$W/Snipo.app"
cp bin/snipo-keys "$APP/Contents/Resources/snipo-keys"
for k in NSCameraUsageDescription NSMicrophoneUsageDescription NSBluetoothAlwaysUsageDescription NSBluetoothPeripheralUsageDescription NSAudioCaptureUsageDescription; do plutil -remove "$k" "$APP/Contents/Info.plist" 2>/dev/null || true; done
plutil -replace LSMinimumSystemVersion -string 13.0 "$APP/Contents/Info.plist"
xattr -cr "$APP"
# No paid Apple account: "-" signs for this app alone, not as a known developer
codesign --force --sign - "$APP/Contents/Resources/snipo-keys"
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict "$APP"
mkdir -p dist; rm -rf dist/Snipo.app "dist/Snipo-$VERSION.dmg"
ditto "$APP" dist/Snipo.app
mkdir "$W/disk"; ditto "$APP" "$W/disk/Snipo.app"; ln -s /Applications "$W/disk/Applications"
hdiutil create -quiet -volname Snipo -srcfolder "$W/disk" -format ULFO -ov "dist/Snipo-$VERSION.dmg"
ls -la dist
