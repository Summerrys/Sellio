// Is a shop open right now, going by its posted hours (business_hours rows:
// day_of_week, open_time / close_time as "HH:MM" 24-hour, is_closed)?
//
// A closing time at or before the opening time runs past midnight:
//   13:00 – 00:00 is open from 1 PM until midnight;
//   18:00 – 02:00 is open from 6 PM until 2 AM, and the hours after midnight
//   count under the day it opened (Friday 18:00 – 02:00 is still open at
//   1 AM on Saturday, even if Saturday itself is closed).
// The same opening and closing time means open all day.
//
// Pure (no component state), so the storefront's first load, its 30-second
// re-check and its Realtime handler all share it, and the tests can call it
// with a fixed clock.

export const STORE_DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// "13:00" -> 780, "00:00" -> 0, "24:00" -> 1440; anything else -> null.
export function minutesOfDay(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return null;
  return hours * 60 + minutes;
}

// A day's posted hours in minutes, or null when the day is missing, closed or has no usable times.
function postedHours(row) {
  if (!row || row.is_closed) return null;
  const open = minutesOfDay(row.open_time);
  const close = minutesOfDay(row.close_time);
  if (open == null || close == null) return null;
  return { open, close };
}

export function computeStoreOpenState(hoursData, now = new Date()) {
  if (!hoursData?.length) return { todayHours: null, isOpen: true };
  const day = now.getDay();
  const today = hoursData.find((h) => h.day_of_week === STORE_DAYS[day]);
  if (!today) return { todayHours: null, isOpen: true };
  const minutes = now.getHours() * 60 + now.getMinutes();

  // Still inside last night's hours that ran past midnight.
  const lastNight = postedHours(hoursData.find((h) => h.day_of_week === STORE_DAYS[(day + 6) % 7]));
  if (lastNight && lastNight.close < lastNight.open && minutes < lastNight.close) {
    return { todayHours: today, isOpen: true };
  }

  if (today.is_closed) return { todayHours: today, isOpen: false };
  const hours = postedHours(today);
  // No usable times: treated as no hours posted, as before.
  if (!hours) return { todayHours: today, isOpen: true };

  let isOpen;
  if (hours.close === hours.open) isOpen = true;
  else if (hours.close > hours.open) isOpen = minutes >= hours.open && minutes < hours.close;
  else isOpen = minutes >= hours.open; // runs past midnight: open until the day ends (after midnight is handled above)
  return { todayHours: today, isOpen };
}

// "09:00" as a language writes a time: 9AM (English, as the store page always has it), 上午9:00,
// 9:00 PG, 09.00.
function clockText(value, locale) {
  const minutes = minutesOfDay(value);
  if (minutes == null) return '';
  const hour = Math.floor(minutes / 60) % 24;
  const minute = minutes % 60;
  if (locale.startsWith('en')) {
    return `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''}${hour >= 12 ? 'PM' : 'AM'}`;
  }
  return new Date(Date.UTC(2026, 0, 5, hour, minute))
    .toLocaleTimeString(locale, { hour: locale.startsWith('id') ? '2-digit' : 'numeric', minute: '2-digit', timeZone: 'UTC' });
}

// The week a closed shop shows, days with the same hours said once:
// "Open Mon – Fri, 9AM – 5:30PM · Open Sat, 9AM – 1PM". A closed day breaks the run: open every day
// but Wednesday is "Mon – Tue" and "Thu – Sun", not "Mon – Sun".
// t, locale: the store page's words (LanguageContext.jsx) and its language's (localeFor).
const WEEK = [...STORE_DAYS.slice(1), STORE_DAYS[0]];
export function postedHoursLine(hoursData, t, locale = 'en-SG') {
  if (!hoursData?.length) return '';
  const runs = [];
  WEEK.forEach((day, i) => {
    const row = hoursData.find((h) => h.day_of_week === day);
    if (!row || row.is_closed) return;
    const last = runs[runs.length - 1];
    if (last && last.to === i - 1 && last.open === row.open_time && last.close === row.close_time) last.to = i;
    else runs.push({ from: i, to: i, open: row.open_time, close: row.close_time });
  });
  if (!runs.length) return t('closedAllWeek');
  // 5 January 2026 was a Monday.
  const dayText = (i) => new Date(Date.UTC(2026, 0, 5 + i)).toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' });
  return runs.map((run) => t('openHours')
    .replace('{days}', run.from === run.to ? dayText(run.from) : t('dayRange').replace('{first}', dayText(run.from)).replace('{last}', dayText(run.to)))
    .replace('{from}', clockText(run.open, locale))
    .replace('{to}', clockText(run.close, locale))).join(' · ');
}
