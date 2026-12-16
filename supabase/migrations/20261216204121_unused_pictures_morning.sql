-- The daily picture clean-up at 10:41 am Singapore time (02:41 UTC) instead of 3:41 am (Alvin,
-- 17 Dec 2026): a run that stops tells Sellio's admins with a phone alert, which shouldn't come at
-- night. Only the time changes (20261212011850_unused_pictures_daily.sql made the job).
select cron.alter_job(j.jobid, schedule := '41 2 * * *')
  from cron.job j
 where j.jobname = 'sellio-unused-pictures';
