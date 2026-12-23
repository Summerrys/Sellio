import { useCallback, useState, useSyncExternalStore } from 'react';
import { appPlatform } from '@/lib/nativeApp';
import { isStaffAccount } from '@/lib/staffAccess';
import { SUPABASE_URL, getSupabase } from '@/lib/supabaseClient';
import { useAppUser } from '@/lib/AppUserContext';
import { N_, appT } from '@/lib/appText';

// Signing in to Sellio's apps with the phone's fingerprint, or Face ID on an iPhone (Touch ID on
// the few that have it instead) (Alvin, 20 and 23 Dec 2026: "so sellers can login easily"). The
// screens: components/auth/BiometricSignIn.jsx. The server: supabase/functions/device-sign-in.
//
// Turning it on gives this phone a sign-in of its own: an id and a random key, which the phone
// keeps behind its own check (Android's Keystore, the iPhone's Keychain): the key can only be read
// after a fresh scan, and is destroyed when a fingerprint or face is added to the phone. Sellio
// never sees the fingerprint or face, and the password isn't kept. What the app itself remembers
// (MARK_KEY) is whose sign-in it is, never the key.
//
// Android: a fingerprint only (Alvin: no face there yet). The few phones whose face unlock is as
// strong as a fingerprint may accept a face too; Android has no way to leave it out.
//
// Only an app with the plugin in it has any of this: an older one, still taking live updates
// (SAME_NATIVE in scripts/app-update.mjs), and the website show no trace of it. Every use of the
// plugin goes through load(), which looks for it first.

const PLUGIN = 'NativeBiometric';
const KEPT_UNDER = 'sellio.sg'; // the plugin's name for the entry
const NEWEST_SET_ONLY = 1; // AccessControl.BIOMETRY_CURRENT_SET: a finger or face added later ends it
const TRIES = 5;

const MARK_KEY = 'sellio.biometric'; // { id, account, who, kind, at, fails }
const OFFER_KEY = 'sellio.biometric.offer'; // when someone last signed in here (ms)
const ASKED_KEY = 'sellio.biometric.asked'; // accounts that said no: { [email]: ms }
const OFFER_FOR_MS = 24 * 60 * 60 * 1000;

const read = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; } };
const write = (key, value) => {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
};
const readMark = () => { const mark = read(MARK_KEY); return mark?.id && mark?.account ? mark : null; };
const accountOf = (appUser) => String(appUser?.email || '').trim().toLowerCase();

// ── What every screen shares ────────────────────────────────────────────────────────────────
// kind: 'fingerprint' | 'face' | 'touch' ('' none). ready: it can be used now (kind without ready:
// an iPhone where Face ID is off for Sellio). looked: the phone has answered. mark: this phone's
// sign-in. busy: '' | 'on' | 'off' | 'login'.
let state = { kind: '', ready: false, looked: false, mark: null, busy: '' };
const listeners = new Set();
const set = (patch) => { state = { ...state, ...patch }; for (const fn of listeners) fn(); };
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => state;

const inThisApp = () => {
  if (!appPlatform()) return false;
  try { return window.Capacitor.isPluginAvailable?.(PLUGIN) === true; } catch { return false; }
};
// The plugin, in an object: a promise must never give the plugin itself (awaiting it calls "then"
// on the phone).
async function load() {
  if (!inThisApp()) throw Object.assign(new Error('not in this app'), { code: '1' });
  const { NativeBiometric } = await import('@capgo/capacitor-native-biometric');
  return { NativeBiometric };
}

// What the phone has (the plugin's BiometryType: 1 Touch ID, 2 Face ID, 3 fingerprint, 6 several;
// AuthenticationStrength: 1 strong, which the Keystore needs).
export function kindFrom(platform, info) {
  const type = Number(info?.biometryType) || 0;
  if (platform === 'ios') {
    const ready = info?.isAvailable === true && (type === 1 || type === 2);
    // Face ID that's off for Sellio (errorCode 1; the iPhone asks per app): Me says how to allow it.
    const off = type === 2 && Number(info?.errorCode) === 1;
    return { kind: !ready && !off ? '' : type === 2 ? 'face' : 'touch', ready };
  }
  const ready = platform === 'android' && info?.isAvailable === true && Number(info.authenticationStrength) === 1 && (type === 3 || type === 6);
  return { kind: ready ? 'fingerprint' : '', ready };
}

async function look() {
  try {
    const { NativeBiometric } = await load();
    const found = kindFrom(appPlatform(), await NativeBiometric.isAvailable({ useFallback: false }));
    set({ ...found, looked: true, mark: readMark() });
  } catch {
    set({ kind: '', ready: false, looked: true, mark: readMark() });
  }
}

// Once, as the first screen that uses it is drawn: what this phone has saved is known at once (so
// the sign-in page's icon doesn't arrive late and push the button), what it can do a moment later.
let started = false;
function start() {
  if (started || !inThisApp()) return;
  started = true;
  state = { ...state, mark: readMark() };
  look();
  // Back on screen: a fingerprint may have been added, or Face ID allowed, in the phone's settings.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !state.busy) look(); });
}

// ── The server and the phone's answers ──────────────────────────────────────────────────────
async function askServer(body, accessToken = '', fetchImpl = globalThis.fetch) {
  try {
    const response = await fetchImpl(`${SUPABASE_URL}/functions/v1/device-sign-in?forceFunctionRegion=ap-southeast-2`, {
      method: 'POST',
      headers: accessToken ? { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` } : { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(body),
    });
    const reply = await response.json();
    return reply && typeof reply === 'object' ? reply : null;
  } catch {
    return null; // couldn't be reached
  }
}
async function accessToken() {
  try {
    const supabase = await getSupabase();
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || '';
  } catch { return ''; }
}

const CANCELLED = new Set(['11', '15', '16', '17']);
const LOCKED = new Set(['2', '4']);
const codeOf = (error) => String(error?.code ?? '');

const SAY = {
  offline: N_('Can’t reach Sellio. Check your connection and try again.'),
  failed: N_('That didn’t work. Please try again.'),
  locked: N_('Too many tries. Unlock your phone with its PIN or passcode, then try again.'),
  logInFirst: N_('Log in again, then turn this on.'),
  closed: N_('This account is closed. Log in with your password or a code to see your choices.'),
  tooMany: N_('Too many sign-in attempts from this network. Try again in {wait}.'),
  notRead: N_('That didn’t work. Try again, or log in as usual.'),
  ended: {
    fingerprint: N_('Fingerprint sign-in has ended on this phone. Log in as usual, then turn it on again.'),
    face: N_('Face ID sign-in has ended on this phone. Log in as usual, then turn it on again.'),
    touch: N_('Touch ID sign-in has ended on this phone. Log in as usual, then turn it on again.'),
  },
  faceOff: N_('Face ID is off for Sellio. Turn it on in your iPhone’s Settings, under Sellio.'),
  asking: {
    fingerprint: N_('Turn on fingerprint sign-in'),
    face: N_('Turn on Face ID sign-in'),
    touch: N_('Turn on Touch ID sign-in'),
  },
};
const waitText = (minutes) => (Number(minutes) > 1 ? appT('{count} minutes', { count: Math.round(minutes) }) : appT('1 minute'));

// This phone's sign-in is over (turned off, ended, or its key is gone): forget it.
async function forget() {
  write(MARK_KEY, null);
  set({ mark: null });
  try {
    const { NativeBiometric } = await load();
    await NativeBiometric.deleteCredentials({ server: KEPT_UNDER });
  } catch { /* nothing kept */ }
}

// ── Turning it on and off (signed in) ───────────────────────────────────────────────────────
// Each answers '' when done or cancelled, or what to tell the person.
async function turnOnFor(account, who) {
  const { kind, busy } = state;
  if (busy || !kind || !account) return '';
  if (!state.ready) return appT(SAY.faceOff);
  set({ busy: 'on' });
  let made = null;
  let token = '';
  try {
    const { NativeBiometric } = await load();
    token = await accessToken();
    if (!token) return appT(SAY.logInFirst);
    const title = appT(SAY.asking[kind]);
    // An iPhone asks here (the first time, whether Sellio may use Face ID); it saves without
    // asking. Android asks as it saves.
    if (appPlatform() === 'ios') await NativeBiometric.verifyIdentity({ reason: title });
    made = await askServer({ action: 'turn_on', platform: appPlatform(), replaces: state.mark?.account === account ? state.mark.id : null }, token);
    if (!made) return appT(SAY.offline);
    if (!made.ok || !made.id || !made.key) return appT(made.code === 'signed_out' ? SAY.logInFirst : SAY.failed);
    await NativeBiometric.setCredentials({
      server: KEPT_UNDER, username: made.id, password: made.key, accessControl: NEWEST_SET_ONLY,
      title, negativeButtonText: appT('Cancel'), maxAttempts: TRIES,
    });
    const mark = { id: made.id, account, who, kind, at: Date.now(), fails: 0 };
    write(MARK_KEY, mark);
    set({ mark });
    noteAnswer(account, false);
    return '';
  } catch (error) {
    // The phone didn't keep it: the server's side of it goes too.
    if (made?.id) {
      askServer({ action: 'turn_off', id: made.id }, token);
      if (state.mark?.account === account) await forget(); // the one it was replacing has ended
    }
    const code = codeOf(error);
    if (CANCELLED.has(code)) return '';
    if (LOCKED.has(code)) return appT(SAY.locked);
    if (code === '1' && kind === 'face') { look(); return appT(SAY.faceOff); }
    return appT(SAY.failed);
  } finally {
    set({ busy: '' });
  }
}

async function turnOffFor(account) {
  if (state.busy) return '';
  set({ busy: 'off' });
  try {
    const { mark } = state;
    await forget();
    noteAnswer(account, true); // they chose: don't offer it at the next sign-in
    const token = mark ? await accessToken() : '';
    if (token) await askServer({ action: 'turn_off', id: mark.id }, token);
    return '';
  } finally {
    set({ busy: '' });
  }
}

// ── Logging in with it (the sign-in page) ───────────────────────────────────────────────────
// The phone's check, then the server: { tokenHash } for supabase.auth.verifyOtp, { message } to
// show, or null when the person cancelled.
async function logIn() {
  const { mark, busy } = state;
  if (busy || !mark) return null;
  set({ busy: 'login' });
  const ended = async () => { await forget(); return { message: appT(SAY.ended[mark.kind] || SAY.ended.fingerprint) }; };
  try {
    let kept;
    try {
      const { NativeBiometric } = await load();
      try {
        kept = await NativeBiometric.getSecureCredentials({
          server: KEPT_UNDER, title: appT('Log in to Sellio'), subtitle: mark.who || undefined,
          reason: mark.who ? appT('Log in to Sellio as {name}', { name: mark.who }) : appT('Log in to Sellio'),
          negativeButtonText: appT('Cancel'), maxAttempts: TRIES,
        });
      } catch (error) {
        const code = codeOf(error);
        if (CANCELLED.has(code)) return null;
        if (LOCKED.has(code)) return { message: appT(SAY.locked) };
        // Its key is gone: a fingerprint or face was added or removed, or the app's data came over
        // from another phone (the key can't).
        const saved = await NativeBiometric.isCredentialsSaved({ server: KEPT_UNDER }).then((r) => r?.isSaved === true, () => true);
        if (code === '21' || !saved || /decrypt/i.test(String(error?.message || ''))) return await ended();
        // Anything else: once more, then it's taken as gone, so the icon never stays without working.
        const fails = (Number(mark.fails) || 0) + 1;
        if (fails >= 2) return await ended();
        const next = { ...mark, fails };
        write(MARK_KEY, next);
        set({ mark: next });
        return { message: appT(SAY.notRead) };
      }
    } catch {
      return { message: appT(SAY.notRead) };
    }
    const reply = await askServer({ action: 'sign_in', id: kept?.username, key: kept?.password });
    if (!reply) return { message: appT(SAY.offline) };
    if (reply.ok && reply.token_hash) {
      if (mark.fails) { const next = { ...mark, fails: 0 }; write(MARK_KEY, next); set({ mark: next }); }
      return { tokenHash: reply.token_hash };
    }
    if (reply.code === 'gone') return await ended();
    if (reply.code === 'closed') return { message: appT(SAY.closed) };
    if (reply.code === 'too_many') return { message: appT(SAY.tooMany, { wait: waitText(reply.retry_after_minutes) }) };
    return { message: appT(SAY.notRead) };
  } finally {
    set({ busy: '' });
  }
}

// ── The offer after signing in ──────────────────────────────────────────────────────────────
// Someone signed in on this phone: the page that opens next may offer it (BiometricOfferHost).
export function noteSignInForOffer() {
  if (inThisApp()) write(OFFER_KEY, Date.now());
}
function noteAnswer(account, no) {
  const asked = read(ASKED_KEY) || {};
  if (no) asked[account] = Date.now(); else delete asked[account];
  write(ASKED_KEY, Object.keys(asked).length ? asked : null);
  write(OFFER_KEY, null);
}
// Once per account, on a phone that can and has none saved; never a staff login (the server
// refuses those too: shop phones and tablets are shared).
export function offerWanted(appUser, now = Date.now()) {
  const account = accountOf(appUser);
  if (!account || !state.ready || state.mark || isStaffAccount(appUser)) return false;
  const at = Number(read(OFFER_KEY)) || 0;
  return now - at >= 0 && now - at < OFFER_FOR_MS && !(read(ASKED_KEY) || {})[account];
}

export function useBiometricSignIn() {
  start();
  const { appUser } = useAppUser() || {};
  const { kind, ready, looked, mark, busy } = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [error, setError] = useState('');
  const account = accountOf(appUser);
  const who = String(appUser?.full_name || appUser?.email || '').trim();
  const turnOn = useCallback(async () => {
    setError('');
    const problem = await turnOnFor(account, who);
    setError(problem);
    return !problem && state.mark?.account === account;
  }, [account, who]);
  const turnOff = useCallback(async () => { setError(''); await turnOffFor(account); }, [account]);
  const later = useCallback(() => { setError(''); noteAnswer(account, true); }, [account]);
  return {
    available: !!kind && !!account && !isStaffAccount(appUser),
    kind: kind || mark?.kind || 'fingerprint',
    ready,
    on: !!mark && mark.account === account, // for this account, on this phone
    saved: !!mark && (ready || !looked), // the sign-in page's icon
    busy, error, turnOn, turnOff, later, logIn,
  };
}
