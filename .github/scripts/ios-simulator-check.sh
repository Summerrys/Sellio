#!/usr/bin/env bash
# Runs on a Mac runner from .github/workflows/ios.yml: installs the simulator build on an iPhone
# simulator and opens it OPENINGS times (3 by default), closing it in between, with a picture of
# where each opening ended (ios-simulator-check/, and small and side by side in the log). Each
# has to end with Explore's listings on screen. Two things it looks for:
#  - a black block: in run 8 (23 Dec 2026) a piece of Explore 512 points tall was never painted.
#    When one shows, the app is opened again with the fade under Explore's header drawn without
#    its mask, to show whether that's the cause;
#  - still loading, or not open at all: on the Apple silicon Mac, one opening of run 9 sent no
#    request in 30 s, and one of run 10 had the iPhone's home screen up after 23 s.
# WATCH=true opens a copy of the app that also logs what it asks the internet for, and when.
set -uo pipefail
APP="$1"
OPENINGS="${OPENINGS:-3}"
WATCH="${WATCH:-false}"
OUT=ios-simulator-check
ID=sg.sellio.app
WORK="${RUNNER_TEMP:-/tmp}/ios-check"
WAIT="${WAIT:-90}" # how long an opening may take, in seconds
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

# What a picture shows: home (the iPhone's home screen: the app's pages are white at the very
# bottom), else between the header and the bottom bar: BLACK (lines black right across), blank,
# loading (the grey shapes), or loaded (photos on screen).
cat > "$WORK/look.py" <<'PY'
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB')
im = im.resize((200, round(im.height * 200 / im.width)))
px, top, bottom = im.load(), round(im.height * 0.10), round(im.height * 0.86)
foot = [px[x, y] for y in range(round(im.height * 0.955), round(im.height * 0.975)) for x in range(0, 60)]
if sum(min(p) > 235 for p in foot) < len(foot) * 0.9:
    print('home')
    sys.exit()
black = sum(all(max(px[x, y]) < 16 for x in range(0, 200, 4)) for y in range(top, bottom))
seen = [px[x, y] for y in range(top, bottom) for x in range(200)]
strong = sum(max(p) < 150 or max(p) - min(p) > 60 for p in seen) / len(seen)
print('BLACK' if black > 8 else 'loaded' if strong > 0.12 else 'blank' if strong < 0.005 else 'loading')
PY

# A copy of the app with a change to its web files (Python regular expression, once per file).
cat > "$WORK/change.py" <<'PY'
import re, sys
from pathlib import Path
app, files, find, put = sys.argv[1:]
changed = 0
for file in Path(app, 'public').glob(files):
    before = file.read_text(encoding='utf-8')
    after = re.sub(find, lambda m: m.expand(put) if '\\1' in put else put, before, count=0 if files != 'index.html' else 1)
    if after != before:
        file.write_text(after, encoding='utf-8')
        changed += 1
print(changed)
PY
# WATCH: what the page asks for and when, and the locks its sign-in code waits on.
cat > "$WORK/watch.html" <<'HTML'
<head><script>(function () {
  var t0 = Date.now(), list = Array.prototype.slice;
  function say() { console.log('WATCH +' + (Date.now() - t0) + ' ms ' + list.call(arguments).join(' ')); }
  var ask = window.fetch;
  window.fetch = function (input, init) {
    var url = String((input && input.url) || input).replace(/^https?:\/\//, '').split('?')[0].slice(0, 90);
    var from = Date.now();
    say('asks', (init && init.method) || (input && input.method) || 'GET', url);
    return ask.apply(this, arguments).then(function (r) { say('answer', r.status, url, Date.now() - from + ' ms'); return r; },
      function (e) { say('no answer', url, e && e.name, Date.now() - from + ' ms'); throw e; });
  };
  var locks = navigator.locks, request = locks && locks.request;
  if (request) locks.request = function (name) {
    var args = list.call(arguments), run = args.pop(), from = Date.now();
    say('lock asked', name);
    args.push(function (lock) { say(lock ? 'lock given' : 'lock taken', name, Date.now() - from + ' ms'); return run(lock); });
    return request.apply(locks, args).then(function (v) { say('lock back', name, Date.now() - from + ' ms'); return v; });
  };
  addEventListener('error', function (e) { say('error', e.message); });
  addEventListener('unhandledrejection', function (e) { say('rejection', String((e.reason && e.reason.message) || e.reason).slice(0, 120)); });
  addEventListener('load', function () { say('page loaded'); });
  say('starts,', navigator.onLine ? 'online' : 'offline');
})();</script>
HTML

N=0
BLACKS=0
UNLOADED=0
# Opens the app and looks every few seconds until the listings are there (or a black block
# stays), at most WAIT seconds.
open_and_look() { # name, seconds to leave it closed first
  xcrun simctl terminate "$DEVICE" "$ID" > /dev/null 2>&1 || true
  sleep "$2"
  N=$((N + 1))
  local n file console state="" last="" from took
  n=$(printf '%02d' "$N"); file="$OUT/$n-$1.png"; console="$OUT/$n-$1.txt"
  xcrun simctl launch --console-pty "$DEVICE" "$ID" > "$console" 2>&1 &
  from=$SECONDS
  while :; do
    sleep 4
    xcrun simctl io "$DEVICE" screenshot "$file" > /dev/null 2>&1
    state=$(python3 "$WORK/look.py" "$file" 2>&1 | tail -1)
    took=$((SECONDS - from))
    [ "$state" = loaded ] && break
    [ "$state" = BLACK ] && [ "$last" = BLACK ] && break
    [ "$took" -ge "$WAIT" ] && break
    last="$state"
  done
  echo "OPENING $N $1 (closed for $2 s): $state after $took s, at $(date -u +%H:%M:%S) UTC"
  case "$state" in
    loaded) ;;
    BLACK) BLACKS=$((BLACKS + 1)); echo "::warning::A black block on the first screen (opening $N, $1)" ;;
    *) UNLOADED=$((UNLOADED + 1)); echo "::warning::Explore not loaded after $took s (opening $N, $1): $state" ;;
  esac
  if [ "$state" != loaded ] || { [ "$WATCH" = true ] && [ "$N" -le 3 ]; }; then
    echo "  the app's process: $(xcrun simctl spawn "$DEVICE" launchctl list 2> /dev/null | grep "$ID" || echo 'not running')"
    echo "  this Mac's own connection: $(curl -s -o /dev/null -m 15 -w '%{http_code} in %{time_total} s' https://sellio.sg/api/country)"
    grep -E "WATCH|Sellio |Explore |error|rror:" "$console" | sed 's/^/  /' | cut -c1-200 | tail -90 || true
  fi
}
install() { # app
  xcrun simctl terminate "$DEVICE" "$ID" > /dev/null 2>&1 || true
  xcrun simctl uninstall "$DEVICE" "$ID" > /dev/null 2>&1 || true
  xcrun simctl install "$DEVICE" "$1"
}
openings() { # name: OPENINGS times, left closed for 1 and 10 seconds in turn
  local i
  for i in $(seq 1 "$OPENINGS"); do open_and_look "$1" $((i % 2 == 0 ? 1 : 10)); done
}
copy_with() { # files, find, put: changes the copy the simulator will get
  echo "  changed in $(python3 "$WORK/change.py" "$WORK/App.app" "$1" "$2" "$3") file(s)"
}

echo "Mac: $(uname -m), $(sysctl -n machdep.cpu.brand_string 2> /dev/null || true)"
xcrun simctl boot "$DEVICE" || true
xcrun simctl bootstatus "$DEVICE" -b | tail -3
rm -rf "$WORK/App.app"; cp -R "$APP" "$WORK/App.app"
if [ "$WATCH" = true ]; then echo "Watching the app's requests"; copy_with index.html '<head>' "$(cat "$WORK/watch.html")"; fi
install "$WORK/App.app"
openings as-built
echo "RESULT as built: $OPENINGS openings, $BLACKS with a black block, $UNLOADED not loaded"

if [ "$BLACKS" -gt 0 ]; then
  BLACKS=0; UNLOADED=0
  echo "The same app without the mask on the fade under Explore's header (pages/Explore.jsx)"
  copy_with 'assets/*.js' 'WebkitMaskImage:[\w$]+,maskImage:[\w$]+' 'maskImage:"none"'
  install "$WORK/App.app"
  openings no-mask
  echo "RESULT no mask: $OPENINGS openings, $BLACKS with a black block, $UNLOADED not loaded"
fi
xcrun simctl terminate "$DEVICE" "$ID" > /dev/null 2>&1 || true

# Crash reports of the app, when there are any: what stopped it and where.
sleep 5
for report in "$HOME"/Library/Logs/DiagnosticReports/App-*.ips; do
  [ -f "$report" ] || { echo "No crash reports of the app"; break; }
  echo "CRASH REPORT $(basename "$report")"
  cp "$report" "$OUT/" || true
  python3 - "$report" <<'PY' || true
import json, sys
head, body = open(sys.argv[1], encoding='utf-8', errors='replace').read().split('\n', 1)
body = json.loads(body)
print('  at', body.get('captureTime'), '| exception', body.get('exception'), '| termination', body.get('termination'))
thread = next((t for t in body.get('threads', []) if t.get('triggered')), {})
images = body.get('usedImages', [])
for frame in thread.get('frames', [])[:14]:
    print('   ', images[frame['imageIndex']].get('name'), frame.get('symbol', hex(frame.get('imageOffset', 0))))
PY
done

# The pictures side by side, small, in the log (base64 JPEG between the markers), for reading
# without the download.
python3 - "$OUT" <<'PY' || true
import base64, io, sys
from pathlib import Path
from PIL import Image
shots = [Image.open(p).convert('RGB') for p in sorted(Path(sys.argv[1]).glob('*.png'))]
if shots:
    w, across = (330, 6) if len(shots) <= 6 else (220, 8)
    shots = [s.resize((w, round(s.height * w / s.width))) for s in shots]
    h = max(s.height for s in shots)
    rows = -(-len(shots) // across)
    sheet = Image.new('RGB', ((w + 10) * min(across, len(shots)) - 10, (h + 10) * rows - 10), (60, 60, 60))
    for i, s in enumerate(shots):
        sheet.paste(s, (i % across * (w + 10), i // across * (h + 10)))
    buf = io.BytesIO()
    sheet.save(buf, 'JPEG', quality=70)
    print('SCREENSHOTS-BASE64-BEGIN')
    data = base64.b64encode(buf.getvalue()).decode()
    for i in range(0, len(data), 4000):
        print(data[i:i + 4000])
    print('SCREENSHOTS-BASE64-END')
PY
exit 0
