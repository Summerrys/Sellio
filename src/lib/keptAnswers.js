import { useCallback, useState, useSyncExternalStore } from 'react';
import { loadSnapshot, saveSnapshot } from '@/lib/offlineStore';

// What a page showed the last time it was open, for the next time it opens (Alvin, 2 Dec 2026:
// Me and the pages under it looked as if they were loading every time, Me's rows coming in one
// by one and pushing the page down). A page starts from its last answer and loads a fresh one
// behind it as before, so opening it again shows it whole at once, and a fresh answer that
// fails leaves the last one on screen.
//
// Answers are kept while the app is open, for the person they belong to (owner: app_users.id).
// With { phone: true } they're also kept on the phone (lib/offlineStore.js), so they're there
// when the app opens again; those copies go when someone else signs in, or nobody
// (OfflineKeeper).
//
// Without an owner (or a key), useKept is a page's own state, as before: nothing is kept.

const answers = new Map(); // `${owner}|${key}` → the answer
const looked = new Set(); // the ones whose phone copy has been looked for
const asked = new Set(); // onceThisSession's
const listeners = new Set();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
const PHONE = 'kept:';
const idFor = (owner, key) => (owner && key ? `${owner}|${key}` : null);
const same = (a, b) => {
  if (Object.is(a, b)) return true;
  try { return JSON.stringify(a) === JSON.stringify(b); } catch { return false; }
};

function read(owner, key, phone) {
  const id = idFor(owner, key);
  if (!id) return undefined;
  if (answers.has(id)) return answers.get(id);
  if (phone && !looked.has(id)) {
    looked.add(id);
    const copy = loadSnapshot(PHONE + key, owner);
    if (copy) {
      answers.set(id, copy.data);
      return copy.data;
    }
  }
  return undefined;
}

// The last answer kept for owner under key, or undefined.
export function keptAnswer(owner, key, { phone = false } = {}) {
  return read(owner, key, phone);
}

// Keeps value (or what next(last answer) gives) for owner under key.
export function keepAnswer(owner, key, next, { phone = false } = {}) {
  const id = idFor(owner, key);
  if (!id) return;
  const value = typeof next === 'function' ? next(read(owner, key, phone)) : next;
  // The same answer again (most fresh ones): nothing changes on screen or on the phone.
  if (value === undefined || (answers.has(id) && same(answers.get(id), value))) return;
  answers.set(id, value);
  looked.add(id);
  if (phone) saveSnapshot(PHONE + key, value, owner);
  tell();
}

// True the first time it's asked about id since the app opened (a check made once per visit
// to the app, not on every page); false after. forgetKeptAnswers starts it over.
export function onceThisSession(id) {
  if (asked.has(id)) return false;
  asked.add(id);
  return true;
}
// That check couldn't be made (offline): it's made again next time.
export function askAgain(id) {
  asked.delete(id);
}

// Drops key's answer, whoever it's kept for (what it says changed elsewhere, say a like on an
// item's page): the page then loads a fresh one before showing it, rather than show the old one
// first. While the app is open only (not for keys kept on the phone).
export function dropKept(key) {
  let dropped = false;
  for (const id of [...answers.keys()]) {
    if (id.endsWith(`|${key}`)) { answers.delete(id); dropped = true; }
  }
  if (dropped) tell();
}

// My likes' list as it was last shown (components/explore/ExploreLikes.jsx): a like made elsewhere drops it (lib/likes.js),
// and so does blocking a seller (lib/sellerBlocks.js).
export const MY_LIKES_KEPT = 'likes';

// Everything kept while the app is open (the phone's copies stay: they belong to their owner).
export function forgetKeptAnswers() {
  answers.clear();
  looked.clear();
  asked.clear();
  tell();
}

// [answer, keep] for owner under key: like useState, but the answer is there again the next
// time a page asks for it, on every screen that shows it.
export function useKept(owner, key, { phone = false } = {}) {
  const id = idFor(owner, key);
  const kept = useSyncExternalStore(subscribe, () => read(owner, key, phone), () => undefined);
  const [own, setOwn] = useState(undefined);
  const keep = useCallback((next) => {
    if (id) keepAnswer(owner, key, next, { phone });
    else setOwn((last) => (typeof next === 'function' ? next(last) : next));
  }, [id, owner, key, phone]);
  return [id ? kept : own, keep];
}
