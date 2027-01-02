// The store page's words that come from somewhere else (Alvin, 2 Jan 2027: "translate those store page lines
// into Chinese, Malay and Indonesian").
//  - What the page shares with the app ("How was your order?", a rating's "12 ratings", "Sample photo") is in
//    the page's own dictionary, so it shows at once; it says what the app says, in every language.
//  - The hours a closed shop shows: each language's days and times, and no day it's closed on.
//  - Dates: an order's day and when it was placed, as each language writes them.
// That every language has every line, with its {blanks}: verification/indonesia-phase1.dom.mjs. Every screen:
// verification/store-language.browser.mjs.
// Run from the app root: node verification/store-words.test.mjs
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

process.env.TZ = 'Asia/Singapore';
const app = process.cwd();
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };

const folder = await mkdtemp(path.join(os.tmpdir(), 'store-words-'));
const file = path.join(folder, 'words.mjs');
await build({
  stdin: { resolveDir: app, loader: 'js', contents: `
    export { __DICTIONARY, SHARED_PHRASES, sharedWords } from '@/lib/LanguageContext';
    export { formatShopDate, orderTime } from '@/lib/shopSelling';
    export { postedHoursLine } from '@/lib/storeHours';
    export { localeFor } from '@/lib/appText';` },
  outfile: file, bundle: true, format: 'esm', platform: 'node', jsx: 'automatic', alias: { '@': path.join(app, 'src') }, logLevel: 'error',
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  plugins: [{ name: 'as-they-are', setup(b) {
    b.onResolve({ filter: /lib\/supabaseClient$/ }, () => ({ path: 'none', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const getSupabase = async () => null;' }));
    b.onLoad({ filter: /src\/lib\/LanguageContext\.jsx$/ }, async (args) => ({ loader: 'jsx', resolveDir: path.dirname(args.path), contents: `${await readFile(args.path, 'utf8')}\nexport { DICTIONARY as __DICTIONARY };\n` }));
  } }],
});
const { __DICTIONARY: words, SHARED_PHRASES, sharedWords, formatShopDate, orderTime, postedHoursLine, localeFor } = await import(pathToFileURL(file));
await rm(folder, { recursive: true, force: true });
const t = (lang) => (key) => words[lang][key] ?? words.en[key] ?? key;

// ── What the page shares with the app ──
{
  for (const [phrase, key] of Object.entries(SHARED_PHRASES)) assert.equal(words.en[key], phrase, `${key}: the English is the app's phrase`);
  for (const lang of ['zh', 'ms', 'id']) {
    const app_ = Object.assign({}, ...await Promise.all(['signup', 'shop', 'explore'].map(async (group) => JSON.parse(await readFile(path.join(app, `src/locales/${lang}/${group}.json`), 'utf8')))));
    for (const [phrase, key] of Object.entries(SHARED_PHRASES)) assert.equal(words[lang][key], app_[phrase], `${lang}: “${phrase}” as the app says it (src/locales/${lang})`);
  }
  // Every phrase these pieces ask for is one of them: nothing falls back to English.
  const parts = await readFile(path.join(app, 'src/components/ratings/RatingParts.jsx'), 'utf8');
  const piece = (name) => parts.slice(parts.indexOf(`export function ${name}(`)).split('\n}\n')[0];
  const asked = [piece('RatingPill'), piece('OrderRateRow'), piece('RatePrompt')].join('\n') + await readFile(path.join(app, 'src/components/ui-custom/PhotoCredit.jsx'), 'utf8').then((code) => code.split('export function PhotosFrom')[0]);
  const phrases = [...asked.matchAll(/\bt\('([^']+)'/g)].map((m) => m[1]);
  assert.ok(phrases.length >= 12, `found ${phrases.length}`);
  for (const phrase of phrases) assert.ok(SHARED_PHRASES[phrase], `“${phrase}” is in the page's dictionary`);
  const likes = await readFile(path.join(app, 'src/lib/likes.js'), 'utf8');
  for (const m of likes.slice(likes.indexOf('const DATABASE_SAYS'), likes.indexOf('export const likesText')).matchAll(/(?:N_|\bt)\((['"])(.+?)\1\)/g)) assert.ok(SHARED_PHRASES[m[2]], `“${m[2]}” is in the page's dictionary`);
  assert.equal(sharedWords(t('zh'))('{count} ratings', { count: 12 }), '12 个评分');
  assert.equal(sharedWords(t('en'))('How was your order #{order_number}?', { order_number: 'A7' }), 'How was your order #A7?');
  passed(`${Object.keys(SHARED_PHRASES).length} phrases the page shares with the app say the same on both, in every language`);
}

// ── A closed shop's hours ──
{
  const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const week = (hours) => DAYS.map((day_of_week, i) => (hours[i] ? { day_of_week, open_time: hours[i][0], close_time: hours[i][1], is_closed: false } : { day_of_week, open_time: '09:00', close_time: '22:00', is_closed: true }));
  const line = (hours, lang) => postedHoursLine(week(hours), t(lang), localeFor(lang));
  const day = ['09:00', '17:30'];
  const office = [day, day, day, day, day, ['09:00', '13:00'], null];
  assert.equal(line(office, 'en'), 'Open Mon – Fri, 9AM – 5:30PM · Open Sat, 9AM – 1PM', 'as it always was');
  assert.equal(line(office, 'zh'), '周一至周五 上午9:00 – 下午5:30 营业 · 周六 上午9:00 – 下午1:00 营业');
  assert.equal(line(office, 'ms'), 'Buka Isn – Jum, 9:00 PG – 5:30 PTG · Buka Sab, 9:00 PG – 1:00 PTG');
  assert.equal(line(office, 'id'), 'Buka Sen – Jum, 09.00 – 17.30 · Buka Sab, 09.00 – 13.00');
  // Closed in the middle of the week: it said "Mon – Sun" until 2 Jan 2027.
  assert.equal(line([day, day, null, day, day, day, day], 'en'), 'Open Mon – Tue, 9AM – 5:30PM · Open Thu – Sun, 9AM – 5:30PM');
  const late = ['18:00', '02:00'];
  assert.equal(line([late, late, late, late, late, late, late], 'en'), 'Open Mon – Sun, 6PM – 2AM', 'past midnight');
  assert.equal(line([['13:00', '00:00'], null, null, null, null, null, null], 'en'), 'Open Mon, 1PM – 12AM', 'midnight and noon');
  assert.equal(line([['12:00', '24:00'], null, null, null, null, null, null], 'en'), 'Open Mon, 12PM – 12AM');
  for (const lang of ['en', 'zh', 'ms', 'id']) assert.equal(line([], lang), words[lang].closedAllWeek);
  assert.equal(postedHoursLine([], t('en')), '', 'no hours posted: no line');
  assert.equal(postedHoursLine(null, t('en')), '');
  assert.equal(postedHoursLine([...week(office)].reverse(), t('en')), line(office, 'en'), 'whatever order the days come in');
  passed('a closed shop’s hours: each language’s days and times, without a day it’s closed on');
}

// ── Dates ──
{
  // Chrome and Node put a narrow or an ordinary space before am/pm; on screen they're the same.
  const plain = (text) => text.replace(/[\u202f\u00a0]/g, ' ');
  const on = (lang) => plain(formatShopDate('2027-01-05', localeFor(lang)));
  assert.deepEqual(['en', 'zh', 'ms', 'id'].map(on), ['Tue, 5 Jan', '1月5日周二', 'Sel, 5 Jan', 'Sel, 5 Jan']);
  const at = (lang) => plain(orderTime('2027-01-01T12:14:00Z', lang));
  assert.deepEqual(['en', 'zh', 'ms', 'id'].map(at), ['1 Jan, 08:14 pm', '1月1日 下午8:14', '1 Jan, 8:14 PTG', '1 Jan, 20.14']);
  assert.equal(localeFor('xx'), 'en-SG', 'a language the page doesn’t have: English dates');
  passed('an order’s day and when it was placed, as each language writes them');
}
console.log(`\n${passes} checks passed`);
