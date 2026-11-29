// Rich item descriptions (Alvin, 29 Nov 2026): words and photos, as Taobao and Shopee do, for
// every item: home sellers' listings and businesses' products, café and restaurant menus too.
//
// products.description_doc (version 1):
//   { version: 1, blocks: [
//       { type: 'heading' | 'paragraph', align?: 'left' | 'center',
//         text: [{ text, bold?, italic?, underline? }] },          // a "\n" in text: a line break
//       { type: 'bullets' | 'numbers', items: [[runs], …] },
//       { type: 'photo', url, width: 20–100 (% of the description's width), ratio: width / height,
//         labels?: [{ x: 0–100, y: 0–100 (% across and down the photo), text }] },
//   ] }
// The database checks the same rules and keeps products.description as the plain words
// (supabase/migrations/20261129100000_rich_item_descriptions.sql): descriptionText here gives the
// very same words, and descriptionTexts the same pieces for translating.
//
// products.food_info: { allergens?: [...], spice?: 0–3, suits?: [...], portion?, keeps?, ingredients? }

export const DOC_VERSION = 1;
export const MAX_PHOTOS = 10;
export const MAX_LABELS = 6;
export const MAX_LABEL_CHARS = 80;
export const MIN_PHOTO_WIDTH = 20;
export const MAX_PHOTO_WIDTH = 100;

export const ALLERGENS = ['egg', 'milk', 'peanuts', 'tree_nuts', 'gluten', 'shellfish', 'fish', 'soy', 'sesame'];
export const SUITS = ['halal_certified', 'no_pork_no_lard', 'vegetarian', 'vegan'];
export const SPICE_LEVELS = [0, 1, 2, 3];
export const FOOD_TEXT_LIMITS = { portion: 80, keeps: 80, ingredients: 1000 };

// Where a shop's description photos live (the database allows no others).
export const photoPrefix = (supabaseUrl) => `${String(supabaseUrl || '').replace(/\/+$/, '')}/storage/v1/object/public/product-images/`;
export const photoFolder = (supabaseUrl, tenantId) => `${photoPrefix(supabaseUrl)}${tenantId}/`;

export function photoUrlAllowed(url, supabaseUrl, tenantId) {
  if (typeof url !== 'string' || !tenantId || url.length > 600 || url.includes('..')) return false;
  const folder = photoFolder(supabaseUrl, tenantId);
  return url.startsWith(folder) && /^[A-Za-z0-9._~%/-]+$/.test(url.slice(folder.length));
}

// Buyers' pages: a photo from Sellio's own photo storage (any shop's folder).
export function isSellioPhoto(url, supabaseUrl) {
  if (typeof url !== 'string' || url.length > 600 || url.includes('..')) return false;
  const prefix = photoPrefix(supabaseUrl);
  return url.startsWith(prefix) && /^[A-Za-z0-9._~%/-]+$/.test(url.slice(prefix.length));
}

// The same ends the database trims (btrim with ' \n\t\r'): a piece to translate is asked for
// exactly as the database lists it.
export const trimEnds = (s) => String(s).replace(/^[ \n\t\r]+|[ \n\t\r]+$/g, '');

export const runsText = (runs) => (Array.isArray(runs)
  ? runs.map((run) => (typeof run?.text === 'string' ? run.text : '')).join('')
  : '');

const blocksOf = (doc) => (Array.isArray(doc?.blocks) ? doc.blocks : []);
const isTextBlock = (block) => block?.type === 'heading' || block?.type === 'paragraph';
const isListBlock = (block) => block?.type === 'bullets' || block?.type === 'numbers';

// The plain words (products.description): a line a heading or paragraph, "• " or "1. " before
// a list's items, no photos; null when there are no words.
export function descriptionText(doc) {
  const lines = [];
  for (const block of blocksOf(doc)) {
    if (isTextBlock(block)) lines.push(runsText(block.text));
    else if (isListBlock(block) && Array.isArray(block.items)) {
      block.items.forEach((item, i) => lines.push(`${block.type === 'bullets' ? '• ' : `${i + 1}. `}${runsText(item)}`));
    }
  }
  const text = trimEnds(lines.join('\n'));
  return text || null;
}

// The pieces a buyer's language switch translates, in order: each heading, paragraph and list
// item, then each photo label (as the database lists them for the translator).
export function descriptionTexts(doc) {
  const out = [];
  for (const block of blocksOf(doc)) {
    if (isTextBlock(block)) out.push(trimEnds(runsText(block.text)));
    else if (isListBlock(block) && Array.isArray(block.items)) block.items.forEach((item) => out.push(trimEnds(runsText(item))));
    else if (block?.type === 'photo' && Array.isArray(block.labels)) {
      block.labels.forEach((label) => out.push(trimEnds(typeof label?.text === 'string' ? label.text : '')));
    }
  }
  return out.filter(Boolean);
}

// The first words a buyer reads (a heading's, a paragraph's or a list item's), as the
// translator has them: the listing card's line under Details.
export function firstWords(doc) {
  for (const block of blocksOf(doc)) {
    const pieces = isTextBlock(block) ? [runsText(block.text)]
      : isListBlock(block) && Array.isArray(block.items) ? block.items.map(runsText) : [];
    const found = pieces.map(trimEnds).find(Boolean);
    if (found) return found;
  }
  return '';
}

export const docPhotos = (doc) => blocksOf(doc).filter((block) => block?.type === 'photo' && typeof block.url === 'string');
export const photoCount = (doc) => docPhotos(doc).length;
export const photoUrls = (doc) => docPhotos(doc).map((block) => block.url);

export function hasDescription(doc) {
  return !!descriptionText(doc) || photoCount(doc) > 0;
}

// Only plain paragraphs: nothing a plain description can't show. The form saves these as plain
// words (products.description alone), as before.
export function isPlainDoc(doc) {
  return blocksOf(doc).every((block) => block?.type === 'paragraph'
    && (block.align || 'left') === 'left'
    && (block.text || []).every((run) => !run.bold && !run.italic && !run.underline));
}

// Joins runs with the same marks and drops empty ones (and marks that aren't set).
export function normalizeRuns(runs) {
  const out = [];
  for (const run of Array.isArray(runs) ? runs : []) {
    const text = typeof run?.text === 'string' ? run.text : '';
    if (!text) continue;
    const next = { text };
    if (run.bold) next.bold = true;
    if (run.italic) next.italic = true;
    if (run.underline) next.underline = true;
    const last = out[out.length - 1];
    if (last && !!last.bold === !!next.bold && !!last.italic === !!next.italic && !!last.underline === !!next.underline) {
      last.text += text;
    } else {
      out.push(next);
    }
  }
  return out;
}

// A plain description as paragraphs (a line each), for the editor.
export function fromPlainText(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  while (lines.length && !lines[0].trim()) lines.shift();
  return {
    version: DOC_VERSION,
    blocks: lines.map((line) => ({ type: 'paragraph', text: line ? [{ text: line }] : [] })),
  };
}

// The rich description to show: the saved one, or the plain words as paragraphs.
export function docForDisplay(product) {
  const doc = product?.description_doc;
  if (doc && Array.isArray(doc.blocks) && doc.blocks.length) return doc;
  const text = trimEnds(product?.description || '');
  return text ? fromPlainText(text) : null;
}

// ── Food details ──

// Food details with only what's allowed and filled in; null when nothing is.
export function cleanFoodInfo(info) {
  if (!info || typeof info !== 'object') return null;
  const out = {};
  const allergens = ALLERGENS.filter((a) => Array.isArray(info.allergens) && info.allergens.includes(a));
  if (allergens.length) out.allergens = allergens;
  if (SPICE_LEVELS.includes(info.spice)) out.spice = info.spice;
  const suits = SUITS.filter((s) => Array.isArray(info.suits) && info.suits.includes(s));
  if (suits.length) out.suits = suits;
  for (const [key, limit] of Object.entries(FOOD_TEXT_LIMITS)) {
    const value = typeof info[key] === 'string' ? info[key].slice(0, limit) : '';
    if (value.trim()) out[key] = value;
  }
  return Object.keys(out).length ? out : null;
}

// The food details' own words (portion, keeps, ingredients) for translating.
export function foodTexts(info) {
  if (!info || typeof info !== 'object') return [];
  return ['portion', 'keeps', 'ingredients']
    .map((key) => (typeof info[key] === 'string' ? trimEnds(info[key]) : ''))
    .filter(Boolean);
}
