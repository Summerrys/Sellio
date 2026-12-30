// The work of check-items: takes items from the database's list, shows each to the AI, and saves what it says.
import { ANSWER, KINDS, VERDICTS, rules } from './rules.ts';

export const FIRST = 'claude-haiku-5-5'; // looks at every item
export const SECOND = 'claude-sonnet-5-6'; // looks again at what the first didn't clear; its answer counts
const AT_ONCE = 8, PHOTOS = 12, WORDS = 4_000, RUN_MS = 100_000, ASK_MS = 60_000, COPY_BYTES = 1_500_000;

export type Item = { product_id: string; seen: string; tries: number; name: string; description: string | null; price: number; currency: string; image_url: string | null; images: unknown; description_doc: any; variants: unknown; tags: unknown; food_info: unknown; listed_at: string; shop: string; seller: string; industry: string | null; country: string };
export type Answer = { verdict: string; kind: string; sure: boolean; reason: string; photo: number };
export type Deps = {
  rpc: (name: string, args: Record<string, unknown>) => Promise<any>;
  ask: (body: Record<string, unknown>, ms: number) => Promise<{ status: number; data: any }>;
  photo: (url: string) => Promise<{ type: string; bytes: Uint8Array } | null>;
  now?: () => number;
  log?: (line: string) => void;
};

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

// Its main photo, the others, and the ones in its description, each once.
export function photosOf(item: Partial<Item>) {
  const all = [item.image_url, ...(Array.isArray(item.images) ? item.images : []).map((i: any) => (typeof i === 'string' ? i : i?.url)),
    ...(Array.isArray(item.description_doc?.blocks) ? item.description_doc.blocks : []).filter((b: any) => b?.type === 'photo').map((b: any) => b.url)];
  return [...new Set(all.map((u) => (typeof u === 'string' ? u.trim() : '')).filter((u) => /^https:\/\//.test(u)))].slice(0, PHOTOS);
}
const optionsOf = (item: Partial<Item>) => (Array.isArray(item.variants) ? item.variants : []).map((g: any) => `${text(g?.name, 60)}: ${(Array.isArray(g?.options) ? g.options : []).map((o: any) => text(o?.label, 60)).filter(Boolean).join(', ')}`).filter((l) => l !== ': ').slice(0, 10);

export function question(item: Item) {
  const seller = item.seller === 'individual' ? 'a home seller' : `a business${item.industry ? ` (${text(item.industry, 40)})` : ''}`;
  const listing = { name: text(item.name, 300), price: `${item.price} ${item.currency}`, description: text(item.description, WORDS), options: optionsOf(item), tags: Array.isArray(item.tags) ? item.tags.map((t) => text(t, 60)).filter(Boolean).slice(0, 20) : [] };
  return `The seller is ${seller} called "${text(item.shop, 80).replace(/"/g, '')}". The listing, as the seller wrote it:\n<listing>\n${JSON.stringify(listing, null, 1).replace(/<\/?listing>/gi, '')}\n</listing>`;
}

const base64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 32_768) s += String.fromCharCode(...bytes.subarray(i, i + 32_768)); return btoa(s); };

export function read(data: any): Answer | 'refused' | null {
  if (data?.stop_reason === 'refusal') return 'refused';
  const words = (Array.isArray(data?.content) ? data.content : []).filter((b: any) => b?.type === 'text').map((b: any) => b.text ?? '').join('');
  try {
    const a = JSON.parse(words);
    if (!(VERDICTS as readonly string[]).includes(a?.verdict)) return null;
    return { verdict: a.verdict, kind: (KINDS as readonly string[]).includes(a.kind) ? a.kind : 'other', sure: a.sure === true, reason: text(a.reason, 400), photo: Number.isInteger(a.photo) ? a.photo : 0 };
  } catch { return null; }
}

// One look by one model. When the AI can't fetch a photo by its link, the photo is sent along instead.
async function look(deps: Deps, model: string, item: Item, photos: string[]): Promise<Answer | 'refused'> {
  const send = (images: { url: string; source: unknown }[]) => deps.ask({
    model, max_tokens: 4_000, system: rules(item.country || 'Singapore'),
    output_config: { format: { type: 'json_schema', schema: ANSWER } },
    messages: [{ role: 'user', content: [...images.flatMap((i, n) => [{ type: 'text', text: `Photo ${n + 1}:` }, { type: 'image', source: i.source }]), { type: 'text', text: question(item) }] }],
  }, ASK_MS);
  let answer = await send(photos.map((url) => ({ url, source: { type: 'url', url } })));
  if (answer.status === 400 && photos.length) {
    const got = await Promise.all(photos.map(async (url) => ({ url, file: await deps.photo(url).catch(() => null) })));
    const here = got.filter((g) => g.file);
    if (!here.length) throw new Error(`none of its ${photos.length} photos could be read`);
    answer = await send(here.map((g) => ({ url: g.url, source: { type: 'base64', media_type: g.file!.type, data: base64(g.file!.bytes) } })));
  }
  if (answer.status !== 200) throw new Error(`the AI answered ${answer.status}: ${JSON.stringify(answer.data?.error ?? '').slice(0, 200)}`);
  const said = read(answer.data);
  if (!said) throw new Error(`the AI's answer couldn't be read (${answer.data?.stop_reason})`);
  return said;
}

export async function judge(deps: Deps, item: Item, heard?: (model: string, said: Answer | 'refused') => void): Promise<Answer> {
  const photos = photosOf(item), first = await look(deps, FIRST, item, photos);
  heard?.(FIRST, first);
  if (first !== 'refused' && first.verdict === 'clear' && first.sure) return first;
  const second = await look(deps, SECOND, item, photos);
  heard?.(SECOND, second);
  if (second !== 'refused') return second;
  // Both kinds of refusal happen with drugs, weapons and the like: a person looks at it.
  return { verdict: 'banned', kind: first !== 'refused' && first.verdict !== 'clear' ? first.kind : 'other', sure: false, reason: 'The AI wouldn’t describe this item, which happens with things like drugs and weapons. Please look at it yourself.', photo: 0 };
}

// For trying the rules: what the AI makes of a made-up item, and what each model said. Nothing is saved, and no one is told.
export async function tryOut(deps: Deps, item: Item) {
  const looks: Record<string, unknown> = {};
  try { return { name: item.name, ...(await judge(deps, item, (model, said) => { looks[model] = said; })), looks }; }
  catch (error) { return { name: item?.name, error: String((error as Error)?.message ?? error).slice(0, 300), looks }; }
}

async function one(deps: Deps, secret: string, item: Item) {
  try {
    const a = await judge(deps, item), photos = photosOf(item);
    let copy: { type: string; bytes: Uint8Array } | null = null;
    if (a.verdict !== 'clear') { const url = photos[Math.max(0, Math.min(photos.length, a.photo) - 1)]; copy = url ? await deps.photo(url).catch(() => null) : null; if (copy && copy.bytes.length > COPY_BYTES) copy = null; }
    const saved = await deps.rpc('item_check_save', {
      p_secret: secret, p_product_id: item.product_id, p_seen: item.seen, p_verdict: a.verdict,
      ...(a.verdict === 'clear' ? {} : { p_kind: a.kind, p_reason: a.reason, p_sure: a.sure, p_item: { name: text(item.name, 300), description: (item.description ?? '').slice(0, WORDS), price: item.price, options: optionsOf(item), photos, listed_at: item.listed_at }, p_photo: copy ? base64(copy.bytes) : null, p_photo_type: copy?.type ?? null }),
    });
    return saved?.flag_id ? 'flagged' : 'clear';
  } catch (error) {
    // It stays on the list, and is given out again after 3 minutes.
    deps.log?.(`check-items: ${item.product_id} (try ${item.tries}): ${String((error as Error)?.message ?? error).slice(0, 300)}`);
    return 'failed';
  }
}

export async function run(deps: Deps, secret: string, first: Item[]) {
  const now = deps.now ?? Date.now, started = now(), count = { clear: 0, flagged: 0, failed: 0 };
  for (let items = first; items.length;) {
    const how = await Promise.all(items.map((i) => one(deps, secret, i)));
    for (const h of how) count[h as keyof typeof count] += 1;
    if (how.includes('flagged')) await deps.rpc('item_flags_tell', { p_secret: secret });
    if (now() - started > RUN_MS || !how.some((h) => h !== 'failed')) break; // (the database asks again for the rest)
    items = (await deps.rpc('item_checks_take', { p_secret: secret, p_limit: AT_ONCE }))?.items ?? [];
  }
  deps.log?.(`check-items: ${count.clear} clear, ${count.flagged} flagged, ${count.failed} failed, ${now() - started} ms`);
  return count;
}
export const TAKE = AT_ONCE;
