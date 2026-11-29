// welcome-email: sends Sellio's welcome email (Alvin, 29 Nov 2026) once a new account has chosen
// what it's here for: a free home shop opened, a business plan started (on its free trial, or
// paying from the start), or Explore and buy picked. In the account's language (EN, 中文, BM or
// ID: app_users.language, which the app keeps), with a hidden copy to Sellio (the address in the
// Vault secret sellio_welcome_copy_to, so it isn't in this public repository).
//
// Only the database calls it: the triggers of migration 20261129..._welcome_email_triggers.sql
// queue the email (app.welcome_emails) and post {"id": "..."} through pg_net, with the shared
// secret from Vault in the x-sellio-welcome header. public.welcome_email_claim checks the secret,
// takes the email (so it's never sent twice) and returns what goes in it;
// public.welcome_email_done notes how it went. Deployed with verify_jwt off: the secret is the
// check.
//
// It sends through Hostinger (smtp.hostinger.com, port 465 over TLS: Supabase blocks 25 and 587)
// as noreply@apptelier.sg, which needs that mailbox's password in the SMTP_PASSWORD secret.
// Without it: 503 and nothing sent (the email is noted as failed; app.welcome_email_resend sends
// it again by hand). Replies go to sellio@apptelier.sg.
//
// The emails' words and pictures are on the website (public/branding/welcome/, made by
// scripts/email-templates.py): it reads emails.json from there, again after 10 minutes, so new
// words go out with the website, without deploying this function again.
//
// {"test": {"to": "sellio@apptelier.sg", "kind": "shop", "language": "en", "paid": false}} (with
// the secret; app.welcome_email_test sends one) sends a sample, its subject marked [Test], only
// to sellio@apptelier.sg or the hidden copy's address.
import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import { handle } from './handler.ts';
import type { Templates } from './mail.ts';

const WORDS = 'https://sellio.sg/branding/welcome/emails.json';
let words: { at: number; templates: Templates } | null = null;

async function templates(): Promise<Templates> {
  if (words && Date.now() - words.at < 10 * 60_000) return words.templates;
  try {
    const res = await fetch(WORDS, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`${WORDS}: ${res.status}`);
    const read = await res.json();
    if (!read || typeof read !== 'object' || !read['shop-en']?.html) throw new Error(`${WORDS}: not the welcome emails`);
    words = { at: Date.now(), templates: read };
    return read;
  } catch (error) {
    if (words) return words.templates; // the website is down a moment: the words read before
    throw error;
  }
}

const admin = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  { auth: { autoRefreshToken: false, persistSession: false } },
);

Deno.serve((req) => handle(req, {
  rpc: async (fn, args) => {
    const { data, error } = await admin.rpc(fn, args);
    return { data, error: error ? { message: error.message } : null };
  },
  env: (name) => Deno.env.get(name),
  templates,
}));
