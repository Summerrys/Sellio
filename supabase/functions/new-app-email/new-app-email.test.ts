// new-app-email's tests (not deployed). Run, from the repository's folder:
//   DENO_DIR=/tmp/denotool/cache deno test --no-config --allow-read=public supabase/functions/new-app-email/new-app-email.test.ts
// Covers the email as written (scripts/email-templates.py → email.ts) and filled in, the message
// as the person gets it, a test send (only to Sellio's own inboxes), and batches: how many are
// taken, each noted as sent or failed, a busy server tried once more, a refusal not, and nothing
// taken or sent without the secret or the mailbox's password. The SMTP client itself is
// welcome-email's, tested there.
import { deepStrictEqual as assertEquals, ok as assert } from 'node:assert/strict';
import { SmtpError, type SmtpOptions } from '../welcome-email/smtp.ts';
import { EMAILS } from './email.ts';
import { BATCH, BATCH_MAX, PAUSE_MS, handle, mask, render } from './handler.ts';

const includes = (text: string, part: string, message?: string) =>
  assert(text.includes(part), message ?? `expected the text to include ${part}`);
const lacks = (text: string, part: string, message?: string) =>
  assert(!text.includes(part), message ?? `expected the text not to include ${part}`);

const NEW_LISTING = 'https://play.google.com/store/apps/details?id=sg.sellio.app';
const FIRST_APP = 'com.base6985959ce9aaceadb8b7cc41.app';

const decode = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\r\n/g, '')), (c) => c.charCodeAt(0)));
function parts(message: string) {
  const [head, ...rest] = message.split('\r\n\r\n');
  const boundary = /boundary="([^"]+)"/.exec(head)![1];
  const [text, html] = rest.join('\r\n\r\n').split(`--${boundary}`).slice(1, -1)
    .map((part) => decode(part.replace(/^\r\n/, '').split('\r\n\r\n')[1]));
  const subject = /^Subject: (.*)$/m.exec(head)![1];
  return { head, subject, text, html };
}

type Sent = { options: SmtpOptions; envelope: { from: string; to: string[] }; message: string };

// The database's side: the RPCs, over a list of addresses.
function database({ secretOk = true, waiting = [] as string[], copyTo = 'copy@sellio.example' } = {}) {
  const rows = new Map(waiting.map((email) => [email, { status: 'pending', error: null as string | null }]));
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const rpc = async (fn: string, args: Record<string, unknown>) => {
    calls.push({ fn, args });
    if (fn === 'welcome_email_settings') return { data: secretOk ? { ok: true, copy_to: copyTo } : { ok: false }, error: null };
    if (fn === 'new_app_email_claim') {
      if (!secretOk) return { data: { ok: false }, error: null };
      const limit = Math.max(1, Math.min(Number(args.p_limit ?? 10), 25));
      const taken = [...rows].filter(([, row]) => row.status === 'pending').slice(0, limit).map(([email, row]) => {
        row.status = 'sending';
        return email;
      });
      const pending = [...rows.values()].filter((row) => row.status === 'pending').length;
      return { data: { ok: true, emails: taken, pending }, error: null };
    }
    if (fn === 'new_app_email_done') {
      const row = rows.get(String(args.p_email));
      if (!row || row.status !== 'sending') return { data: false, error: null };
      row.status = args.p_error ? 'failed' : 'sent';
      row.error = (args.p_error as string) ?? null;
      return { data: true, error: null };
    }
    return { data: null, error: { message: `no such function: ${fn}` } };
  };
  return { rpc, rows, calls };
}

function setup({ env = {} as Record<string, string>, failFor = {} as Record<string, Error[]>, ...db }: Parameters<typeof database>[0] & {
  env?: Record<string, string>;
  failFor?: Record<string, Error[]>;
} = {}) {
  const { rpc, rows, calls } = database(db);
  const sent: Sent[] = [];
  const waits: number[] = [];
  const settings: Record<string, string> = { SMTP_USER: 'noreply@sellio.sg', SMTP_PASSWORD: 'mailbox-password', ...env };
  const deps = {
    rpc,
    env: (name: string) => settings[name] || undefined,
    send: async (options: SmtpOptions, envelope: { from: string; to: string[] }, message: string) => {
      const failure = failFor[envelope.to[0]]?.shift();
      if (failure) throw failure;
      sent.push({ options, envelope, message });
      return { accepted: envelope.to, rejected: [], reply: '250 OK' };
    },
    wait: async (ms: number) => {
      waits.push(ms);
    },
  };
  const post = (body: unknown, secret = 'the-secret') =>
    handle(new Request('https://example.test/new-app-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-sellio-welcome': secret },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }), deps);
  return { post, rows, calls, sent, waits };
}

const addresses = (n: number) => Array.from({ length: n }, (_, i) => `person${String(i + 1).padStart(2, '0')}@example.org`);

Deno.test('the email as written: English, its picture and Google’s badge both to the new listing, no trademark or company line', () => {
  assertEquals(Object.keys(EMAILS), ['en']);
  const { subject, html, text } = EMAILS.en;
  assertEquals(subject, 'Sellio has a new app on Google Play');
  assertEquals(html.split(`href="${NEW_LISTING}"`).length - 1, 2, 'the picture and the badge');
  includes(html, 'src="https://sellio.sg/branding/new-app/top.png"');
  includes(html, 'src="https://sellio.sg/branding/welcome/google-play-en.png"');
  includes(html, 'alt="Sellio has a new app on Google Play"', 'words for mail apps that hold back pictures');
  includes(html, 'Same Sellio, same account. Install it, sign in, then <span style="white-space:nowrap;">delete the old app.</span>');
  includes(html, 'mailto:hello@sellio.sg');
  includes(text, `Get it on Google Play: ${NEW_LISTING}`);
  for (const gone of ['trademarks', 'Google LLC', 'UEN', 'PTE. LTD.', FIRST_APP]) {
    lacks(html + text, gone, `no "${gone}"`);
  }
  assertEquals((html + text + subject).match(/\{\{\s*[\w.]+\s*\}\}/g), ['{{email}}', '{{email}}'], 'only {{email}}, once in each part');
});

Deno.test('filled in: the address in both parts, HTML-escaped in the HTML; never with a blank left or a wrong address', () => {
  const email = render('Mei@Example.com');
  includes(email.html, 'a Sellio account with mei@example.com.');
  includes(email.text, 'a Sellio account with mei@example.com.');
  const odd = render("o'neil&co@example.com");
  includes(odd.html, 'o&#39;neil&amp;co@example.com');
  includes(odd.text, "o'neil&co@example.com");
  assert(!/\{\{/.test(email.subject + email.html + email.text));
  let threw = false;
  try {
    render('mei@example.com', { en: { subject: 'Hi {{name}}', html: '{{email}}', text: '{{email}}' } });
  } catch {
    threw = true;
  }
  assert(threw, 'a template with another blank is not sent');
  for (const bad of ['', 'not an address', 'a@b', 'x <y@example.com>']) {
    threw = false;
    try {
      render(bad);
    } catch {
      threw = true;
    }
    assert(threw, `"${bad}" is refused`);
  }
});

Deno.test('a test send: only to Sellio’s own inboxes, marked [Test], from noreply@sellio.sg, replies to hello@sellio.sg', async () => {
  const t = setup();
  const res = await t.post({ test: { to: 'hello@sellio.sg' } });
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, sent: true, test: true });
  assertEquals(t.sent.length, 1);
  const [{ options, envelope, message }] = t.sent;
  assertEquals(envelope, { from: 'noreply@sellio.sg', to: ['hello@sellio.sg'] }, 'no hidden copy');
  assertEquals([options.host, options.port, options.user, options.helo], ['smtp.hostinger.com', 465, 'noreply@sellio.sg', 'sellio.sg']);
  const { head, subject, html, text } = parts(message);
  assertEquals(subject, '[Test] Sellio has a new app on Google Play');
  includes(head, 'From: Sellio <noreply@sellio.sg>');
  includes(head, 'Reply-To: Sellio <hello@sellio.sg>');
  includes(head, 'To: hello@sellio.sg');
  lacks(head, 'Bcc');
  includes(html, 'with hello@sellio.sg.');
  includes(text, 'with hello@sellio.sg.');

  assertEquals((await t.post({ test: { to: 'Copy@Sellio.example' } })).status, 200, 'the hidden-copy address is Sellio’s too');
  const elsewhere = await t.post({ test: { to: 'someone@example.com' } });
  assertEquals(elsewhere.status, 400);
  assertEquals(t.sent.length, 2, 'nothing to anyone else');
  assertEquals(t.calls.filter((c) => c.fn !== 'welcome_email_settings'), [], 'a test takes nothing from the list');
});

Deno.test('without the secret: 403, nothing taken, nothing sent; without the mailbox password: 503, the same', async () => {
  const waiting = addresses(3);
  const noSecret = setup({ secretOk: false, waiting });
  for (const body of [{ send: 10 }, { test: { to: 'hello@sellio.sg' } }]) {
    const res = await noSecret.post(body, 'wrong');
    assertEquals(res.status, 403);
    assertEquals((await res.json()).error, 'Not allowed', 'says nothing about the mailbox');
  }
  assertEquals(noSecret.sent.length, 0);
  assert([...noSecret.rows.values()].every((row) => row.status === 'pending'));
  const neither = setup({ secretOk: false, waiting, env: { SMTP_PASSWORD: '' } });
  assertEquals((await neither.post({ send: 10 }, 'wrong')).status, 403, 'the secret is checked first');

  const noPassword = setup({ waiting, env: { SMTP_PASSWORD: '' } });
  for (const body of [{ send: 10 }, { test: { to: 'hello@sellio.sg' } }]) {
    assertEquals((await noPassword.post(body)).status, 503);
  }
  assertEquals(noPassword.sent.length, 0);
  assertEquals(noPassword.calls.filter((c) => c.fn === 'new_app_email_claim'), [], 'not even taken');
  assert([...noPassword.rows.values()].every((row) => row.status === 'pending'));
});

Deno.test('a batch: ten by default, twenty-five at most, one after another with a pause, each noted as sent', async () => {
  const t = setup({ waiting: addresses(40) });
  const first = await t.post({ send: true });
  assertEquals(first.status, 200);
  assertEquals(await first.json(), { ok: true, taken: BATCH, sent: BATCH, failed: [], pending: 30 });
  assertEquals(t.sent.map((s) => s.envelope.to[0]), addresses(10));
  assertEquals(t.waits, Array(BATCH - 1).fill(PAUSE_MS), 'a pause between two emails, none before the first');
  assertEquals((t.calls.find((c) => c.fn === 'new_app_email_claim')!.args.p_limit), BATCH);

  const big = await (await t.post({ send: 100 })).json();
  assertEquals([big.taken, big.sent, big.pending], [BATCH_MAX, BATCH_MAX, 5]);
  assertEquals(t.calls.filter((c) => c.fn === 'new_app_email_claim').at(-1)!.args.p_limit, BATCH_MAX, 'asks for 25 at most');
  const rest = await (await t.post({ send: 10 })).json();
  assertEquals([rest.taken, rest.sent, rest.pending], [5, 5, 0]);
  const none = await (await t.post({ send: 10 })).json();
  assertEquals([none.taken, none.sent, none.pending], [0, 0, 0], 'nothing left: nothing sent');

  assertEquals(t.sent.length, 40);
  assertEquals(new Set(t.sent.map((s) => s.envelope.to[0])).size, 40, 'nobody twice');
  assert([...t.rows.values()].every((row) => row.status === 'sent'));
  for (const { message, envelope } of t.sent) {
    const { subject, html } = parts(message);
    assertEquals(subject, 'Sellio has a new app on Google Play', 'not marked [Test]');
    includes(html, `with ${envelope.to[0]}.`, 'each to its own address');
  }
});

Deno.test('a busy server is tried once more; a refusal is not, is noted as failed, and the batch goes on', async () => {
  const [busy, refused, fine] = addresses(3);
  const t = setup({
    waiting: [busy, refused, fine],
    failFor: {
      [busy]: [new SmtpError('connecting to smtp.hostinger.com:465: no answer in 20 s')],
      [refused]: [new SmtpError('the mail server refused the address: 550 No such user', 550)],
    },
  });
  const res = await (await t.post({ send: 10 })).json();
  assertEquals(res.sent, 2);
  assertEquals(res.failed, [{ email: mask(refused), error: 'the mail server refused the address: 550 No such user' }]);
  assertEquals(t.sent.map((s) => s.envelope.to[0]), [busy, fine]);
  assertEquals(t.rows.get(busy)!.status, 'sent');
  assertEquals(t.rows.get(refused)!.status, 'failed');
  assertEquals(t.rows.get(fine)!.status, 'sent');
  assertEquals(t.waits.filter((ms) => ms === 3000).length, 1, 'one wait before the second try, none for the refusal');
  assertEquals(mask('person03@example.org'), 'p…@example.org');
});

Deno.test('anything else: 405 for a GET, 400 for nothing to do', async () => {
  const t = setup({ waiting: addresses(2) });
  const get = await handle(new Request('https://example.test/new-app-email'), { rpc: async () => ({ data: null, error: null }), env: () => undefined });
  assertEquals(get.status, 405);
  assertEquals((await t.post('not json')).status, 400);
  assertEquals((await t.post({ id: 'x' })).status, 400);
  assertEquals(t.sent.length, 0);
});

Deno.test('the pictures it shows are in the website’s folders', async () => {
  for (const [, path] of EMAILS.en.html.matchAll(/src="https:\/\/sellio\.sg\/([^"]+)"/g)) {
    const info = await Deno.stat(`public/${path}`);
    assert(info.isFile && info.size > 1000, `public/${path}`);
  }
});
