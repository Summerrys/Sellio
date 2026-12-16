// Moving people from the first Android app to SELLIO PTE. LTD.'s own (Alvin, 16 Dec 2026). The first
// app (com.base6985959ce9aaceadb8b7cc41.app, kept from Base44's build) and the new one
// (sg.sellio.app) are built from the same code and take the same live updates, so "Sellio has a
// new app" (components/feedback/NewAppPrompt.jsx) asks only where the phone says it's the first
// app. It asks once a day ("Later"), or 3 days after "Get the new app" (to delete this one), at a
// calm moment. While it asks, the first app doesn't ask for a rating on its own Google Play page.
//
// On since 16 Dec 2026 (NEW_APP_MOVE_ON): the new app's Google Play page is public, it was tried on
// phones, and "Sellio has a new app" went to every account that can take email (40 of 44, 8:07 pm;
// supabase/functions/new-app-email). Set it back to false to stop asking.
import { appPlatform } from '@/lib/nativeApp';
import { PLAY_PACKAGES, playListingFor } from '@/lib/appFeedback';

export const NEW_APP_MOVE_ON = true;
export const [FIRST_APP_ID, NEW_APP_ID] = PLAY_PACKAGES;
export const NEW_APP_LISTING = playListingFor(NEW_APP_ID);

const ASK_AFTER = 'sellio.newApp.askAfter';
export const LATER_MS = 20 * 60 * 60 * 1000; // "Later" (or closed): the next day
export const GOT_IT_MS = 3 * 24 * 60 * 60 * 1000; // "Get the new app": in 3 days, to delete this one

// Whether this is the first Android app (its package name, from the phone).
export async function inFirstApp() {
  if (appPlatform() !== 'android') return false;
  try {
    const { App } = await import('@capacitor/app');
    return (await App.getInfo())?.id === FIRST_APP_ID;
  } catch {
    return false;
  }
}

export function askAfter() {
  try {
    return Number(localStorage.getItem(ASK_AFTER)) || 0;
  } catch {
    return 0;
  }
}

export function snoozeMove(ms, now = Date.now()) {
  try {
    localStorage.setItem(ASK_AFTER, String(now + ms));
  } catch {
    // Private storage off: it may ask again next time Sellio opens.
  }
}

// Ask now? The move is on, the time has come, and this is the first app.
export async function askToMoveNow({ on = NEW_APP_MOVE_ON, now = Date.now() } = {}) {
  return Boolean(on) && now >= askAfter() && (await inFirstApp());
}
