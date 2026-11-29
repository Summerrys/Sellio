import { N_, appT } from './appText';
// Account-first sign-up (Join → Account → free shop or business plan).
// Plain functions with no imports, so they can be tested without a browser.

// Same accounts as Auth.jsx and complete-onboarding (owner test accounts).
export const BYPASS_EMAILS = ['alvin.leeyq@gmail.com', 'alvin_y_q_lee@ite.edu.sg'];

// Same rules as Auth.jsx, lib/countries.js and the database (complete_account_setup).
// Indonesia (12 Nov 2026): mobiles start with 8 after +62 (a leading 0 is dropped).
export const PHONE_COUNTRIES = [
  { code: '+65', flag: '🇸🇬', name: 'SG', placeholder: '91234567', pattern: /^[89]\d{7}$/, hint: N_('8 digits, starting with 8 or 9') },
  { code: '+60', flag: '🇲🇾', name: 'MY', placeholder: '112345678', pattern: /^1\d{8,9}$/, hint: N_('9–10 digits, starting with 1') },
  { code: '+62', flag: '🇮🇩', name: 'ID', placeholder: '81234567890', pattern: /^8[1-9]\d{7,10}$/, hint: N_('9–12 digits, starting with 8') },
];

// The phone code to start with for a country (lib/countries.js names), else Singapore's.
const COUNTRY_PHONE = { Singapore: '+65', Malaysia: '+60', Indonesia: '+62' };
export function phoneCountryFor(countryName) {
  return PHONE_COUNTRIES.find((c) => c.code === COUNTRY_PHONE[countryName]) || PHONE_COUNTRIES[0];
}

// "+6591234567", or null when the number doesn't fit the country.
export function fullPhone(country, local) {
  if (!country || typeof local !== 'string') return null;
  const digits = local.replace(/[\s-]/g, '').replace(/^0+/, '');
  return country.pattern.test(digits) ? country.code + digits : null;
}

export function isEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

// Staff logins use a made-up address on this domain; nothing can be emailed there.
export function isStaffLoginEmail(value) {
  return typeof value === 'string' && value.trim().toLowerCase().endsWith('@sellio.app');
}

// Sellio's own web addresses. Both serve the same app. sellio.sg is the main address:
// shared links, QR codes and search engines use it. sellio.apptelier.sg still works
// (printed QR codes, older links), so it stays on this list and sign-in there works.
export const SELLIO_SITE = 'https://sellio.sg';
export const SELLIO_WEB_ORIGINS = [SELLIO_SITE, 'https://sellio.apptelier.sg'];

// Inside Sellio's Capacitor app (the page runs at https://localhost or capacitor://localhost,
// which no email can link to). A global read, so this file still needs no imports.
const inCapacitorApp = () => {
  try { return typeof window !== 'undefined' && window.Capacitor?.isNativePlatform?.() === true; }
  catch { return false; }
};

// Where emailed links and Google send people back to: the Sellio address they started
// on, so sign-in finishes in the same browser storage. Same rule as Auth.jsx. In Sellio's
// app it is Sellio's main address, whose sign-in links (/Auth, /Join) open in the app.
export function appBaseUrl(location, inApp = inCapacitorApp()) {
  if (inApp) return SELLIO_SITE;
  const host = location.hostname;
  if (host === 'localhost' || SELLIO_WEB_ORIGINS.includes(location.origin)) {
    return location.origin;
  }
  return SELLIO_SITE;
}

// Links a shop shares with its customers (store link, WhatsApp, QR code): customers should
// always see Sellio's main address, whichever Sellio address the shop is using. Test hosts keep
// their own address so links can be tried there.
export function publicSiteUrl(location) {
  if (SELLIO_WEB_ORIGINS.includes(location.origin)) {
    return SELLIO_SITE;
  }
  return appBaseUrl(location);
}

// What an emailed link left in the address bar:
//   ?token_hash=…&type=magiclink   (email templates that link straight to Sellio)
//   #access_token=…                (links that go through Supabase first)
//   ?error=… / #error=…            (expired or already used)
export function readEmailLink(search, hash) {
  const query = new URLSearchParams(search || '');
  const fragment = new URLSearchParams((hash || '').replace(/^#/, ''));
  const error = query.get('error') || fragment.get('error');
  return {
    tokenHash: query.get('token_hash'),
    type: query.get('type') || 'magiclink',
    hasAccessToken: fragment.has('access_token'),
    error,
    errorCode: query.get('error_code') || fragment.get('error_code'),
    errorDescription: query.get('error_description') || fragment.get('error_description'),
  };
}

// Email link types Join accepts with a token_hash (never "recovery": that one
// belongs to the reset-password screen on /Auth).
export const JOIN_LINK_TYPES = ['magiclink', 'email', 'signup', 'invite'];

// Supabase Auth refused a sign-in because the login is locked: a closed account (its deletion
// is pending). The same test as Google sign-in in the Android app (nativeGoogle.js).
export function isClosedLoginError(error) {
  return Boolean(error) && (error.code === 'user_banned' || /user is banned/i.test(String(error.message || '')));
}

// Supabase Auth doesn't know an emailed link's token: it has expired, was used, or a newer
// email to the same address replaced it (each new email replaces the one before).
export function isExpiredLinkError(error) {
  return Boolean(error) && (error.code === 'otp_expired' || /invalid or has expired/i.test(String(error.message || '')));
}

// "For security purposes, you can only request this after 13 seconds.": Supabase Auth emailed
// this address less than a minute ago, and sends no new email until then. The seconds left, or
// null for any other error (Supabase's "email rate limit exceeded" is a different limit: all of
// Sellio's emails in an hour).
export function emailResendWait(error) {
  const match = /only request this after (\d+) seconds?/i.exec(String(error?.message || ''));
  return match ? Number(match[1]) : null;
}

// Where a signed-in person goes next, from my_account_status().
//   dashboard: they already work in a store
//   staff:     a staff login (made-up email) without an active store
//   finish:    hasn't finished their account (name, phone, password)
//   account:   choose what to do (free shop, business plan, explore)
export function nextStepFor(status) {
  if (!status) return 'finish';
  if (status.store) return 'dashboard';
  if (status.placeholder_email) return 'staff';
  if (!status.setup_done && !status.business_invite) return 'finish';
  return 'account';
}

// Where an account without a shop goes after signing in: a paid business plan waiting goes on to
// its setup; anyone else gets the account page's three choices (Sell from home, Run my business,
// Explore and buy), every time (lib/startChoice.js; Alvin, 29 Nov 2026). As before, a store found
// after all goes to Explore, and an account status that can't be read leaves it to the setup page.
export function startPageWithoutShop(status, error) {
  const access = decideOnboardingAccess(status, error);
  if (access === 'allowed') return '/Onboarding';
  if (access === 'account') return '/Account';
  return '/explore';
}

// Onboarding (the paid business setup) is for accounts with a paid plan waiting.
// If the account status can't be read at all, keep today's behaviour and let the
// server decide (complete-onboarding refuses a store without a paid plan).
export function decideOnboardingAccess(status, error) {
  if (error) return error.hint === 'not_signed_in' ? 'signin' : 'allowed';
  if (!status) return 'allowed';
  if (status.store) return 'dashboard';
  if (BYPASS_EMAILS.includes(String(status.email || '').toLowerCase())) return 'allowed';
  if (status.business_invite) return 'allowed';
  return 'account';
}

// Stripe Payment Links: fill in (and lock) the account's email so the payment,
// and the business plan it unlocks, belong to this account.
export function paymentLinkFor(link, email) {
  if (!email) return link;
  const separator = link.includes('?') ? '&' : '?';
  return `${link}${separator}locked_prefilled_email=${encodeURIComponent(email)}`;
}

const MESSAGES = {
  not_signed_in: N_('Please sign in again.'),
  staff_account: N_('This is a staff login. Staff sign in with their phone number on the login page.'),
  email_link_required: N_('Please open the verification link we emailed you, then try again.'),
  name_invalid: N_('Please enter your name.'),
  phone_invalid: N_('Please enter a valid mobile number.'),
  phone_taken: N_('This phone number is already used by another Sellio account (it may be a staff login). Use a different number, or contact sellio@apptelier.sg.'),
  account_setup_required: N_('Please finish setting up your account first.'),
  store_exists: N_('This account already has a store. Sign in to manage it, or contact sellio@apptelier.sg to open another one.'),
  slug_unavailable: N_('We couldn’t create a web address for this name. Please try a different shop name.'),
};

// A friendly message for errors from the account functions and Supabase Auth.
export function accountErrorMessage(error) {
  if (!error) return '';
  if (error.hint && MESSAGES[error.hint]) return appT(MESSAGES[error.hint]);
  const text = String(error.message || '');
  if (error.name === 'GoogleSignInRefused') return appT(text); // lib/nativeGoogle.js: use phone or email instead
  if (error.code === '23505' && /phone/i.test(`${text} ${error.details || ''}`)) return appT(MESSAGES.phone_taken);
  if (/rate limit/i.test(text)) return appT('We’re sending a lot of emails right now. Please try again in a few minutes.');
  const wait = text.match(/after (\d+) seconds?/i);
  if (wait) return appT('Please wait {seconds} seconds before asking for another link.', { seconds: wait[1] });
  if (/password should be at least|weak password/i.test(text)) return appT('Please choose a longer password (at least 6 characters).');
  if (/Failed to fetch|NetworkError|Load failed/i.test(text)) return appT('Can’t reach Sellio. Check your connection and try again.');
  return text || appT('Something went wrong. Please try again.');
}
