// The built website (dist/, from npm run build) as https://sellio.sg in a real browser: its files,
// its pages through public/_worker.js as on Cloudflare, and a stand-in database behind both.
// For verification/world-home.browser.mjs.
import { createRequire } from 'node:module';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const SUPABASE = 'https://gzktuteedbtnaxfdylyu.supabase.co';
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', txt: 'text/plain; charset=utf-8', xml: 'application/xml', woff2: 'font/woff2', mp3: 'audio/mpeg' };
const PIXEL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#e9d8f4"/><circle cx="4" cy="4" r="2.4" fill="#8b2fc9"/></svg>';

export async function setUp(app, deps) {
  const require = createRequire(path.join(deps, 'package.json'));
  let playwright;
  try { playwright = require('playwright'); } catch { playwright = require('playwright-core'); }
  const { build } = createRequire(path.join(app, 'package.json'))('esbuild');
  const out = path.join(await mkdtemp(path.join(os.tmpdir(), 'sellio-world-home-')), 'server.mjs');
  await build({ entryPoints: [path.join(app, 'verification/world-home/server.js')], bundle: true, format: 'esm', platform: 'node', outfile: out, alias: { '@': path.join(app, 'src') }, logLevel: 'error' });
  const { createStandIn } = await import(pathToFileURL(out).href);
  const { default: worker } = await import(pathToFileURL(path.join(app, 'public/_worker.js')).href);
  const routes = JSON.parse(await readFile(path.join(app, 'dist/_routes.json'), 'utf8'));
  const leftToPages = (p) => routes.exclude.some((rule) => (rule.endsWith('/*') ? p.startsWith(rule.slice(0, -1)) : p === rule));
  async function distFile(pathname) {
    const file = { '/': 'index.html', '/store': 'store.html', '/explore': 'explore.html', '/app': 'app.html', '/privacy/': 'privacy/index.html', '/terms/': 'terms/index.html' }[pathname] || decodeURIComponent(pathname.slice(1));
    try { return new Response(await readFile(path.join(app, 'dist', file)), { headers: { 'Content-Type': TYPES[file.split('.').pop()] || 'application/octet-stream' } }); } catch { return new Response('Not found', { status: 404 }); }
  }
  const env = { ASSETS: { fetch: async (request) => distFile(new URL(request.url).pathname) } };
  // (the worker's own reads: no shops written into the pages here)
  globalThis.fetch = async () => new Response('[]', { headers: { 'Content-Type': 'application/json' } });
  const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] });

  // One phone or computer. who: null (nobody signed in), 'admin' or 'seller' (a home seller who isn't
  // one of Sellio's admins). Its database remembers what is done, from page to page.
  async function device({ who = 'admin', view, storage = {}, webgl = true, splash = false, world = {} }) {
    const signedIn = !!who;
    const game = createStandIn({ signedIn, latency: 40, ...world });
    const user = { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'someone@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-10-01T00:00:00Z' };
    const session = { access_token: `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'u1', email: user.email, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 36000 })).toString('base64url')}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
    const row = { id: 'app-u1', email: user.email, full_name: 'Alvin Lee', role: 'user', tenant_id: 'demo-mine', phone: null, onboarding_completed: true, explore_chosen_at: '2026-11-01T00:00:00Z', language: 'en', order_alerts: false, has_seen_tour: true, tour_progress: {} };
    const tables = !signedIn ? {} : {
      app_users: [row],
      tenant_users: [{ id: 'tu1', tenant_id: 'demo-mine', user_email: user.email, is_owner: true, status: 'active', role_id: null }],
      tenants: [{ id: 'demo-mine', name: 'Sunny Side Bakes', slug: 'sunny-side-bakes', seller_type: 'individual', industry: 'f&b', status: 'active', currency: 'SGD', country: 'Singapore', logo_url: null, has_used_trial: true, owner_email: user.email }],
      subscriptions: [{ id: 's1', tenant_id: 'demo-mine', status: 'active', tier: 'personal', current_period_end: new Date(Date.now() + 3e9).toISOString() }],
    };
    const items = [...game.items].map((i, n) => ({ product_id: i.id, product_name: i.name, price: i.price, compare_at_price: null, image_url: `https://cdn.example.com/${n}.svg`, listed_at: new Date(Date.now() - n * 36e5).toISOString(), shop_id: i.shop_id, shop_name: i.shop_name, shop_slug: i.shop_id, shop_logo_url: null, shop_type: i.type === 'home' ? 'individual' : 'merchant', currency: i.currency || 'SGD', kind: i.category }));
    const find = ({ p_search, p_kind, p_limit = 24, p_offset = 0 }) => {
      const q = (p_search || '').trim().toLowerCase();
      const all = items.filter((r) => (!q || `${r.product_name} ${r.shop_name}`.toLowerCase().includes(q)) && (!p_kind || p_kind === 'all' || (p_kind === 'home' ? r.shop_type === 'individual' : p_kind === 'merchants' ? r.shop_type === 'merchant' : r.kind === p_kind)));
      return all.slice(p_offset, p_offset + p_limit).map(({ kind: _kind, ...r }) => ({ ...r, total_count: all.length }));
    };
    const shops = (type) => [...new Map(items.filter((r) => !type || r.shop_type === type).map((r) => [r.shop_id, r])).values()];
    const calls = [];
    const likes = new Map();
    const rpc = {
      am_i_sellio_admin: () => who === 'admin',
      world_get_street: () => game.getStreet(), world_get_district: (a) => game.getDistrict(a.p_district), world_session: () => game.session(),
      world_claim_drop: (a) => game.claimDrop(a.p_drop_id), world_claim_visit: (a) => game.claimVisit(a.p_tenant_id), world_claim_daily: () => game.claimDaily(), world_claim_mission: (a) => game.claimMission(a.p_code),
      world_choose_hero: (a) => game.chooseHero(a.p_hero), world_my_stall: (a) => game.myStall(a.p_tenant_id), world_buy_cosmetic: (a) => game.buy(a.p_tenant_id, a.p_item_id), world_equip_cosmetic: (a) => game.equip(a.p_tenant_id, a.p_item_id),
      explore_feed: find, explore_search: find, explore_kinds: () => ['food', 'goods', 'home', 'merchants'],
      explore_merchants: () => shops('merchant').map((r) => ({ shop_id: r.shop_id, shop_name: r.shop_name, shop_slug: r.shop_slug, shop_logo_url: null, industry: 'f&b', item_count: 4, preview_images: [r.image_url], last_listed_at: r.listed_at })),
      explore_shops: () => shops().map((r) => ({ shop_id: r.shop_id, shop_name: r.shop_name, shop_slug: r.shop_slug, shop_logo_url: null, shop_type: r.shop_type, item_count: 3 })),
      listing_likes_for: (a) => a.p_product_ids.map((id) => ({ product_id: id, likes: likes.has(id) ? 3 : 2, liked: likes.has(id), own: false })),
      set_listing_like: (a) => { if (a.p_liked) likes.set(a.p_product_id, 1); else likes.delete(a.p_product_id); return { liked: a.p_liked, likes: a.p_liked ? 3 : 2 }; },
      shop_rating_summary: () => [], chat_unread: () => ({ buying: 0, selling: 0, by_tenant: {} }), chat_list: () => [],
    };
    const state = { calls, offline: false, game, items };
    async function database(url, body) {
      const name = url.pathname.split('/').pop();
      if (url.pathname.startsWith('/auth/v1/user')) return [200, user];
      if (url.pathname.startsWith('/auth/v1/token')) return [200, session];
      if (!url.pathname.startsWith('/rest/v1/')) return [200, {}];
      if (!url.pathname.includes('/rpc/')) return [200, tables[name] || []];
      calls.push(name);
      try { return [200, rpc[name] ? await rpc[name](body ? JSON.parse(body) : {}) : null]; } catch (e) { return [400, { message: e.message, hint: e.hint, code: 'P0001' }]; }
    }
    const context = await browser.newContext({ ...view, serviceWorkers: 'block' });
    await context.route('**/*', async (route) => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin === SUPABASE) {
        if (state.offline) return route.abort('internetdisconnected');
        const [status, data] = await database(url, request.postData());
        return route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(data) });
      }
      if (url.hostname === 'cdn.example.com') return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PIXEL });
      if (url.hostname !== 'sellio.sg') return route.abort();
      if (url.pathname === '/api/country') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"country":"SG"}' });
      const answer = leftToPages(url.pathname) ? await distFile(url.pathname) : await worker.fetch(new Request(url.href, { method: request.method(), headers: request.headers() }), env, { waitUntil() {} });
      return route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) });
    });
    await context.addInitScript(({ signedIn: yes, session: s, row: r, storage: kept, webgl: gl, splash: up }) => {
      if (yes) {
        localStorage.setItem('sb-gzktuteedbtnaxfdylyu-auth-token', JSON.stringify(s));
        document.cookie = `app_session=${encodeURIComponent(JSON.stringify({ id: r.id, email: r.email, full_name: r.full_name, role: r.role, tenant_id: r.tenant_id, onboarding_completed: true }))}; path=/`;
      }
      for (const [k, v] of Object.entries(kept)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
      // Sellio's launch splash, as in the app and on a home screen
      if (up && !sessionStorage.getItem('sellio-launch')) sessionStorage.setItem('sellio-launch', JSON.stringify({ start: Date.now(), done: false }));
      // how often 3D was asked for, and how much has been drawn
      window.__gl = 0; window.__draws = 0;
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) { if (/webgl/.test(type)) { window.__gl += 1; if (!gl) return null; } return get.call(this, type, ...rest); };
      const draw = window.WebGL2RenderingContext?.prototype.drawElements;
      if (draw) WebGL2RenderingContext.prototype.drawElements = function (...a) { window.__draws += 1; return draw.apply(this, a); };
      // everything that was on screen at some time
      window.__seen = new Set();
      const note = () => { for (const [name, sel] of [['explore', '[data-testid="explore-header"]'], ['game', '.pw'], ['heroes', '.pw-sheet.hero.open'], ['loader', '.pw-loading']]) if (document.querySelector(sel)) window.__seen.add(name); };
      new MutationObserver(note).observe(document, { childList: true, subtree: true });
    }, { signedIn, session, row, storage, webgl, splash });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|ERR_|net::/.test(m.text())) errors.push(`console: ${m.text()}`); });
    const files = [];
    page.on('request', (r) => { if (r.url().includes('/assets/')) files.push(r.url().split('/').pop()); });
    return { page, context, state, errors, files, close: () => context.close() };
  }
  return { browser, device };
}
export const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 };
export const DESK = { viewport: { width: 1280, height: 800 } };
export const WHO_KEPT = { 'sellio_offline:v1:app-u1:kept:role:admin': JSON.stringify({ savedAt: Date.now(), data: true }) };
