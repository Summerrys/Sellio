// The rich description both ways between the saved shape and the editor's own document
// (src/components/products/descriptionEditorDoc.js), and what buyers see of it in another
// language (src/components/rich/RichDescription.jsx): translated pieces show translated (without
// their bold or italic), the rest as written; photos from anywhere but Sellio's own storage don't
// show. No browser.
// Run: node verification/rich-description-doc.test.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdtemp, rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const app = process.cwd();
const dir = await mkdtemp(path.join(app, 'node_modules', '.cache', 'rich-doc-'));
const out = path.join(dir, 'bundle.mjs');
await build({
  stdin: {
    resolveDir: app, loader: 'jsx',
    contents: `export * from '@/components/products/descriptionEditorDoc';
      export { default as RichDescription } from '@/components/rich/RichDescription';
      export { default as FoodDetails } from '@/components/rich/FoodDetails';
      export { renderToStaticMarkup } from 'react-dom/server';
      export { createElement } from 'react';`,
  },
  outfile: out, bundle: true, format: 'esm', platform: 'node', jsx: 'automatic', packages: 'external',
  alias: { '@': path.join(app, 'src') }, logLevel: 'error',
  plugins: [{ name: 'client', setup(b) {
    b.onResolve({ filter: /lib\/supabaseClient$/ }, () => ({ path: 'client', namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ loader: 'js', contents: "export const SUPABASE_URL = 'https://gzktuteedbtnaxfdylyu.supabase.co';" }));
  } }],
});
const m = await import(pathToFileURL(out));
let passes = 0;
const check = (name, fn) => { fn(); passes += 1; console.log('ok -', name); };

const PREFIX = 'https://gzktuteedbtnaxfdylyu.supabase.co/storage/v1/object/public/product-images/';
const DOC = {
  version: 1,
  blocks: [
    { type: 'heading', align: 'center', text: [{ text: 'Hand-made ' }, { text: 'tote', bold: true }] },
    { type: 'paragraph', text: [{ text: 'Line one\nLine ' }, { text: 'two', italic: true, underline: true }] },
    { type: 'paragraph', text: [] },
    { type: 'bullets', items: [[{ text: '40 cm' }], [{ text: 'Washable', bold: true }]] },
    { type: 'numbers', items: [[{ text: 'Order' }]] },
    { type: 'photo', url: `${PREFIX}t1/descriptions/a.webp`, width: 60, ratio: 1.5, labels: [{ x: 10, y: 20.5, text: 'Zip' }] },
    { type: 'paragraph', align: 'center', text: [{ text: 'Thanks!' }] },
  ],
};

check('a description goes into the editor and comes back the same', () => {
  const editor = m.editorFromDoc(DOC);
  assert.equal(editor.type, 'doc');
  assert.deepEqual(editor.content[1].content, [
    { type: 'text', text: 'Line one' }, { type: 'hardBreak' }, { type: 'text', text: 'Line ' },
    { type: 'text', text: 'two', marks: [{ type: 'italic' }, { type: 'underline' }] },
  ]);
  assert.deepEqual(editor.content[0].attrs, { textAlign: 'center', level: 2 });
  assert.equal(editor.content.at(-1).type, 'paragraph', 'room to type after the last block');
  assert.deepEqual(m.docFromEditor(editor), DOC);
});

check('from the editor: runs joined, uploads still on their way and empty ends left out, labels tidied', () => {
  const json = {
    type: 'doc',
    content: [
      { type: 'paragraph' },
      { type: 'paragraph', attrs: { textAlign: 'left' }, content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }, { type: 'text', text: 'c', marks: [{ type: 'bold' }, { type: 'link' }] }] },
      { type: 'photo', attrs: { url: null, preview: 'blob:x', uploadId: 'up-1', width: 100, ratio: 1 } },
      { type: 'photo', attrs: { url: `${PREFIX}t1/d/b.webp`, width: 12.4, ratio: 40, labels: [
        { x: -5, y: 140, text: '  Corner  ' }, { x: 50, y: 50, text: '   ' }, ...Array.from({ length: 8 }, (_, i) => ({ x: i, y: i, text: `L${i}` })),
      ] } },
      { type: 'paragraph' },
      { type: 'paragraph', content: [{ type: 'text', text: '   ' }] },
    ],
  };
  assert.deepEqual(m.docFromEditor(json), {
    version: 1,
    blocks: [
      { type: 'paragraph', text: [{ text: 'ab' }, { text: 'c', bold: true }] },
      { type: 'photo', url: `${PREFIX}t1/d/b.webp`, width: 20, ratio: 19.9, labels: [
        { x: 0, y: 100, text: 'Corner' }, { x: 0, y: 0, text: 'L0' }, { x: 1, y: 1, text: 'L1' }, { x: 2, y: 2, text: 'L2' }, { x: 3, y: 3, text: 'L3' }, { x: 4, y: 4, text: 'L4' },
      ] },
    ],
  });
});

const html = (doc, translate) => m.renderToStaticMarkup(m.createElement(m.RichDescription, { doc, translate }));

check('buyers see the formatting; a translated piece shows translated without its marks', () => {
  const plain = html(DOC);
  assert.match(plain, /<h3 class="sellio-desc-heading" style="text-align:center">Hand-made <strong>tote<\/strong><\/h3>/);
  assert.match(plain, /Line one\nLine <em><u>two<\/u><\/em>/);
  assert.match(plain, /<ul><li>40 cm<\/li><li><strong>Washable<\/strong><\/li><\/ul><ol><li>Order<\/li><\/ol>/);
  assert.match(plain, /width:60%/);
  assert.match(plain, /aspect-ratio:1.5/);
  const zh = { 'Hand-made tote': '手工托特包', Zip: '拉链' };
  const translated = html(DOC, (t) => zh[t]);
  assert.match(translated, /<h3 class="sellio-desc-heading" style="text-align:center">手工托特包<\/h3>/);
  assert.match(translated, /Line <em><u>two<\/u><\/em>/, 'untranslated pieces keep their marks');
  assert.match(translated, /aria-label="拉链"/, 'a label translated');
});

check('photos from anywhere but Sellio’s storage don’t show', () => {
  const doc = { version: 1, blocks: [
    { type: 'photo', url: 'https://evil.example/x.png', width: 100, ratio: 1 },
    { type: 'photo', url: `${PREFIX}t1/x.png" onerror="alert(1)`, width: 100, ratio: 1 },
    { type: 'photo', url: `${PREFIX}t1/ok.png`, width: 100, ratio: 1 },
  ] };
  const out = html(doc);
  assert.equal((out.match(/<img /g) || []).length, 1);
  assert.ok(out.includes('t1/ok.png') && !out.includes('evil') && !out.includes('onerror'));
});

check('food details: who it suits, the spice, what it contains, portion, keeps, ingredients', () => {
  const words = (k) => `[${k}]`;
  const out = m.renderToStaticMarkup(m.createElement(m.FoodDetails, {
    info: { allergens: ['milk', 'egg', 'pork'], spice: 2, suits: ['vegan', 'halal_certified'], portion: 'Serves 2', ingredients: 'Rice', keeps: '  ' },
    word: words, translate: (t) => (t === 'Serves 2' ? '2 人份' : undefined),
  }));
  assert.match(out, /\[title\]/);
  assert.match(out, /\[halal_certified\].*\[vegan\]/, 'in the usual order');
  assert.match(out, /🌶️🌶️<\/span>\[spice2\]/);
  assert.match(out, /<b>\[contains\]<\/b> \[egg\] · \[milk\]/, 'only the allergens it knows, in order');
  assert.match(out, /\[portion\]<\/dt><dd[^>]*>2 人份/);
  assert.ok(!out.includes('[keeps]'), 'nothing for what’s left empty');
  assert.equal(m.renderToStaticMarkup(m.createElement(m.FoodDetails, { info: { allergens: [] }, word: words })), '');
});

await rm(dir, { recursive: true, force: true });
console.log(`\n${passes} checks passed`);
