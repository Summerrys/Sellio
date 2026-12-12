-- The daily picture clean-up (Alvin, 12 Dec 2026): every day at 03:41 Singapore time (19:41 UTC),
-- account-purge removes the pictures nothing has used for a day (public.unused_pictures). A run
-- that finds more than 100, or more than a quarter of all pictures, removes nothing and tells
-- Sellio's admins instead (supabase/functions/_shared/picture-cleanup.ts).
--   select * from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'sellio-unused-pictures') order by start_time desc;
--   select * from net._http_response order by created desc limit 5;   -- account-purge's answers
create extension if not exists pg_cron;

select cron.schedule(
  'sellio-unused-pictures',
  '41 19 * * *',
  $job$select app.purge_call('{"action":"remove_unused_pictures","dryRun":false}'::jsonb)$job$
);
