// A shop's place on Sellio's map, asked while the shop is set up (Alvin, 31 Dec 2026), on a phone:
//   - a home seller's new step after "How you sell": its button on the first screen, Skip for now, the map, set, move,
//     Back closing only the map; left out for whoever can't set a place; and on the Dashboard's list until it is done;
//   - a business: the pin comes from the address it types, can be moved by hand, stays when a unit number is added, goes
//     along with another address, is set by hand where the address isn't on the map, and is saved once the shop is there
//     (also when they went on before the address was looked up);
//   - a home shop on a business plan: opens with the pin it has, and only a moved one is saved;
//   - the wording in four languages, on narrow phones too.
// Run from the app root after `npm run build`: node verification/signup-place.browser.mjs [deps] [folder for pictures]
// With CI set it takes its pictures on the real streets and prints them into the run's log.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PHONE, setUp, SUPABASE } from './world-home/site.mjs';

const shots = process.argv[3] || null; if (shots) await mkdir(shots, { recursive: true });
const { browser, device } = await setUp(process.cwd(), process.argv[2] || '/tmp/sellio-verification'), real = !!process.env.CI;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
const check = (ok, name, detail) => { if (ok) { passed += 1; console.log(`PASS ${name}`); } else { failed += 1; console.log(`FAIL ${name}`, detail === undefined ? '' : JSON.stringify(detail)); } };
const apart = (a, b) => Math.hypot((a[0] - b[0]) * 111290, (a[1] - b[1]) * 110574);
const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#fff3d6"/><g fill="#f7a51c"><circle cx="200" cy="212" r="78"/>${Array.from({ length: 12 }, (_, i) => `<rect x="190" y="72" width="20" height="44" rx="10" transform="rotate(${i * 30} 200 212)"/>`).join('')}</g><path d="M70 262c0-56 58-92 130-92s130 36 130 92c0 26-20 44-46 44H116c-26 0-46-18-46-44z" fill="#c9702c"/><path d="M142 196l22 50M196 186l22 54M250 194l20 46" stroke="#fbe0bd" stroke-width="15" stroke-linecap="round"/></svg>`;
const BLOCK = [103.78117, 1.436105], MALL = [103.786, 1.4361], view = { ...PHONE, viewport: { width: 360, height: 780 }, deviceScaleFactor: real ? 3 : 1 };
const logo = { logo: `${SUPABASE}/storage/v1/object/public/product-images/sunny.svg`, photos: async () => ({ body: LOGO, contentType: 'image/svg+xml' }) };
const by = (id) => `[data-testid="${id}"]`;
async function open(url, options, ready) {
  const d = await device({ view, real, ...options });
  d.until = (test, arg, ms = 45000) => d.page.waitForFunction(test, arg, { timeout: ms, polling: 100 }).then(() => true, () => false);
  d.shot = async (name) => {
    const jpeg = await d.page.screenshot({ type: 'jpeg', quality: 84, ...(shots && { path: path.join(shots, `${name}.jpg`) }) });
    if (process.env.CI) { console.log(`BEGIN PICTURE ${name}`); for (const line of jpeg.toString('base64').match(/.{1,3000}/g)) console.log(line); console.log('END PICTURE'); }
  };
  d.quiet = () => d.page.addStyleTag({ content: '[data-install-banner],#sellio-back-log-tab{display:none!important}*{caret-color:transparent}' });
  await d.page.goto(`https://sellio.sg${url}`); d.up = await d.until((s) => !!document.querySelector(s), ready); await d.quiet(); await sleep(600);
  // the map page, ready to save
  d.picker = async () => { const up = await d.until((s) => !!document.querySelector(s) && !!window.__pick, by('place-picker')); await d.until((s) => !document.querySelector(s)?.disabled, by('place-save'), 20000); await sleep(real ? 5000 : 700); return up; };
  d.said = (id) => d.page.evaluate((s) => document.querySelector(s)?.innerText.trim() ?? null, by(id));
  d.wide = () => d.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  return d;
}

const setup = (options) => open('/ShopSetup', { who: 'seller', at: BLOCK, spot: {}, ...logo, storage: { 'sellio-world-coached': '1' }, answers: { my_shop_selling: () => null, finish_shop_setup: () => true }, ...options }, by('shop-setup'));
const next = async (d) => { await d.page.click(by('setup-next')); await sleep(800); };
const title = (d) => d.said('setup-title');
const top = (d) => d.page.evaluate(() => Math.round(window.scrollY));
{
  console.log('Selling from home');
  const d = await setup(); check(d.up, 'the setup opens');
  await next(d); check(await title(d) === 'How you sell', 'second, how they sell', await title(d)); await d.page.evaluate(() => window.scrollTo(0, 9999)); await sleep(150);
  await next(d); await d.until((s) => !!document.querySelector(s), by('setup-place')); await sleep(900);
  const ask = await d.page.evaluate((s) => {
    const button = document.querySelector(s).getBoundingClientRect(), steps = [...document.querySelectorAll('.rounded-full')].filter((x) => /^\d$|^$/.test(x.innerText.trim()) && x.closest('.flex-col') && x.getBoundingClientRect().width >= 30 && x.getBoundingClientRect().width <= 44).slice(0, 6).map((x) => { const b = x.getBoundingClientRect(); return Math.round(b.top + b.height / 2); });
    return { title: document.querySelector('[data-testid="setup-title"]').innerText, foot: button.bottom, high: window.innerHeight, steps, text: document.querySelector('[data-testid="setup-place"]').innerText, step: [...document.querySelectorAll('p')].find((p) => /^Step \d/.test(p.innerText))?.innerText };
  }, by('setup-place-set'));
  check(ask.title === 'Your place on the map' && ask.step === 'Step 3 of 6', 'third of six, their place on the map', ask);
  check(await top(d) === 0 && ask.foot < ask.high, 'it opens at its top, its button on the first screen', { ...ask, top: await top(d) }); check(new Set(ask.steps).size === 1 && ask.steps.length === 6, 'the numbers above stand on one line', ask.steps);
  check(/Everyone can see this spot\./.test(ask.text) && /Your collection address stays private\./.test(ask.text), 'it says who sees the spot, and that the collection address stays private'); check(await d.wide() <= 0, 'nothing is wider than the screen', await d.wide()); await d.shot('signup-ask');
  await next(d); check(await title(d) === 'Get paid', 'Skip for now goes on', await title(d)); check(!d.state.asked.save_shop_place, 'and saves nothing');
  await d.page.goBack(); await sleep(800); check(await title(d) === 'Your place on the map', 'the phone’s Back comes back to it', await title(d));
  await d.page.click(by('setup-place-set')); check(await d.picker(), 'the map opens'); await d.shot('signup-pick');
  await d.page.goBack(); await sleep(700); check(await title(d) === 'Your place on the map' && !(await d.page.$(by('place-picker'))), 'Back closes only the map', await title(d));
  await d.page.click(by('setup-place-set')); await d.picker(); await d.page.click(by('place-save')); check(await d.until((s) => !!document.querySelector(s), by('place-glimpse')), 'saved, it is shown on a small map');
  const kept = d.state.asked.save_shop_place; check(kept && kept.p_tenant_id === 'demo-mine' && apart([kept.p_lng, kept.p_lat], BLOCK) < 3 && !!kept.p_area, 'the spot where the phone is', kept);
  await sleep(real ? 7000 : 2500); const done = await d.said('setup-place'); check(/Your place is set: \S/.test(done || '') && /Move it/.test(done), 'it says so, and can be moved', done);
  check(await d.page.evaluate((s) => window.__glimpse.map.queryRenderedFeatures({ layers: ['chosen'] }).length === 1 && document.querySelector(s).innerText.trim() === 'Continue', by('setup-next')), 'with their pin on it, and Continue below'); await d.page.evaluate(() => window.scrollTo(0, 0)); await sleep(200); await d.shot('signup-set');
  await d.page.click(by('setup-place-move')); await d.picker(); await d.page.evaluate(() => { const m = window.__pick.map, c = m.getCenter(); m.jumpTo({ center: [c.lng + 0.001, c.lat] }); }); await sleep(900); await d.page.click(by('place-save')); await d.until((s) => !document.querySelector(s), by('place-picker')); await sleep(600);
  const moved = d.state.asked.save_shop_place; check(Math.abs(apart([moved.p_lng, moved.p_lat], BLOCK) - 111) < 12, 'moved by hand', moved);
  check(await d.page.evaluate(([lng, lat]) => { const c = window.__glimpse.map.getCenter(); return Math.abs(c.lng - lng) < 1e-5 && Math.abs(c.lat - lat) < 1e-5; }, [moved.p_lng, moved.p_lat]), 'and the small map with it');
  await next(d); check(await title(d) === 'Get paid', 'Continue goes on', await title(d)); check(d.errors.length === 0, 'without an error', d.errors.slice(0, 4));
  await d.page.goto('https://sellio.sg/Dashboard'); const card = await d.until((s) => !!document.querySelector(s), by('shop-setup-card'), 25000); check(card && /Put your shop on the map/.test(await d.said('shop-setup-card')) && await d.page.evaluate((s) => [...document.querySelectorAll(`${s} span`)].find((x) => /Put your shop/.test(x.innerText)).className.includes('line-through'), by('shop-setup-card')), 'on the Dashboard’s list it is done', await d.said('shop-setup-card')); await d.close();
}
if (!real) {
  console.log('Selling from home, otherwise');
  const later = await open('/Dashboard', { who: 'seller', spot: {}, ...logo, answers: { my_shop_selling: () => ({ saved: true }) } }, by('shop-setup-card')); const list = await later.said('shop-setup-card');
  check(/Put your shop on the map/.test(list || '') && /of 5 done/.test(list) && await later.page.evaluate((s) => ![...document.querySelectorAll(`${s} span`)].find((x) => /Put your shop/.test(x.innerText)).className.includes('line-through'), by('shop-setup-card')), 'skipped, the Dashboard’s list still has it', list); await later.shot('signup-dashboard'); await later.close();
  for (const [name, spot, want] of [['a place set before is shown', { at: BLOCK, area: 'Marsiling' }, 'Your place on the map'], ['nobody is asked who can’t set one', { refuse: 'not_owner' }, 'Get paid'], ['nor where the database has no places', null, 'Get paid']]) {
    const d = await setup({ spot }); await sleep(500); await next(d); await next(d); const now = await title(d), words = await d.said('setup-place'), total = await d.page.evaluate(() => [...document.querySelectorAll('p')].find((p) => /^Step \d/.test(p.innerText))?.innerText);
    check(now === want && (spot?.at ? /Your place is set: Marsiling/.test(words || '') && total === 'Step 3 of 6' : total === 'Step 3 of 5'), name, { now, words, total }); check(d.errors.length === 0, 'without an error', d.errors.slice(0, 3)); await d.close();
  }
  const flat = await setup({ spot: { at: BLOCK, area: 'Marsiling' }, webgl: false }); await next(flat); await next(flat); await flat.until((s) => !!document.querySelector(s), by('place-glimpse')); await sleep(500);
  check(/^Marsiling$/.test(await flat.said('place-glimpse') || '') && /Your place is set/.test(await flat.said('setup-place') || ''), 'on a phone that can’t draw a map, the place in words', await flat.said('setup-place')); await flat.close();
  for (const [W, H] of [[320, 640], [360, 780]]) for (const language of ['zh', 'ms', 'id']) {
    const d = await setup({ view: { ...PHONE, viewport: { width: W, height: H } }, storage: { 'sellio-world-coached': '1', sellio_app_language: language } }); await next(d); await next(d); await d.until((s) => !!document.querySelector(s), by('setup-place')); await sleep(700);
    const go = await d.page.evaluate(() => { const card = document.querySelector('[data-testid="setup-title"]').closest('.shadow-lg').getBoundingClientRect(), b = document.querySelector('[data-testid="setup-next"]').getBoundingClientRect(); return Math.round(card.right - b.right); });
    const seen = await d.page.evaluate(() => { const steps = [...document.querySelectorAll('.flex-col > span')].filter((s) => /text-\[10px\]/.test(s.className)).map((s) => { const r = document.createRange(); r.selectNodeContents(s); const b = r.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; }); return { steps, english: /Your place|Set your|Everyone can/.test(document.querySelector('[data-testid="shop-setup"]').innerText) }; });
    check(await d.wide() <= 0 && go >= 14 && !seen.english && seen.steps.length === 6 && seen.steps.every(([l], i) => !i || l >= seen.steps[i - 1][1]), `${language} at ${W} px: in that language, no step's name over the next, nothing too wide`, { ...seen, go, wide: await d.wide() }); await d.shot(`signup-ask-${language}-${W}`); await d.close();
  }
}

const FORM = { businessName: 'Golden Spoon Kitchen', businessType: 'f&b', country: 'Singapore', logoUrl: '', theme: '', currency: 'SGD', taxRate: 9, taxInclusive: false, businessHours: {}, tableCount: 0, branchName: 'Woodlands' };
const KEPT = 'apptelier_onboarding_state', MALL_IS = '1 Woodlands Square, Causeway Point, Singapore 738099', BLOCK_IS = 'Blk 102 Woodlands Street 13, Singapore 730102';
const business = async (form = {}, step = 2, options = {}) => {
  const d = await open('/Onboarding', { who: 'business', spot: {}, storage: { [KEPT]: JSON.stringify({ formData: { ...FORM, ...form }, currentStep: step }), pending_tenant_id: '5d0f6c1e-0000-4000-8000-000000000001' }, answers: { my_account_status: () => ({ email: 'someone@example.com', store: null, business_invite: { tier: 'pro' } }) }, ...options }, step === 2 ? 'textarea[name="address"]' : 'button');
  d.sent = null; await d.context.route('**/functions/v1/complete-onboarding', async (route) => { d.sent = JSON.parse(route.request().postData()); await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{"success":true,"tenant_id":"new-shop"}' }); });
  d.form = () => d.page.evaluate((k) => JSON.parse(localStorage.getItem(k)).formData, KEPT);
  d.address = async (words) => { await d.page.fill('textarea[name="address"]', words); };
  d.settled = (state) => d.until(([s, want]) => (document.querySelector(s)?.dataset.state ?? null) === want, [by('branch-place'), state], 20000);
  d.onStep = () => d.page.evaluate((k) => JSON.parse(localStorage.getItem(k)).currentStep, KEPT);
  return d;
};
{
  console.log('A business');
  const d = await business(); check(d.up && !(await d.page.$(by('branch-place'))), 'no map before there is an address');
  await d.address(MALL_IS); check(await d.settled('found') && await d.until((s) => !!document.querySelector(s), by('place-glimpse')), 'its address, typed, is on the map'); await sleep(real ? 7000 : 2500);
  let form = await d.form(); check(apart(form.place.at, MALL) < 1 && form.place.by === 'address' && form.place.area === 'Causeway Point', 'at its door', form.place); check(d.state.looked.length === 1, 'looked up once', d.state.looked);
  check(/Is the pin on your door\?/.test(await d.said('branch-place') || '') && await d.page.evaluate(() => window.__glimpse.map.queryRenderedFeatures({ layers: ['chosen'] })[0]?.properties.name) === 'Golden Spoon Kitchen', 'with its name on the pin', await d.said('branch-place'));
  await d.page.evaluate((s) => { document.activeElement?.blur(); document.querySelector(s).scrollIntoView({ block: 'center' }); }, by('branch-place')); await sleep(500); check(await d.wide() <= 0, 'nothing is wider than the screen', await d.wide()); await d.shot('signup-business');
  if (!real) {
    await d.page.click(by('branch-place-move')); check(await d.picker(), 'Move the pin opens the map'); await d.page.fill(by('place-words-field'), '730102'); await sleep(700); await d.page.press(by('place-words-field'), 'Enter'); await sleep(2200);
    check(!!(await d.page.$(by('place-picker'))) && await d.onStep() === 2, 'a search there doesn’t send the setup on', await d.onStep()); await d.until((s) => !document.querySelector(s).disabled, by('place-save'), 15000); await d.page.click(by('place-save')); await d.until((s) => !document.querySelector(s), by('place-picker')); await sleep(300);
    form = await d.form(); check(apart(form.place.at, BLOCK) < 3 && form.place.by === 'hand' && await d.onStep() === 2 && !d.state.asked.save_shop_place, 'the pin moved by hand is kept, and nothing is saved yet', form.place);
    await d.address(`#01-12, ${MALL_IS}`); await sleep(1900); form = await d.form(); check(apart(form.place.at, BLOCK) < 3 && form.placeFor.includes('#01-12'), 'a unit number leaves it where they put it', form);
    await d.address(BLOCK_IS.replace('730102', '730102 ')); await sleep(1900); form = await d.form(); check(form.place.by === 'address' && apart(form.place.at, BLOCK) < 1, 'another address takes it along', form.place);
    await d.address('Somewhere that is nowhere at all'); check(await d.settled('missing'), 'an address the map doesn’t have'); check(/We couldn’t find this address on the map\.\s*Set the pin/.test(await d.said('branch-place') || ''), 'is said plainly, with a way to set the pin', await d.said('branch-place')); await d.page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), by('branch-place')); await d.shot('signup-missing');
    await d.page.click(by('branch-place-set')); await d.until(() => !!window.__pick); await sleep(800); await d.page.evaluate((c) => window.__pick.map.jumpTo({ center: c, zoom: 17.6 }), MALL); await d.picker(); await d.page.click(by('place-save')); check(await d.settled('found'), 'set by hand');
    await d.address('Somewhere that is nowhere at all, level 2'); await sleep(1900); form = await d.form(); check(form.place?.by === 'hand' && apart(form.place.at, MALL) < 3, 'and it stays while the address still isn’t known', form.place);
    await d.address(''); await sleep(1100); await d.address(MALL_IS); check(await d.settled('found'), 'back to a known address'); await sleep(500);
  }
  await d.page.click('button[type="submit"]'); await sleep(700); check(await d.onStep() === 3, 'Next goes on', await d.onStep()); check(d.errors.length === 0, 'without an error', d.errors.slice(0, 4)); await d.close();
}
if (!real) {
  const launch = async (name, form, want) => {
    const d = await business(form, 5); await d.page.getByRole('button', { name: 'Go Live!' }).click(); const gone = await d.until(() => location.pathname === '/Dashboard', null, 15000), kept = d.state.asked.save_shop_place;
    check(gone && !!d.sent && !('place' in d.sent.formData) && !('placeFor' in d.sent.formData) && d.sent.formData.businessName === 'Golden Spoon Kitchen', `${name}: the shop opens, asked for as before`, { gone, sent: Object.keys(d.sent?.formData || {}) });
    check(want ? kept?.p_tenant_id === 'new-shop' && apart([kept.p_lng, kept.p_lat], want) < 3 : !kept, want ? 'and its pin is saved for the new shop' : 'and nothing is saved', kept); await d.close();
  };
  await launch('With the pin they saw', { address: MALL_IS, place: { at: BLOCK, area: 'Woodlands Street 13', by: 'hand', door: MALL }, placeFor: `Singapore|${MALL_IS}` }, BLOCK);
  await launch('Gone on before the address was looked up', { address: MALL_IS }, MALL);
  await launch('An address the map doesn’t have', { address: 'Somewhere that is nowhere at all', place: null, placeFor: 'Singapore|Somewhere that is nowhere at all' }, null);

  console.log('A home shop on a business plan');
  const SHOP = { address: null, upgraded_from_home_at: '2026-12-01T00:00:00Z', settings: { tax_rate: 0 }, industry: 'f&b' };
  const to = async (options) => { const d = await open('/BusinessSetup', { who: 'business', shop: SHOP, ...options }, by('business-setup')); await d.page.click('button[type="submit"]'); await d.until(() => !!document.querySelector('textarea[name="address"]')); await sleep(900); d.settled = (state) => d.until(([s, want]) => (document.querySelector(s)?.dataset.state ?? null) === want, [by('branch-place'), state], 20000); return d; };
  const finish = async (d) => { await d.page.fill('input[name="branchName"]', 'Woodlands'); await d.page.click('button[type="submit"]'); await sleep(900); const skip = d.page.getByRole('button', { name: /Skip|Next/ }); if (await skip.count()) { await skip.first().click(); await sleep(900); } await d.page.getByRole('button', { name: 'Finish', exact: true }).click(); return d.until(() => location.pathname === '/Dashboard', null, 15000); };
  const has = await to({ spot: { at: BLOCK, area: 'Marsiling' } }); check(await has.settled('found') && has.state.looked.length === 0, 'opens with the pin it has', has.state.looked); check(await finish(has), 'and finishes'); check(!has.state.asked.save_shop_place, 'an unmoved pin isn’t saved again', has.state.asked.save_shop_place); check(has.errors.length === 0, 'without an error', has.errors.slice(0, 3)); await has.close();
  const moves = await to({ spot: { at: BLOCK, area: 'Marsiling' } }); await moves.page.fill('textarea[name="address"]', MALL_IS); await sleep(2200); check(await finish(moves), 'with a shop’s address typed, it finishes'); const kept = moves.state.asked.save_shop_place; check(kept?.p_tenant_id === 'demo-mine' && apart([kept.p_lng, kept.p_lat], MALL) < 3, 'and the pin has moved to the shop', kept); await moves.close();
  const off = await to({ spot: { at: BLOCK, area: 'Marsiling', off: true } }); await off.page.fill('textarea[name="address"]', MALL_IS); await sleep(1800); check(!(await off.page.$(by('branch-place'))) && await finish(off) && !off.state.asked.save_shop_place, 'one taken off the map isn’t put back by the setup', off.state.asked.save_shop_place); await off.close();
}
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
