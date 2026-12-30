// Reporting an item and blocking its seller (Alvin, 30 Dec 2026: "so that particular user won't see that seller only"), in
// the built website itself (npm run build first) and a real Chrome, with a stand-in database (verification/world-home/):
//   - a shopper reports an item, with a reason and words of their own;
//   - they block its seller: the page says so in place of the item, and the shop is gone from Explore, its search and the
//     map; Me has it in a list, and Unblock brings it back;
//   - somebody else still sees the shop; a visitor is asked to log in; one's own items have no such button.
// The rules in the database are checked by report-and-block.test.mjs, the pieces by report-and-block.dom.mjs.
// Run: node verification/report-and-block.browser.mjs <folder with playwright> [folder for pictures]
// LIVE=1: the pages and files of sellio.sg as they are live (this workspace can't reach it: Actions → Map check).
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { PHONE, setUp, WHO_KEPT } from './world-home/site.mjs';

const SITE = 'https://sellio.sg', live = process.env.LIVE === '1', shots = process.argv[3] || null;
if (shots) await mkdir(shots, { recursive: true });
const { browser, device } = await setUp(process.cwd(), process.argv[2] || '/tmp/sellio-verification');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
const check = (ok, name, detail) => { if (ok) passed += 1; else failed += 1; console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok || detail === undefined ? '' : `  -> ${JSON.stringify(detail).slice(0, 500)}`}`); };
async function phone(name, options) {
  console.log(name);
  const d = await device({ view: PHONE, live, at: [103.7791, 1.43552], leave: 'prompt', ...options }), { page } = d;
  d.go = (to) => page.goto(`${SITE}${to}`);
  d.until = (fn, arg, timeout = 30000) => page.waitForFunction(fn, arg, { timeout, polling: 80 }).then(() => true, () => false);
  d.has = (id) => d.until((x) => !!document.querySelector(`[data-testid="${x}"]`), id, 15000);
  d.there = (selector) => page.locator(selector).count();
  d.text = (selector) => page.locator(selector).first().innerText({ timeout: 5000 }).catch(() => '');
  d.tap = (id) => page.locator(`[data-testid="${id}"]`).first().tap();
  d.more = async () => { await d.until(() => [...document.querySelectorAll('[aria-label="Report or block"]')].some((b) => b.getClientRects().length), null, 20000); await page.locator('[aria-label="Report or block"]:visible').first().tap(); return d.has('seller-sheet-more'); };
  d.shot = async (what) => { await sleep(400); if (shots) await page.screenshot({ path: path.join(shots, `${what}.png`) }); };
  d.cards = () => page.locator('[data-testid="item-card"]').allInnerTexts();
  return d;
}

const a = await phone('A shopper', { who: 'seller' }), item = a.state.items.find((r) => r.shop_id !== 'demo-mine' && r.shop_type === 'individual' && a.state.items.filter((x) => x.shop_id === r.shop_id).length > 1), { shop_id: shop, shop_name: name } = item;
await a.go(`/listing/${item.product_id}`); check(await a.until((n) => document.body.innerText.includes(n), item.product_name), `opens an item of ${name}`);
check(await a.more(), 'the ⋯ offers to report or block'); await a.shot('1-more'); await a.tap('choose-report'); check(await a.has('seller-sheet-report') && await a.page.locator('[data-testid="report-send"]').isDisabled(), 'a report asks what is wrong first');
await a.page.locator('input[value="fake"]').tap(); await a.tap('report-details'); await a.page.keyboard.type('The logo is wrong'); await a.shot('2-report'); await a.page.evaluate(() => document.activeElement.blur()); await a.tap('report-send'); check(await a.has('seller-sheet-sent'), 'sent'); await a.shot('3-sent');
const said = a.state.asked.report_item; check(said?.p_product_id === item.product_id && said.p_reason === 'fake' && said.p_details === 'The logo is wrong', 'with the reason and their words', said);
await a.tap('sent-block'); check(await a.has('seller-sheet-block') && (await a.text('[data-testid="seller-sheet-block"]')).includes(`Block ${name}?`), 'blocking its seller asks once more', await a.text('[data-testid="seller-sheet-block"]')); await a.tap('block-confirm');
check(await a.has('blocked-seller') && (await a.text('[data-testid="blocked-seller"]')).includes(`You blocked ${name}`) && a.state.asked.block_seller?.p_tenant_id === shop, 'and the page says so, in place of the item'); await a.shot('4-blocked');
await a.go('/explore'); check(await a.until(() => document.querySelectorAll('[data-testid="item-card"]').length > 3) && !(await a.cards()).some((t) => t.includes(name)), 'Explore has nothing of theirs', (await a.cards()).filter((t) => t.includes(name)));
await a.go(`/listing/${item.product_id}`); check(await a.has('blocked-seller'), 'opened by its link: still blocked');
await a.go('/explore/me'); check(await a.until(() => /Blocked sellers/.test(document.body.innerText)), 'Me has the list'); await a.shot('5-me'); await a.page.locator('a[href="/explore/blocked"]').first().tap(); check(await a.until((n) => !!document.querySelector('[data-testid="blocked-page"]') && document.querySelector('[data-testid="blocked-page"]').innerText.includes(n), name), 'with their name'); await a.shot('6-list');
await a.page.locator('[data-testid="blocked-page"] button:has-text("Unblock")').first().tap(); check(await a.until(() => /You haven’t blocked anyone/.test(document.body.innerText)) && a.state.asked.unblock_seller?.p_tenant_id === shop, 'Unblock empties it');
await a.go(`/listing/${item.product_id}`); check(await a.until((n) => document.body.innerText.includes(n), item.product_name) && !(await a.there('[data-testid="blocked-seller"]')), 'and the item is back');
const own = a.state.items.find((r) => r.shop_id === 'demo-mine'); if (own) { await a.go(`/listing/${own.product_id}`); await a.until((n) => document.body.innerText.includes(n), own.product_name); await sleep(800); check(!(await a.there('[aria-label="Report or block"]')), 'one’s own item has no ⋯'); }
check(!a.errors.length, 'without an error', a.errors.slice(0, 4)); await a.close();

const m = await phone('On the map (one of Sellio’s admins)', { storage: { ...WHO_KEPT, 'sellio-world-coached': '1' }, world: { hero: 'kai' }, leave: 'granted' }), pins = () => m.page.evaluate(async () => { const d = await window.__sellioHome.current.map.map.getSource('shops').getData(); return d.features.map((f) => f.properties.id); });
await m.go('/explore'); await m.until(() => !!document.querySelector('.hm.map-up'), null, 60000); await sleep(2500); const all = await pins(); check(all.includes(shop), 'the shop is on the map');
await m.go(`/listing/${item.product_id}`); await m.more(); await m.tap('choose-block'); await m.has('block-confirm'); await m.tap('block-confirm'); await m.has('blocked-seller'); await m.go('/explore'); await m.until(() => !!document.querySelector('.hm.map-up'), null, 60000); await sleep(2500);
const left = await pins(); check(left.length === all.length - 1 && !left.includes(shop) && !(await m.text('.hf-near')).includes(name), 'blocked: its pin is gone, and the others are not', { before: all.length, after: left.length }); await m.shot('7-map'); check(!m.errors.length, 'without an error', m.errors.slice(0, 4)); await m.close();

const v = await phone('A visitor', { who: null }); await v.go(`/listing/${item.product_id}`); check(await v.until((n) => document.body.innerText.includes(n), item.product_name), 'sees the item: only the one who blocked it doesn’t');
await v.more(); await v.tap('choose-block'); check(await v.has('seller-sheet-signin') && await v.there('[data-testid="seller-sheet-signin"]') === 1 && await v.there('a[href="/Auth"]') >= 1 && !v.state.calls.includes('block_seller'), 'and is asked to log in first'); await v.shot('8-visitor'); check(!v.errors.length, 'without an error', v.errors.slice(0, 4)); await v.close();
await browser.close();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
