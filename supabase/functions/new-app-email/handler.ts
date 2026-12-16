// What new-app-email does with a request (index.ts serves it; see there for who calls it).
import { buildMessage, escapeHtml, plainAddress } from '../welcome-email/mail.ts';
import { SmtpError, type SmtpOptions, type SmtpResult, sendMail } from '../welcome-email/smtp.ts';
import { EMAILS } from './email.ts';

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: any; error: { message: string } | null }>;
export type Emails = Record<string, { subject: string; html: string; text: string }>;

export type Deps = {
  rpc: Rpc;
  env: (name: string) => string | undefined;
  emails?: Emails;
  send?: (options: SmtpOptions, envelope: { from: string; to: string[] }, message: string) => Promise<SmtpResult>;
  wait?: (ms: number) => Promise<void>;
};

export const BATCH = 10;     // a call's emails by default: a few seconds each, well inside the function's time
export const BATCH_MAX = 25;
export const PAUSE_MS = 1000; // between two emails of a batch

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// An address in what the function answers and logs: "m…@example.com".
export const mask = (email: string) => email.replace(/^(.)[^@]*/, '$1…');

// The welcome emails' mailbox and settings (the same secrets): noreply@sellio.sg since
// 16 Dec 2026, replies to hello@sellio.sg.
export function settings(env: Deps['env']) {
  const user = env('SMTP_USER') || 'noreply@sellio.sg';
  return {
    host: env('SMTP_HOST') || 'smtp.hostinger.com',
    port: Number(env('SMTP_PORT') || 465),
    user,
    password: env('SMTP_PASSWORD') || '',
    replyTo: env('WELCOME_REPLY_TO') || 'hello@sellio.sg',
  };
}

// The email for this address: {{email}} filled in, HTML-escaped in the HTML. Throws rather than
// send one with a blank left in it.
export function render(to: string, emails: Emails = EMAILS, language = 'en') {
  const email = plainAddress(to);
  const template = emails[language] ?? emails.en;
  if (!template) throw new Error('No new-app email');
  const fill = (text: string, html: boolean) => text.replaceAll('{{email}}', html ? escapeHtml(email) : email);
  const out = { subject: fill(template.subject, false), html: fill(template.html, true), text: fill(template.text, false) };
  if (/\{\{\s*[\w.]+\s*\}\}/.test(out.subject + out.html + out.text)) throw new Error('The new-app email is missing details');
  return out;
}

type Outcome = { ok: true } | { ok: false; error: string };

// One email to one address: tried twice at most (a dropped connection or a busy server may be
// fine a moment later), never again after a permanent refusal (5xx).
async function deliver(to: string, deps: Deps, { test = false } = {}): Promise<Outcome> {
  const smtp = settings(deps.env);
  let address: string;
  let email: ReturnType<typeof render>;
  try {
    address = plainAddress(to);
    email = render(address, deps.emails ?? EMAILS);
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
  const message = buildMessage({
    from: smtp.user,
    fromName: 'Sellio',
    replyTo: smtp.replyTo,
    to: address,
    subject: (test ? '[Test] ' : '') + email.subject,
    html: email.html,
    text: email.text,
  });
  const options: SmtpOptions = {
    host: smtp.host,
    port: smtp.port,
    user: smtp.user,
    password: smtp.password,
    helo: plainAddress(smtp.user).split('@')[1],
  };
  const send = deps.send ?? sendMail;
  let failure = 'not sent';
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await send(options, { from: smtp.user, to: [address] }, message);
      return { ok: true };
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      if (error instanceof SmtpError && error.permanent) break;
      if (attempt < 2) await (deps.wait ?? sleep)(3000);
    }
  }
  return { ok: false, error: failure };
}

// The secret first (nothing else is said to a caller without it), then the mailbox's password.
async function allowed(secret: string, deps: Deps): Promise<Response | { copyTo: string | null }> {
  const { data, error } = await deps.rpc('welcome_email_settings', { p_secret: secret });
  if (error) return json({ ok: false, error: 'Could not read the settings' }, 500);
  if (!data?.ok) return json({ ok: false, error: 'Not allowed' }, 403);
  if (!settings(deps.env).password) return json({ ok: false, error: 'SMTP_PASSWORD is not set' }, 503);
  return { copyTo: typeof data.copy_to === 'string' && data.copy_to ? data.copy_to.toLowerCase() : null };
}

// {"test": {"to": ...}}: a sample, its subject marked [Test], only to Sellio's own inboxes.
async function testSend(secret: string, test: Record<string, unknown>, deps: Deps): Promise<Response> {
  const ok = await allowed(secret, deps);
  if (ok instanceof Response) return ok;
  const inboxes = [settings(deps.env).replyTo.toLowerCase(), ok.copyTo].filter(Boolean);
  const to = String(test.to ?? '').trim().toLowerCase();
  if (!inboxes.includes(to)) return json({ ok: false, error: 'A test goes only to Sellio’s own inboxes' }, 400);
  const outcome = await deliver(to, deps, { test: true });
  return outcome.ok
    ? json({ ok: true, sent: true, test: true })
    : json({ ok: false, sent: false, test: true, error: outcome.error }, 502);
}

// {"send": n}: the next n waiting (BATCH by default, BATCH_MAX at most), one after another, each
// noted as sent or failed as soon as it's done.
async function sendBatch(secret: string, size: unknown, deps: Deps): Promise<Response> {
  const ok = await allowed(secret, deps);
  if (ok instanceof Response) return ok;
  const limit = typeof size === 'number' && Number.isInteger(size) && size > 0 ? Math.min(size, BATCH_MAX) : BATCH;
  const claim = await deps.rpc('new_app_email_claim', { p_secret: secret, p_limit: limit });
  if (claim.error) {
    console.error('new-app-email: could not take the next emails:', claim.error.message);
    return json({ ok: false, error: 'Could not take the next emails' }, 500);
  }
  if (!claim.data?.ok) return json({ ok: false, error: 'Not allowed' }, 403);
  const emails: string[] = Array.isArray(claim.data.emails) ? claim.data.emails.map(String) : [];
  let sent = 0;
  const failed: { email: string; error: string }[] = [];
  for (const [n, email] of emails.entries()) {
    if (n > 0) await (deps.wait ?? sleep)(PAUSE_MS);
    const outcome = await deliver(email, deps);
    const done = await deps.rpc('new_app_email_done', { p_secret: secret, p_email: email, p_error: outcome.ok ? null : outcome.error });
    if (done.error) console.error('new-app-email: could not note how it went for', mask(email), done.error.message);
    if (outcome.ok) {
      sent++;
    } else {
      failed.push({ email: mask(email), error: outcome.error });
      console.error('new-app-email: not sent to', mask(email), outcome.error);
    }
  }
  const pending = typeof claim.data.pending === 'number' ? claim.data.pending : null;
  console.log(`new-app-email: ${sent} sent, ${failed.length} not sent, ${pending ?? '?'} still waiting`);
  return json({ ok: true, taken: emails.length, sent, failed, pending });
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405);
  const secret = req.headers.get('x-sellio-welcome') ?? '';
  let body: any = null;
  try {
    body = await req.json();
  } catch {
    // not JSON
  }
  if (body?.test && typeof body.test === 'object') return await testSend(secret, body.test, deps);
  if (body && typeof body === 'object' && 'send' in body) return await sendBatch(secret, body.send, deps);
  return json({ ok: false, error: 'Nothing to do' }, 400);
}
