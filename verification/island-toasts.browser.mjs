// Sellio's toasts, the Island (Alvin, 30 Nov 2026: "Let's go with Island style"), in real Chromium
// as a 360 px phone with the app's built styles, the real toaster (components/ui-custom/
// IslandToaster.jsx) and sonner:
//  - a dark pill at the top of the screen, in the middle, under the status bar: well clear of the
//    bottom bar; a tick badge for success, a Close button;
//  - an error with an action opens into a card: the action under the words, lined up with them;
//  - the welcome after a sign-in: their first name and letter in the same pill;
//  - it drops in with a spring (starting smaller; the spring on the drop and size, not the fade),
//    but with less motion asked for, it only fades, and a loading ring turns slower.
// Run: npm run build (for the styles), then
//      node verification/island-toasts.browser.mjs /tmp/sellio-verification
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const taskRoot = process.argv[2] || '/tmp/sellio-verification';
const require = createRequire(path.join(taskRoot, 'package.json'));
const { chromium } = require('playwright');
const app = process.cwd();
const assets = path.join(app, 'dist', 'assets');
const cssName = (await readdir(assets).catch(() => [])).find((file) => /^index-.*\.css$/.test(file));
if (!cssName) throw new Error('No built styles: run npm run build first (dist/assets/index-*.css).');
const css = await readFile(path.join(assets, cssName), 'utf8');

const entry = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { toast } from 'sonner';
  import IslandToaster from '@/components/ui-custom/IslandToaster';
  import { SignInWelcomeCard } from '@/components/auth/SignInWelcome';
  window.__toast = toast;
  window.__welcome = () => toast.custom(() => React.createElement(SignInWelcomeCard, { message: 'Welcome back!', name: 'Nurul Huda', email: 'nurul@example.com' }), { duration: Infinity });
  // Each toast's scale as it first appears (before it has come in).
  window.__firstScale = [];
  new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node.nodeType !== 1) continue;
      const found = node.matches('[data-sonner-toast]') ? [node] : [...node.querySelectorAll('[data-sonner-toast]')];
      for (const li of found) window.__firstScale.push(getComputedStyle(li).scale);
    }
  }).observe(document.body, { childList: true, subtree: true });
  createRoot(document.getElementById('root')).render(React.createElement(IslandToaster));
`;
const mocks = {
  account: 'export const useAppUser = () => null;',
  photo: "import React from 'react'; export function ProfileAvatar({ initial, size, fallbackStyle }) { return React.createElement('span', { 'data-testid': 'avatar', style: { width: size, height: size, display: 'grid', placeItems: 'center', borderRadius: 999, ...fallbackStyle } }, initial); }",
};
const bundled = await build({
  stdin: { contents: entry, loader: 'jsx', resolveDir: app },
  bundle: true, write: false, format: 'iife', jsx: 'automatic', logLevel: 'silent',
  alias: { '@': path.join(app, 'src') },
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'stand-ins', setup(b) {
    b.onResolve({ filter: /(^|\/)AppUserContext$/ }, () => ({ path: 'account', namespace: 'stand-in' }));
    b.onResolve({ filter: /(^|\/)profile\/ProfilePhoto$/ }, () => ({ path: 'photo', namespace: 'stand-in' }));
    b.onLoad({ filter: /.*/, namespace: 'stand-in' }, (args) => ({ loader: 'js', resolveDir: app, contents: mocks[args.path] }));
  } }],
});
const script = bundled.outputFiles[0].text;

let browser;
try {
  browser = await chromium.launch();
} catch {
  browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' });
}
let passed = 0;
const shots = process.env.SHOTS; // a folder for pictures, when set
const shot = async (page, name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };
const check = async (name, fn) => { await fn(); passed += 1; console.log(`PASS ${name}`); };
const open = async (reducedMotion) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><div id="root"></div></body></html>`);
  await page.addScriptTag({ content: script });
  await page.waitForSelector('section[aria-label]', { state: 'attached' });
  return { context, page, errors };
};
const toastBox = (page, text) => page.evaluate((words) => {
  const li = [...document.querySelectorAll('[data-sonner-toast]')].find((el) => el.textContent.includes(words));
  if (!li) return null;
  const r = li.getBoundingClientRect();
  const style = getComputedStyle(li);
  const part = (selector) => { const el = li.querySelector(selector); if (!el) return null; const b = el.getBoundingClientRect(); return { left: b.left, top: b.top, bottom: b.bottom, width: b.width, color: getComputedStyle(el).color }; };
  return {
    left: r.left, right: r.right, top: r.top, bottom: r.bottom, height: r.height,
    background: style.backgroundColor, radius: style.borderTopLeftRadius,
    title: part('[data-title], .sellio-toast-title'), action: part('[data-button]'),
    badge: li.querySelector('.sellio-toast-success, .sellio-toast-error')?.className || null,
    close: li.querySelector('[data-close-button]')?.getAttribute('aria-label') || null,
    avatar: part('[data-testid="avatar"]'),
    words: part('.sellio-toast-title'),
  };
}, text);

try {
  const { context, page, errors } = await open('no-preference');

  await page.evaluate(() => window.__toast.success('Link copied', { duration: Infinity }));
  await page.waitForTimeout(900);
  await check('A dark pill at the top, in the middle, under the status bar; a tick badge and a Close button', async () => {
    const t = await toastBox(page, 'Link copied');
    assert.ok(t, 'the toast is there');
    assert.ok(t.top >= 8 && t.top <= 14, `10px under the top (${t.top})`);
    assert.ok(Math.abs((t.left + t.right) / 2 - 180) <= 1, `in the middle (${t.left}-${t.right})`);
    assert.ok(t.right - t.left < 300, 'as wide as its words, not the whole screen');
    assert.equal(t.background, 'rgba(15, 23, 42, 0.92)');
    assert.equal(t.title.color, 'rgb(255, 255, 255)');
    assert.match(t.badge, /sellio-toast-success/);
    assert.equal(t.close, 'Close');
    assert.ok(t.bottom < 120, 'far from the bottom bar');
    assert.equal(t.radius, '999px', 'a pill');
  });

  await page.evaluate(() => window.__toast.error('Couldn’t save your changes', { duration: Infinity, description: 'Check your connection and try again.', action: { label: 'Try again', onClick: () => {} } }));
  await page.waitForTimeout(900);
  await shot(page, 'island-success');
  await check('An error with an action opens into a card: the action under the words, lined up with them', async () => {
    const t = await toastBox(page, 'Couldn’t save your changes');
    assert.match(t.badge, /sellio-toast-error/);
    assert.equal(t.radius, '26px');
    assert.ok(t.action.top >= t.title.bottom, 'the action under the words');
    assert.ok(Math.abs(t.action.left - t.title.left) <= 1, 'lined up with them');
    assert.ok(t.right - t.left <= 336, 'inside the screen with a margin');
  });

  await shot(page, 'island-error');
  await page.evaluate(() => window.__toast.dismiss());
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__welcome());
  await page.waitForTimeout(900);
  await check('The welcome: "Welcome back, Nurul!", "You’re all set." and her letter, in the same pill', async () => {
    const t = await toastBox(page, 'Welcome back, Nurul!');
    assert.ok(t, 'with her first name');
    assert.ok((await page.textContent('[data-sonner-toast]')).match(/You’re all set\.|You're all set\./));
    assert.equal(t.background, 'rgba(15, 23, 42, 0.92)');
    assert.equal(t.avatar.width, 34);
    assert.ok(t.avatar.left + t.avatar.width <= t.words.left, 'her letter beside the words, not above them');
    assert.ok(t.words.top >= t.avatar.top - 4 && t.words.top < t.avatar.bottom, 'on the same line');
    assert.equal(await page.textContent('[data-testid="avatar"]'), 'N');
  });

  await shot(page, 'island-welcome');
  await check('It drops in from smaller (the spring)', async () => {
    const first = await page.evaluate(() => window.__firstScale);
    assert.ok(first.length >= 3 && first.every((s) => s === '0.6'), `each starts at 0.6 (${first.join(', ')})`);
  });
  await check('The spring is on the drop and the size, never on the fade; a loading toast turns its ring', async () => {
    const timing = await page.evaluate(() => getComputedStyle(document.querySelector('[data-sonner-toast]')).transitionTimingFunction);
    const parts = timing.split(/,\s*(?![^()]*\))/);
    assert.ok(parts.length === 4 && parts[0].startsWith('linear(') && parts[3].startsWith('linear('), `transform and scale spring (${timing.slice(0, 40)}…)`);
    assert.equal(parts[1], 'ease-out', 'the fade does not spring');
    await page.evaluate(() => window.__toast.loading('Getting your file ready…'));
    await page.waitForSelector('.sellio-toast-spinner');
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.sellio-toast-spinner')).animationDuration), '0.8s');
  });
  assert.deepEqual(errors, []);
  await context.close();

  const calm = await open('reduce');
  await calm.page.evaluate(() => window.__toast.success('Saved', { duration: Infinity }));
  await calm.page.waitForTimeout(600);
  await check('With less motion asked for: no spring, it only fades in', async () => {
    const first = await calm.page.evaluate(() => window.__firstScale);
    assert.deepEqual(first, ['1']);
    assert.ok(await toastBox(calm.page, 'Saved'));
  });
  await check('With less motion asked for, the loading ring turns slowly rather than stopping', async () => {
    await calm.page.evaluate(() => window.__toast.loading('Getting your file ready…'));
    await calm.page.waitForSelector('.sellio-toast-spinner');
    const spin = await calm.page.evaluate(() => { const s = getComputedStyle(document.querySelector('.sellio-toast-spinner')); return `${s.animationName} ${s.animationDuration}`; });
    assert.equal(spin, 'sellio-spin 3.2s');
  });
  assert.deepEqual(calm.errors, []);
  await calm.context.close();
} finally {
  await browser.close();
}
console.log(`\n${passed} island toast checks passed`);
