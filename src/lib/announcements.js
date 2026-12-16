// Admin → Announcements (17 Dec 2026) and "Offers & news": the database's functions
// (supabase/migrations/20261216200934_announcements.sql) and what the pages work out from their answers.
// The admin page is English only (it's for Sellio's own team); the account panel's switch and the
// unsubscribe page are in the app's languages.
import { getSupabase } from '@/lib/supabaseClient';

async function rpc(name, args) {
  const supabase = await getSupabase();
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}

// Sellio's admins: how many each choice reaches, by audience and country.
export const announcementReach = () => rpc('announcement_reach');
// Sellio's admins: the latest 50, scheduled first.
export const announcementList = () => rpc('announcement_list');
// Sellio's admins: send now (sendAt null) or at sendAt; id: change one that's still scheduled.
export const announcementSend = ({ title, message, link, audience, countries, push, email, sendAt = null, id = null }) => rpc('announcement_send', {
  p_title: title, p_message: message, p_link: link || null, p_audience: audience, p_countries: countries,
  p_push: !!push, p_email: !!email, p_send_at: sendAt ? new Date(sendAt).toISOString() : null, p_id: id,
});
// Sellio's admins: the same, only to themselves, at once. {in_app, phone, email, to}
export const announcementTest = ({ title, message, link, push, email }) => rpc('announcement_test', {
  p_title: title, p_message: message, p_link: link || null, p_push: !!push, p_email: !!email,
});
export const announcementCancel = (id) => rpc('announcement_cancel', { p_id: id });

// The person signed in: Offers & news on (true) or off.
export const myOffers = () => rpc('my_offers');
export const setMyOffers = (on) => rpc('set_my_offers', { p_on: !!on });
// An email's unsubscribe link, signed in or not: {ok, on, email ("l…@gmail.com")} or {ok: false}.
export const offersByToken = (token, on = false) => rpc('offers_by_token', { p_token: token, p_on: !!on });

// A function that isn't there yet (the database part not added): PostgREST's PGRST202, or
// Postgres's 42883.
export const notThereYet = (error) => ['PGRST202', '42883'].includes(error?.code) || /could not find the function/i.test(error?.message || '');

export const AUDIENCES = [
  { key: 'everyone', label: 'Everyone' },
  { key: 'buyers', label: 'Buyers' },
  { key: 'home', label: 'Home sellers' },
  { key: 'business', label: 'Businesses' },
];
export const COUNTRIES = [
  { key: 'SG', label: 'Singapore' },
  { key: 'MY', label: 'Malaysia' },
  { key: 'ID', label: 'Indonesia' },
];
export const TITLE_MAX = 50;
export const MESSAGE_MAX = 150;

// The words as they're saved: one line, no spaces at the ends (as the database tidies them).
export const tidy = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

// From announcement_reach's groups: how many an audience in these countries reaches now.
export function reachOf(groups, audience, countries) {
  const out = { people: 0, phone: 0, inbox: 0, waiting: 0, off: 0 };
  for (const g of groups || []) {
    if (!countries.includes(g.country)) continue;
    if (audience !== 'everyone' && g.audience !== audience) continue;
    for (const key of Object.keys(out)) out[key] += Number(g[key]) || 0;
  }
  return out;
}

// "Everyone in Singapore and Malaysia"; the 16 Dec alert: "Everyone with phone alerts on".
export function audienceLine(audience, countries = []) {
  if (audience === 'alerts') return 'Everyone with phone alerts on';
  const who = AUDIENCES.find((a) => a.key === audience)?.label || 'Everyone';
  const where = COUNTRIES.filter((c) => countries.includes(c.key)).map((c) => c.label);
  if (!where.length) return who;
  const list = where.length > 1 ? `${where.slice(0, -1).join(', ')} and ${where.at(-1)}` : where[0];
  return `${who} in ${list}`;
}

// The pages an announcement can open.
export const LINKS = [
  { key: 'explore', path: '/explore', label: 'Explore', detail: 'Shops and items near them' },
  { key: 'start', path: '/Account', label: 'Start selling', detail: 'Open a free shop or run a business' },
];

// A link pasted in: Sellio's own address or a page's path ("sellio.sg/store/kopi", "https://
// www.sellio.sg/listing/12", "/explore") as the path it opens, or null for anywhere else.
export function sellioPath(text) {
  let value = String(text ?? '').trim();
  if (!value) return null;
  if (!value.startsWith('/')) {
    if (!/^(https?:\/\/)?(www\.)?sellio\.sg(\/|\?|#|$)/i.test(value)) return null;
    try {
      const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      value = url.pathname + url.search + url.hash;
    } catch {
      return null;
    }
  }
  if (value.startsWith('//') || value.includes('\\') || /\s/.test(value) || value.length > 300) return null;
  return value;
}

// What the "Opens" row says for a link.
export function linkLabel(link) {
  if (!link) return 'Notifications';
  const known = LINKS.find((l) => l.path === link);
  return known ? known.label : `sellio.sg${link}`;
}

const SG = 'Asia/Singapore';
// Singapore's hour of a moment (0-23).
const sgHour = (date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: SG, hour: 'numeric', hourCycle: 'h23' }).format(date));
// Between 10 pm and 9 am in Singapore: an announcement then waits until 9 am.
export const inQuietHours = (date = new Date()) => {
  const hour = sgHour(new Date(date));
  return hour >= 22 || hour < 9;
};

// "Fri 19 Dec, 10:00 am" (Singapore time).
export function formatWhen(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: SG, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hourCycle: 'h12',
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.weekday} ${parts.day} ${parts.month}, ${parts.hour}:${parts.minute} ${String(parts.dayPeriod || '').toLowerCase()}`.trim();
}

// A datetime-local input's value for a moment, in Singapore time ("2026-12-19T10:00").
export function sgInputValue(value) {
  const date = new Date(value);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: SG, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// The moment a datetime-local value means, read as Singapore time (UTC+8, no daylight saving).
export function fromSgInput(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(String(text ?? ''));
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  return new Date(Date.UTC(y, mo - 1, d, h - 8, mi));
}
