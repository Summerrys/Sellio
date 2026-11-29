// The description editor (src/components/products/DescriptionEditor.jsx) and what buyers see
// (src/components/rich/RichDescription.jsx), in Chrome as a phone, with Supabase's storage as a
// stand-in: typing and formatting, the photo button putting photos where the cursor is, a
// selected photo's corners resizing it, a tap putting a label on it, the bin removing it, the 10
// photo limit, another item's photo pasted in left out; then the buyer's view of the same
// description (sizes, words, a label's dot showing its words).
//
//   node verification/rich-description.browser.mjs <folder with playwright(-core)> [screenshot folder]
// Needs a build first (npm run build): it uses the app's own CSS.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, rm, writeFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const app = process.cwd();
const require = createRequire(path.join(process.argv[2] || '/tmp/sellio-verification', 'package.json'));
const shots = process.argv[3] || '';
let chromium;
let executablePath;
try { ({ chromium } = require('playwright')); } catch {
  ({ chromium } = require('playwright-core'));
  executablePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';
}
let passes = 0;
const passed = (name) => { passes++; console.log('PASS ' + name); };

const STORAGE = 'https://gzktuteedbtnaxfdylyu.supabase.co/storage/v1/object/public/product-images/';
const PAGE = String.raw`
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Toaster } from 'sonner';
import DescriptionEditor from '@/components/products/DescriptionEditor';
import RichDescription from '@/components/rich/RichDescription';

window.__uploads = [];
window.__uploaded = [];
window.__changes = 0;
window.__client = {
  storage: {
    from: () => ({
      upload: (path, blob, options) => new Promise((resolve) => {
        window.__uploads.push({ path, type: blob.type, size: blob.size, options });
        setTimeout(() => resolve({ data: { path }, error: window.__uploadError || null }), 120);
      }),
      getPublicUrl: (path) => ({ data: { publicUrl: '${STORAGE}' + path } }),
    }),
  },
};

function Page() {
  const [buyer, setBuyer] = useState(false);
  const [doc, setDoc] = useState(null);
  if (buyer) {
    return (
      <div style={{ padding: 16 }}>
        <RichDescription doc={doc} words={{ openPhoto: (n) => 'Open photo ' + n, label: (t) => 'Label: ' + t }}
          onOpenPhoto={(url) => { window.__opened = url; }} />
      </div>
    );
  }
  return (
    <div style={{ padding: 33 }}>
      <DescriptionEditor
        tenantId="t1"
        placeholder="Describe it: condition, size, what's included…"
        onChange={(next) => { window.__changes += 1; window.__doc = next.description_doc; window.__text = next.description; setDoc(next.description_doc); }}
        onUploadingChange={(busy) => { window.__busy = busy; }}
        photos={{ uploaded: (url) => window.__uploaded.push(url), known: (url) => window.__uploaded.includes(url) }}
      />
      <button id="buyer" onClick={() => setBuyer(true)} style={{ marginTop: 24 }}>Buyer view</button>
    </div>
  );
}
createRoot(document.getElementById('root')).render(<><Page /><Toaster /></>);
`;

const temporary = await mkdtemp(path.join(app, '.rich-description-browser-'));
const browser = await chromium.launch({ executablePath, headless: true });
try {
  const entry = path.join(temporary, 'page.jsx');
  await writeFile(entry, PAGE);
  const stubs = [
    [/supabaseClient$/, { name: 'client', contents: `export const getSupabase = async () => window.__client; export const SUPABASE_URL = 'https://gzktuteedbtnaxfdylyu.supabase.co'; export const supabase = window.__client;` }],
  ];
  const plugin = { name: 'stand-ins', setup(b) {
    stubs.forEach(([filter, s]) => b.onResolve({ filter }, () => ({ path: s.name, namespace: 'stub' })));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, (args) => ({ loader: 'jsx', resolveDir: app, contents: stubs.find(([, s]) => s.name === args.path)[1].contents }));
  } };
  const result = await build({
    entryPoints: [entry], write: false, bundle: true, format: 'esm', jsx: 'automatic', minify: false,
    alias: { '@': path.join(app, 'src') }, nodePaths: [path.join(app, 'node_modules')], loader: { '.js': 'jsx' }, plugins: [plugin],
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' }, logLevel: 'error',
  });
  const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const appHtml = await readFile(path.join(app, 'dist/app.html'), 'utf8');
  const cssFiles = [...appHtml.matchAll(/href="\/(assets\/[^"]+\.css)"/g)].map((m) => m[1]);
  const css = (await Promise.all(cssFiles.map((f) => readFile(path.join(app, 'dist', f), 'utf8')))).join('\n').replace(/<\/style/gi, '<\\/style');
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>${css}</style><style>body{margin:0;font-family:Inter,system-ui,sans-serif}</style></head>
<body><div id="root"></div><script type="module">${js}</script></body></html>`;

  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-SG' });
  // A photo to upload, drawn by the browser itself.
  const maker = await context.newPage();
  await maker.setContent('<div id="p" style="width:400px;height:300px;background:linear-gradient(135deg,#f97316,#7c3aed)"></div>');
  const photo = await maker.locator('#p').screenshot({ type: 'png' });
  await maker.close();
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'editor.test') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
    if (u.href.startsWith(STORAGE)) return route.fulfill({ status: 200, contentType: 'image/png', body: photo });
    return route.abort();
  });
  if (shots) await mkdir(shots, { recursive: true });
  const errors = [];
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('https://editor.test/');
  const editor = page.locator('[data-testid="description-editor"]');
  await editor.waitFor();
  const doc = () => page.evaluate(() => window.__doc || null);
  const text = () => page.evaluate(() => window.__text);
  const shoot = async (name) => { if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`) }); };

  // ── Words and formatting ──
  assert.equal(await page.evaluate(() => window.__changes), 0, 'opening the editor changes nothing');
  assert.ok(await page.locator('.is-editor-empty').count(), 'the placeholder shows while empty');
  await editor.click();
  await page.keyboard.type('Hand-made tote');
  await page.getByRole('button', { name: 'Heading' }).click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Canvas, ');
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type('lined');
  await page.getByRole('button', { name: 'Bold' }).click();
  await page.keyboard.type(' and roomy.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Before the photo');
  await page.keyboard.press('Enter');
  await page.keyboard.type('After the photo');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Bullet list' }).click();
  await page.keyboard.type('40 × 35 cm');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Washable');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // out of the list
  await page.getByRole('button', { name: 'Centre' }).click();
  await page.keyboard.type('Thank you!');
  let d = await doc();
  assert.deepEqual(d.blocks, [
    { type: 'heading', text: [{ text: 'Hand-made tote' }] },
    { type: 'paragraph', text: [{ text: 'Canvas, ' }, { text: 'lined', bold: true }, { text: ' and roomy.' }] },
    { type: 'paragraph', text: [{ text: 'Before the photo' }] },
    { type: 'paragraph', text: [{ text: 'After the photo' }] },
    { type: 'bullets', items: [[{ text: '40 × 35 cm' }], [{ text: 'Washable' }]] },
    { type: 'paragraph', align: 'center', text: [{ text: 'Thank you!' }] },
  ]);
  assert.equal(await text(), 'Hand-made tote\nCanvas, lined and roomy.\nBefore the photo\nAfter the photo\n• 40 × 35 cm\n• Washable\nThank you!');
  passed('Typing anywhere, Heading, Bold, a bullet list and Centre make the description the database keeps, with its plain words');

  // ── A photo where the cursor is ──
  await page.getByText('Before the photo').click();
  await page.keyboard.press('End');
  let chooser = page.waitForEvent('filechooser');
  await page.getByTestId('description-photo-button').click();
  await (await chooser).setFiles({ name: 'tote.png', mimeType: 'image/png', buffer: photo });
  await page.waitForFunction(() => window.__busy === false && (window.__doc?.blocks || []).some((b) => b.type === 'photo'));
  d = await doc();
  const at = d.blocks.findIndex((b) => b.type === 'photo');
  assert.equal(d.blocks[at - 1].text[0].text, 'Before the photo', 'the photo sits right after the cursor’s paragraph');
  assert.equal(d.blocks[at + 1].text[0].text, 'After the photo');
  const shot = d.blocks[at];
  assert.ok(shot.url.startsWith(`${STORAGE}t1/descriptions/`), shot.url);
  assert.equal(shot.width, 100);
  assert.ok(Math.abs(shot.ratio - 400 / 300) < 0.02, `ratio ${shot.ratio}`);
  const upload = (await page.evaluate(() => window.__uploads))[0];
  assert.match(upload.path, /^t1\/descriptions\/\d+-[a-z0-9]+\.(webp|png|jpg)$/);
  assert.equal(upload.options.upsert, false);
  assert.equal(await page.getByTestId('description-photo-button').textContent(), '1/10');
  assert.equal(await text(), 'Hand-made tote\nCanvas, lined and roomy.\nBefore the photo\nAfter the photo\n• 40 × 35 cm\n• Washable\nThank you!', 'photos aren’t words');
  passed('The photo button puts the photo where the cursor is; it uploads to the shop’s descriptions folder and counts 1/10');

  // ── Select, resize, label ──
  const figure = page.locator('[data-photo]');
  await figure.locator('img').click();
  await page.locator('[data-resize="right"]').last().waitFor();
  assert.ok(await page.getByText('Drag a corner to resize.').count(), 'the hint shows on a selected photo');
  await shoot('1-photo-selected');
  const handle = await page.locator('[data-resize="right"]').last().boundingBox();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x - 60, handle.y + handle.height / 2, { steps: 6 });
  await page.mouse.up();
  d = await doc();
  const resized = d.blocks.find((b) => b.type === 'photo').width;
  assert.ok(resized < 100 && resized >= 50, `resized to ${resized}%`);
  const box = await figure.locator('img').boundingBox();
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.5);
  const input = page.getByPlaceholder('What’s here? e.g., Hand-stitched edge');
  await input.waitFor();
  await input.fill('Zip pocket');
  await page.getByRole('button', { name: 'Done' }).click();
  d = await doc();
  const labels = d.blocks.find((b) => b.type === 'photo').labels;
  assert.equal(labels.length, 1);
  assert.equal(labels[0].text, 'Zip pocket');
  assert.ok(Math.abs(labels[0].x - 25) < 3 && Math.abs(labels[0].y - 50) < 3, JSON.stringify(labels[0]));
  // A label left empty goes.
  await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.3);
  await input.waitFor();
  await page.getByRole('button', { name: 'Done' }).click();
  assert.equal((await doc()).blocks.find((b) => b.type === 'photo').labels.length, 1);
  await shoot('2-photo-labelled');
  passed('A tap selects the photo: dragging its corner resizes it, a tap on it places a label (an empty one goes)');

  // ── The buyer's view ──
  const kept = await doc();
  await page.locator('#buyer').click();
  await page.getByTestId('rich-description').waitFor();
  assert.equal(await page.locator('.sellio-desc-heading').textContent(), 'Hand-made tote');
  assert.equal(await page.locator('.sellio-desc strong').textContent(), 'lined');
  assert.equal(await page.locator('.sellio-desc li').count(), 2);
  assert.equal(await page.locator('p.sellio-desc-p[style*="center"]').textContent(), 'Thank you!');
  const shownPhoto = page.getByTestId('description-photo');
  const shownWidth = await shownPhoto.evaluate((el) => el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width);
  assert.ok(Math.abs(shownWidth * 100 - kept.blocks.find((b) => b.type === 'photo').width) < 2, `buyers see it at ${shownWidth}`);
  assert.equal(await page.locator('.sellio-desc-bubble').count(), 0, 'labels wait for a tap');
  await page.getByTestId('photo-label-dot').click();
  assert.equal(await page.locator('.sellio-desc-bubble').textContent(), 'Zip pocket');
  await shoot('3-buyer-view');
  await page.getByRole('button', { name: 'Open photo 1' }).click();
  assert.equal(await page.evaluate(() => window.__opened), kept.blocks.find((b) => b.type === 'photo').url);
  passed('Buyers see the heading, bold words, list, centred line and the photo at its size; its dot shows the label');

  // ── Removing, the 10 photo limit, pasting another item's photo ──
  const fresh = await context.newPage();
  fresh.on('pageerror', (e) => errors.push(e.message));
  await fresh.goto('https://editor.test/');
  const ed = fresh.locator('[data-testid="description-editor"]');
  await ed.waitFor();
  await ed.click();
  await fresh.keyboard.type('Ten photos');
  chooser = fresh.waitForEvent('filechooser');
  await fresh.getByTestId('description-photo-button').click();
  await (await chooser).setFiles(Array.from({ length: 11 }, (_, i) => ({ name: `p${i}.png`, mimeType: 'image/png', buffer: photo })));
  await fresh.waitForFunction(() => window.__busy === false && (window.__doc?.blocks || []).filter((b) => b.type === 'photo').length === 10, null, { timeout: 20000 });
  assert.ok(await fresh.getByText('Up to 10 photos in a description.').count(), 'the eleventh is turned away, saying why');
  assert.equal(await fresh.getByTestId('description-photo-button').textContent(), '10/10');
  let picked = false;
  fresh.once('filechooser', () => { picked = true; });
  await fresh.getByTestId('description-photo-button').click();
  await fresh.waitForTimeout(300);
  assert.equal(picked, false, 'a full description doesn’t open the photo picker');
  await fresh.locator('[data-photo] img').first().click();
  await fresh.getByRole('button', { name: 'Remove this photo' }).first().click();
  assert.equal((await fresh.evaluate(() => window.__doc.blocks.filter((b) => b.type === 'photo').length)), 9);
  // Pasting: this item's own photo comes in; another item's is left out.
  const own = await fresh.evaluate(() => window.__doc.blocks.filter((b) => b.type === 'photo').pop().url);
  await fresh.getByText('Ten photos').click();
  await fresh.keyboard.press('End');
  await fresh.evaluate(({ own, other }) => {
    const dt = new DataTransfer();
    const fig = (url) => `<figure data-sellio-photo="" data-url="${url}" data-width="50" data-ratio="1" data-labels="[]"></figure>`;
    dt.setData('text/html', `<p>Pasted</p>${fig(other)}${fig(own)}`);
    document.querySelector('[data-testid="description-editor"]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, { own, other: `${STORAGE}t2/descriptions/theirs.png` });
  const after = await fresh.evaluate(() => window.__doc.blocks);
  assert.equal(after[0].text[0].text, 'Ten photosPasted', 'pasted words come in where the cursor is');
  assert.ok(!after.some((b) => b.type === 'photo' && b.url.includes('/t2/')), 'another item’s photo is left out');
  assert.equal(after.filter((b) => b.type === 'photo' && b.url === own).length, 2, 'this item’s own photo comes in');
  // Full again: a pasted photo has no room.
  await fresh.evaluate(({ own }) => {
    const dt = new DataTransfer();
    dt.setData('text/html', `<figure data-sellio-photo="" data-url="${own}" data-width="50" data-ratio="1" data-labels="[]"></figure>`);
    document.querySelector('[data-testid="description-editor"]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  }, { own });
  const count = await fresh.evaluate(() => window.__doc.blocks.filter((b) => b.type === 'photo').length);
  assert.equal(count, 10, `no eleventh photo by pasting (${count})`);
  passed('The limit is 10 photos (the picker stays shut when full); the bin removes one; pasting keeps only this item’s photos, within the 10');

  assert.deepEqual(errors, [], 'no errors on the page');
  console.log(`\n${passes} passed`);
} finally {
  await browser.close();
  await rm(temporary, { recursive: true, force: true });
}
