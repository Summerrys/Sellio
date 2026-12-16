# Waiting to be applied

SQL written and tested here, but not yet applied to the Supabase project (`gzktuteedbtnaxfdylyu`).
Each waits for Alvin's go-ahead. Once applied (`apply_migration` with the file's exact text), the
file moves to `supabase/migrations/<version>_<name>.sql`, named by the version Supabase gives it.

## announcements.sql (17 Dec 2026)

Admin → Announcements and Offers & news: what the page `/admin/announcements`, the account panel's
Offers & news switch and the unsubscribe page `/unsubscribe` need. Until it's applied the page says
"Not switched on yet", the switch isn't shown, and nothing can be sent. It adds:

- tables `app.announcements`, `app.announcement_recipients`, `app.announcement_emails`,
  `app.offer_prefs`, `app.offer_tokens` (row-level security on, no app access);
- the admin functions `announcement_reach`, `announcement_send`, `announcement_test`,
  `announcement_list`, `announcement_cancel` (refuse anyone but Sellio's admins);
- `my_offers`, `set_my_offers` (signed in) and `offers_by_token` (the unsubscribe link);
- `announcement_email_claim`, `announcement_email_done` for the announce-email function (the welcome
  emails' Vault secret);
- one change to `app.notification_push`: a notification of type `promotion` sends a phone alert
  only when its data says `push: true` (everything else as before);
- pg_cron job `sellio-announcements`, made and removed by `app.announcement_plan` only while
  something is scheduled or emails are waiting;
- the 16 Dec 2026 "new app" alert as a sent announcement (so its numbers show; it doesn't count
  toward the 3-day limit).

Checked locally: `node verification/announcements.test.mjs /tmp/sellio-verification` (PGlite with
stand-ins for auth, Vault, pg_net and pg_cron; 61 checks, run as now and as if daytime).

With it: deploy `announce-email` (new, verify_jwt off) and `send-push` (announcements on Android's
"Offers & news" channel, at normal priority).
