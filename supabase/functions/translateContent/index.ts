// translateContent — v3 (guarded). Deploy with verify_jwt: false (unchanged; the
// public storefront calls it without a login).
// v2: only text that is really on an open store's menu gets translated (product names and
// descriptions, category names, featured-section titles, and since 29 Nov 2026 the pieces of
// rich descriptions and food details, checked by storefront_texts_allowed), so the function
// can't be used as a free translator; at most 500 texts per call, each up to 2,000 characters.
// Other texts are simply left out of the reply, and the page shows them in the original
// language, as it already does when a translation is missing.
// Indonesia (Alvin, 12 Nov 2026): Bahasa Indonesia joins Chinese and Malay, and English too,
// for a menu an Indonesian shop writes in Indonesian (the store page asks for the visitor's
// language, never the menu's own).
// v3 (Alvin, 29 Nov 2026): a text of several lines is translated line by line. It used to come
// back as its first line only (the translator is sent numbered lines), and was cached that way.
// Each line is cached on its own, so a cut-short whole-text translation from before is never
// read again; a one-line text is cached exactly as before. The translator gets at most 40 lines
// (6,000 characters) at a time; a line it doesn't answer for (or an error) is shown as written
// and not cached, so it's asked for again next time. The reply's keys are the texts as sent
// (and, as before, trimmed).
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const LANG_NAMES: Record<string, string> = {
  zh: 'Simplified Chinese',
  ms: 'Bahasa Melayu (Malay)',
  id: 'Bahasa Indonesia (Indonesian)',
  en: 'English',
};
const MAX_TEXTS = 500;
const MAX_TEXT_CHARS = 2000;
const BATCH_LINES = 40;
const BATCH_CHARS = 6000;
const HASHES_PER_LOOKUP = 100;

async function sha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

// A text's lines, each without the spaces at its ends (an empty one stays, as a blank line).
const linesOf = (text: string) => text.split(/\r?\n/).map((line) => line.trim());

// Lines to translate, in batches the translator answers in full.
function batches(lines: string[]): string[][] {
  const out: string[][] = [];
  let current: string[] = [];
  let chars = 0;
  for (const line of lines) {
    if (current.length && (current.length >= BATCH_LINES || chars + line.length > BATCH_CHARS)) {
      out.push(current);
      current = [];
      chars = 0;
    }
    current.push(line);
    chars += line.length;
  }
  if (current.length) out.push(current);
  return out;
}

// One batch: its lines' translations (only those the reply has).
async function translate(lines: string[], language: string): Promise<Map<string, string>> {
  const got = new Map<string, string>();
  const numbered = lines.map((t, i) => `${i + 1}. ${t}`).join('\n');
  const claudeRes = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': Deno.env.get('ANTHROPIC_API_KEY')!,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 8192,
      messages: [{
        role: 'user',
        content: `Translate each numbered line into ${LANG_NAMES[language]}. This is for a food/retail ordering app menu, so keep translations natural, concise, and appropriate for a storefront (not overly literal). Reply with ONLY the translations, one per line, in the exact same numbered format, nothing else:\n\n${numbered}`,
      }],
    }),
  });
  if (!claudeRes.ok) {
    console.warn(`translateContent: translator answered ${claudeRes.status}`);
    return got;
  }
  const claudeData = await claudeRes.json();
  const responseText: string = claudeData.content?.[0]?.text || '';
  for (const raw of responseText.split('\n')) {
    const match = raw.trim().match(/^(\d+)\.\s*(.+)$/);
    if (!match) continue;
    const index = parseInt(match[1]) - 1;
    if (index >= 0 && index < lines.length && !got.has(lines[index])) got.set(lines[index], match[2].trim());
  }
  return got;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { texts, language } = await req.json();

    if (!Array.isArray(texts) || texts.length === 0 || !language) {
      return new Response(JSON.stringify({ error: 'texts (array) and language are required' }), {
        status: 400, headers: corsHeaders,
      });
    }
    if (typeof language !== 'string' || !Object.hasOwn(LANG_NAMES, language)) {
      return new Response(JSON.stringify({ error: `Unsupported language: ${language}` }), {
        status: 400, headers: corsHeaders,
      });
    }
    if (texts.length > MAX_TEXTS) {
      return new Response(JSON.stringify({ error: `At most ${MAX_TEXTS} texts per request` }), {
        status: 400, headers: corsHeaders,
      });
    }

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } }
    );

    // Only text that is on an open store's menu (exact match).
    const candidates = [...new Set(texts.filter((t: unknown): t is string =>
      typeof t === 'string' && t.trim() !== '' && t.length <= MAX_TEXT_CHARS))];
    const { data: allowedTexts, error: allowError } = candidates.length
      ? await supabase.rpc('storefront_texts_allowed', { p_texts: candidates })
      : { data: [], error: null };
    if (allowError) throw allowError;
    const allowed = new Set<string>(allowedTexts || []);
    const skipped = candidates.length - allowed.size;
    if (skipped > 0) console.log(`translateContent: skipped ${skipped} text(s) not on any open store's menu`);

    const wanted = candidates.filter((t) => allowed.has(t));
    if (wanted.length === 0) {
      return new Response(JSON.stringify({ translations: {} }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // Each line once, cached on its own.
    const lines = [...new Set(wanted.flatMap(linesOf).filter(Boolean))];
    const hashes = await Promise.all(lines.map(sha256));
    const lineOfHash = new Map(hashes.map((h, i) => [h, lines[i]]));
    const translated = new Map<string, string>();
    for (let i = 0; i < hashes.length; i += HASHES_PER_LOOKUP) {
      const { data: cached } = await supabase
        .from('translations')
        .select('source_hash, translated_text')
        .eq('language', language)
        .in('source_hash', hashes.slice(i, i + HASHES_PER_LOOKUP));
      for (const row of cached || []) {
        const line = lineOfHash.get(row.source_hash);
        if (line) translated.set(line, row.translated_text);
      }
    }
    const fromCache = translated.size;

    // The rest from the translator; only what it answered for is cached.
    const missing = lines.filter((line) => !translated.has(line));
    if (missing.length > 0) {
      const answers = await Promise.all(batches(missing).map((batch) => translate(batch, language).catch((error) => {
        console.warn('translateContent: translator failed:', (error as Error).message);
        return new Map<string, string>();
      })));
      const rowsToInsert = [];
      for (const answer of answers) {
        for (const [line, text] of answer) {
          translated.set(line, text);
          rowsToInsert.push({ source_hash: hashes[lines.indexOf(line)], source_text: line, language, translated_text: text });
        }
      }
      if (rowsToInsert.length > 0) {
        const { error: insertError } = await supabase.from('translations').upsert(rowsToInsert, { onConflict: 'source_hash,language' });
        if (insertError) console.warn('translateContent: cache insert warning:', insertError.message);
      }
      console.log(`translateContent: ${rowsToInsert.length} of ${missing.length} new line(s) translated, ${fromCache} from cache | lang=${language}`);
    } else {
      console.log(`translateContent: all ${lines.length} line(s) served from cache | lang=${language}`);
    }

    // Each text put back together, line by line (a line not translated stays as written).
    const result: Record<string, string> = {};
    for (const text of wanted) {
      const whole = linesOf(text).map((line) => (line ? translated.get(line) ?? line : '')).join('\n');
      result[text] = whole;
      const trimmed = text.trim();
      if (trimmed !== text && !(trimmed in result)) {
        result[trimmed] = linesOf(trimmed).map((line) => (line ? translated.get(line) ?? line : '')).join('\n');
      }
    }

    return new Response(JSON.stringify({ translations: result }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error) {
    console.error('translateContent error:', error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500, headers: corsHeaders,
    });
  }
});
