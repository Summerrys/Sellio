import { useCallback, useEffect, useRef, useState } from 'react';
import { isCapacitorApp } from '@/lib/nativeApp';

// Where the person is, for Home's map and a seller's place on it (src/home): from their browser or phone, once they
// allow it, and never asked for without their tap. It is kept nowhere but in the open page.
//
// Sellio's own apps can only ask in a build that declares the permission. Such a build carries Capacitor's Geolocation
// plugin (since 30 Dec 2026; scripts/app-update.mjs, SAME_NATIVE), so where that is missing nothing offers to look.
const PLUGIN = 'Geolocation';
export function canLocate(browser = typeof window !== 'undefined' ? window : undefined) {
  if (!browser) return false;
  if (!isCapacitorApp(browser)) return !!browser.navigator?.geolocation && browser.isSecureContext !== false;
  try { return browser.Capacitor.isPluginAvailable?.(PLUGIN) === true; } catch { return false; }
}

// The app's plugin, asked the way a browser is. (Its code is for the apps alone, so it is fetched there. The plugin
// answers to any name, "then" too, so it travels in a box.) 0003 is its word for a "no"; 0007, 0009, 0016 and 0017 say
// that the phone's location is turned off (it has asked to turn it on); the rest is "not just now".
let loading = null;
const phone = () => (loading ||= import('@capacitor/core').then(({ registerPlugin }) => ({ plugin: registerPlugin(PLUGIN) })));
const failure = (e) => { const code = String(e?.code || ''); return { code: /GLOC-0003$/.test(code) ? 1 : 2, off: /GLOC-00(07|09|16|17)$/.test(code), message: String(e?.message || '') }; };
// Android has two answers to give, the exact place and roughly where, and asks once more at every look for the exact one
// while only the rough one is allowed. So Sellio asks once, for both, and from then on looks as closely as they let it.
const allowed = (is) => [is?.location, is?.coarseLocation].includes('granted');
async function asLetIn({ plugin }, options) {
  let is;
  try { is = await plugin.checkPermissions(); if (!allowed(is)) is = await plugin.requestPermissions({ permissions: ['location'] }); } catch {
    return { plugin, options: { ...options, enableHighAccuracy: true } }; // (the phone's location is off: it won't say what is allowed, but looking offers to turn it on)
  }
  if (!allowed(is)) throw { code: 'OS-PLUG-GLOC-0003', message: 'Not allowed.' };
  return { plugin, options: { ...options, enableHighAccuracy: options.enableHighAccuracy && is.location === 'granted' } };
}
const inApp = {
  getCurrentPosition(found, failed, wanted) { phone().then((box) => asLetIn(box, wanted)).then(({ plugin, options }) => plugin.getCurrentPosition(options)).then(found, (e) => failed?.(failure(e))); },
  // (left to itself, Android's says where they are once every `timeout`, and stops for good when the first answer takes longer)
  watchPosition(found, failed, wanted) {
    return phone().then((box) => asLetIn(box, wanted)).then(({ plugin, options }) => plugin.watchPosition({ ...options, timeout: 120000, interval: 6000 }, (position, e) => { if (position) found(position); else if (e) failed?.(failure(e)); }))
      .catch((e) => { failed?.(failure(e)); return null; });
  },
  clearWatch(id) { Promise.all([phone(), id]).then(([{ plugin }, was]) => (was ? plugin.clearWatch({ id: was }) : null)).catch(() => { /* it had stopped */ }); },
};
const eyes = () => (isCapacitorApp() ? inApp : navigator.geolocation);

// 'granted' (allowed before), 'prompt' (it would ask), 'denied', or 'prompt' where the browser can't say.
export async function locationPermission() {
  try {
    if (!isCapacitorApp()) return (await navigator.permissions.query({ name: 'geolocation' })).state;
    const is = await (await phone()).plugin.checkPermissions();
    return allowed(is) ? 'granted' : is.location === 'denied' ? 'denied' : 'prompt';
  } catch { return 'prompt'; }
}

const KEEP_MS = 15 * 60 * 1000;
let last = null; // { you, time }: back on Home, the map is at the same place at once
const recent = () => (last && Date.now() - last.time < KEEP_MS ? last.you : null);
/** Where they were a moment ago, if this visit has looked: [lng, lat] or null. */
export const lastSeen = () => recent()?.at || null;
/** Where this phone is now, once, as exactly as it can tell: { at: [lng, lat], within (metres) }. Fails with a code of 1 when it isn't allowed, and with `off` when the phone's location is turned off. */
export const hereNow = () => new Promise((done, failed) => {
  const found = (p) => done({ at: [p.coords.longitude, p.coords.latitude], within: p.coords.accuracy || 0 });
  // (indoors the exact answer may not come; the nearest masts and Wi-Fi then do)
  eyes().getCurrentPosition(found, (error) => {
    if (error?.code === 1 || error?.off) failed(error); else eyes().getCurrentPosition(found, failed, { enableHighAccuracy: false, timeout: 6000, maximumAge: 5 * 60 * 1000 });
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 });
});
const metresApart = (a, b) => { const k = Math.PI / 180, x = (b[0] - a[0]) * k * Math.cos(((a[1] + b[1]) / 2) * k), y = (b[1] - a[1]) * k; return Math.hypot(x, y) * 6371008; };

/**
 * active: whether to follow them now (not while the map is covered; never while Sellio is out of sight). Gives
 * { can, you, state, ask }:
 * you: { at: [lng, lat], heading (degrees, or null), accuracy (metres) } or null; state: 'off' | 'asking' |
 * 'on' | 'denied' | 'failed'; ask(): look now, asking for leave if need be, and say how it went ('off': the phone's
 * location is turned off).
 */
export function useWhereabouts({ active = true } = {}) {
  const [can] = useState(() => canLocate());
  const [you, setYou] = useState(recent);
  const [state, setState] = useState(() => (recent() ? 'on' : 'off'));
  const now = useRef(you);
  const take = useCallback((position) => {
    const { latitude, longitude, heading, accuracy, speed } = position.coords;
    // (a phone lying still gives no direction, or a made-up one)
    const next = { at: [Number(longitude.toFixed(6)), Number(latitude.toFixed(6))], heading: Number.isFinite(heading) && speed > 0.4 ? Math.round(heading) : null, accuracy: Math.round(accuracy || 0) };
    const was = now.current;
    if (was && metresApart(was.at, next.at) < 8 && Math.abs((was.heading ?? -999) - (next.heading ?? -999)) < 20) { last = { you: was, time: Date.now() }; return; }
    now.current = next; last = { you: next, time: Date.now() };
    setYou(next);
  }, []);
  const ask = useCallback(() => new Promise((done) => {
    if (!can) { done('cannot'); return; }
    setState((s) => (s === 'on' ? s : 'asking'));
    const failed = (error) => { const how = error?.code === 1 ? 'denied' : 'failed'; setState((s) => (s === 'on' ? s : how)); done(error?.off ? 'off' : how); };
    const found = (position) => { take(position); setState('on'); done('on'); };
    // the quick answer first (the nearest masts and Wi-Fi); following them then brings the exact one
    eyes().getCurrentPosition(found, (error) => {
      if (error?.code === 1 || error?.off) { failed(error); return; }
      eyes().getCurrentPosition(found, failed, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
    }, { enableHighAccuracy: false, timeout: 6000, maximumAge: 5 * 60 * 1000 });
  }), [can, take]);
  // allowed before: no need for a tap
  useEffect(() => {
    if (!can || now.current) return undefined;
    let gone = false;
    locationPermission().then((s) => { if (!gone && s === 'granted') ask(); });
    return () => { gone = true; };
  }, [can, ask]);
  // (a browser stops by itself for a page nobody sees; the apps' plugin would go on)
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    if (!isCapacitorApp()) return undefined;
    const turn = () => setSeen(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', turn);
    return () => document.removeEventListener('visibilitychange', turn);
  }, []);
  useEffect(() => {
    if (state !== 'on' || !active || !seen || !can) return undefined;
    const id = eyes().watchPosition(take, () => { /* the last place stands */ }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
    return () => eyes().clearWatch(id);
  }, [state, active, seen, can, take]);
  return { can, you, state, ask };
}
export const _forgetWhereabouts = () => { last = null; };
