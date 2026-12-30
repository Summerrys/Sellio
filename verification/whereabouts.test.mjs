// Where the phone is (src/lib/whereabouts.js), for the map and a shop's place on it: the browser's own way on the website,
// Capacitor's Geolocation plugin in Sellio's apps, and nothing at all in an app from before the plugin (30 Dec 2026), which
// still takes live updates (SAME_NATIVE in scripts/app-update.mjs). Then the apps' own files: the plugin and the
// permissions it needs, on Android and iPhone.
// Run: node verification/whereabouts.test.mjs
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { build } from 'esbuild';

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-whereabouts-'));
const bundled = await build({
  stdin: { resolveDir: process.cwd(), loader: 'js', contents: "export * from '@/lib/whereabouts';" },
  write: false, bundle: true, format: 'esm', platform: 'node', alias: { '@': path.join(process.cwd(), 'src') }, logLevel: 'silent', external: ['react'],
  plugins: [{ name: 'the-phone', setup(b) {
    b.onResolve({ filter: /^@capacitor\/core$/ }, () => ({ path: 'core', namespace: 'mock' }));
    b.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({ loader: 'js', contents: 'export const registerPlugin = (name) => { globalThis.registered.push(name); return globalThis.plugin; };' }));
  } }],
});
// (each case is an app of its own: whereabouts.js remembers the plugin)
let made = 0;
const open = async () => {
  const file = path.join(process.cwd(), `.whereabouts-${made++}.mjs`);
  await writeFile(file, bundled.outputFiles[0].text);
  try { return await import(pathToFileURL(file)); } finally { await rm(file, { force: true }); }
};

const HERE = { coords: { longitude: 103.7758, latitude: 1.4402, accuracy: 9 } };
const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
// A phone with Sellio's app: which plugins it has, and what its owner answers. Like the real one, the plugin object answers
// to any name ("then" too), says "not implemented" for a method it lacks, and Android asks again for the exact place at each
// such look while only the rough one is allowed.
function app({ has = true, says = 'exact', off = false, before = null } = {}) {
  const phone = { asked: [], looked: [], watches: 0, cleared: [], allowed: before };
  const state = () => ({ location: phone.allowed === 'exact' ? 'granted' : phone.allowed === 'no' ? 'denied' : 'prompt', coarseLocation: ['exact', 'about'].includes(phone.allowed) ? 'granted' : phone.allowed === 'no' ? 'denied' : 'prompt' });
  const refuse = (code) => Promise.reject(Object.assign(new Error('The phone said no.'), { code: `OS-PLUG-GLOC-${code}` }));
  const look = (options) => {
    phone.looked.push(options.enableHighAccuracy ? 'exact' : 'about');
    if (options.enableHighAccuracy ? phone.allowed !== 'exact' : !['exact', 'about'].includes(phone.allowed)) { phone.asked.push('by looking'); phone.allowed = says; }
    return off ? refuse('0009') : phone.allowed === 'no' ? refuse('0003') : Promise.resolve();
  };
  const methods = {
    checkPermissions: async () => (off ? refuse('0007') : state()),
    requestPermissions: async (args) => { if (off) return refuse('0007'); phone.asked.push(args.permissions.join()); phone.allowed = says; return state(); },
    getCurrentPosition: (options) => look(options).then(() => HERE),
    watchPosition: async (options, tell) => { await look(options); phone.watches++; tell(HERE); return `watch-${phone.watches}`; },
    clearWatch: async ({ id }) => { phone.cleared.push(id); },
  };
  set('registered', []);
  set('plugin', new Proxy(methods, { get: (target, name) => (has && name in target ? target[name] : () => Promise.reject(new Error(`"Geolocation.${String(name)}()" is not implemented on android`))) }));
  const win = { Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: (name) => has && name === 'Geolocation' }, isSecureContext: true, location: { protocol: 'https:', hostname: 'localhost' }, get navigator() { return globalThis.navigator; } };
  set('window', win);
  // (a web view has the browser's way too, which asks nothing it isn't allowed: Sellio's apps never use it)
  set('navigator', { userAgent: 'Android', geolocation: { getCurrentPosition() { phone.looked.push('the web view'); }, watchPosition() { phone.looked.push('the web view'); } }, permissions: { query: async () => ({ state: 'granted' }) } });
  return phone;
}

let passes = 0;
const check = async (name, fn) => { await fn(); passes++; console.log('PASS ' + name); };
try {
  await check('The website asks the browser, never the plugin', async () => {
    set('registered', []); const asked = [];
    set('window', { isSecureContext: true, location: { protocol: 'https:', hostname: 'sellio.sg' }, get navigator() { return globalThis.navigator; } });
    set('navigator', { userAgent: 'Chrome', geolocation: { getCurrentPosition(found, _failed, options) { asked.push(options.enableHighAccuracy); found(HERE); } }, permissions: { query: async () => ({ state: 'prompt' }) } });
    const web = await open();
    assert.equal(web.canLocate(), true);
    assert.equal(await web.locationPermission(), 'prompt');
    assert.deepEqual(await web.hereNow(), { at: [103.7758, 1.4402], within: 9 });
    assert.deepEqual(asked, [true]);
    assert.deepEqual(globalThis.registered, []);
    globalThis.window.isSecureContext = false;
    assert.equal(web.canLocate(), false, 'not on a page the browser would refuse');
  });

  await check('An app from before the plugin offers nothing and touches nothing', async () => {
    const phone = app({ has: false }), lib = await open();
    assert.equal(lib.canLocate(), false);
    assert.equal(await lib.locationPermission(), 'prompt');
    assert.deepEqual([phone.asked, phone.looked], [[], []]);
    delete globalThis.window.Capacitor.isPluginAvailable;
    assert.equal(lib.canLocate(), false, 'nor where Capacitor can’t say');
  });

  await check('An app with it asks once, for the exact place, and then looks', async () => {
    const phone = app(), lib = await open();
    assert.equal(lib.canLocate(), true);
    assert.equal(await lib.locationPermission(), 'prompt');
    assert.deepEqual(await lib.hereNow(), { at: [103.7758, 1.4402], within: 9 });
    assert.deepEqual(await lib.hereNow(), { at: [103.7758, 1.4402], within: 9 });
    assert.deepEqual(phone.asked, ['location'], 'one question');
    assert.deepEqual(phone.looked, ['exact', 'exact']);
    assert.equal(await lib.locationPermission(), 'granted');
    assert.deepEqual(globalThis.registered, ['Geolocation']);
  });

  await check('Only roughly allowed: it looks roughly, and never asks again for the exact place', async () => {
    const phone = app({ says: 'about' }), lib = await open();
    await lib.hereNow(); await lib.hereNow();
    assert.deepEqual(phone.asked, ['location']);
    assert.deepEqual(phone.looked, ['about', 'about']);
    assert.equal(await lib.locationPermission(), 'granted');
  });

  await check('Not allowed: it says so (1) and doesn’t look', async () => {
    const phone = app({ says: 'no' }), lib = await open();
    await assert.rejects(lib.hereNow(), (e) => e.code === 1 && !e.off);
    assert.deepEqual(phone.looked, []);
    assert.equal(await lib.locationPermission(), 'denied');
  });

  await check('The phone’s location turned off: it says that, after the phone has offered to turn it on, once', async () => {
    const phone = app({ off: true, before: 'exact' }), lib = await open();
    await assert.rejects(lib.hereNow(), (e) => e.code === 2 && e.off === true);
    assert.deepEqual(phone.looked, ['exact'], 'one look, which is where the phone offers');
  });

  await check('Only this file uses the plugin, and it looks for it first', async () => {
    const { execFileSync } = await import('node:child_process');
    const users = execFileSync('git', ['grep', '--untracked', '-lE', "capacitor/geolocation|'Geolocation'", '--', 'src'], { encoding: 'utf8' }).trim().split('\n');
    assert.deepEqual(users, ['src/lib/whereabouts.js']);
    const callers = execFileSync('git', ['grep', '--untracked', '-lE', 'hereNow', '--', 'src'], { encoding: 'utf8' }).trim().split('\n').sort();
    assert.deepEqual(callers, ['src/components/home/ShopPlacePicker.jsx', 'src/lib/whereabouts.js']);
    assert.match(await readFile('src/components/home/ShopPlacePicker.jsx', 'utf8'), /locate=\{canLocate\(\) \? hereNow : null\}/);
  });

  await check('The apps carry the plugin and may ask: Android on every version, iPhone in words', async () => {
    const pkg = JSON.parse(await readFile('package.json', 'utf8'));
    assert.match(pkg.dependencies['@capacitor/geolocation'], /^8\./);
    assert.match(await readFile('android/app/capacitor.build.gradle', 'utf8'), /project\(':capacitor-geolocation'\)/);
    assert.match(await readFile('android/capacitor.settings.gradle', 'utf8'), /@capacitor\/geolocation\/android/);
    assert.match(await readFile('ios/App/CapApp-SPM/Package.swift', 'utf8'), /product\(name: "CapacitorGeolocation"/);
    const manifest = (await readFile('android/app/src/main/AndroidManifest.xml', 'utf8')).replace(/<!--[\s\S]*?-->/g, '');
    for (const kind of ['COARSE', 'FINE']) {
      const line = manifest.match(new RegExp(`<uses-permission[^>]*ACCESS_${kind}_LOCATION[^>]*>`))?.[0] || '';
      assert.ok(line && !/maxSdkVersion/.test(line), `${kind}: asked for on every Android`);
    }
    assert.doesNotMatch(manifest, /ACCESS_BACKGROUND_LOCATION/);
    assert.match(manifest, /BLUETOOTH_SCAN"\s*android:usesPermissionFlags="neverForLocation"/);
    for (const part of ['location', 'location.gps', 'location.network']) assert.match(manifest, new RegExp(`android\\.hardware\\.${part.replace('.', '\\.')}" android:required="false"`), `${part}: a phone without it can have Sellio too`);
    assert.match(await readFile('ios/App/App/Info.plist', 'utf8'), /<key>NSLocationWhenInUseUsageDescription<\/key>\s*<string>[^<]{20,}<\/string>/);
  });
  console.log(`\n${passes} checks passed.`);
} finally { await rm(tmp, { recursive: true, force: true }); }
process.exit(0);
