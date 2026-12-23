// Signing in to Sellio's apps with the phone's fingerprint or Face ID (src/lib/biometricSignIn.js;
// Alvin, 20 and 23 Dec 2026), with the real sign-in page, Me's switch and the offer, and a stand-in
// phone and server:
// 1. The website, and an app without the plugin (today's Play Store version, which takes these
//    files as a live update): nothing of it shows and the plugin is never asked for.
// 2. Turning it on and off; what the phone is given, what Sellio remembers (never the key).
// 3. The sign-in page: the usual form with the icon beside the button; logging in with it; every
//    way it can end or fail, so the icon never stays without working.
// 4. An iPhone: Face ID asks first; Touch ID; Face ID off for Sellio.
// 5. The offer after signing in: once per account, at a calm moment, never for staff.
// The server: supabase/functions/device-sign-in/handler.test.ts; the database: device-sign-in.test.mjs.
// Run: node verification/biometric-sign-in.dom.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import { mkdtemp, copyFile, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';
const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><head></head><body></body></html>', { url: 'https://localhost/Auth', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['document', 'Element', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLFormElement', 'DocumentFragment', 'Node', 'NodeFilter', 'Event', 'MouseEvent', 'KeyboardEvent', 'FocusEvent',
  'MutationObserver', 'sessionStorage', 'localStorage', 'navigator', 'getComputedStyle', 'CustomEvent', 'history', 'location']) {
  Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
}
globalThis.window = win;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win);
globalThis.cancelAnimationFrame = win.cancelAnimationFrame.bind(win);
win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
win.HTMLElement.prototype.scrollIntoView = () => {};
win.scrollTo = () => {};
console.warn = () => {};
console.error = () => {};

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { MemoryRouter } = await import('react-router-dom');
const act = React.act;
const h = React.createElement;

// ── The phone ───────────────────────────────────────────────────────────────────────────────
// What it answers, and everything it was asked. Awaiting the plugin itself would call "then" on it.
let phone;
const fail = (message, code) => Object.assign(new Error(message), code === undefined ? {} : { code });
const newPhone = ({ platform = 'android', plugin = true, info, kept = null } = {}) => {
  phone = { platform, plugin, kept, asked: [], loads: 0, throws: {}, info: info || (platform === 'ios' ? { isAvailable: true, biometryType: 2, authenticationStrength: 1 } : { isAvailable: true, biometryType: 3, authenticationStrength: 1 }) };
  win.Capacitor = platform ? { isNativePlatform: () => true, getPlatform: () => platform, isPluginAvailable: (name) => name === 'NativeBiometric' && phone.plugin } : undefined;
};
const methods = {
  isAvailable: () => phone.info,
  verifyIdentity: () => undefined,
  setCredentials: (o) => { phone.kept = { username: o.username, password: o.password }; },
  getSecureCredentials: () => { if (!phone.kept) throw fail('No protected credentials found', '21'); return { ...phone.kept }; },
  isCredentialsSaved: () => ({ isSaved: !!phone.kept }),
  deleteCredentials: () => { phone.kept = null; },
};
globalThis.pluginFixture = () => {
  phone.loads += 1;
  return new Proxy({}, { get(_, name) {
    if (name === 'then') { phone.asked.push(['then']); return undefined; }
    return async (options) => {
      phone.asked.push([name, options]);
      if (phone.throws[name]) { const error = phone.throws[name]; if (error.wipes) phone.kept = null; throw error; }
      return methods[name](options);
    };
  } });
};
const askedOf = (name) => phone.asked.filter(([n]) => n === name).map(([, o]) => o);

// ── The server ──────────────────────────────────────────────────────────────────────────────
const KEY = 'K'.repeat(43);
let server;
const newServer = () => { server = { calls: [], turn_on: { ok: true, id: 'dev-1', key: KEY }, sign_in: { ok: true, token_hash: 'one-use' }, turn_off: { ok: true }, down: false }; };
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  server.calls.push({ url, headers: init.headers, body });
  if (server.down) throw new Error('offline');
  return new Response(JSON.stringify(server[body.action] || { ok: false, code: 'unavailable' }));
};
const sent = (action) => server.calls.filter((c) => c.body.action === action);

const owner = { id: 'u-1', email: 'Owner@kopi.sg', full_name: 'Daniel Ong', role: 'admin', onboarding_completed: true, tenant_id: 't-1' };
let verified;
globalThis.supabaseFixture = {
  auth: {
    getSession: async () => ({ data: { session: globalThis.accountFixture ? { access_token: 'token-1', user: { email: owner.email } } : null }, error: null }),
    verifyOtp: async (args) => { verified.push(args); return globalThis.otpError ? { data: null, error: globalThis.otpError } : { data: { session: { user: { email: owner.email } } }, error: null }; },
  },
  rpc: async () => ({ data: null, error: null }),
  from: () => { const q = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: [owner], error: null }) }; return q; },
};

const tmp = await mkdtemp(path.join(os.tmpdir(), 'sellio-biometric-'));
await writeFile(path.join(tmp, 'entry.jsx'), [
  "export { default as Auth } from '@/pages/Auth';",
  "export { BiometricSetting } from '@/components/auth/BiometricSignIn';",
  "export { default as BiometricOfferHost } from '@/components/auth/BiometricOfferHost';",
  "export { kindFrom, noteSignInForOffer, offerWanted } from '@/lib/biometricSignIn';",
].join('\n'));
const stubs = {
  plugin: 'export const NativeBiometric = globalThis.pluginFixture();',
  supabase: "export const getSupabase = async () => globalThis.supabaseFixture; export const SUPABASE_URL = 'https://x.invalid';",
  account: 'export const useAppUser = () => ({ appUser: globalThis.accountFixture, setAppUser: (u) => { globalThis.signedInAs = u; } });',
  navigation: 'export const completeAuthNavigation = (to) => { globalThis.wentTo = to; }; export const rememberReturnPath = () => {};',
  deletion: 'export const accountDeletionDestination = (to) => to;',
  sonner: 'const say = (m) => globalThis.toasts.push(m); export const toast = Object.assign(say, { success: say, error: say, info: say, custom() {}, dismiss() {} });',
};
await build({
  entryPoints: [path.join(tmp, 'entry.jsx')], outfile: path.join(tmp, 'bundle.mjs'), bundle: true, packages: 'external', format: 'esm', platform: 'node', jsx: 'automatic',
  alias: { '@': path.join(process.cwd(), 'src') }, logLevel: 'silent', loader: { '.js': 'jsx', '.png': 'dataurl', '.svg': 'dataurl' }, define: { 'import.meta.env': '{}' },
  plugins: [{ name: 'biometric-fixtures', setup(b) {
    for (const [filter, key] of [[/^@capgo\/capacitor-native-biometric$/, 'plugin'], [/(^|\/)supabaseClient$/, 'supabase'], [/(^|\/)AppUserContext$/, 'account'], [/authNavigation$/, 'navigation'], [/AccountDeletionForm$/, 'deletion'], [/^sonner$/, 'sonner']]) {
      b.onResolve({ filter }, () => ({ path: key, namespace: 'mock' }));
    }
    b.onLoad({ filter: /.*/, namespace: 'mock' }, (args) => ({ loader: 'js', contents: stubs[args.path] }));
  } }],
});
const local = path.join(process.cwd(), '.biometric-bundle.mjs');
await copyFile(path.join(tmp, 'bundle.mjs'), local);

let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };
const wait = (ms) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
const testid = (id) => document.querySelector(`[data-testid="${id}"]`);
const button = (label) => [...document.querySelectorAll('button')].find((b) => text(b) === label);
const click = async (el) => { assert.ok(el, 'it is there'); await act(async () => { el.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); }); await wait(30); };
const submit = () => document.querySelector('.auth-card form button[type="submit"], form.auth-fields button[type="submit"]'); // Login, or Email me a code
const MARK = 'sellio.biometric';
const mark = () => JSON.parse(localStorage.getItem(MARK) || 'null');
const SAVED = { id: 'dev-1', account: 'owner@kopi.sg', who: 'Daniel Ong', kind: 'fingerprint', at: 1, fails: 0 };

// A fresh start of the app: its own copy of the module's memory, the phone's storage kept or not.
let copies = 0;
const openApp = async (what, { account = owner, saved = null, keepStorage = false, props = {}, at = '/explore' } = {}) => {
  if (!keepStorage) { localStorage.clear(); sessionStorage.clear(); }
  if (saved) localStorage.setItem(MARK, JSON.stringify(saved));
  win.history.replaceState(null, '', at);
  globalThis.accountFixture = account;
  globalThis.toasts = []; globalThis.wentTo = null; globalThis.signedInAs = null; globalThis.otpError = null; verified = [];
  copies += 1;
  const app = await import(`${pathToFileURL(local).href}?copy=${copies}`);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(h(MemoryRouter, null, h(app[what], props))); });
  await wait(30);
  return { app, close: async () => { await act(async () => root.unmount()); host.remove(); } };
};

try {
  // ── 1. No trace of it without the plugin ────────────────────────────────────────────────
  for (const [name, setup] of [['the website', { platform: '' }], ["today's Play Store app", { plugin: false }]]) {
    newPhone(setup); newServer();
    let page = await openApp('Auth', { account: null, saved: SAVED, at: '/Auth' });
    assert.ok(document.querySelector('#auth-phone') && text(submit()) === 'Login', `${name}: the usual form`);
    assert.ok(!testid('biometric-button'), `${name}: no icon, even with a sign-in noted`);
    page.app.noteSignInForOffer();
    assert.equal(localStorage.getItem('sellio.biometric.offer'), null, `${name}: nothing noted for an offer`);
    await page.close();
    page = await openApp('BiometricSetting');
    assert.ok(!testid('me-biometric'), `${name}: no switch on Me`);
    await page.close();
    localStorage.setItem('sellio.biometric.offer', String(Date.now()));
    page = await openApp('BiometricOfferHost', { keepStorage: true, props: { firstMs: 5, againMs: 5, looks: 4 } });
    await wait(60);
    assert.ok(!testid('biometric-offer'), `${name}: no offer`);
    await page.close();
    assert.equal(phone.loads, 0, `${name}: the plugin isn't even loaded`);
    assert.deepEqual(server.calls, [], `${name}: the server isn't asked`);
  }
  // The one file that may use it: scripts/app-update.mjs (SAME_NATIVE) counts on this.
  const uses = [];
  const walk = async (dir) => { for (const e of await readdir(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); if (e.isDirectory()) await walk(f); else if (/\.(js|jsx)$/.test(e.name) && (await readFile(f, 'utf8')).includes('capacitor-native-biometric')) uses.push(path.relative(process.cwd(), f)); } };
  await walk(path.join(process.cwd(), 'src'));
  assert.deepEqual(uses, ['src/lib/biometricSignIn.js']);
  passed("the website and an app without the plugin show nothing of it, and never ask for the plugin or the server");

  // ── 2. On and off, from Me ──────────────────────────────────────────────────────────────
  newPhone(); newServer();
  let page = await openApp('BiometricSetting');
  const lever = () => testid('me-biometric')?.querySelector('[role="switch"]');
  assert.match(text(testid('me-biometric')), /Fingerprint sign-in.*Sign in without a password or code/);
  assert.equal(lever().getAttribute('aria-checked'), 'false');
  await click(lever());
  assert.deepEqual(sent('turn_on').map((c) => [c.url, c.headers.Authorization, c.body]), [['https://x.invalid/functions/v1/device-sign-in?forceFunctionRegion=ap-southeast-2', 'Bearer token-1', { action: 'turn_on', platform: 'android', replaces: null }]]);
  assert.deepEqual(askedOf('setCredentials'), [{ server: 'sellio.sg', username: 'dev-1', password: KEY, accessControl: 1, title: 'Turn on fingerprint sign-in', negativeButtonText: 'Cancel', maxAttempts: 5 }], 'kept behind the fingerprint (accessControl 1), ended by a newly added one');
  assert.deepEqual(askedOf('verifyIdentity'), [], 'Android asks as it saves, once');
  assert.equal(lever().getAttribute('aria-checked'), 'true');
  assert.match(text(testid('me-biometric')), /On for this phone/);
  assert.deepEqual({ ...mark(), at: 0 }, { ...SAVED, at: 0 });
  assert.ok(!JSON.stringify({ ...localStorage }).includes(KEY), 'the app never remembers the key');
  await click(lever());
  assert.equal(phone.kept, null, 'off: the phone forgets it');
  assert.equal(mark(), null);
  assert.deepEqual(sent('turn_off').map((c) => [c.headers.Authorization, c.body]), [['Bearer token-1', { action: 'turn_off', id: 'dev-1' }]], 'and the server ends it');
  assert.equal(lever().getAttribute('aria-checked'), 'false');
  await page.close();
  passed('Me turns it on (the key kept behind the fingerprint, never remembered by the app) and off (gone from the phone and the server)');

  for (const [name, error, says] of [['cancelled', fail('cancelled', '16'), null], ['locked out', fail('locked', '4'), /Too many tries\. Unlock your phone/], ['the phone fails', fail('Failed to encrypt', '0'), /That didn’t work\. Please try again\./]]) {
    newPhone(); newServer(); phone.throws.setCredentials = error;
    page = await openApp('BiometricSetting');
    await click(lever());
    assert.equal(mark(), null, `${name}: not on`);
    assert.deepEqual(sent('turn_off').map((c) => c.body.id), ['dev-1'], `${name}: the server's side goes too`);
    if (says) assert.match(text(testid('me-biometric')), says, name); else assert.ok(!document.querySelector('[role="alert"]'), `${name}: nothing to say`);
    assert.equal(lever().disabled, false, `${name}: can be tried again`);
    await page.close();
  }
  // Someone else's sign-in is kept on this phone: cancelling leaves theirs as it was.
  newPhone({ kept: { username: 'dev-9', password: KEY } }); newServer(); phone.throws.setCredentials = fail('cancelled', '16');
  page = await openApp('BiometricSetting', { saved: { ...SAVED, id: 'dev-9', account: 'someone@else.sg' } });
  await click(lever());
  assert.deepEqual([mark().id, phone.kept.username, sent('turn_on')[0].body.replaces], ['dev-9', 'dev-9', null]);
  await page.close();
  for (const [name, change, says] of [['no connection', { down: true }, /Can’t reach Sellio/], ['signed out meanwhile', { turn_on: { ok: false, code: 'signed_out' } }, /Log in again, then turn this on\./], ['refused', { turn_on: { ok: false, code: 'staff' } }, /That didn’t work/]]) {
    newPhone(); newServer(); Object.assign(server, change);
    page = await openApp('BiometricSetting');
    await click(lever());
    assert.match(text(testid('me-biometric')), says, name);
    assert.deepEqual([askedOf('setCredentials').length, mark()], [0, null], `${name}: nothing kept`);
    await page.close();
  }
  newPhone(); newServer();
  page = await openApp('BiometricSetting', { account: { ...owner, role: 'staff' } });
  assert.ok(!testid('me-biometric'), 'not for a staff login');
  await page.close();
  page = await openApp('BiometricSetting', { saved: { ...SAVED, account: 'someone@else.sg' } });
  assert.equal(lever().getAttribute('aria-checked'), 'false', "another account's sign-in on this phone isn't this one's");
  await page.close();
  passed('cancelling, a lockout, no connection and refusals leave nothing behind, and say why; staff logins and other accounts');

  // What the phone has.
  const { kindFrom } = page.app;
  const android = (biometryType, authenticationStrength = 1, isAvailable = true) => kindFrom('android', { isAvailable, biometryType, authenticationStrength });
  assert.deepEqual([android(3), android(6), android(4), android(3, 2), android(3, 1, false)].map((k) => k.kind), ['fingerprint', 'fingerprint', '', '', ''], 'Android: a strong fingerprint, not a face');
  assert.deepEqual([kindFrom('ios', { isAvailable: true, biometryType: 2 }), kindFrom('ios', { isAvailable: true, biometryType: 1 }), kindFrom('ios', { isAvailable: false, biometryType: 2, errorCode: 1 }), kindFrom('ios', { isAvailable: false, biometryType: 2, errorCode: 3 }), kindFrom('ios', { isAvailable: false, biometryType: 1, errorCode: 1 }), kindFrom('ios', null), kindFrom('', { isAvailable: true, biometryType: 3, authenticationStrength: 1 })],
    [{ kind: 'face', ready: true }, { kind: 'touch', ready: true }, { kind: 'face', ready: false }, { kind: '', ready: false }, { kind: '', ready: false }, { kind: '', ready: false }, { kind: '', ready: false }]);
  passed('Android: a fingerprint only; an iPhone: Face ID, or Touch ID where it has that');

  // ── 3. The sign-in page ─────────────────────────────────────────────────────────────────
  newPhone({ kept: { username: 'dev-1', password: KEY } }); newServer();
  page = await openApp('Auth', { account: null, saved: SAVED, at: '/Auth' });
  assert.ok(document.querySelector('#auth-phone') && document.querySelector('#auth-password') && text(submit()) === 'Login', 'the mobile number and password form, as it was');
  const icon = () => testid('biometric-button');
  assert.equal(icon().getAttribute('aria-label'), 'Log in with fingerprint');
  assert.ok(icon().parentElement === submit().parentElement, 'beside the Login button');
  assert.deepEqual(askedOf('getSecureCredentials'), [], 'nothing asked until it is tapped');
  await click(icon());
  const { reason, ...asked } = askedOf('getSecureCredentials')[0];
  assert.deepEqual(asked, { server: 'sellio.sg', title: 'Log in to Sellio', subtitle: 'Daniel Ong', negativeButtonText: 'Cancel', maxAttempts: 5 }, "the phone's own window says whose it is");
  assert.equal(reason, 'Log in to Sellio as Daniel Ong');
  assert.deepEqual(sent('sign_in').map((c) => [c.headers, c.body]), [[{ 'Content-Type': 'text/plain;charset=UTF-8' }, { action: 'sign_in', id: 'dev-1', key: KEY }]]);
  assert.deepEqual(verified, [{ token_hash: 'one-use', type: 'magiclink' }]);
  assert.equal(globalThis.signedInAs.email, owner.email);
  assert.equal(globalThis.wentTo, '/explore', 'signed in, on to Explore');
  await page.close();
  passed('the sign-in page keeps its form, with the icon beside Login; a tap, the fingerprint, and signed in');

  page = await openApp('Auth', { account: null, saved: SAVED, at: '/Auth' });
  await click([...document.querySelectorAll('.auth-how button')].find((b) => /Email/.test(text(b))));
  assert.ok(icon() && document.querySelector('#auth-login-email'), 'beside "Email me a code" too');
  assert.ok(text(submit()) === 'Email me a code' && icon().parentElement === submit().parentElement);
  await click(button('Sign Up'));
  assert.ok(!icon(), 'not when making a new account');
  await page.close();
  passed('the icon is there whichever way of logging in is chosen, not for signing up');

  // A slow phone: the icon is there from the first frame, and goes if the phone can't after all.
  newPhone({ kept: { username: 'dev-1', password: KEY } }); newServer();
  let answer; phone.info = new Promise((resolve) => { answer = resolve; });
  page = await openApp('Auth', { account: null, saved: SAVED, at: '/Auth' });
  assert.ok(icon(), 'before the phone has said what it can do');
  answer({ isAvailable: false, biometryType: 3, errorCode: 3 });
  await wait(20);
  assert.ok(!icon(), 'its fingerprints were removed: no icon');
  assert.equal(mark().id, 'dev-1', 'kept for when they are back');
  await page.close();
  passed('the icon is there from the first frame, and only while the phone can');

  const ENDED = /Fingerprint sign-in has ended on this phone\. Log in as usual, then turn it on again\./;
  const logInFails = async ({ get, reply, say, ends, keep = true }) => {
    newPhone({ kept: keep ? { username: 'dev-1', password: KEY } : null }); newServer();
    if (get) phone.throws.getSecureCredentials = get;
    if (reply === 'down') server.down = true; else if (reply) server.sign_in = reply;
    page = await openApp('Auth', { account: null, saved: SAVED, at: '/Auth' });
    await click(icon());
    const alert = text([...document.querySelectorAll('[role="alert"]')].find((x) => text(x)));
    if (say) assert.match(alert, say); else assert.equal(alert, '');
    assert.equal(!!icon(), !ends, ends ? 'the icon goes' : 'the icon stays');
    if (ends) assert.deepEqual([mark(), phone.kept], [null, null], 'forgotten on the phone');
    assert.equal(globalThis.wentTo, null);
    assert.ok(text(submit()) === 'Login' && !submit().disabled, 'the form can be used');
  };
  await logInFails({ get: fail('cancelled', '16'), say: null, ends: false }); await page.close();
  await logInFails({ get: fail('locked', '4'), say: /Too many tries/, ends: false }); await page.close();
  await logInFails({ reply: 'down', say: /Can’t reach Sellio/, ends: false }); await page.close();
  await logInFails({ reply: { ok: false, code: 'too_many', retry_after_minutes: 12 }, say: /Too many sign-in attempts from this network\. Try again in 12 minutes\./, ends: false }); await page.close();
  await logInFails({ reply: { ok: false, code: 'closed' }, say: /This account is closed/, ends: false }); await page.close();
  passed('cancelled: nothing said; a lockout, no connection, too many tries and a closed account say so, and the icon stays');

  await logInFails({ reply: { ok: false, code: 'gone' }, say: ENDED, ends: true }); await page.close(); // turned off, or the password changed
  await logInFails({ get: Object.assign(fail('Biometric crypto object unavailable', '0'), { wipes: true }), say: ENDED, ends: true }); await page.close(); // Android, after a new fingerprint was added
  await logInFails({ get: fail('Failed to decrypt credentials: null', '0'), say: ENDED, ends: true }); await page.close(); // the app's data moved to a new phone
  await logInFails({ keep: false, say: ENDED, ends: true }); await page.close(); // nothing there any more
  passed('ended on the server, a fingerprint added, a new phone, or nothing kept: it says so, and the icon goes');

  await logInFails({ get: fail('Something odd', '0'), say: /That didn’t work\. Try again, or log in as usual\./, ends: false });
  await click(icon());
  assert.ok(!icon(), 'twice in a row: taken as gone');
  assert.match(text(document.body), ENDED);
  await page.close();
  newPhone({ kept: { username: 'dev-1', password: KEY } }); newServer(); phone.throws.getSecureCredentials = fail('Something odd', '0');
  page = await openApp('Auth', { account: null, saved: SAVED, at: '/Auth' });
  await click(icon());
  assert.equal(mark().fails, 1);
  delete phone.throws.getSecureCredentials;
  await click(icon());
  assert.equal(globalThis.wentTo, '/explore', 'or it works the second time');
  assert.equal(mark().fails, 0, 'and starts afresh');
  await page.close();
  newPhone({ kept: { username: 'dev-1', password: KEY } }); newServer();
  page = await openApp('Auth', { account: null, saved: SAVED, at: '/Auth' });
  globalThis.otpError = Object.assign(new Error('Token has expired or is invalid'), { code: 'otp_expired', status: 403 });
  await click(icon());
  assert.equal(globalThis.wentTo, null);
  assert.ok(text([...document.querySelectorAll('[role="alert"]')].find((x) => text(x))), 'Supabase refusing the token is said');
  assert.equal(icon().disabled, false, 'and it can be tried again');
  await page.close();
  passed('an unknown failure is tried once more, then taken as gone; a refused token can be tried again');

  // ── 4. An iPhone ────────────────────────────────────────────────────────────────────────
  newPhone({ platform: 'ios' }); newServer();
  page = await openApp('BiometricSetting');
  assert.match(text(testid('me-biometric')), /Face ID sign-in/);
  await click(lever());
  assert.deepEqual(phone.asked.map(([n]) => n).filter((n) => n !== 'isAvailable'), ['verifyIdentity', 'setCredentials'], 'Face ID first (the iPhone asks to allow it), then it is kept');
  assert.equal(sent('turn_on')[0].body.platform, 'ios');
  assert.equal(mark().kind, 'face');
  await page.close();
  page = await openApp('Auth', { account: null, keepStorage: true, at: '/Auth' });
  assert.equal(icon().getAttribute('aria-label'), 'Log in with Face ID');
  await click(icon());
  assert.equal(globalThis.wentTo, '/explore');
  await page.close();
  newPhone({ platform: 'ios' }); newServer(); phone.throws.verifyIdentity = fail('declined', '16');
  page = await openApp('BiometricSetting');
  await click(lever());
  assert.deepEqual([server.calls, mark(), !!document.querySelector('[role="alert"]')], [[], null, false], 'said no to Face ID: nothing asked of the server');
  await page.close();
  newPhone({ platform: 'ios', info: { isAvailable: false, biometryType: 2, errorCode: 1 } }); newServer();
  page = await openApp('BiometricSetting');
  await click(lever());
  assert.match(text(testid('me-biometric')), /Face ID is off for Sellio\. Turn it on in your iPhone’s Settings, under Sellio\./);
  await page.close();
  newPhone({ platform: 'ios', info: { isAvailable: true, biometryType: 1, authenticationStrength: 1 } });
  page = await openApp('BiometricSetting');
  assert.match(text(testid('me-biometric')), /Touch ID sign-in/);
  await page.close();
  passed('an iPhone: Face ID asks first, then signs in; how to allow it when it is off; Touch ID on those that have it');

  // ── 5. The offer after signing in ───────────────────────────────────────────────────────
  const quick = { firstMs: 5, againMs: 5, looks: 6 };
  const offer = async (options = {}, { flagged = Date.now(), phoneIs = {}, before = () => {} } = {}) => {
    newPhone(phoneIs); newServer();
    localStorage.clear(); sessionStorage.clear();
    if (options.saved) localStorage.setItem(MARK, JSON.stringify(options.saved));
    if (flagged) localStorage.setItem('sellio.biometric.offer', String(flagged));
    before();
    const opened = await openApp('BiometricOfferHost', { ...options, keepStorage: true, props: quick });
    await wait(60);
    return opened;
  };
  page = await offer();
  assert.match(text(testid('biometric-offer')), /Sign in faster next time.*Use your fingerprint to sign in to Sellio on this phone.*Sellio never sees it\./);
  await click(button('Turn on fingerprint sign-in'));
  assert.ok(!testid('biometric-offer'), 'done');
  assert.deepEqual(globalThis.toasts, ['Fingerprint sign-in is on']);
  assert.equal(mark().account, 'owner@kopi.sg');
  await page.close();
  page = await offer();
  await click(button('Not now'));
  assert.ok(!testid('biometric-offer'));
  await page.close();
  localStorage.setItem('sellio.biometric.offer', String(Date.now())); // signed in again later
  page = await openApp('BiometricOfferHost', { keepStorage: true, props: quick });
  await wait(60);
  assert.ok(!testid('biometric-offer'), 'not asked twice');
  await page.close();
  for (const [name, options, more] of [
    ['no sign-in just now', {}, { flagged: 0 }], ['a sign-in two days ago', {}, { flagged: Date.now() - 2 * 864e5 }],
    ['a staff login', { account: { ...owner, role: 'staff' } }], ['one saved already', { saved: SAVED }], ["someone else's saved", { saved: { ...SAVED, account: 'a@b.sg' } }],
    ['a phone without a fingerprint', {}, { phoneIs: { info: { isAvailable: false, biometryType: 3, errorCode: 3 } } }],
    ['while taking orders', { at: '/Orders' }], ['in a chat', { at: '/explore/chats/c-1' }],
  ]) {
    page = await offer(options, more);
    assert.ok(!testid('biometric-offer'), `not with ${name}`);
    await page.close();
  }
  page = await offer({}, {});
  phone.throws.setCredentials = fail('locked', '4');
  await click(button('Turn on fingerprint sign-in'));
  assert.match(text(testid('biometric-offer')), /Too many tries/, 'says why, and stays');
  await page.close();
  passed('the offer: once, after signing in, at a calm moment, on a phone that can; "Not now" is remembered; never for staff');

  assert.equal(phone.asked.filter(([n]) => n === 'then').length, 0);
  console.log(passes + ' biometric sign-in checks passed');
} finally {
  await rm(local, { force: true });
  await rm(tmp, { recursive: true, force: true });
  dom.window.close();
}
process.exit(0);
