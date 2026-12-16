// announce-email: sends Admin → Announcements by email (17 Dec 2026), to the people an
// announcement went to who take emails, and an admin's "Test to me".
//
// Only the database calls it (supabase/migrations/20261216200934_announcements.sql): when an
// announcement goes out with email, or a test asks for one, app.announcement_email_post posts
// {"send": 10} through pg_net with the welcome emails' secret from Vault in the x-sellio-welcome
// header, and the job "sellio-announcements" posts again each minute while emails are waiting.
// public.announcement_email_claim checks the secret and takes the next ones (so none is sent
// twice), each with its address's unsubscribe token; public.announcement_email_done notes each as
// sent or failed. Deployed with verify_jwt off: the secret is the check.
//
// It sends through Hostinger (smtp.hostinger.com, port 465 over TLS) from the welcome emails'
// mailbox, noreply@sellio.sg, with the same secrets (SMTP_USER, SMTP_PASSWORD; without a
// password: 503, nothing taken, nothing sent). Replies go to hello@sellio.sg. Each email has its
// unsubscribe link (sellio.sg/unsubscribe?t=…) in its footer and its List-Unsubscribe header.
//
// Its words are email.ts, written by scripts/email-templates.py and deployed with the function,
// so the email sent is the one tested. Its picture is the welcome emails' stall on the website
// (branding/welcome/top.png).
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
