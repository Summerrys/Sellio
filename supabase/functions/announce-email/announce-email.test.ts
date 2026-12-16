// announce-email's tests (not deployed). Run, from the repository's folder:
//   DENO_DIR=/tmp/deno-scratch/cache deno test --no-config supabase/functions/announce-email/announce-email.test.ts
// Covers the email as written (scripts/email-templates.py → email.ts) and filled in (each blank
// once, so an admin's words that look like a blank stay as they are), the message as the person
// gets it (subject, unsubscribe link in the footer and the List-Unsubscribe header), and the
// queue: how many are taken, each noted as sent or failed, more taken while some wait and time is
// left, a busy server tried once more, a refusal not, and nothing taken or sent without the
// secret or the mailbox's password. The SMTP client itself is welcome-email's, tested there.
import { deepStrictEqual as assertEquals, ok as assert } from 'node:assert/strict';
import { SmtpError, type SmtpOptions } from '../welcome-email/smtp.ts';
import { EMAIL } from './email.ts';
import { BATCH, BATCH_MAX, BUDGET_MS, PAUSE_MS, handle, pageLink, render, type Row } from './handler.ts';

const includes = (text: string, part: string, message?: string) =>
  assert(text.includes(part), message ?? `expected the text to include ${part}`);
const lacks = (text: string, part: string, message?: string) =>
  assert(!text.includes(part), message ?? `expected the text not to include ${part}`);

const decode = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\r\n/g, '')), (c) => c.charCodeAt(0)));
const words = (header: string) => header.replace(/=\?UTF-8\?B\?([^?]+)\?=\s*/g, (_m, b64) => decode(b64)).trim();
function parts(message: string) {
  const [head, ...rest] = message.split('\r\n\r\n');
  const boundary = /boundary="([^"]+)"/.exec(head)![1];
  const [text, html] = rest.join('\r\n\r\n').split(`--${boundary}`).slice(1, -1)
    .map((part) => decode(part.replace(/^\r\n/, '').split('\r\n\r\n')[1]));
  const subject = words(/^Subject: ((?:.*)(?:\r\n .*)*)/m.exec(head)![1].replace(/\r\n /g, ' '));
  return { head, subject, text, html };
}

const TOKEN = '0123456789abcdef0123456789abcdef';
const row = (over: Partial<Row> = {}): Row => ({
  id: 1, email: 'mei@example.com', title: 'Weekend treats near you', message: 'Fresh bakes from home bakers.',
  link: '/explore', token: TOKEN, ...over,
});

type Sent = { options: SmtpOptions; envelope: { from: string; to: string[] }; message: string };

// The database's side: the RPCs, over a list of waiting rows.
function database({ secretOk = true, waiting = [] as Row[] } = {}) {
  const rows = new Map(waiting.map((r) => [r.id, { row: r, status: 'pending', error: null as string | null }]));
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    if (fn === 'welcome_email_settings') return { data: secretOk ? { ok: true, copy_to: null } : { ok: false }, error: null };
    if (fn === 'announcement_email_claim') {
      if (!secretOk) return { data: { ok: false }, error: null };
      const limit = Math.max(1, Math.min(Number(args.p_limit ?? 10), 25));
      const taken = [...rows.values()].filter((r) => r.status === 'pending').slice(0, limit).map((r) => {
        r.status = 'sending';
        return r.row;
      });
      const pending = [...rows.values()].filter((r) => r.status === 'pending').length;
      return { data: { ok: true, emails: taken, pending }, error: null };
    }
    if (fn === 'announcement_email_done') {
      const r = rows.get(Number(args.p_id));
      if (!r || r.status !== 'sending') return { data: false, error: null };
      r.status = args.p_error ? 'failed' : 'sent';
      r.error = (args.p_error as string) ?? null;
      return { data: true, error: null };
    }
    return { data: null, error: { message: `no such function: ${fn}` } };
  };
  return { rpc, rows, calls };
}

function setup({ env = {} as Record<string, string>, failFor = {} as Record<string, Error[]>, msPerEmail = 0, ...db }:
  Parameters<typeof database>[0] & { env?: Record<string, string>; failFor?: Record<string, Error[]>; msPerEmail?: number } = {}) {
  const { rpc, rows, calls } = database(db);
  const sent: Sent[] = [];
  const waits: number[] = [];
  let clock = 0;
  const settings: Record<string, string> = { SMTP_USER: 'noreply@sellio.sg', SMTP_PASSWORD: 'mailbox-password', ...env };
  const deps = {
    rpc,
    env: (name: string) => settings[name] || undefined,
    send: async (options: SmtpOptions, envelope: { from: string; to: string[] }, message: string) => {
      clock += msPerEmail;
      const failure = failFor[envelope.to[0]]?.shift();
      if (failure) throw failure;
      sent.push({ options, envelope, message });
      return { accepted: envelope.to, rejected: [], reply: '250 OK' };
    },
    wait: async (ms: number) => {
      waits.push(ms);
      clock += ms;
    },
    now: () => clock,
  };
  const post = (body: unknown, secret = 'the-secret') =>
    handle(new Request('https://example.test/announce-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sellio-welcome': secret },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }), deps);
  return { post, rows, calls, sent, waits };
}

const people = (n: number) => Array.from({ length: n }, (_, i) =>
  row({ id: i + 1, email: `person${String(i + 1).padStart(2, '0')}@example.org` }));

Deno.test('the email as written: the stall, "Offers & news", the words, the button, the unsubscribe link, no company line', () => {
  const { subject, html, text } = EMAIL;
  assertEquals(subject, '{{title}}');
  includes(html, 'src="https://sellio.sg/branding/welcome/top.png"');
  includes(html, '>Offers &amp; news</p>');
  includes(html, '>{{title}}</h1>');
  includes(html, '>Open Sellio</a>');
  includes(html, '<a href="{{unsubscribe_link}}"');
  includes(text, 'Open Sellio: {{button_link}}');
  includes(text, 'Don’t want these? Unsubscribe: {{unsubscribe_link}}');
  includes(html + text, 'hello@sellio.sg');
  for (const gone of ['UEN', 'PTE. LTD.', 'trademarks']) lacks(html + text, gone, `no "${gone}"`);
  const blanks = new Set((html + text + subject).match(/\{\{\s*\w+\s*\}\}/g));
  assertEquals([...blanks].sort(), ['{{button_link}}', '{{email}}', '{{message}}', '{{title}}', '{{unsubscribe_link}}']);
});

Deno.test('filled in: the words, the page and the unsubscribe link, HTML-escaped in the HTML, each blank once', () => {
  const email = render(row({ title: 'Kuih & “treats” <today>', message: 'Pre-order by {{email}}, 6 pm.', link: '/store/h1-bakes?x=1&y=2' }));
  assertEquals(email.subject, 'Kuih & “treats” <today>');
  includes(email.html, '>Kuih &amp; “treats” &lt;today&gt;</h1>');
  includes(email.html, 'Pre-order by {{email}}, 6 pm.', 'words that look like a blank stay as they are');
  includes(email.text, 'Pre-order by {{email}}, 6 pm.');
  includes(email.html, 'href="https://sellio.sg/store/h1-bakes?x=1&amp;y=2"');
  includes(email.text, 'Open Sellio: https://sellio.sg/store/h1-bakes?x=1&y=2');
  includes(email.html, `href="https://sellio.sg/unsubscribe?t=${TOKEN}"`);
  includes(email.text, `Unsubscribe: https://sellio.sg/unsubscribe?t=${TOKEN}`);
  includes(email.html, 'a Sellio account with mei@example.com and');
  assertEquals(email.unsubscribe, `https://sellio.sg/unsubscribe?t=${TOKEN}`);
  assertEquals(render(row({ title: '  Two\n lines ' })).subject, 'Two lines');
});

Deno.test('the page it opens: Sellio’s own pages only, else Explore', () => {
  assertEquals(pageLink('/explore'), 'https://sellio.sg/explore');
  assertEquals(pageLink('/listing/abc'), 'https://sellio.sg/listing/abc');
  for (const bad of [null, '', 'https://evil.example', '//evil.example', '/\\evil', '/a b', 'explore', `/${'x'.repeat(300)}`]) {
    assertEquals(pageLink(bad), 'https://sellio.sg/explore', String(bad));
  }
});

Deno.test('never one without its words, its unsubscribe link or a real address, or with a blank it can’t fill', () => {
  for (const bad of [row({ title: ' ' }), row({ message: '' }), row({ token: '' }), row({ token: 'nope' }), row({ email: 'not an address' }), row({ email: 'x <y@example.com>' })]) {
    let threw = false;
    try {
      render(bad);
    } catch {
      threw = true;
    }
    assert(threw, JSON.stringify(bad));
  }
  let threw = false;
  try {
    render(row(), { subject: '{{title}}', html: '{{name}}', text: '{{title}}' });
  } catch {
    threw = true;
  }
  assert(threw, 'a template with another blank');
});

Deno.test('the message: from Sellio <noreply@sellio.sg>, replies to hello@sellio.sg, only the person, List-Unsubscribe', async () => {
  const t = setup({ waiting: [row({ title: 'Kuih raya 🎉 sale' })] });
  const res = await t.post({ send: 10 });
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, taken: 1, sent: 1, failed: [], pending: 0 });
  const [{ options, envelope, message }] = t.sent;
  assertEquals(envelope, { from: 'noreply@sellio.sg', to: ['mei@example.com'] });
  assertEquals([options.host, options.port, options.user, options.helo], ['smtp.hostinger.com', 465, 'noreply@sellio.sg', 'sellio.sg']);
  const { head, subject, html, text } = parts(message);
  assertEquals(subject, 'Kuih raya 🎉 sale');
  includes(head, 'From: Sellio <noreply@sellio.sg>');
  includes(head, 'Reply-To: Sellio <hello@sellio.sg>');
  includes(head, 'To: mei@example.com');
  includes(head, `\r\nList-Unsubscribe: <https://sellio.sg/unsubscribe?t=${TOKEN}>\r\n`);
  lacks(head, 'Bcc');
  includes(html, 'Kuih raya 🎉 sale</h1>');
  includes(text, `https://sellio.sg/unsubscribe?t=${TOKEN}`);
  assertEquals(t.rows.get(1)!.status, 'sent');
});

Deno.test('the queue: ten at a time, a second apart, each noted; more while some wait', async () => {
  const t = setup({ waiting: people(23) });
  const res = await t.post({ send: 10 });
  assertEquals(res.status, 200);
  const body = await res.json();
  assertEquals([body.taken, body.sent, body.failed.length, body.pending], [23, 23, 0, 0]);
  assertEquals(t.calls.filter((c) => c.fn === 'announcement_email_claim').map((c) => c.args.p_limit), [10, 10, 10]);
  assertEquals(t.waits, Array(22).fill(PAUSE_MS), 'a second between two emails');
  assertEquals([...t.rows.values()].every((r) => r.status === 'sent'), true);
  assertEquals(BATCH, 10);
});

Deno.test('the queue: a call stops taking more after its time; the rest wait for the next call', async () => {
  const t = setup({ waiting: people(40), msPerEmail: 2000 });
  const body = await (await t.post({ send: 10 })).json();
  assert(body.taken < 40 && body.taken >= 10, `took ${body.taken}`);
  assertEquals(body.taken % 10, 0, 'whole batches');
  assertEquals(body.pending, 40 - body.taken);
  assert(BUDGET_MS <= 60000, 'well inside the function’s time');
  const next = await (await t.post({ send: 10 })).json();
  assertEquals(next.taken + body.taken <= 40, true);
});

Deno.test('the queue: a busy server is tried once more, a refusal is not; failures are noted, not retried', async () => {
  const t = setup({
    waiting: people(3),
    failFor: {
      'person01@example.org': [new SmtpError('421 busy', 421)],
      'person02@example.org': [new SmtpError('550 no such mailbox', 550)],
    },
  });
  const body = await (await t.post({ send: 25 })).json();
  assertEquals([body.taken, body.sent], [3, 2]);
  assertEquals(body.failed, [{ email: 'p…@example.org', error: '550 no such mailbox' }]);
  assertEquals(t.rows.get(1)!.status, 'sent');
  assertEquals([t.rows.get(2)!.status, t.rows.get(2)!.error], ['failed', '550 no such mailbox']);
  assertEquals(t.sent.filter((s) => s.envelope.to[0] === 'person02@example.org').length, 0);
});

Deno.test('a row without its unsubscribe link is noted failed, not sent', async () => {
  const t = setup({ waiting: [row({ token: '' })] });
  const body = await (await t.post({ send: 1 })).json();
  assertEquals([body.taken, body.sent, t.sent.length], [1, 0, 0]);
  assertEquals(t.rows.get(1)!.status, 'failed');
});

Deno.test('nothing taken or sent: without the secret, without the mailbox’s password, or asked for anything else', async () => {
  const wrong = setup({ secretOk: false, waiting: people(2) });
  assertEquals((await wrong.post({ send: 10 }, 'wrong')).status, 403);
  assertEquals(wrong.calls.map((c) => c.fn), ['welcome_email_settings']);
  const noPassword = setup({ env: { SMTP_PASSWORD: '' }, waiting: people(2) });
  assertEquals((await noPassword.post({ send: 10 })).status, 503);
  assertEquals(noPassword.calls.map((c) => c.fn), ['welcome_email_settings']);
  const t = setup({ waiting: people(2) });
  assertEquals((await t.post({ test: { to: 'hello@sellio.sg' } })).status, 400);
  assertEquals((await t.post('not json')).status, 400);
  assertEquals((await handle(new Request('https://example.test/announce-email'), {
    rpc: t.calls.push as never, env: () => undefined,
  })).status, 405);
  assertEquals(t.sent.length + wrong.sent.length + noPassword.sent.length, 0);
  assertEquals(BATCH_MAX, 25);
  assertEquals((await (await t.post({ send: 99 })).json()).taken, 2, 'at most 25 at a time');
  assertEquals(t.calls.filter((c) => c.fn === 'announcement_email_claim').at(-1)!.args.p_limit, 25);
});
