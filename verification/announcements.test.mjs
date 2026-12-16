// Admin → Announcements (17 Dec 2026): supabase/migrations/20261216200934_announcements.sql on a local Postgres
// (PGlite, in WebAssembly), with stand-ins for Supabase's auth, Vault, pg_net and pg_cron
// (verification/announcements.stubs.sql), then verification/announcements.sql, which checks who
// it goes to, reach, "Test to me", sending now and later, the 3-day limit, quiet hours, Offers &
// news and the unsubscribe link, the email queue, the cron job and phone alerts.
// Run from the app root after installing PGlite into a temporary directory (with jsdom, so npm
// doesn't prune one when installing the other):
// npm install --prefix /tmp/sellio-verification --no-save --ignore-scripts jsdom@26.1.0 @electric-sql/pglite@0.3.16
// node verification/announcements.test.mjs /tmp/sellio-verification
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const app = process.cwd();
const require = createRequire(path.join(process.argv[2] || app, 'package.json'));
const { PGlite } = require('@electric-sql/pglite');
const read = (file) => readFileSync(path.resolve(app, file), 'utf8');
const MIGRATION = process.env.ANNOUNCEMENTS_SQL || 'supabase/migrations/20261216200934_announcements.sql';

// Run twice: as the clock is, and as if it were daytime in Singapore ("now" is never in quiet
// hours, so "Send now" goes at once); the quiet-hours checks use fixed times either way.
const DAYTIME = `create or replace function app.announcement_time(p_at timestamptz)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_local timestamp := p_at at time zone 'Asia/Singapore';
begin
  if abs(extract(epoch from p_at - now())) < 60 then
    return p_at;
  end if;
  if v_local::time >= time '22:00' then
    return ((v_local::date + 1) + time '09:00') at time zone 'Asia/Singapore';
  elsif v_local::time < time '09:00' then
    return (v_local::date + time '09:00') at time zone 'Asia/Singapore';
  end if;
  return p_at;
end $$;`;

let failed = 0;
for (const [label, extra] of [['as the clock is', ''], ['in the daytime', DAYTIME]]) {
  const db = new PGlite();
  await db.exec(read('verification/announcements.stubs.sql'));
  await db.exec(read(MIGRATION));
  if (extra) await db.exec(extra);
  let results;
  try {
    await db.exec('begin;');
    await db.exec(read('verification/announcements.sql'));
    throw new Error('The test should end by raising its results.');
  } catch (error) {
    await db.exec('rollback;').catch(() => {});
    const text = String(error.message || error);
    if (!text.startsWith('TEST RESULTS ')) throw error;
    results = JSON.parse(text.slice('TEST RESULTS '.length));
  }
  for (const failure of results.failed) console.log(`FAIL (${label}) ${failure}`);
  console.log(`${label}: ${results.passed} passed, ${results.failed.length} failed`);
  if (results.failed.length || results.passed < 50) failed += 1;
  await db.close();
}
if (failed) process.exit(1);
