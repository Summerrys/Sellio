// new-app-email: sends "Sellio has a new app" (Alvin, 16 Dec 2026), the one email that tells
// every account to move from the first Android app (com.base6985959ce9aaceadb8b7cc41.app) to
// SELLIO PTE. LTD.'s own listing on Google Play (sg.sellio.app). In English: every account's
// language is English or not set.
//
// Only the database calls it, by hand (migration 20261216114307_new_app_email.sql):
// app.new_app_email_fill(false) lists who it goes to (app.new_app_emails), and
// app.new_app_email_send() posts {"send": 10} through pg_net, with the welcome emails' secret
// from Vault in the x-sellio-welcome header. public.new_app_email_claim checks the secret and
// takes the next ten (so none is ever sent twice); public.new_app_email_done notes each as sent
// or failed. Deployed with verify_jwt off: the secret is the check.
//
// It sends through Hostinger (smtp.hostinger.com, port 465 over TLS) from the welcome emails'
// mailbox, noreply@sellio.sg, with the same secrets (SMTP_USER, SMTP_PASSWORD; without a
// password: 503, nothing taken, nothing sent). Replies go to hello@sellio.sg.
//
// Its words are email.ts, written by scripts/email-templates.py and deployed with the function,
// so the email sent is the one tested. Its picture is on the website (branding/new-app/top.png),
// and Google's badge is the welcome emails' (branding/welcome/google-play-en.png).
//
// {"test": {"to": "hello@sellio.sg"}} (app.new_app_email_test sends one) sends a sample, its
// subject marked [Test], only to hello@sellio.sg or the welcome emails' hidden-copy address.
import { createClient } from 'npm:@supabase/supabase-js@2.112.3';
import { handle } from './handler.ts';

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
}));
