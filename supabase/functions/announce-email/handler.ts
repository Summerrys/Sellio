// What announce-email does with a request (index.ts serves it; see there for who calls it).
import { buildMessage, escapeHtml, oneLine, plainAddress } from '../welcome-email/mail.ts';
import { SmtpError, type SmtpOptions, type SmtpResult, sendMail } from '../welcome-email/smtp.ts';
import { EMAIL } from './email.ts';

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: any; error: { message: string } | null }>;
export type Template = { subject: string; html: string; text: string };

// One email as public.announcement_email_claim gives it: the address, the announcement's words
// and page, and the address's unsubscribe token. test: an admin's "Test to me".
export type Row = {
  id: number;
  email: string;
  title: string;
  message: string;
  link?: string | null;
  token: string;
  test?: boolean;
};

export type Deps = {
  rpc: Rpc;
  env: (name: string) => string | undefined;
  template?: Template;
  send?: (options: SmtpOptions, envelope: { from: string; to: string[] }, message: string) => Promise<SmtpResult>;
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
};

export const BATCH = 10;        // emails taken at a time
export const BATCH_MAX = 25;
export const PAUSE_MS = 1000;   // between two emails
export const BUDGET_MS = 45000; // a call takes more only while it has been going less than this
const SITE = 'https://sellio.sg';

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// An address in what the function answers and logs: "m…@example.com".
export const mask = (email: string) => email.replace(/^(.)[^@]*/, '$1…');

// The welcome emails' mailbox and settings (the same secrets): noreply@sellio.sg, replies to
// hello@sellio.sg.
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

// The page the button opens on sellio.sg: one of Sellio's own pages (as send-push allows), else
// Explore.
export function pageLink(link: unknown): string {
  const value = typeof link === 'string' ? link.trim() : '';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /\s/.test(value) || value.length > 300) {
    return `${SITE}/explore`;
  }
  return SITE + value;
}

// The email for one row: the blanks filled in once each (HTML-escaped in the HTML), so words that
// look like a blank stay as they are. Throws rather than send one without its words or its
// unsubscribe link.
export function render(row: Row, template: Template = EMAIL) {
  const email = plainAddress(row.email);
  const title = oneLine(row.title);
  const message = oneLine(row.message);
  if (!title || !message) throw new Error('The announcement has no words');
  const token = String(row.token ?? '');
  if (!/^[0-9a-f]{32}$/.test(token)) throw new Error('No unsubscribe link');
  const values: Record<string, string> = {
    title,
    message,
    button_link: pageLink(row.link),
    unsubscribe_link: `${SITE}/unsubscribe?t=${token}`,
    email,
  };
  const fill = (text: string, html: boolean) => text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_whole, key: string) => {
    if (!(key in values)) throw new Error(`The announcement email has a blank it can't fill: ${key}`);
    return html ? escapeHtml(values[key]) : values[key];
  });
  return {
    subject: fill(template.subject, false),
    html: fill(template.html, true),
    text: fill(template.text, false),
    unsubscribe: values.unsubscribe_link,
  };
}

type Outcome = { ok: true } | { ok: false; error: string };

// One email to one address: tried twice at most (a dropped connection or a busy server may be
// fine a moment later), never again after a permanent refusal (5xx).
async function deliver(row: Row, deps: Deps): Promise<Outcome> {
  const smtp = settings(deps.env);
  let address: string;
  let email: ReturnType<typeof render>;
  try {
    address = plainAddress(row.email);
    email = render(row, deps.template ?? EMAIL);
  } catch (error) {
    return { ok: false, error: (error as Error).message };
  }
  const message = buildMessage({
    from: smtp.user,
    fromName: 'Sellio',
    replyTo: smtp.replyTo,
    to: address,
    subject: email.subject,
    html: email.html,
    text: email.text,
    headers: [`List-Unsubscribe: <${email.unsubscribe}>`],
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
async function allowed(secret: string, deps: Deps): Promise<Response | null> {
  const { data, error } = await deps.rpc('welcome_email_settings', { p_secret: secret });
  if (error) return json({ ok: false, error: 'Could not read the settings' }, 500);
  if (!data?.ok) return json({ ok: false, error: 'Not allowed' }, 403);
  if (!settings(deps.env).password) return json({ ok: false, error: 'SMTP_PASSWORD is not set' }, 503);
  return null;
}

// {"send": n}: the emails waiting, n at a time (BATCH by default, BATCH_MAX at most), one after
// another, each noted as sent or failed as soon as it's done; more while any are waiting and the
// call has been going less than BUDGET_MS (the database asks again each minute for the rest).
async function sendWaiting(secret: string, size: unknown, deps: Deps): Promise<Response> {
  const refused = await allowed(secret, deps);
  if (refused) return refused;
  const limit = typeof size === 'number' && Number.isInteger(size) && size > 0 ? Math.min(size, BATCH_MAX) : BATCH;
  const now = deps.now ?? Date.now;
  const started = now();
  let taken = 0;
  let sent = 0;
  let pending: number | null = null;
  const failed: { email: string; error: string }[] = [];
  for (;;) {
    const claim = await deps.rpc('announcement_email_claim', { p_secret: secret, p_limit: limit });
    if (claim.error) {
      console.error('announce-email: could not take the next emails:', claim.error.message);
      if (!taken) return json({ ok: false, error: 'Could not take the next emails' }, 500);
      break;
    }
    if (!claim.data?.ok) return json({ ok: false, error: 'Not allowed' }, 403);
    const rows: Row[] = Array.isArray(claim.data.emails) ? claim.data.emails : [];
    pending = typeof claim.data.pending === 'number' ? claim.data.pending : null;
    for (const row of rows) {
      if (taken > 0) await (deps.wait ?? sleep)(PAUSE_MS);
      taken++;
      const outcome = await deliver(row, deps);
      const done = await deps.rpc('announcement_email_done', { p_secret: secret, p_id: row.id, p_error: outcome.ok ? null : outcome.error });
      if (done.error) console.error('announce-email: could not note how it went for', mask(String(row.email)), done.error.message);
      if (outcome.ok) {
        sent++;
      } else {
        failed.push({ email: mask(String(row.email)), error: outcome.error });
        console.error('announce-email: not sent to', mask(String(row.email)), outcome.error);
      }
    }
    if (!rows.length || !pending || now() - started >= BUDGET_MS) break;
  }
  console.log(`announce-email: ${sent} sent, ${failed.length} not sent, ${pending ?? '?'} still waiting`);
  return json({ ok: true, taken, sent, failed, pending });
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
  if (body && typeof body === 'object' && 'send' in body) return await sendWaiting(secret, body.send, deps);
  return json({ ok: false, error: 'Nothing to do' }, 400);
}
