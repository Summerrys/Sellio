#!/usr/bin/env bash
# Runs on a Mac runner from .github/workflows/ios.yml: installs the simulator build on an iPhone
# simulator, opens it and takes pictures (ios-simulator-check/, and small and side by side in the
# log). The first screen, Explore, has to be painted in full: in run 8 (23 Dec 2026) a piece of
# the page 512 points tall was never painted and stayed black. When that happens, the app is
# opened again with one part of the page changed at a time, and the website in Safari, to show
# what causes it.
set -uo pipefail
APP="$1"
OUT=ios-simulator-check
ID=sg.sellio.app
WORK="${RUNNER_TEMP:-/tmp}/ios-check"
mkdir -p "$OUT" "$WORK"
DEVICE=$(xcrun simctl list devices available -j | python3 -c '
import json, sys
devices = json.load(sys.stdin)["devices"]
phones = [d for runtime, ds in devices.items() if "iOS" in runtime for d in ds if d["name"].startswith("iPhone 17")]
phones = phones or [d for runtime, ds in devices.items() if "iOS" in runtime for d in ds if d["name"].startswith("iPhone")]
print(phones[-1]["udid"] if phones else "")')
[ -n "$DEVICE" ] || { echo "No iPhone simulator found"; exit 1; }
python3 -m pip install --quiet --disable-pip-version-check --break-system-packages pillow > /dev/null 2>&1 \
  || python3 -m pip install --quiet --disable-pip-version-check pillow > /dev/null 2>&1 || true

# How many lines between the header and the bottom bar are black right across.
cat > "$WORK/black.py" <<'PY'
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB')
im = im.resize((200, round(im.height * 200 / im.width)))
px, top, bottom = im.load(), round(im.height * 0.10), round(im.height * 0.86)
lines = sum(all(max(px[x, y]) < 16 for x in range(0, 200, 4)) for y in range(top, bottom))
print(f"{'BLACK' if lines > 8 else 'painted'} ({lines} of {bottom - top} lines black)")
PY

# A copy of the app with a change to its web files (Python regular expression, once per file).
cat > "$WORK/change.py" <<'PY'
import re, sys
from pathlib import Path
app, kind, find, put = sys.argv[1:]
changed = 0
for file in Path(app, 'public/assets').glob('*.' + kind):
    before = file.read_text(encoding='utf-8')
    after = re.sub(find, put, before)
    if after != before:
        file.write_text(after, encoding='utf-8')
        changed += 1
print(changed)
PY

N=0
SEEN=""
picture() { # name, seconds to wait first
  sleep "$2"
  N=$((N + 1))
  local file; file="$OUT/$(printf '%02d' "$N")-$1.png"
  xcrun simctl io "$DEVICE" screenshot "$file" > /dev/null 2>&1
  SEEN=$(python3 "$WORK/black.py" "$file" 2>&1 | tail -1)
  echo "PICTURE $N $1: $SEEN"
}
install_and_open() { # app
  xcrun simctl terminate "$DEVICE" "$ID" > /dev/null 2>&1 || true
  xcrun simctl uninstall "$DEVICE" "$ID" > /dev/null 2>&1 || true
  xcrun simctl install "$DEVICE" "$1" && xcrun simctl launch "$DEVICE" "$ID"
}
open_again() {
  xcrun simctl terminate "$DEVICE" "$ID" > /dev/null 2>&1 || true
  xcrun simctl launch "$DEVICE" "$ID"
}
with_change() { # name, js or css, find, put
  rm -rf "$WORK/App.app"
  cp -R "$APP" "$WORK/App.app"
  local files; files=$(python3 "$WORK/change.py" "$WORK/App.app" "$2" "$3" "$4")
  echo "CHANGE $1: $files file(s)"
  [ "${files:-0}" -gt 0 ] || return 0
  install_and_open "$WORK/App.app"; picture "$1" 30
  open_again; picture "$1-again" 25
}

echo "Mac: $(uname -m), $(sysctl -n machdep.cpu.brand_string 2> /dev/null || true)"
xcrun simctl boot "$DEVICE" || true
xcrun simctl bootstatus "$DEVICE" -b
install_and_open "$APP"
picture opened 30; FIRST="$SEEN"
xcrun simctl spawn "$DEVICE" log show --last 3m --style compact --predicate 'process == "App"' > "$OUT/app-log.txt" 2>&1 || true
picture a-minute-later 20
open_again
picture opened-again 30; SECOND="$SEEN"

case "$FIRST$SECOND" in *BLACK*)
  echo "::warning::A black block on the first screen: opened $FIRST, opened again $SECOND"
  # The fade under Explore's header (pages/Explore.jsx): without its mask, then painted another
  # way that looks the same (the page's grey over the colour, no mask).
  with_change no-mask js 'WebkitMaskImage:[\w$]+,maskImage:[\w$]+' 'maskImage:"none"'
  with_change same-look-no-mask js 'background:([\w$]+),WebkitMaskImage:[\w$]+,maskImage:[\w$]+' \
    'background:"linear-gradient(to bottom, rgba(243,244,247,0), #f3f4f7), "+\1'
  # The page's entrance (index.css .sellio-page-enter).
  with_change no-entrance css '(\.sellio-page-enter\{)animation:[^}]*\}' '\1animation:none}'
  xcrun simctl terminate "$DEVICE" "$ID" > /dev/null 2>&1 || true
  xcrun simctl openurl "$DEVICE" "https://sellio.sg/explore"
  picture website-in-safari 45
  echo "--- WebKit's own errors"
  xcrun simctl spawn "$DEVICE" log show --last 8m --style compact --predicate 'processImagePath CONTAINS "WebKit"' 2> /dev/null \
    | grep -iE "error|fail|fault|jetsam|terminat|surface" | cut -c1-220 | tail -40 || true
;; esac

# The pictures side by side, small, in the log (base64 JPEG between the markers), for reading
# without the download.
python3 - "$OUT" <<'PY' || true
import base64, io, sys
from pathlib import Path
from PIL import Image
shots = [Image.open(p).convert('RGB') for p in sorted(Path(sys.argv[1]).glob('*.png'))]
if shots:
    w = 330
    shots = [s.resize((w, round(s.height * w / s.width))) for s in shots]
    sheet = Image.new('RGB', (w * len(shots) + 10 * (len(shots) - 1), max(s.height for s in shots)), (60, 60, 60))
    for i, s in enumerate(shots):
        sheet.paste(s, (i * (w + 10), 0))
    buf = io.BytesIO()
    sheet.save(buf, 'JPEG', quality=70)
    print('SCREENSHOTS-BASE64-BEGIN')
    data = base64.b64encode(buf.getvalue()).decode()
    for i in range(0, len(data), 4000):
        print(data[i:i + 4000])
    print('SCREENSHOTS-BASE64-END')
PY
exit 0
