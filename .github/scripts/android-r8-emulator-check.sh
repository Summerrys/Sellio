#!/usr/bin/env bash
# The R8 check build (the release build's shrinking, signed with the debug key, with the app's
# console lines in the log) on the emulator, after android-emulator-check.sh. From
# .github/workflows/android.yml. It should start; its plugins should answer (Firebase makes the
# three alert channels and gives a push token, a tapped alert opens its page with the app open and
# closed, the updater reports the files it runs and finds updates made for this app); and nothing
# native should fail (no crash, no class or method R8 took away, no plugin missing). Screenshots and logs:
# android-emulator-check/r8/; the PASS/FAIL lines also go to the run's summary.
set -uo pipefail
PKG=com.base6985959ce9aaceadb8b7cc41.app
APK="$1"
OUT=android-emulator-check/r8
mkdir -p "$OUT"
calm() { adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS > /dev/null 2>&1 || true; }
shot() { calm; sleep 1; adb exec-out screencap -p > "$OUT/$1.png"; }
alert() { # a tapped push alert (Firebase hands its data to the app as these extras)
  adb shell am start -W -n "$PKG/com.wix.MainActivity" \
    --es google.message_id "0:sellio-r8-$1" --es type new_order --es link /Notifications \
    --es notification_id 00000000-0000-0000-0000-000000000000 > /dev/null
}

echo "--- the R8 build on the emulator"
adb uninstall "$PKG" > /dev/null 2>&1 || true # the debug build, signed with another key
if ! adb install -r "$APK" > "$OUT/install.txt" 2>&1; then
  cat "$OUT/install.txt"
  echo "FAIL the R8 build doesn't install"
  echo "::error title=R8 build on the emulator::The R8 build doesn't install"
  exit 1
fi
adb logcat -c

# 1. Opens from its home-screen entry.
adb shell am start -W -n "$PKG/com.wix.MainActivity" > /dev/null
sleep 30
shot 1-opened
adb shell dumpsys window | grep -m1 -E "mCurrentFocus" > "$OUT/1-focus.txt"
# 2. A tapped alert opens its page, with the app open...
alert 1
sleep 12
shot 2-alert-tapped
# 3. ...and with it closed.
adb shell am force-stop "$PKG"
sleep 2
alert 2
sleep 30
shot 3-alert-tapped-closed
adb shell dumpsys window | grep -m1 -E "mCurrentFocus" > "$OUT/3-focus.txt"
adb logcat -d > "$OUT/logcat.txt"
adb shell dumpsys notification > "$OUT/notification-dump.txt" 2>&1 || true

python3 - "$OUT" "$PKG" <<'PY'
import os, re, sys
out, pkg = sys.argv[1:3]
log = open(os.path.join(out, 'logcat.txt'), errors='replace').read().splitlines()
notes = open(os.path.join(out, 'notification-dump.txt'), errors='replace').read()
focus = [open(os.path.join(out, f), errors='replace').read() for f in ('1-focus.txt', '3-focus.txt')]

# The app's processes (it was started twice), so other apps' lines don't count.
pids = set(re.findall(r'Start proc (\d+):' + re.escape(pkg) + r'[/ ]', '\n'.join(log)))
def pid_of(line):
    m = re.match(r'^\S+ \S+\s+(\d+)\s+\d+ ', line)
    return m.group(1) if m else None
app = [l for l in log if pid_of(l) in pids]
console = [l for l in app if 'Capacitor/Console' in l]
results = []
def check(ok, text):
    results.append((ok, text))

check(len(pids) >= 2, f'it started both times (processes: {", ".join(sorted(pids)) or "none found"})')
check(all(pkg + '/' in f for f in focus), 'it was on screen after each start (not a crash or "isn\'t responding" box)')
bad = re.compile(r'FATAL EXCEPTION|ClassNotFoundException|NoClassDefFoundError|NoSuchMethod(Exception|Error)|'
                 r'NoSuchField(Exception|Error)|AbstractMethodError|IncompatibleClassChangeError|VerifyError|'
                 r'InvalidPluginException|failed to load|is not implemented on android|annotation found for plugin')
problems = [l for l in app if bad.search(l)]
check(not problems, 'nothing native failed (no crash, no class, method or plugin missing)'
      + ('' if not problems else ':\n      ' + '\n      '.join(p[:220] for p in problems[:12])))
check(len(console) > 0, f"the app's console lines are in the log ({len(console)})")
channels = sorted(set(re.findall(r"NotificationChannel\{mId='(orders|messages|updates)'", notes)))
check(channels == ['messages', 'orders', 'updates'], f'Firebase made the three alert channels ({", ".join(channels) or "none"})')
check(any('Sellio push: ready' in l for l in console), 'Firebase gave the phone its push token ("Sellio push: ready")')
opened = [l for l in console if 'Sellio push: opening /Notifications' in l]
check(len(opened) >= 2, f'a tapped alert opened its page, with the app open and closed ({len(opened)} of 2)')
updates = [re.sub(r'.*(Sellio update:[^"]*).*', r'\1', l) for l in console if 'Sellio update:' in l]
check(any('Sellio update: running' in u for u in updates), 'the updater answered (it reports the files it runs)')
check(not any('needs a newer' in u for u in updates),
      'live updates still fit this build (no "needs a newer Play Store version")')

summary = ['### The R8 build on the emulator', '']
for ok, text in results:
    line = ('PASS ' if ok else 'FAIL ') + text
    print(line)
    summary.append(('- ✅ ' if ok else '- ❌ ') + text.split('\n')[0])
    if not ok:
        print('::error title=R8 build on the emulator::' + text.split('\n')[0])
print('--- its update lines')
for u in updates[-8:]:
    print('  ' + u)
if os.environ.get('GITHUB_STEP_SUMMARY'):
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as f:
        f.write('\n'.join(summary) + '\n')
sys.exit(0 if all(ok for ok, _ in results) else 1)
PY
