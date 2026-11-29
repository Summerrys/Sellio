// Between a rich description (src/lib/richDescription.js) and the editor's own document
// (TipTap / ProseMirror JSON in DescriptionEditor.jsx): paragraphs and headings (centred or
// not), bullet and numbered lists (one paragraph an item), photos, and bold, italic and
// underline. Kept apart from the editor so tests can check both ways without a browser.
import {
  DOC_VERSION, MAX_LABELS, MAX_LABEL_CHARS, MIN_PHOTO_WIDTH, MAX_PHOTO_WIDTH, normalizeRuns, runsText,
} from '@/lib/richDescription';

const MARKS = ['bold', 'italic', 'underline'];
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const round = (n, places) => Math.round(n * 10 ** places) / 10 ** places;

// A photo's width (% of the description), ratio (width / height) and labels, as saved.
export const photoWidth = (width) => clamp(Math.round(Number(width) || MAX_PHOTO_WIDTH), MIN_PHOTO_WIDTH, MAX_PHOTO_WIDTH);
export const photoRatio = (ratio) => clamp(round(Number(ratio) || 1, 4), 0.06, 19.9);
export function cleanLabels(labels) {
  return (Array.isArray(labels) ? labels : [])
    .map((label) => ({
      x: round(clamp(Number(label?.x) || 0, 0, 100), 1),
      y: round(clamp(Number(label?.y) || 0, 0, 100), 1),
      text: String(label?.text || '').trim().slice(0, MAX_LABEL_CHARS).trim(),
    }))
    .filter((label) => label.text)
    .slice(0, MAX_LABELS);
}

// Editor inline content → runs (a line break: "\n").
function runsFrom(content) {
  const runs = [];
  for (const node of content || []) {
    if (node.type === 'hardBreak') runs.push({ text: '\n' });
    else if (node.type === 'text' && node.text) {
      const run = { text: node.text };
      for (const mark of node.marks || []) if (MARKS.includes(mark.type)) run[mark.type] = true;
      runs.push(run);
    }
  }
  return normalizeRuns(runs);
}

// Runs → editor inline content.
function contentFrom(runs) {
  const out = [];
  for (const run of normalizeRuns(runs)) {
    const marks = MARKS.filter((mark) => run[mark]).map((type) => ({ type }));
    run.text.split('\n').forEach((part, i) => {
      if (i > 0) out.push({ type: 'hardBreak' });
      if (part) out.push(marks.length ? { type: 'text', text: part, marks } : { type: 'text', text: part });
    });
  }
  return out;
}

const blank = (block) => block.type === 'paragraph' && !runsText(block.text).trim();

// The editor's document → a rich description. Photos still uploading (no address yet) are left
// out; so are empty paragraphs at the start and end.
export function docFromEditor(json) {
  const blocks = [];
  for (const node of json?.content || []) {
    if (node.type === 'paragraph' || node.type === 'heading') {
      const block = { type: node.type, text: runsFrom(node.content) };
      if (node.attrs?.textAlign === 'center') block.align = 'center';
      blocks.push(block);
    } else if (node.type === 'bulletList' || node.type === 'orderedList') {
      const items = (node.content || [])
        .filter((item) => item.type === 'listItem')
        .map((item) => runsFrom((item.content || []).flatMap((child, i) => (
          child.type === 'paragraph' ? [...(i > 0 ? [{ type: 'hardBreak' }] : []), ...(child.content || [])] : []
        ))));
      if (items.length) blocks.push({ type: node.type === 'bulletList' ? 'bullets' : 'numbers', items });
    } else if (node.type === 'photo' && node.attrs?.url) {
      const block = { type: 'photo', url: node.attrs.url, width: photoWidth(node.attrs.width), ratio: photoRatio(node.attrs.ratio) };
      const labels = cleanLabels(node.attrs.labels);
      if (labels.length) block.labels = labels;
      blocks.push(block);
    }
  }
  while (blocks.length && blank(blocks[blocks.length - 1])) blocks.pop();
  while (blocks.length && blank(blocks[0])) blocks.shift();
  return { version: DOC_VERSION, blocks };
}

// A rich description → the editor's document.
export function editorFromDoc(doc) {
  const content = [];
  for (const block of doc?.blocks || []) {
    if (block.type === 'paragraph' || block.type === 'heading') {
      const attrs = { textAlign: block.align === 'center' ? 'center' : 'left' };
      if (block.type === 'heading') attrs.level = 2;
      const inline = contentFrom(block.text);
      content.push(inline.length ? { type: block.type, attrs, content: inline } : { type: block.type, attrs });
    } else if (block.type === 'bullets' || block.type === 'numbers') {
      content.push({
        type: block.type === 'bullets' ? 'bulletList' : 'orderedList',
        content: (block.items || []).map((runs) => {
          const inline = contentFrom(runs);
          return { type: 'listItem', content: [inline.length ? { type: 'paragraph', content: inline } : { type: 'paragraph' }] };
        }),
      });
    } else if (block.type === 'photo' && block.url) {
      content.push({
        type: 'photo',
        attrs: { url: block.url, width: photoWidth(block.width), ratio: photoRatio(block.ratio), labels: cleanLabels(block.labels) },
      });
    }
  }
  if (!content.length || content[content.length - 1].type !== 'paragraph') content.push({ type: 'paragraph', attrs: { textAlign: 'left' } });
  return { type: 'doc', content };
}
