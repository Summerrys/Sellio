// The app's start: one Sellio splash from the moment Sellio's code decides it is in the app
// until the first screen is ready. It stays at least minimumMs(), keeps covering while any loader
// is up (and across the reload on the way to the Dashboard), and never longer than MAX_MS. A
// website in a browser tab never starts it. index.html uses the same sessionStorage entry: it
// starts the launch itself when the app opens at "/" (so the splash is up from the first paint),
// and shows the splash before the code loads after a reload. Keep the key, MAX_MS and the app
// test in step with it. Sellio added to a home screen gets the same splash: index.html starts
// the launch on the first page of each of its sessions.
import { isCapacitorApp } from './nativeApp';

export const LAUNCH_KEY = 'sellio-launch';
export const MIN_MS = 0; // websites and Sellio added to a home screen
// Sellio's own app loads its pages from the phone in a fraction of a second, so the splash
// stays up at least this long: one round of its three dots, instead of a flash.
export const APP_MIN_MS = 1500;
export const MAX_MS = 10000;
export const minimumMs = (browser) => (isCapacitorApp(browser) ? APP_MIN_MS : MIN_MS);
export const SETTLE_MS = 300; // a page swapping one loader for the next stays covered

const listeners = new Set();
let snapshot = null;
let loaders = 0;
let lastBusy = 0;

const notify = () => listeners.forEach((fn) => fn());

export function readLaunch(storage = globalThis.sessionStorage, now = Date.now()) {
  try {
    const value = JSON.parse(storage.getItem(LAUNCH_KEY) || 'null');
    if (!value || value.done || !Number.isFinite(value.start)) return null;
    const age = now - value.start;
    return age >= 0 && age < MAX_MS ? value : null;
  } catch { return null; }
}

// Called when the app (not a website) opens at its start page or comes back from
// Google sign-in; keeps a launch that index.html already started.
export function startLaunch(storage = globalThis.sessionStorage, now = Date.now()) {
  if (readLaunch(storage, now)) return; // already running (e.g. a second render)
  try { storage.setItem(LAUNCH_KEY, JSON.stringify({ start: now, done: false })); } catch { return; }
  lastBusy = now;
  snapshot = null;
  notify();
}

export function finishLaunch(storage = globalThis.sessionStorage) {
  try {
    const value = JSON.parse(storage.getItem(LAUNCH_KEY) || 'null');
    if (value && !value.done) storage.setItem(LAUNCH_KEY, JSON.stringify({ ...value, done: true }));
  } catch { /* storage unavailable: nothing to finish */ }
  snapshot = null;
  notify();
}

// For useSyncExternalStore: the current launch (or null), stable between changes.
export function subscribeLaunch(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function getLaunchSnapshot() {
  const value = readLaunch();
  const key = value ? value.start : null;
  if (!snapshot || snapshot.key !== key) snapshot = { key, value };
  return snapshot.value;
}

// Every full-screen loader holds the splash while it is mounted.
export function holdLaunch(now = Date.now()) {
  loaders += 1;
  lastBusy = now;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    loaders -= 1;
    lastBusy = Date.now();
  };
}

// Whether the splash can go: shown long enough, and no loader for SETTLE_MS.
export function launchCanEnd(launch, now = Date.now()) {
  if (!launch) return true;
  const age = now - launch.start;
  if (age >= MAX_MS) return true;
  if (age < minimumMs()) return false;
  if (loaders > 0) return false;
  return now - Math.max(lastBusy, launch.start) >= SETTLE_MS;
}

// Resolves when the splash starts to go; at once where there is none (a website, or a page opened
// later). For a page that has something to show as it does (components/world/WorldHome.jsx).
export function launchOver() {
  return new Promise((done) => {
    if (!getLaunchSnapshot()) { done(); return; }
    const stop = subscribeLaunch(() => { if (!getLaunchSnapshot()) { stop(); done(); } });
  });
}

// Tests only.
export function _resetLaunchForTests() { loaders = 0; lastBusy = 0; snapshot = null; listeners.clear(); }
