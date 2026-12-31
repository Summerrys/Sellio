// The built website (dist/, from npm run build) as https://sellio.sg in a real browser: its files,
// its pages through public/_worker.js as on Cloudflare, and a stand-in database behind both.
// For verification/map-home.browser.mjs, map-pins.browser.mjs and report-and-block.browser.mjs.
import { createRequire } from 'node:module';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { answer as mapAnswer } from '../map-home/tiles.mjs';

export const SUPABASE = 'https://gzktuteedbtnaxfdylyu.supabase.co';
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', txt: 'text/plain; charset=utf-8', xml: 'application/xml', woff2: 'font/woff2', mp3: 'audio/mpeg' };
// What the address search knows (Photon's own answers of 30 Dec 2026, through public/_worker.js), round the made-up town.
const place = (properties, coordinates) => ({ properties: { countrycode: 'SG', district: 'Woodlands', ...properties }, geometry: { coordinates } });
const ADDRESSES = [
  [/^738099$/, place({ osm_value: 'mall', type: 'house', name: 'Causeway Point', housenumber: '1', street: 'Woodlands Square', postcode: '738099' }, [103.786, 1.4361])],
  [/^730102$/, place({ osm_value: 'postcode', type: 'other', name: '730102' }, [103.78117, 1.436105])],
  [/^102\b/, place({ osm_value: 'residential', type: 'house', housenumber: '102', street: 'Woodlands Street 13', postcode: '730102' }, [103.78117, 1.436105])],
  [/^caus/, place({ osm_value: 'mall', type: 'house', name: 'Causeway Point', housenumber: '1', street: 'Woodlands Square', postcode: '738099' }, [103.786, 1.4361])],
  [/^(caus|wood)/, place({ osm_value: 'tertiary', type: 'street', name: 'Woodlands Causeway' }, [103.7702, 1.4461])],
];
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
  const routes = JSON.parse(await readFile(path.join(app, 'dist/_routes.json'), 'utf8').catch(() => '{"exclude":[]}')); // (not needed for the live site)
  const leftToPages = (p) => routes.exclude.some((rule) => (rule.endsWith('/*') ? p.startsWith(rule.slice(0, -1)) : p === rule));
  async function distFile(pathname) {
    const file = { '/': 'index.html', '/store': 'store.html', '/explore': 'explore.html', '/app': 'app.html', '/privacy/': 'privacy/index.html', '/terms/': 'terms/index.html' }[pathname] || decodeURIComponent(pathname.slice(1));
    try { return new Response(await readFile(path.join(app, 'dist', file)), { headers: { 'Content-Type': TYPES[file.split('.').pop()] || 'application/octet-stream' } }); } catch { return new Response('Not found', { status: 404 }); }
  }
  const env = { ASSETS: { fetch: async (request) => distFile(new URL(request.url).pathname) } };
  // (the worker's own reads: no shops written into the pages here; the address search answers from the list above)
  globalThis.fetch = async (what) => {
    const url = String(what?.url || what), words = url.startsWith('https://photon.komoot.io/') ? new URL(url).searchParams.get('q') : null;
    return new Response(JSON.stringify(words === null ? [] : { features: ADDRESSES.filter(([like]) => like.test(words)).map(([, p]) => p) }), { headers: { 'Content-Type': 'application/json' } });
  };
  const browser = await playwright.chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'] });

  // One phone or computer. who: null (nobody signed in), 'admin' (with a shop at home), 'merchant' (an admin with a
  // business), 'seller' or 'business' (the same two, not Sellio's admins). Its database remembers what is done, from page to page. at: where the phone
  // is ([lng, lat]) and whether it may be asked ('granted' | 'prompt' | 'denied'); streets: whether the map's
  // tiles can be had; onMap: whether the database knows places yet (explore_places, explore_near). spot: the person's own
  // shop on the map, by the database's rules (my_shop_place, save_shop_place, hide_ and show_shop_place): { at: [lng, lat]
  // or nothing, area, off, byArea (saved before the exact spot was kept), onSale, refuse: a hint it refuses with }; left out, the
  // database has no such functions. finds: whether the address search answers. live: sellio.sg
  // itself and the real tiles, with only the database a stand-in (verification/map-live.browser.mjs). places: the shops on
  // the map, as explore_places gives them, in place of the made-up ones; photos(address): their pictures, { body,
  // contentType } (it may take its time), or nothing when one can't be had; logo: the person's own shop's; shop: more of its columns. answers: the database's, by name, in place of the made-up ones. real: this build, with the real tiles and pictures.
  async function device({ who = 'admin', view, storage = {}, webgl = true, splash = false, added = false, world = {}, at = null, leave = 'granted', streets = true, onMap = true, spot = null, slug = 'sunny-side-bakes', finds = true, live = false, places = null, photos = null, logo = null, shop = {}, real = false, answers = null }) {
    const signedIn = !!who;
    const game = createStandIn({ signedIn, latency: 40, ...world });
    const user = { id: 'u1', aud: 'authenticated', role: 'authenticated', email: 'someone@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-10-01T00:00:00Z' };
    const session = { access_token: `${Buffer.from('{"alg":"HS256"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'u1', email: user.email, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 36000 })).toString('base64url')}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: Math.floor(Date.now() / 1000) + 36000, user };
    const row = { id: 'app-u1', email: user.email, full_name: 'Alvin Lee', role: 'user', tenant_id: 'demo-mine', phone: null, onboarding_completed: true, explore_chosen_at: '2026-11-01T00:00:00Z', language: 'en', order_alerts: false, has_seen_tour: true, tour_progress: {} };
    const tables = !signedIn ? {} : {
      app_users: [row],
      tenant_users: [{ id: 'tu1', tenant_id: 'demo-mine', user_email: user.email, is_owner: true, status: 'active', role_id: null }],
      tenants: [{ id: 'demo-mine', name: 'Sunny Side Bakes', slug, seller_type: who === 'merchant' || who === 'business' ? 'merchant' : 'individual', industry: 'f&b', status: 'active', currency: 'SGD', country: 'Singapore', address: who === 'merchant' || who === 'business' ? 'Blk 102 Woodlands Street 13 #01-12, Singapore 730102' : null, is_public: true, logo_url: logo, has_used_trial: true, owner_email: user.email, ...shop }],
      subscriptions: [{ id: 's1', tenant_id: 'demo-mine', status: 'active', tier: who === 'merchant' || who === 'business' ? 'pro' : 'personal', current_period_end: new Date(Date.now() + 3e9).toISOString() }],
    };
    const items = [...game.items].map((i, n) => ({ product_id: i.id, product_name: i.name, price: i.price, compare_at_price: null, image_url: `https://cdn.example.com/${n}.svg`, listed_at: new Date(Date.now() - n * 36e5).toISOString(), shop_id: i.shop_id, shop_name: i.shop_name, shop_slug: i.shop_id, shop_logo_url: null, shop_type: i.type === 'home' ? 'individual' : 'merchant', currency: i.currency || 'SGD', kind: i.category }));
    // (sellers this person has blocked, as the database leaves them out; the map's own answer keeps them, as a copy on the phone would)
    const blocked = new Map(), sold = () => items.filter((r) => !blocked.has(r.shop_id));
    const find = ({ p_search, p_kind, p_limit = 24, p_offset = 0 }) => {
      const q = (p_search || '').trim().toLowerCase();
      const all = sold().filter((r) => (!q || `${r.product_name} ${r.shop_name}`.toLowerCase().includes(q)) && (!p_kind || p_kind === 'all' || (p_kind === 'home' ? r.shop_type === 'individual' : p_kind === 'merchants' ? r.shop_type === 'merchant' : r.kind === p_kind)));
      return all.slice(p_offset, p_offset + p_limit).map(({ kind: _kind, ...r }) => ({ ...r, total_count: all.length }));
    };
    const shops = (type) => [...new Map(sold().filter((r) => !type || r.shop_type === type).map((r) => [r.shop_id, r])).values()];
    // the shops that are on the map: a ring of them round Marsiling, and one across the Causeway
    const marked = !onMap ? null : places || await (async () => {
      const [street, fnb] = [await game.getStreet(), await game.getDistrict('fnb')], stalls = new Set(street.shops.map((s) => s.tenant_id));
      return [...street.shops, ...fnb.shops].slice(0, 26).map((s, i) => {
        const home = stalls.has(s.tenant_id), mine = items.filter((r) => r.shop_id === s.tenant_id), a = i * 2.4, r = i === 25 ? 0.05 : 0.0012 + i * 0.00042;
        return { id: s.tenant_id, slug: s.slug, name: s.name, logo_url: null, type: home ? 'individual' : 'merchant', industry: home ? null : 'f&b', country: i === 25 ? 'Malaysia' : 'Singapore', currency: 'SGD', lat: 1.43552 + Math.sin(a) * r, lng: 103.7791 + Math.cos(a) * r, exact: i !== 1, area: home ? 'Marsiling' : null, kinds: ['food'], open_now: home ? null : i % 2 === 0, opens: '09:00', closes: '21:00', in_world: true, picks: mine.slice(0, 3).map((p) => ({ id: p.product_id, name: p.product_name, price: p.price, image_url: p.image_url })) };
      });
    })();
    // (as in supabase/migrations: the spot as it was chosen, whoever sells)
    const door = who === 'merchant' || who === 'business', refused = (hint, code) => Object.assign(new Error(hint), { hint, code });
    let own = spot?.at ? { lng: spot.at[0], lat: spot.at[1], area: spot.area || null, off: !!spot.off, exact: !spot.byArea } : null;
    const ownPlace = () => { if (spot.refuse) throw refused(spot.refuse, '42501'); return { type: door ? 'merchant' : 'individual', set: !!own && !own.off, off: !!own?.off, lat: own?.lat ?? null, lng: own?.lng ?? null, exact: !!own?.exact, area: own?.area ?? null, updated_at: null, kinds: ['food'], on_sale: spot.onSale !== false }; };
    const setPlace = ({ p_lat: lat, p_lng: lng, p_area: area }) => { ownPlace(); if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw refused('no_place', '22023'); own = { lat, lng, area, exact: true }; return ownPlace(); };
    const mineShown = () => (own && !own.off && spot.onSale !== false ? [{ id: 'demo-mine', slug: 'sunny-side-bakes', name: 'Sunny Side Bakes', logo_url: null, type: door ? 'merchant' : 'individual', industry: 'f&b', country: 'Singapore', currency: 'SGD', lat: own.lat, lng: own.lng, exact: own.exact, area: own.area, kinds: ['food'], open_now: null, opens: null, closes: null, in_world: false, picks: items.slice(0, 2).map((r) => ({ id: r.product_id, name: r.product_name, price: r.price, image_url: r.image_url })) }] : []);
    const calls = [];
    const likes = new Map();
    const rpc = {
      am_i_sellio_admin: () => who === 'admin' || who === 'merchant', // (merchant: an admin whose shop is a business)
      world_get_street: () => game.getStreet(), world_get_district: (a) => game.getDistrict(a.p_district), world_session: () => game.session(),
      world_claim_drop: (a) => game.claimDrop(a.p_drop_id), world_claim_visit: (a) => game.claimVisit(a.p_tenant_id), world_claim_daily: () => game.claimDaily(), world_claim_mission: (a) => game.claimMission(a.p_code),
      world_choose_hero: (a) => game.chooseHero(a.p_hero), world_my_stall: (a) => game.myStall(a.p_tenant_id), world_buy_cosmetic: (a) => game.buy(a.p_tenant_id, a.p_item_id), world_equip_cosmetic: (a) => game.equip(a.p_tenant_id, a.p_item_id),
      explore_feed: find, explore_search: find, explore_kinds: () => ['food', 'goods', 'home', 'merchants'],
      explore_merchants: () => shops('merchant').map((r) => ({ shop_id: r.shop_id, shop_name: r.shop_name, shop_slug: r.shop_slug, shop_logo_url: null, industry: 'f&b', item_count: 4, preview_images: [r.image_url], last_listed_at: r.listed_at })),
      explore_shops: () => shops().map((r) => ({ shop_id: r.shop_id, shop_name: r.shop_name, shop_slug: r.shop_slug, shop_logo_url: null, shop_type: r.shop_type, item_count: 3 })),
      listing_likes_for: (a) => a.p_product_ids.map((id) => ({ product_id: id, likes: likes.has(id) ? 3 : 2, liked: likes.has(id), own: false })),
      set_listing_like: (a) => { if (a.p_liked) likes.set(a.p_product_id, 1); else likes.delete(a.p_product_id); return { liked: a.p_liked, likes: a.p_liked ? 3 : 2 }; },
      my_blocked_sellers: () => [...blocked.values()].reverse(), unblock_seller: (a) => blocked.delete(a.p_tenant_id), report_item: () => true,
      block_seller: (a) => { const r = items.find((x) => x.shop_id === a.p_tenant_id); if (!signedIn) throw refused('sign_in', '42501'); blocked.set(r.shop_id, { tenant_id: r.shop_id, name: r.shop_name, slug: r.shop_slug, logo_url: null, type: r.shop_type, blocked_at: new Date().toISOString() }); return true; },
      explore_item: (a) => {
        const r = items.find((x) => x.product_id === a.p_product_id); if (!r) return null; const more = items.filter((x) => x.shop_id === r.shop_id && x !== r);
        return { visible: true, product: { id: r.product_id, name: r.product_name, description: 'Made in small batches.', description_doc: null, food_info: null, price: r.price, compare_at_price: null, images: [r.image_url], image_credits: {}, sold_out: false, variants: [], likes: 2, listed_at: r.listed_at },
          shop: { id: r.shop_id, name: r.shop_name, slug: r.shop_slug, logo_url: null, type: r.shop_type, industry: null, currency: r.currency, since: '2026-11-02T00:00:00Z', item_count: more.length + 1 }, selling: null,
          more: more.slice(0, 6).map((x) => ({ id: x.product_id, name: x.product_name, price: x.price, compare_at_price: null, image_url: x.image_url })), viewer: signedIn ? { is_own: r.shop_id === 'demo-mine', conversation_id: null, liked: false, blocked: blocked.has(r.shop_id) } : null };
      },
      explore_similar: (a) => sold().filter((r) => r.product_id !== a.p_product_id).slice(a.p_offset || 0, (a.p_offset || 0) + (a.p_limit || 8)), shop_rating_summary: () => [], chat_unread: () => ({ buying: 0, selling: 0, by_tenant: {} }), chat_list: () => [],
      ...(marked && { explore_places: () => (spot ? [...marked.filter((r) => r.id !== 'demo-mine'), ...mineShown()] : marked), explore_near: (a) => find({ ...a, p_limit: a.p_limit }) }),
      ...(spot && { my_shop_place: ownPlace, save_shop_place: setPlace, hide_shop_place: () => { ownPlace(); if (own) own.off = true; return ownPlace(); }, show_shop_place: () => { ownPlace(); if (own) own.off = false; return ownPlace(); } }),
      ...answers,
    };
    const unborn = [...(marked ? [] : ['explore_places', 'explore_near']), ...(spot ? [] : ['my_shop_place', 'save_shop_place', 'hide_shop_place', 'show_shop_place'])];
    const state = { calls, asked: {}, offline: false, streets, finds, looked: [], photos: [], game, items, marked };
    async function database(url, body) {
      const name = url.pathname.split('/').pop();
      if (url.pathname.startsWith('/auth/v1/user')) return [200, user];
      if (url.pathname.startsWith('/auth/v1/token')) return [200, session];
      if (!url.pathname.startsWith('/rest/v1/')) return [200, {}];
      if (!url.pathname.includes('/rpc/')) return [200, tables[name] || []];
      calls.push(name); state.asked[name] = body ? JSON.parse(body) : {};
      if (unborn.includes(name)) return [404, { code: 'PGRST202', message: `Could not find the function public.${name}` }];
      try { return [200, rpc[name] ? await rpc[name](body ? JSON.parse(body) : {}) : null]; } catch (e) { return [400, { message: e.message, hint: e.hint, code: e.code || 'P0001' }]; }
    }
    const context = await browser.newContext({ ...view, serviceWorkers: 'block', ...(at && { geolocation: { longitude: at[0], latitude: at[1], accuracy: 20 }, permissions: leave === 'granted' ? ['geolocation'] : [] }) });
    await context.route('**/*', async (route) => {
      const request = route.request(), url = new URL(request.url());
      if (real && (url.hostname === 'tiles.openfreemap.org' || (!photos && url.origin === SUPABASE && url.pathname.startsWith('/storage/')) || /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname))) return route.continue();
      if (url.origin === SUPABASE && url.pathname.startsWith('/storage/')) {
        state.photos.push(url.pathname.split('/').pop()); const photo = state.offline ? null : await photos?.(url.href);
        return photo ? route.fulfill({ status: 200, ...photo, headers: { 'access-control-allow-origin': '*' } }).catch(() => { /* the page has gone */ }) : route.abort('internetdisconnected');
      }
      if (url.origin === SUPABASE) {
        if (state.offline) return route.abort('internetdisconnected');
        const [status, data] = await database(url, request.postData());
        return route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(data) });
      }
      if (live && url.pathname !== '/api/country' && (['sellio.sg', 'tiles.openfreemap.org', 'photon.komoot.io'].includes(url.hostname) || /^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname))) return route.continue();
      if (url.hostname === 'cdn.example.com') return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: PIXEL });
      if (url.hostname === 'tiles.openfreemap.org') { state.tiles = (state.tiles || 0) + 1; return state.streets && !state.offline ? route.fulfill({ ...mapAnswer(url.href), headers: { 'access-control-allow-origin': '*' } }) : route.abort('internetdisconnected'); }
      if (url.hostname !== 'sellio.sg') return route.abort();
      if (url.pathname === '/api/country') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"country":"SG"}' });
      if (url.pathname === '/api/address') { state.looked.push(url.searchParams.get('q')); if (!state.finds || state.offline) return route.abort('internetdisconnected'); }
      const answer = leftToPages(url.pathname) ? await distFile(url.pathname) : await worker.fetch(new Request(url.href, { method: request.method(), headers: request.headers() }), env, { waitUntil() {} });
      return route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) });
    });
    await context.addInitScript(({ signedIn: yes, session: s, row: r, storage: kept, webgl: gl, splash: up, live: real, added: onHome }) => {
      if (window.top !== window) return; // (Google's map in Settings)
      // (as Sellio on the home screen, where the search bar has its scan button, as in the app)
      if (onHome) Object.defineProperty(navigator, 'standalone', { value: true });
      if (yes) {
        localStorage.setItem('sb-gzktuteedbtnaxfdylyu-auth-token', JSON.stringify(s));
        document.cookie = `app_session=${encodeURIComponent(JSON.stringify({ id: r.id, email: r.email, full_name: r.full_name, role: r.role, tenant_id: r.tenant_id, onboarding_completed: true }))}; path=/`;
      }
      for (const [k, v] of Object.entries(kept)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
      // Sellio's launch splash, as in the app and on a home screen
      if (up && !sessionStorage.getItem('sellio-launch')) sessionStorage.setItem('sellio-launch', JSON.stringify({ start: Date.now(), done: false }));
      // (a worker's own file isn't among the requests answered here, so it is handed over)
      const Real = window.Worker;
      if (!real) window.Worker = class extends Real { constructor(url, options) { const x = new XMLHttpRequest(); x.open('GET', String(url), false); x.send(); super(URL.createObjectURL(new Blob([x.responseText], { type: 'text/javascript' })), options); } };
      // how often 3D was asked for, and how much has been drawn
      window.__gl = 0; window.__draws = 0;
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) { if (/webgl/.test(type)) { window.__gl += 1; if (!gl) return null; } return get.call(this, type, ...rest); };
      const draw = window.WebGL2RenderingContext?.prototype.drawElements;
      if (draw) WebGL2RenderingContext.prototype.drawElements = function (...a) { window.__draws += 1; return draw.apply(this, a); };
      // everything that was on screen at some time
      window.__seen = new Set();
      const note = () => { for (const [name, sel] of [['explore', '[data-testid="explore-header"]'], ['game', '.pw'], ['heroes', '.pw-sheet.hero.open'], ['loader', '.pw-loading'], ['map', '[data-testid="map-home"]']]) if (document.querySelector(sel)) window.__seen.add(name); };
      new MutationObserver(note).observe(document, { childList: true, subtree: true });
    }, { signedIn, session, row, storage, webgl, splash, live, added });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message} ${(e.stack || '').split('\n').slice(0, 4).join(' | ')}`));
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
