// What welcome-email does with a request (index.ts serves it). See index.ts for who calls it.
import { buildMessage, type Details, KINDS, plainAddress, render, type Templates } from './mail.ts';
import { SmtpError, type SmtpOptions, type SmtpResult, sendMail } from './smtp.ts';

type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: any; error: { message: string } | null }>;

export type Deps = {
  rpc: Rpc;
  env: (name: string) => string | undefined;
  templates: () => Promise<Templates>;
  send?: (options: SmtpOptions, envelope: { from: string; to: string[] }, message: string) => Promise<SmtpResult>;
  wait?: (ms: number) => Promise<void>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

type Outcome =
  | { ok: true; template: string; copied: boolean }
  | { ok: false; status: number; error: string };

// The mailbox it's sent from and where replies go: noreply@apptelier.sg and sellio@apptelier.sg
// for now (Alvin, 29 Nov 2026), sellio.sg's own once Sellio's new Play listing is out. Changing
// them takes only the secrets SMTP_USER, SMTP_PASSWORD and WELCOME_REPLY_TO.
function settings(env: Deps['env']) {
  const user = env('SMTP_USER') || 'noreply@apptelier.sg';
  return {
    host: env('SMTP_HOST') || 'smtp.hostinger.com',
    port: Number(env('SMTP_PORT') || 465),
    user,
    password: env('SMTP_PASSWORD') || '',
    replyTo: env('WELCOME_REPLY_TO') || 'sellio@apptelier.sg',
  };
}

async function deliver(details: Details, deps: Deps, { test = false } = {}): Promise<Outcome> {
  const smtp = settings(deps.env);
  if (!smtp.password) return { ok: false, status: 503, error: 'SMTP_PASSWORD is not set' };
  let templates: Templates;
  try {
    templates = await deps.templates();
  } catch (error) {
    return { ok: false, status: 503, error: `the emails' words could not be read: ${(error as Error).message}` };
  }
  let email: ReturnType<typeof render>;
  let to: string;
  let copy: string | null = null;
  try {
    email = render(details, templates);
    to = plainAddress(details.email);
    if (details.copy_to) copy = plainAddress(details.copy_to);
  } catch (error) {
    return { ok: false, status: 422, error: (error as Error).message };
  }
  const message = buildMessage({
    from: smtp.user,
    fromName: 'Sellio',
    replyTo: smtp.replyTo,
    to,
    subject: (test ? '[Test] ' : '') + email.subject,
    html: email.html,
    text: email.text,
  });
  const envelope = { from: smtp.user, to: copy && copy !== to ? [to, copy] : [to] };
  const send = deps.send ?? sendMail;
  let failure = 'not sent';
  // Twice at most: a dropped connection or a busy server (4xx) may be fine a moment later.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const result = await send({ host: smtp.host, port: smtp.port, user: smtp.user, password: smtp.password }, envelope, message);
      for (const refused of result.rejected) console.warn('welcome-email: the hidden copy was refused:', refused.reply);
      return { ok: true, template: email.key, copied: !!copy && copy !== to && result.accepted.includes(copy) };
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error);
      if (error instanceof SmtpError && error.permanent) break;
      if (attempt < 2) await (deps.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))))(3000);
    }
  }
  return { ok: false, status: 502, error: failure };
}

// {"test": {...}}: a sample, only to Sellio's own inboxes, its subject marked [Test].
async function testSend(secret: string, test: Record<string, any>, deps: Deps): Promise<Response> {
  const { data, error } = await deps.rpc('welcome_email_settings', { p_secret: secret });
  if (error) return json({ ok: false, error: 'Could not read the settings' }, 500);
  if (!data?.ok) return json({ ok: false, error: 'Not allowed' }, 403);
  const copy = typeof data.copy_to === 'string' && data.copy_to ? data.copy_to.toLowerCase() : null;
  const inboxes = [settings(deps.env).replyTo.toLowerCase(), copy].filter(Boolean);
  const to = String(test.to ?? '').trim().toLowerCase();
  if (!inboxes.includes(to)) return json({ ok: false, error: 'A test goes only to Sellio’s own inboxes' }, 400);
  const kind = (KINDS as readonly string[]).includes(test.kind) ? test.kind : 'shop';
  const outcome = await deliver({
    kind,
    language: typeof test.language === 'string' ? test.language : 'en',
    trial: test.paid ? false : true,
    email: to,
    name: typeof test.name === 'string' ? test.name : 'Alvin',
    shop: kind === 'buyer' ? null : { name: typeof test.shop === 'string' ? test.shop : 'Kopi Corner', slug: typeof test.slug === 'string' ? test.slug : 'kopi-corner' },
    copy_to: test.copy === false ? null : copy,
  }, deps, { test: true });
  return outcome.ok
    ? json({ ok: true, sent: true, test: true, template: outcome.template, copied: outcome.copied })
    : json({ ok: false, sent: false, test: true, error: outcome.error }, outcome.status);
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
  const id = typeof body?.id === 'string' ? body.id : '';
  if (!UUID.test(id)) return json({ ok: false, error: 'An id is needed' }, 400);

  const claim = await deps.rpc('welcome_email_claim', { p_secret: secret, p_id: id });
  if (claim.error) {
    console.error('welcome-email: could not take', id, claim.error.message);
    return json({ ok: false, error: 'Could not read the email' }, 500);
  }
  if (!claim.data?.ok) return json({ ok: false, error: 'Not allowed' }, 403);
  // Sent already, being sent, or tried too often: nothing to do.
  if (!claim.data.claimed) return json({ ok: true, sent: false });

  const outcome = await deliver(claim.data as Details, deps);
  const done = await deps.rpc('welcome_email_done', { p_secret: secret, p_id: id, p_error: outcome.ok ? null : outcome.error });
  if (done.error) console.error('welcome-email: could not note how it went', id, done.error.message);
  if (outcome.ok) {
    console.log(`welcome-email ${id}: sent (${outcome.template}${outcome.copied ? ', with the hidden copy' : ''})`);
    return json({ ok: true, sent: true, template: outcome.template, copied: outcome.copied });
  }
  console.error(`welcome-email ${id}: not sent: ${outcome.error}`);
  return json({ ok: false, sent: false, error: outcome.error }, outcome.status);
}
