import { N_ } from './appText.js'; // with .js: Node's own tests load this file as it is
const currentWindow = () => (typeof window !== 'undefined' ? window : undefined);

// Sellio's own app (Capacitor), on Android and iOS. It carries its own copy of the website
// and runs it at https://localhost (Android) or capacitor://localhost (iOS).
export function isCapacitorApp(browser = currentWindow()) {
  try {
    return !!browser && browser.Capacitor?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

// 'android' or 'ios' inside Sellio's app; '' anywhere else.
export function appPlatform(browser = currentWindow()) {
  if (!isCapacitorApp(browser)) return '';
  try {
    const platform = browser.Capacitor.getPlatform?.();
    return platform === 'android' || platform === 'ios' ? platform : '';
  } catch {
    return '';
  }
}

// Sellio's app, Android or iPhone. A browser, or Sellio added to a home screen, is not an app.
export function isNativeApp(browser = currentWindow()) {
  return isCapacitorApp(browser);
}

// Where Sellio sells its plans: the plan cards, the upgrade wall, Pay invoice and Billing.
// Everywhere: the website, since 9 Nov 2026 the Android app again (Alvin: "revert back to that
// upgrade wall", accepting that Google Play doesn't allow a payment link out of an app for
// Singapore and Malaysia yet: "we will handle what google rejects later on"), and since 10 Nov
// 2026 the iPhone app too ("Apple users also put that in anyway"; Apple's review rejects a link
// out to pay for a subscription outside the US). In the apps the Stripe pages open in the phone's
// browser (openOutside). Where it returns false, the app shows the plan and PLANS_ON_WEBSITE:
// for the iPhone app only, return appPlatform(browser) !== 'ios'; for both apps,
// return !isNativeApp(browser).
export function sellsPlans(browser = currentWindow()) {
  return true;
}
// Marked for translation (lib/appText.js): a screen shows it as t(PLANS_ON_WEBSITE).
export const PLANS_ON_WEBSITE = N_('Plans are managed on the Sellio website');

// A link to another app or website (WhatsApp, say). A browser opens it in a new tab. In
// Sellio's apps the page goes to it in place: the app hands any address outside Sellio to
// the phone, which opens WhatsApp or the browser. An app's web view has no tabs.
export function outsideLinkProps(href) {
  return isNativeApp() ? { href } : { href, target: '_blank', rel: 'noopener noreferrer' };
}

export function openOutside(href) {
  if (isNativeApp()) window.location.href = href;
  else window.open(href, '_blank');
}

// An outside page that opens once something started by the tap has finished (Sellio records a
// referral code, then Stripe's page opens). A browser opens a new tab only straight from a tap,
// so the tab opens now, empty: go(href) sends it there, cancel() closes it. Where the tab was
// refused, go() goes there in this one. In Sellio's apps nothing opens until go().
export function openOutsideSoon() {
  const tab = isNativeApp() ? null : window.open('', '_blank');
  return {
    go(href) {
      if (isNativeApp()) openOutside(href);
      else if (tab && !tab.closed) tab.location.href = href;
      else window.location.assign(href);
    },
    cancel() {
      try { tab?.close(); } catch { /* already gone */ }
    },
  };
}

// A place to open in a map (an address, or an area like "Tampines"). Sellio's Android app
// hands geo: links straight to the phone, which opens its Maps app (no "Open External
// Link?" box); the iPhone app opens Apple Maps' address, which iOS gives to the Maps app; a
// browser opens Google Maps in a new tab.
export function mapLinkProps(place) {
  const query = encodeURIComponent(String(place || '').trim());
  if (appPlatform() === 'ios') return { href: `https://maps.apple.com/?q=${query}` };
  return isNativeApp()
    ? { href: `geo:0,0?q=${query}` }
    : { href: `https://www.google.com/maps/search/?api=1&query=${query}`, target: '_blank', rel: 'noopener noreferrer' };
}

// The way to a spot on the map ([longitude, latitude]): the phone's Maps app from Sellio's Android app
// (its pin has the name) or the iPhone's, a browser's Google Maps in a new tab.
export function directionsLink({ name, at: [lng, lat] }) {
  const spot = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  if (appPlatform() === 'ios') return `https://maps.apple.com/?daddr=${spot}&q=${encodeURIComponent(name || '')}`;
  if (isNativeApp()) return `geo:${spot}?q=${spot}(${encodeURIComponent(name || '')})`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(spot)}`;
}

// An address as a map should look it up: the shop's country is added when the address
// doesn't name it already, so "Blk 9 Sample Road" isn't found in another country.
export function placeWithCountry(address, country) {
  const place = String(address || '').trim();
  const land = String(country || '').trim();
  if (!place || !land || place.toLowerCase().includes(land.toLowerCase())) return place;
  return `${place}, ${land}`;
}
