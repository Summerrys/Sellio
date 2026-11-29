// welcome-email's tests (not deployed). Run:
//   DENO_DIR=/tmp/denotool/cache /tmp/denotool/node_modules/.bin/deno test --no-config --allow-net=127.0.0.1 --allow-read=public supabase/functions/welcome-email/welcome-email.test.ts
// (from the repository's folder: the emails are public/branding/welcome/emails.json).
// Covers every template filled in (names HTML-escaped, nothing left blank), the message as the
// person gets it (only their own address in it, no Bcc line, the subject in UTF-8 words), the
// SMTP conversation with a fake server (sign-in, the hidden copy in the envelope only, dots,
// refusals), and the requests: the database's, a test send, and no password.
import { deepStrictEqual as assertEquals, match as assertMatch, ok as assert } from 'node:assert/strict';
import { buildMessage, type Details, headerWords, render as renderWith, type Templates } from './mail.ts';
import { dataBlock, SmtpError, sendMail } from './smtp.ts';
import { handle } from './handler.ts';

const assertStringIncludes = (text: string, part: string, message?: string) =>
  assert(text.includes(part), message ?? `expected the text to include ${part}`);
async function assertRejects<E>(fn: () => Promise<unknown>, Type: new (...args: any[]) => E): Promise<E> {
  try {
    await fn();
  } catch (error) {
    assert(error instanceof Type, `expected ${Type.name}, got ${error}`);
    return error as E;
  }
  throw new Error('expected it to fail');
}

const TEMPLATES: Templates = JSON.parse(await Deno.readTextFile('public/branding/welcome/emails.json'));
const render = (details: Details) => renderWith(details, TEMPLATES);

const decodeWords = (value: string) =>
  value.replace(/=\?UTF-8\?B\?([^?]+)\?=(\r\n )?/g, (_, b64) =>
    new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));

function parts(message: string) {
  const [head, ...rest] = message.split('\r\n\r\n');
  const body = rest.join('\r\n\r\n');
  const boundary = /boundary="([^"]+)"/.exec(head)![1];
  const decoded = body.split(`--${boundary}`).slice(1, -1).map((part) => {
    const [partHead, data] = part.replace(/^\r\n/, '').split('\r\n\r\n');
    return { head: partHead, body: new TextDecoder().decode(Uint8Array.from(atob(data.replace(/\r\n/g, '')), (c) => c.charCodeAt(0))) };
  });
  return { head, decoded };
}

const person = (over: Partial<Details> = {}): Details => ({
  kind: 'shop', language: 'en', email: 'mei@example.com', name: 'Mei Ling',
  shop: { name: 'Mei’s Bakes', slug: 'meis-bakes' }, ...over,
});

Deno.test('every template fills in, in every language, with nothing left blank', () => {
  assertEquals(Object.keys(TEMPLATES).length, 16, '3 kinds × 4 languages, and a paid business in each');
  for (const key of Object.keys(TEMPLATES)) {
    const [kind, language, paid] = key.split('-');
    const email = render(person({ kind: kind as Details['kind'], language, trial: paid ? false : true, shop: kind === 'buyer' ? null : person().shop }));
    assertEquals(email.key, key);
    assert(!/\{\{/.test(email.subject + email.html + email.text), `${key}: a blank is left`);
    assertStringIncludes(email.html, 'mei@example.com', `${key}: says who it was sent to`);
    assertStringIncludes(email.html, `https://sellio.sg/branding/welcome/google-play-${language}.png`, `${key}: Google Play's badge in its language`);
    if (kind !== 'buyer') assertStringIncludes(email.html, 'Mei’s Bakes');
  }
  assertStringIncludes(render(person()).html, 'href="https://sellio.sg/store/meis-bakes"', 'the shop link');
  assertStringIncludes(render(person()).html, 'sellio.sg/store/meis-bakes', 'and its words');
  assertEquals(render(person({ kind: 'business', trial: false })).key, 'business-en-paid', 'a business paying from the start');
  assertEquals(render(person({ kind: 'business', trial: true })).key, 'business-en');
  assertEquals(render(person({ kind: 'business', trial: null })).key, 'business-en', 'not known: the trial one');
  assertEquals(render(person({ language: 'fr' })).key, 'shop-en', 'a language Sellio has no email in: English');
});

Deno.test('what people type is shown as words, never as HTML, and stays on one line in the subject', () => {
  const email = render(person({ name: 'Ali <b>"Boss"</b> & Co\r\nBcc: x@evil.test', shop: { name: '<img src=x onerror=alert(1)>', slug: 'ali' } }));
  assert(!email.html.includes('<b>"Boss"</b>'), 'no HTML from the name');
  assertStringIncludes(email.html, 'Ali &lt;b&gt;&quot;Boss&quot;&lt;/b&gt; &amp; Co Bcc: x@evil.test');
  assert(!email.html.includes('<img src=x'), 'no HTML from the shop name');
  assertEquals(email.subject, 'Your Sellio shop is open, Ali <b>"Boss"</b> & Co Bcc: x@evil.test!', 'one line');
  const message = buildMessage({ from: 'noreply@apptelier.sg', fromName: 'Sellio', replyTo: 'sellio@apptelier.sg', to: 'mei@example.com', subject: email.subject, html: email.html, text: email.text });
  assert(!/^Bcc:/mi.test(parts(message).head), 'nothing typed becomes a header');
});

Deno.test('the message: only the person’s address, replies to Sellio, no Bcc line, both parts in UTF-8', () => {
  const email = render(person({ language: 'zh', name: '李美玲' }));
  const message = buildMessage({ from: 'noreply@apptelier.sg', fromName: 'Sellio', replyTo: 'sellio@apptelier.sg', to: 'mei@example.com', subject: email.subject, html: email.html, text: email.text, date: new Date('2026-11-29T15:00:00Z'), id: 'abc' });
  const { head, decoded } = parts(message);
  assertMatch(head, /^From: Sellio <noreply@apptelier\.sg>$/m);
  assertMatch(head, /^Reply-To: Sellio <sellio@apptelier\.sg>$/m);
  assertMatch(head, /^To: mei@example\.com$/m);
  assertMatch(head, /^Date: Sun, 29 Nov 2026 15:00:00 \+0000$/m);
  assertMatch(head, /^Message-ID: <abc@apptelier\.sg>$/m);
  assert(!/bcc/i.test(head), 'no Bcc line: the hidden copy is in the envelope only');
  assert(!head.includes('gmail'), 'and no other address');
  const subject = /^Subject: (.*(?:\r\n .*)*)$/m.exec(head)![1];
  assertEquals(decodeWords(subject), '李美玲，您的 Sellio 店铺开张了！');
  for (const line of head.split('\r\n')) assert(line.length <= 78, `header line too long: ${line}`);
  assertEquals(decoded.map((p) => /Content-Type: ([^;]+)/.exec(p.head)![1]), ['text/plain', 'text/html']);
  assertEquals(decoded[1].body, email.html, 'the HTML, exactly');
  assertEquals(decoded[0].body, email.text, 'the plain text, exactly');
  assert(message.split('\r\n').every((line) => line.length <= 998), 'no line over SMTP’s limit');
});

Deno.test('header words: ASCII as it is, anything else in UTF-8 words of whole characters', () => {
  assertEquals(headerWords('Welcome to Sellio, Mei!'), 'Welcome to Sellio, Mei!');
  const long = 'Selamat datang ke Sellio, 李美玲 '.repeat(4).trim();
  assertEquals(decodeWords(headerWords(long)), long);
  for (const word of headerWords(long).split('\r\n ')) assert(word.length <= 75, word);
});

Deno.test('dots at the start of a line are doubled, and the message ends with CRLF.CRLF', () => {
  assertEquals(dataBlock('a\r\n.b\r\n'), 'a\r\n..b\r\n.\r\n');
  assertEquals(dataBlock('a'), 'a\r\n.\r\n');
});

// A fake mail server on this machine: answers like Hostinger's and notes what it was sent.
type Seen = { lines: string[]; data: string; closed: boolean };
async function fakeServer(script: { refuse?: string[]; auth?: string; failAuth?: boolean; dropAfterData?: boolean } = {}) {
  const listener = Deno.listen({ hostname: '127.0.0.1', port: 0 });
  const seen: Seen = { lines: [], data: '', closed: false };
  const done = (async () => {
    const conn = await listener.accept();
    const enc = new TextEncoder();
    const say = (text: string) => conn.write(enc.encode(text + '\r\n'));
    let buffer = '';
    let inData = false;
    let login = 0; // AUTH LOGIN: 1 waiting for the user, 2 for the password
    const decoder = new TextDecoder();
    await say('220 smtp.hostinger.com ESMTP ready');
    const chunk = new Uint8Array(65536);
    try {
    outer: while (true) {
      const n = await conn.read(chunk);
      if (n === null) break;
      buffer += decoder.decode(chunk.subarray(0, n), { stream: true });
      while (true) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) break;
          seen.data = buffer.slice(0, end + 2);
          buffer = buffer.slice(end + 5);
          inData = false;
          if (script.dropAfterData) break outer;
          await say('250 2.0.0 Ok: queued as ABC123');
          continue;
        }
        const end = buffer.indexOf('\r\n');
        if (end < 0) break;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        seen.lines.push(line);
        if (login) {
          login = login === 1 ? 2 : 0;
          await say(login ? '334 UGFzc3dvcmQ6' : (script.failAuth ? '535 5.7.8 Error: authentication failed' : '235 2.7.0 Authentication successful'));
          continue;
        }
        const verb = line.split(' ')[0].toUpperCase();
        if (verb === 'EHLO') await say(`250-smtp.hostinger.com\r\n250-PIPELINING\r\n250-SIZE 48811212\r\n250-${script.auth ?? 'AUTH PLAIN LOGIN'}\r\n250 8BITMIME`);
        else if (line.toUpperCase() === 'AUTH LOGIN') { login = 1; await say('334 VXNlcm5hbWU6'); }
        else if (verb === 'AUTH') await say(script.failAuth ? '535 5.7.8 Error: authentication failed' : '235 2.7.0 Authentication successful');
        else if (verb === 'MAIL') await say('250 2.1.0 Ok');
        else if (verb === 'RCPT') {
          const address = /<([^>]+)>/.exec(line)![1];
          await say(script.refuse?.includes(address) ? '550 5.1.1 Recipient address rejected' : '250 2.1.5 Ok');
        } else if (verb === 'RSET') await say('250 2.0.0 Ok');
        else if (verb === 'DATA') { inData = true; await say('354 End data with <CR><LF>.<CR><LF>'); }
        else if (verb === 'QUIT') { await say('221 2.0.0 Bye'); seen.closed = true; break outer; }
        else await say('502 5.5.2 Error: command not recognized');
      }
    }
    } finally {
      try { conn.close(); } catch { /* closed */ }
      listener.close();
    }
  })();
  const port = (listener.addr as Deno.NetAddr).port;
  const options = { host: '127.0.0.1', port, user: 'noreply@apptelier.sg', password: 'p@ss word', timeoutMs: 3000, connect: (hostname: string, p: number) => Deno.connect({ hostname, port: p }) };
  return { seen, done, options };
}

const SAMPLE = 'From: Sellio <noreply@apptelier.sg>\r\nTo: mei@example.com\r\nSubject: Hi\r\n\r\n.a line that starts with a dot\r\nbye\r\n';

Deno.test('SMTP: signs in, the hidden copy goes in the envelope only, and the message arrives whole', async () => {
  const server = await fakeServer();
  const result = await sendMail(server.options, { from: 'noreply@apptelier.sg', to: ['mei@example.com', 'copy@example.com'] }, SAMPLE);
  await server.done;
  assertEquals(result.accepted, ['mei@example.com', 'copy@example.com']);
  assertEquals(result.rejected, []);
  const [, auth] = server.seen.lines;
  assertEquals(auth, `AUTH PLAIN ${btoa('\u0000noreply@apptelier.sg\u0000p@ss word')}`, 'AUTH PLAIN with the mailbox and its password');
  assertEquals(server.seen.lines.filter((l) => /^(MAIL|RCPT)/.test(l)), ['MAIL FROM:<noreply@apptelier.sg>', 'RCPT TO:<mei@example.com>', 'RCPT TO:<copy@example.com>']);
  assertEquals(server.seen.data.replace('\r\n..a line', '\r\n.a line'), SAMPLE, 'the message, its dots undone');
  assert(!server.seen.data.includes('copy@example.com'), 'the hidden copy’s address is not in the message');
  assert(server.seen.closed, 'and it says goodbye');
});

Deno.test('SMTP: AUTH LOGIN when that is all the server offers', async () => {
  const server = await fakeServer({ auth: 'AUTH LOGIN' });
  await sendMail(server.options, { from: 'noreply@apptelier.sg', to: ['mei@example.com'] }, SAMPLE);
  await server.done;
  assertEquals(server.seen.lines.slice(1, 4), ['AUTH LOGIN', btoa('noreply@apptelier.sg'), btoa('p@ss word')]);
});

Deno.test('SMTP: a refused person means nothing is sent, not even the copy; a refused copy still sends theirs', async () => {
  let server = await fakeServer({ refuse: ['mei@example.com'] });
  const error = await assertRejects(() => sendMail(server.options, { from: 'noreply@apptelier.sg', to: ['mei@example.com', 'copy@example.com'] }, SAMPLE), SmtpError);
  await server.done.catch(() => {});
  assert(error.permanent, 'a 550 is permanent');
  assert(!server.seen.lines.includes('DATA'), 'no message sent');
  assert(!server.seen.lines.includes('RCPT TO:<copy@example.com>'), 'and the copy not even asked for');

  server = await fakeServer({ refuse: ['copy@example.com'] });
  const result = await sendMail(server.options, { from: 'noreply@apptelier.sg', to: ['mei@example.com', 'copy@example.com'] }, SAMPLE);
  await server.done;
  assertEquals(result.accepted, ['mei@example.com']);
  assertEquals(result.rejected.map((r) => r.address), ['copy@example.com']);
});

Deno.test('SMTP: a wrong password is a permanent failure, and its message never holds the password', async () => {
  const server = await fakeServer({ failAuth: true });
  const error = await assertRejects(() => sendMail(server.options, { from: 'noreply@apptelier.sg', to: ['mei@example.com'] }, SAMPLE), SmtpError);
  await server.done.catch(() => {});
  assert(error.permanent);
  assert(!error.message.includes(btoa('\u0000noreply@apptelier.sg\u0000p@ss word')) && !error.message.includes('p@ss'), error.message);
  assertStringIncludes(error.message, '535');
});

Deno.test('SMTP: no server there is an error, not a hang', async () => {
  const listener = Deno.listen({ hostname: '127.0.0.1', port: 0 });
  const port = (listener.addr as Deno.NetAddr).port;
  listener.close();
  await assertRejects(() => sendMail({ host: '127.0.0.1', port, user: 'u', password: 'p', timeoutMs: 1000, connect: (hostname, p) => Deno.connect({ hostname, port: p }) }, { from: 'a@b.co', to: ['c@d.co'] }, SAMPLE), SmtpError);
});

// The requests, with the database and the mail server stood in for.
function stubs({ secret = 'ok', claim = {} as Record<string, unknown>, password = 'pw', send }: { secret?: string; claim?: Record<string, unknown>; password?: string; send?: (o: any, e: any, m: string) => Promise<any> } = {}) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const sent: { envelope: { from: string; to: string[] }; message: string }[] = [];
  return {
    calls, sent,
    deps: {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push({ fn, args });
        if (args.p_secret !== secret) return { data: { ok: false }, error: null };
        if (fn === 'welcome_email_claim') return { data: { ok: true, claimed: true, id: args.p_id, kind: 'buyer', language: 'ms', trial: null, email: 'Amir@Example.com', name: 'Amir', shop: null, copy_to: 'copy@example.com', ...claim }, error: null };
        if (fn === 'welcome_email_settings') return { data: { ok: true, copy_to: 'copy@example.com' }, error: null };
        return { data: true, error: null };
      },
      env: (name: string) => (name === 'SMTP_PASSWORD' ? password : undefined),
      templates: async () => TEMPLATES,
      send: send ?? (async (_o: any, envelope: { from: string; to: string[] }, message: string) => { sent.push({ envelope, message }); return { accepted: envelope.to, rejected: [], reply: '250 Ok' }; }),
      wait: async () => {},
    },
  };
}
const ID = '3f0c6b0e-7a39-4d0b-9a49-1c1b7a2f9d10';
const post = (body: unknown, secret = 'ok') => new Request('https://x.invalid/welcome-email', { method: 'POST', headers: { 'x-sellio-welcome': secret, 'content-type': 'application/json' }, body: JSON.stringify(body) });

Deno.test('the database’s request: taken, sent in their language with the hidden copy, and noted as sent', async () => {
  const s = stubs();
  const res = await handle(post({ id: ID }), s.deps);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, sent: true, template: 'buyer-ms', copied: true });
  assertEquals(s.sent[0].envelope, { from: 'noreply@apptelier.sg', to: ['amir@example.com', 'copy@example.com'] });
  const { head } = parts(s.sent[0].message);
  assertEquals(decodeWords(/^Subject: (.*(?:\r\n .*)*)$/m.exec(head)![1]), 'Selamat datang ke Sellio, Amir!');
  assertEquals(s.calls.map((c) => c.fn), ['welcome_email_claim', 'welcome_email_done']);
  assertEquals(s.calls[1].args, { p_secret: 'ok', p_id: ID, p_error: null });
});

Deno.test('nothing waiting (sent already): nothing sent; a wrong secret: 403', async () => {
  let s = stubs({ claim: { claimed: false } });
  assertEquals(await (await handle(post({ id: ID }), s.deps)).json(), { ok: true, sent: false });
  assertEquals(s.sent.length, 0);
  s = stubs();
  assertEquals((await handle(post({ id: ID }, 'wrong'), s.deps)).status, 403);
  assertEquals(s.sent.length, 0);
  assertEquals((await handle(post({ id: 'nope' }), s.deps)).status, 400);
  assertEquals((await handle(new Request('https://x.invalid', { method: 'GET' }), s.deps)).status, 405);
});

Deno.test('no SMTP password yet: 503, nothing sent, noted as failed so it can be sent again', async () => {
  const s = stubs({ password: '' });
  const res = await handle(post({ id: ID }), s.deps);
  assertEquals(res.status, 503);
  assertEquals(s.sent.length, 0);
  assertEquals(s.calls[1].args.p_error, 'SMTP_PASSWORD is not set');
});

Deno.test('a busy server is tried once more; a permanent refusal is not', async () => {
  let tries = 0;
  let s = stubs({ send: async (_o, envelope) => { tries++; if (tries === 1) throw new SmtpError('greeting: 421 busy', 421); return { accepted: envelope.to, rejected: [], reply: '250' }; } });
  assertEquals((await handle(post({ id: ID }), s.deps)).status, 200);
  assertEquals(tries, 2);
  tries = 0;
  s = stubs({ send: async () => { tries++; throw new SmtpError('the mail server refused the address: 550 no such user', 550); } });
  const res = await handle(post({ id: ID }), s.deps);
  assertEquals(res.status, 502);
  assertEquals(tries, 1);
  assertStringIncludes(String(s.calls[1].args.p_error), '550');
});

Deno.test('a shop’s email without its shop is not sent (no blanks)', async () => {
  const s = stubs({ claim: { kind: 'shop', shop: null } });
  const res = await handle(post({ id: ID }), s.deps);
  assertEquals(res.status, 422);
  assertEquals(s.sent.length, 0);
});

Deno.test('a test send: only to Sellio’s own inboxes, marked [Test], with the copy', async () => {
  const s = stubs();
  let res = await handle(post({ test: { to: 'someone@example.com' } }), s.deps);
  assertEquals(res.status, 400);
  res = await handle(post({ test: { to: 'sellio@apptelier.sg', kind: 'business', language: 'id', paid: true } }), s.deps);
  assertEquals(await res.json(), { ok: true, sent: true, test: true, template: 'business-id-paid', copied: true });
  assertEquals(s.sent[0].envelope.to, ['sellio@apptelier.sg', 'copy@example.com']);
  const subject = decodeWords(/^Subject: (.*(?:\r\n .*)*)$/m.exec(parts(s.sent[0].message).head)![1]);
  assertEquals(subject, '[Test] Selamat datang di Sellio, Kopi Corner sudah siap');
  assertEquals((await handle(post({ test: { to: 'sellio@apptelier.sg' } }, 'wrong'), s.deps)).status, 403);
});

Deno.test('the emails’ words can’t be read (the website down): 503, noted as failed, sent again later', async () => {
  const s = stubs();
  const res = await handle(post({ id: ID }), { ...s.deps, templates: async () => { throw new Error('sellio.sg: 502'); } });
  assertEquals(res.status, 503);
  assertEquals(s.sent.length, 0);
  assertStringIncludes(String(s.calls[1].args.p_error), 'sellio.sg: 502');
});

Deno.test('every picture an email shows is in the website’s welcome folder', async () => {
  const pictures = new Set<string>();
  for (const { html } of Object.values(TEMPLATES)) {
    for (const [, src] of html.matchAll(/<img src="([^"]+)"/g)) pictures.add(src);
  }
  for (const src of pictures) {
    const local = src.replace('https://sellio.sg/', 'public/');
    if (src.includes('/branding/welcome/')) await Deno.stat(local); // throws if it isn't there
  }
  assert(pictures.size >= 14, `only ${pictures.size} pictures`);
});
