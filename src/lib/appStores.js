import { PLAY_LISTING } from '@/lib/appFeedback';

// The invite page's "Get the Sellio app" (pages/ReferralInvite.jsx; Alvin, 3 Dec 2026, choice A
// with option 1): Google Play, with the invite's code passed along (lib/installReferrer.js reads
// it on the app's first open). It needs a Play version that reads the code: with an older one,
// someone installing from Play would lose it. On since 3 Dec 2026, when Google Play version 283
// (the first with the Install Referrer plugin, @capgo/capacitor-install-referrer) was live.
// Turn it off again if Play ever serves a version without that plugin. The iPhone app isn't on
// the App Store yet: iPhones get the browser's sign-up only.
export const PLAY_CARRIES_INVITE = true;

export const playStoreLink = (code) => (code ? `${PLAY_LISTING}&referrer=${encodeURIComponent(`ref=${code}`)}` : PLAY_LISTING);

// An Android phone or tablet in a browser (Sellio's own app has nothing to get).
export function androidBrowser(userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '') {
  return /Android/i.test(userAgent || '');
}
