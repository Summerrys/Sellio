import { useCallback, useEffect, useRef, useState } from 'react';
import { isCapacitorApp } from '@/lib/nativeApp';

// Where the person is, for Home's map (src/home): from their browser or phone, once they allow it, and
// never asked for without their tap. It is kept nowhere but in the open page.
//
// Sellio's own apps can only ask in a build that declares the permission. Such a build carries Capacitor's
// Geolocation plugin, so where that is missing nothing offers to look.
export function canLocate(browser = typeof window !== 'undefined' ? window : undefined) {
  if (!browser?.navigator?.geolocation) return false;
  if (!isCapacitorApp(browser)) return browser.isSecureContext !== false;
  try { return browser.Capacitor.isPluginAvailable?.('Geolocation') === true; } catch { return false; }
}

// 'granted' (allowed before), 'prompt' (it would ask), 'denied', or 'prompt' where the browser can't say.
export async function locationPermission() {
  try { return (await navigator.permissions.query({ name: 'geolocation' })).state; } catch { return 'prompt'; }
}

const KEEP_MS = 15 * 60 * 1000;
let last = null; // { you, time }: back on Home, the map is at the same place at once
const recent = () => (last && Date.now() - last.time < KEEP_MS ? last.you : null);
/** Where they were a moment ago, if this visit has looked: [lng, lat] or null. */
export const lastSeen = () => recent()?.at || null;
/** Where this phone is now, once, as exactly as it can tell: { at: [lng, lat], within (metres) }. Fails with a code of 1 when it isn't allowed. */
export const hereNow = () => new Promise((done, failed) => {
  const found = (p) => done({ at: [p.coords.longitude, p.coords.latitude], within: p.coords.accuracy || 0 });
  // (indoors the exact answer may not come; the nearest masts and Wi-Fi then do)
  navigator.geolocation.getCurrentPosition(found, (error) => {
    if (error?.code === 1) failed(error); else navigator.geolocation.getCurrentPosition(found, failed, { enableHighAccuracy: false, timeout: 6000, maximumAge: 5 * 60 * 1000 });
  }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 });
});
const metresApart = (a, b) => { const k = Math.PI / 180, x = (b[0] - a[0]) * k * Math.cos(((a[1] + b[1]) / 2) * k), y = (b[1] - a[1]) * k; return Math.hypot(x, y) * 6371008; };

/**
 * active: whether to follow them now (not while the map is covered). Gives { can, you, state, ask }:
 * you: { at: [lng, lat], heading (degrees, or null), accuracy (metres) } or null; state: 'off' | 'asking' |
 * 'on' | 'denied' | 'failed'; ask(): look now, asking for leave if need be, and say how it went.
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
    const failed = (error) => { const how = error?.code === 1 ? 'denied' : 'failed'; setState((s) => (s === 'on' ? s : how)); done(how); };
    const found = (position) => { take(position); setState('on'); done('on'); };
    // the quick answer first (the nearest masts and Wi-Fi); following them then brings the exact one
    navigator.geolocation.getCurrentPosition(found, (error) => {
      if (error?.code === 1) { failed(error); return; }
      navigator.geolocation.getCurrentPosition(found, failed, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
    }, { enableHighAccuracy: false, timeout: 6000, maximumAge: 5 * 60 * 1000 });
  }), [can, take]);
  // allowed before: no need for a tap
  useEffect(() => {
    if (!can || now.current) return undefined;
    let gone = false;
    locationPermission().then((s) => { if (!gone && s === 'granted') ask(); });
    return () => { gone = true; };
  }, [can, ask]);
  useEffect(() => {
    if (state !== 'on' || !active || !can) return undefined;
    const id = navigator.geolocation.watchPosition(take, () => { /* the last place stands */ }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [state, active, can, take]);
  return { can, you, state, ask };
}
export const _forgetWhereabouts = () => { last = null; };
