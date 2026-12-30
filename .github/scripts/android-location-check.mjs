// "Use my location" in Sellio's Android app (src/lib/whereabouts.js), on the emulator and with Google's own location
// service: run by android-emulator-check.sh with the debug app open. Through the web view (a debug build lets a computer
// look in) it asks what the app's own page asks: may Sellio look (Android's question, with a picture of it, answered as a
// person would), and where the phone is, exactly. Prints PASS or FAIL lines and never stops the run.
// Run: node .github/scripts/android-location-check.mjs <package> <folder for pictures>
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const [PKG, OUT] = process.argv.slice(2), AT = [103.7812, 1.4361]; // Woodlands
const sleep = (ms) => new Promise((done) => { setTimeout(done, ms); });
const adb = (...args) => { try { return execFileSync('adb', args, { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const picture = (name) => { try { writeFileSync(path.join(OUT, `${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { timeout: 30000, maxBuffer: 3e7 })); } catch { /* only a picture */ } };
const say = (ok, name, detail) => console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok && !detail ? '' : `: ${detail}`}`);
// what is on the screen, and a tap on the first button with one of these words
const tapOn = async (words) => {
  for (let go = 0; go < 4; go += 1) {
    adb('shell', 'uiautomator', 'dump', '/sdcard/sellio-ui.xml');
    const nodes = adb('shell', 'cat', '/sdcard/sellio-ui.xml').match(/<node [^>]*>/g) || [];
    const hit = nodes.find((n) => words.test(/ text="([^"]*)"/.exec(n)?.[1] || '')), b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(hit || '')?.slice(1).map(Number);
    if (b) { adb('shell', 'input', 'tap', String((b[0] + b[2]) >> 1), String((b[1] + b[3]) >> 1)); return / text="([^"]*)"/.exec(hit)[1]; }
    await sleep(1500);
  }
  return null;
};

try {
  const pid = adb('shell', 'pidof', PKG).split(/\s+/)[0];
  adb('forward', 'tcp:9322', `localabstract:webview_devtools_remote_${pid}`);
  let page = null;
  for (let go = 0; go < 10 && !page; go += 1) {
    page = (await fetch('http://127.0.0.1:9322/json/list').then((r) => r.json()).catch(() => [])).find((p) => p.type === 'page' && p.url.startsWith('https://localhost'));
    if (!page) await sleep(1000);
  }
  if (!page) throw new Error(`no page to ask (process ${pid || 'not found'})`);
  const line = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map(); let n = 0;
  await new Promise((done, no) => { line.onopen = done; line.onerror = () => no(new Error('the page did not answer')); });
  line.onmessage = ({ data }) => { const m = JSON.parse(data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
  const ask = (code) => Promise.race([new Promise((done) => {
    n += 1; waiting.set(n, (m) => done(m.result?.exceptionDetails ? { threw: m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text } : m.result?.result?.value));
    line.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } }));
  }), sleep(60000).then(() => ({ threw: 'no answer in a minute' }))]);
  const plugin = (method, options = {}) => `Capacitor.nativePromise('Geolocation', '${method}', ${JSON.stringify(options)}).then((v) => v, (e) => ({ threw: e.message, code: e.code }))`;

  say(await ask("Capacitor.isPluginAvailable('Geolocation')") === true, 'the app has the location plugin', 'isPluginAvailable');
  const before = await ask(plugin('checkPermissions')); say(before?.location === 'prompt', 'it hasn’t asked before', JSON.stringify(before));
  adb('shell', 'cmd', 'location', 'set-location-enabled', 'true');
  await ask(`window.__asked = ${plugin('requestPermissions', { permissions: ['location'] })}; 'asked'`); await sleep(4000); picture('11-location-question');
  const button = await tapOn(/^(While using the app|Only while using the app)$/i); say(!!button, 'Android asks the person', button || 'no such button on the screen');
  const after = await ask('window.__asked'); say(after?.location === 'granted' && after?.coarseLocation === 'granted', 'allowed: the exact place', JSON.stringify(after));

  // (the emulator is given a place, and again while it is looked for: Google's service wants a fresh one)
  const place = () => adb('emu', 'geo', 'fix', String(AT[0]), String(AT[1])); place();
  const again = setInterval(place, 1500), t = Date.now();
  let here = null; for (let go = 0; go < 3 && !here?.coords; go += 1) here = await ask(plugin('getCurrentPosition', { enableHighAccuracy: true, timeout: 20000, maximumAge: 15000 }));
  clearInterval(again); picture('12-location-found');
  const off = here?.coords ? Math.hypot((here.coords.longitude - AT[0]) * 111290, (here.coords.latitude - AT[1]) * 110574) : null;
  say(off !== null && off < 150, 'where the phone is', off === null ? JSON.stringify(here) : `${Math.round(off)} m off, said to be within ${Math.round(here.coords.accuracy)} m, after ${Math.round((Date.now() - t) / 1000)} s`);

  // location turned off: Android offers to turn it on, and "No thanks" comes back as that, not as a refusal
  adb('shell', 'cmd', 'location', 'set-location-enabled', 'false'); await sleep(1500);
  const shut = await ask(plugin('checkPermissions')); say(/GLOC-0007$/.test(shut?.code || ''), 'location turned off: it says so', JSON.stringify(shut));
  await ask(`window.__off = ${plugin('getCurrentPosition', { enableHighAccuracy: true, timeout: 10000 })}; 'asked'`); await sleep(4000); picture('13-location-off');
  const no = await tapOn(/^(No,? thanks|Cancel)$/i); const answer = await ask('window.__off');
  say(/GLOC-00(07|09|16|17)$/.test(answer?.code || ''), 'and Sellio can tell that from a "no"', `${no || 'no offer on the screen'}; ${JSON.stringify(answer)}`);
  adb('shell', 'cmd', 'location', 'set-location-enabled', 'true');
  line.close();
} catch (e) { say(false, 'the location check ran to its end', e.message); }
adb('forward', '--remove', 'tcp:9322');
process.exit(0);
