#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

[[ $(uname -s) == Darwin ]] || { echo "Test the disk image on macOS." >&2; exit 1; }
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' mac/Info.plist)
image="out/QuotaLens-Lite-$version-macOS-universal.dmg"
mkdir -p .cache
work=$(mktemp -d "$PWD/.cache/lite-mac-test.XXXXXXXX")
mount="$work/volume"
mounted=false
cleanup() {
    if $mounted; then hdiutil detach "$mount" || return; fi
    rm -rf "$work"
}
trap cleanup EXIT

hdiutil verify "$image"
mkdir -p "$mount"
hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mount" "$image"
mounted=true
[[ $(readlink "$mount/Applications") == /Applications ]]
app="$work/QuotaLens Lite.app"
ditto "$mount/QuotaLens Lite.app" "$app"
hdiutil detach "$mount"
mounted=false

bin="$app/Contents/MacOS"
codesign --verify --deep --strict --verbose=2 "$app"
plutil -lint "$app/Contents/Info.plist"
for binary in "$bin/QuotaLensLite" "$bin/meter"; do
    xcrun lipo "$binary" -verify_arch arm64 x86_64
    codesign --verify --strict "$binary"
done
for name in LICENSE THIRD_PARTY_NOTICES.md index.html Lite.icns; do
    test -s "$app/Contents/Resources/$name"
done
cmp out/index.html "$app/Contents/Resources/index.html"

export CODEX_HOME="$work/synthetic home"
day="$CODEX_HOME/sessions/2025/12/29"
mkdir -p "$day"
cat >"$day/rollout-2025-12-29T10-00-00-12345678-1234-4123-abcd-000000000001.jsonl" <<'JSONL'
{"timestamp":"2025-12-29T10:00:00Z","type":"session_meta","payload":{"id":"12345678-1234-4123-abcd-000000000001"}}
{"timestamp":"2025-12-29T10:00:01Z","type":"turn_context","payload":{"model":"gpt-6.3-astra","service_tier":"default"}}
{"timestamp":"2025-12-29T10:00:02Z","type":"event_msg","payload":{"type":"user_message","message":"SYNTHETIC_TEXT_DO_NOT_EXPORT"}}
{"timestamp":"2025-12-29T10:00:03Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":125000,"cached_input_tokens":0,"output_tokens":6250,"total_tokens":131250}}}}
{"timestamp":"2025-12-29T10:00:04Z","type":"event_msg","payload":{"type":"token_usage_record","thread_id":"12345678-1234-4123-abcd-000000000001","response_id":"fixture-response","model":"gpt-6.3-astra","usage":{"input_tokens":125000,"cached_input_tokens":0,"output_tokens":6250,"total_tokens":131250}}}
JSONL
"$bin/meter" >"$work/summary.json"
python3 -IB - "$work/summary.json" <<'PY'
import json, pathlib, sys
raw = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
result = json.loads(raw)
assert result["schema"] == 1 and result["files"] == 1 and result["errors"] == 0
row, = result["rows"]
assert row["model"] == "gpt-6.3-astra" and row["input"] == 125000 and row["output"] == 6250
assert row["speed"] == "standard" and not row["approximate"] and row["calls"] == 1
for marker in ("SYNTHETIC_TEXT_DO_NOT_EXPORT", "12345678-1234", "fixture-response"):
    assert marker not in raw
print("Synthetic scan passed aggregate-only and duplicate counting checks.")
PY

# Only the temporary copy gets a scripted exit after checking the rendered page.
xcrun --sdk macosx swiftc -swift-version 5 -target "$(uname -m)-apple-macosx13.0" \
    -D LENS_SMOKE mac/LensApp.swift mac/main.swift mac/Smoke.swift -o "$work/probe"
cp "$work/probe" "$bin/QuotaLensLite"
codesign --force --sign - "$app"
if launchctl print "gui/$(id -u)" >/dev/null 2>&1; then
    "$bin/QuotaLensLite"
else
    echo "No Aqua session. Skipped only the WebKit window launch."
fi
