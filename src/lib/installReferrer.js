import { keepReferral, referralCode, referralCodeInfo } from '@/lib/referral';

// Installed from Google Play through an invite (Alvin, 3 Dec 2026, choice 1): the invite page's
// "Get it on Google Play" passes referrer=ref%3DCODE, which Play hands to the app on its first
// opens (the Install Referrer API, kept by Play for 90 days). The app keeps that code as a
// sellio.sg/r/CODE visit does (lib/referral.js), so the shop opened here carries it. Android only
// (capacitorApp.js; an iPhone has nothing like it). Read once per install: again on the next
// start only when Play or Sellio couldn't be reached.
const READ_KEY = 'sellio.installReferrer.read';

function markRead() {
  try { localStorage.setItem(READ_KEY, '1'); } catch { /* read again next start */ }
}

// plugin: the Install Referrer plugin (a stand-in in tests). The kept invite, or null.
export async function keepInstallReferral(plugin) {
  try { if (localStorage.getItem(READ_KEY) === '1') return null; } catch { return null; }
  let referrer = '';
  try {
    const installReferrer = plugin || (await import('@capgo/capacitor-install-referrer')).InstallReferrer;
    referrer = (await installReferrer.getReferrer())?.referrer || '';
  } catch {
    return null;
  }
  const code = referralCode(new URLSearchParams(referrer).get('ref'));
  if (!code) { markRead(); return null; } // installed some other way
  let info;
  try { info = await referralCodeInfo(code); } catch { return null; }
  markRead();
  if (!info?.found) return null; // a code that no longer works (paused or closed)
  keepReferral(info);
  return info;
}
