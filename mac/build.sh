#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

[[ $(uname -s) == Darwin ]] || { echo "Build on macOS with Xcode command line tools." >&2; exit 1; }
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' mac/Info.plist)
output="$PWD/out/QuotaLens-Lite-$version-macOS-universal.dmg"
mkdir -p .cache
work=$(mktemp -d "$PWD/.cache/lite-mac.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
stage="$work/volume"
app="$stage/QuotaLens Lite.app"
bin="$app/Contents/MacOS"
resources="$app/Contents/Resources"
icons="$work/Lite.iconset"
mkdir -p "$bin" "$resources" "$icons"

plutil -lint mac/Info.plist
cp mac/Info.plist "$app/Contents/"
cp out/index.html LICENSE THIRD_PARTY_NOTICES.md "$resources/"
for points in 16 32 128 256 512; do
    sips -z "$points" "$points" assets/icon.png --out "$icons/icon_${points}x${points}.png" >/dev/null
    pixels=$((points * 2))
    sips -z "$pixels" "$pixels" assets/icon.png --out "$icons/icon_${points}x${points}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$resources/Lite.icns"

for arch in arm64 x86_64; do
    xcrun --sdk macosx swiftc -swift-version 5 -target "$arch-apple-macosx13.0" \
        -Osize -whole-module-optimization -Xlinker -dead_strip \
        mac/LensApp.swift mac/main.swift -o "$work/app-$arch"
done
xcrun lipo -create "$work/app-arm64" "$work/app-x86_64" -output "$bin/QuotaLensLite"
xcrun lipo -create out/meter-darwin-arm64 out/meter-darwin-amd64 -output "$bin/meter"
chmod 755 "$bin/QuotaLensLite" "$bin/meter"
for binary in "$bin/QuotaLensLite" "$bin/meter"; do
    xcrun lipo "$binary" -verify_arch arm64 x86_64
done

# Local ad hoc signatures seal the app bundle. Distribution is not notarized.
codesign --force --sign - --identifier app.quotalens.lite.meter "$bin/meter"
codesign --force --sign - "$app"
codesign --verify --deep --strict --verbose=2 "$app"
ln -s /Applications "$stage/Applications"
hdiutil create -ov -format UDZO -fs HFS+ -volname "QuotaLens Lite" -srcfolder "$stage" "$output"
hdiutil verify "$output"
shasum -a 256 "$output"
