-- Checks supabase/migrations/20261216200934_announcements.sql (Admin → Announcements) on the people of
-- verification/announcements.stubs.sql. Run by verification/announcements.test.mjs (PGlite), inside
-- a transaction that's rolled back: it ends by raising its results ("TEST RESULTS {...}").
create temp table t_results (n serial, name text, ok boolean, detail text);
create function pg_temp.check(p_name text, p_ok boolean, p_detail text default null) returns void language sql as $$
  insert into t_results (name, ok, detail) values (p_name, coalesce(p_ok, false), p_detail)
$$;

do $$
declare
  r jsonb;
  v_id uuid;
  v_id2 uuid;
  v_n integer;
  v_text text;
  v_push_before integer;
  v_mail_before integer;
  v_quiet boolean := app.announcement_time(now()) > now() + interval '30 seconds';
  v_at timestamptz := (((now() at time zone 'Asia/Singapore')::date + 2) + time '10:00') at time zone 'Asia/Singapore';
  v_tok text;
  v_secret text := repeat('b', 64);
begin
  -- Who it can go to.
  select string_agg(p.email || ':' || p.audience || ':' || p.country || ':' || p.phone || ':' || p.inbox || ':' || p.offers, ' ' order by p.email collate "C")
    into v_text from app.announce_people() p;
  perform pg_temp.check('people: everyone it can go to, with audience, country, alerts, emails',
    v_text = 'b1@mail.sg:buyers:MY:true:true:true b2@mail.sg:buyers:SG:false:true:true back@mail.sg:buyers:SG:false:true:true '
          || 'biz@mail.sg:business:MY:false:true:true boss@sellio.sg:buyers:SG:true:true:true h1@mail.sg:home:SG:true:true:true '
          || 'h2@mail.sg:home:MY:false:false:true id1@mail.sg:buyers:ID:false:true:true', v_text);

  -- The 16 Dec alert, kept as sent.
  select a.id into v_id from app.announcements a where a.audience = 'alerts';
  r := app.announcement_json(v_id);
  perform pg_temp.check('16 Dec alert: kept as a sent announcement with its numbers',
    r ->> 'status' = 'sent' and (r ->> 'people')::int = 3 and (r ->> 'phone')::int = 3 and (r ->> 'read')::int = 2
      and (r ->> 'sent_at')::timestamptz = '2026-12-16 12:40:22+00'
      and (select count(*) from app.announcement_recipients x where x.announcement_id = v_id) = 3
      and not (select a.limited from app.announcements a where a.id = v_id), r::text);

  -- Quiet hours.
  perform pg_temp.check('quiet hours: 11:30 pm waits until 9 am the next day',
    app.announcement_time('2026-12-17 23:30+08') = '2026-12-18 09:00+08');
  perform pg_temp.check('quiet hours: 8:59 am waits until 9 am',
    app.announcement_time('2026-12-18 08:59+08') = '2026-12-18 09:00+08');
  perform pg_temp.check('quiet hours: 9 am and 9:59 pm go as they are',
    app.announcement_time('2026-12-18 09:00+08') = '2026-12-18 09:00+08' and app.announcement_time('2026-12-18 21:59+08') = '2026-12-18 21:59+08');
  perform pg_temp.check('quiet hours: 10 pm waits until 9 am the next day',
    app.announcement_time('2026-12-18 22:00+08') = '2026-12-19 09:00+08');

  -- The words.
  select w.title || '|' || w.message || '|' || coalesce(w.link, '-') into v_text
    from app.announcement_words(E'  Weekend   treats\n near you ', E'Fresh\tbakes ', ' /explore ') w;
  perform pg_temp.check('words: tidied to one line each', v_text = 'Weekend treats near you|Fresh bakes|/explore', v_text);
  begin
    perform app.announcement_words(repeat('x', 51), 'm', null);
    perform pg_temp.check('words: a title over 50 is refused', false);
  exception when sqlstate '22023' then
    perform pg_temp.check('words: a title over 50 is refused', sqlerrm = 'The title can be 50 characters at most.', sqlerrm);
  end;
  begin
    perform app.announcement_words('t', repeat('x', 151), null);
    perform pg_temp.check('words: a message over 150 is refused', false);
  exception when sqlstate '22023' then
    perform pg_temp.check('words: a message over 150 is refused', sqlerrm = 'The message can be 150 characters at most.', sqlerrm);
  end;
  foreach v_text in array array['//evil.example', 'https://evil.example', '/\evil', 'explore', '/a b'] loop
    begin
      perform app.announcement_words('t', 'm', v_text);
      perform pg_temp.check('words: only Sellio''s own pages: ' || v_text, false);
    exception when sqlstate '22023' then
      perform pg_temp.check('words: only Sellio''s own pages: ' || v_text, sqlerrm = 'That link isn’t a page on Sellio.', sqlerrm);
    end;
  end loop;

  -- Only admins.
  perform set_config('request.jwt.claims', '{"email":"b1@mail.sg"}', true);
  begin
    perform public.announcement_reach();
    perform pg_temp.check('admins only: reach', false);
  exception when insufficient_privilege then
    perform pg_temp.check('admins only: reach', true);
  end;
  begin
    perform public.announcement_send('t', 'm', null, 'everyone', array['SG'], true, false, null, null);
    perform pg_temp.check('admins only: send', false);
  exception when insufficient_privilege then
    perform pg_temp.check('admins only: send', not exists (select 1 from app.announcements a where a.title = 't'));
  end;
  begin
    perform public.announcement_test('t', 'm', null, true, true);
    perform pg_temp.check('admins only: test', false);
  exception when insufficient_privilege then
    perform pg_temp.check('admins only: test', true);
  end;
  begin
    perform public.announcement_list();
    perform pg_temp.check('admins only: list', false);
  exception when insufficient_privilege then
    perform pg_temp.check('admins only: list', true);
  end;

  -- Reach, as the admin.
  perform set_config('request.jwt.claims', '{"email":"boss@sellio.sg"}', true);
  r := public.announcement_reach();
  select string_agg(g ->> 'audience' || '/' || (g ->> 'country') || ':' || (g ->> 'people') || ',' || (g ->> 'phone') || ',' || (g ->> 'inbox'), ' ')
    into v_text from jsonb_array_elements(r -> 'groups') g;
  perform pg_temp.check('reach: people, alerts and inboxes by audience and country',
    v_text = 'business/MY:1,0,1 buyers/ID:1,0,1 buyers/MY:1,1,1 buyers/SG:3,1,3 home/MY:1,0,0 home/SG:1,1,1', v_text);
  perform pg_temp.check('reach: who asks, and whether they have alerts',
    r ->> 'me' = 'boss@sellio.sg' and (r ->> 'my_phone')::boolean and (r ->> 'send_now_at')::timestamptz = app.announcement_time(now()), r::text);

  -- Test to me.
  select count(*) into v_push_before from net.requests where url like '%/send-push';
  select count(*) into v_mail_before from net.requests where url like '%/announce-email';
  r := public.announcement_test(' Test   title ', 'Test message', '/explore', true, true);
  perform pg_temp.check('test: to the admin, in the app, as an alert and by email',
    r = '{"in_app": true, "phone": true, "email": true, "to": "boss@sellio.sg"}'::jsonb, r::text);
  perform pg_temp.check('test: one notification, for the admin only',
    (select count(*) from public.notifications n where n.type = 'promotion') = 1
      and exists (select 1 from public.notifications n where n.type = 'promotion' and n.user_email = 'boss@sellio.sg'
                     and n.title = 'Test title' and n.link = '/explore' and n.data = '{"announcement_test": true, "push": true}'::jsonb));
  perform pg_temp.check('test: its alert and its email are asked for',
    (select count(*) from net.requests where url like '%/send-push') = v_push_before + 1
      and (select count(*) from net.requests where url like '%/announce-email') = v_mail_before + 1
      and (select count(*) from app.announcement_emails e where e.announcement_id is null and e.email = 'boss@sellio.sg') = 1);
  perform pg_temp.check('test: no announcement, so no limit', not exists (select 1 from app.announcements a where a.title = 'Test title')
    and not app.announce_recently('boss@sellio.sg'));

  -- Send now, to everyone.
  select count(*) into v_push_before from net.requests where url like '%/send-push';
  select count(*) into v_mail_before from net.requests where url like '%/announce-email';
  r := public.announcement_send('Weekend treats', 'Fresh bakes from home bakers.', '/explore', 'everyone', array['MY', 'SG', 'ID', 'SG', 'XX'], true, true, null, null);
  v_id := (r ->> 'id')::uuid;
  if v_quiet then
    -- (The job runs every minute here: the test email is still waiting.)
    perform pg_temp.check('send now in quiet hours: waits until 9 am',
      r ->> 'status' = 'scheduled' and (r ->> 'send_at')::timestamptz = app.announcement_time(now())
        and extract(hour from (r ->> 'send_at')::timestamptz at time zone 'Asia/Singapore') = 9
        and not exists (select 1 from public.notifications n where n.data ->> 'announcement_id' = v_id::text), r::text);
    perform app.announcement_deliver(v_id);
    perform app.announcement_plan();   -- as the job does after sending
    r := app.announcement_json(v_id);
  end if;
  perform pg_temp.check('send now: to everyone it''s for, with the countries tidied',
    r ->> 'status' = 'sent' and (r ->> 'people')::int = 8 and (r ->> 'phone')::int = 3 and (r ->> 'inbox')::int = 7
      and (r ->> 'skipped')::int = 0 and r -> 'countries' = '["ID", "MY", "SG"]'::jsonb and r ->> 'created_by' = 'boss@sellio.sg', r::text);
  perform pg_temp.check('send now: a notification each, an alert only for those with alerts on',
    (select count(*) from public.notifications n where n.data ->> 'announcement_id' = v_id::text and n.type = 'promotion') = 8
      and (select string_agg(n.user_email, ' ' order by n.user_email collate "C") from public.notifications n
            where n.data ->> 'announcement_id' = v_id::text and n.data ->> 'push' = 'true') = 'b1@mail.sg boss@sellio.sg h1@mail.sg'
      and (select count(*) from net.requests where url like '%/send-push') = v_push_before + 3
      and not exists (select 1 from public.notifications n where n.user_email in ('staff@mail.sg', 'off@mail.sg', 'gone@mail.sg', 'banned@mail.sg', 't@example.com')));
  perform pg_temp.check('send now: an email each for those who take them, and the function is asked',
    (select string_agg(e.email, ' ' order by e.email collate "C") from app.announcement_emails e where e.announcement_id = v_id)
      = 'b1@mail.sg b2@mail.sg back@mail.sg biz@mail.sg boss@sellio.sg h1@mail.sg id1@mail.sg'
      and (select count(*) from net.requests where url like '%/announce-email') > v_mail_before);
  perform pg_temp.check('send now: the job runs every minute while emails wait',
    (select j.schedule || ' ' || j.command from cron.job j where j.jobname = 'sellio-announcements') = '* * * * * select app.announcement_tick()');
  perform pg_temp.check('send now: each is noted against the 3-day limit',
    app.announce_recently('h1@mail.sg') and app.announce_recently('b2@mail.sg') and not app.announce_recently('staff@mail.sg'));

  -- The 3-day limit.
  r := public.announcement_send('Again', 'Too soon', null, 'everyone', array['SG', 'MY', 'ID'], true, false, null, null);
  v_id2 := (r ->> 'id')::uuid;
  if v_quiet then
    perform app.announcement_deliver(v_id2);
    perform app.announcement_plan();
    r := app.announcement_json(v_id2);
  end if;
  perform pg_temp.check('3 days: everyone who just had one is left out, and counted',
    r ->> 'status' = 'sent' and (r ->> 'people')::int = 0 and (r ->> 'skipped')::int = 8
      and not exists (select 1 from public.notifications n where n.data ->> 'announcement_id' = v_id2::text), r::text);
  r := public.announcement_reach();
  perform pg_temp.check('3 days: reach shows them waiting, not reached',
    (select sum((g ->> 'people')::int) from jsonb_array_elements(r -> 'groups') g) = 0
      and (select sum((g ->> 'waiting')::int) from jsonb_array_elements(r -> 'groups') g) = 8, r::text);

  -- Read by.
  update public.notifications n set is_read = true where n.data ->> 'announcement_id' = v_id::text and n.user_email in ('b1@mail.sg', 'h1@mail.sg');
  perform pg_temp.check('read by: counts its notifications read', (app.announcement_json(v_id) ->> 'read')::int = 2);

  -- Offers & news, in the app.
  perform set_config('request.jwt.claims', '{"email":"b1@mail.sg"}', true);
  perform pg_temp.check('offers: on until turned off', public.my_offers());
  perform pg_temp.check('offers: turning it off answers off', public.set_my_offers(false) = false);
  perform pg_temp.check('offers: then it reads off, changed in the app', not public.my_offers()
    and (select o.via from app.offer_prefs o where o.email = 'b1@mail.sg') = 'app');
  perform set_config('request.jwt.claims', '{"email":"boss@sellio.sg"}', true);
  r := public.announcement_reach();
  perform pg_temp.check('offers: someone who turned it off is counted as off',
    (select (g ->> 'off')::int from jsonb_array_elements(r -> 'groups') g where g ->> 'audience' = 'buyers' and g ->> 'country' = 'MY') = 1
      and not (select p.offers from app.announce_people() p where p.email = 'b1@mail.sg'));

  -- The emails: the function takes them with the secret only.
  r := public.announcement_email_claim(repeat('c', 64), 25);
  perform pg_temp.check('emails: a wrong secret takes nothing', r = '{"ok": false}'::jsonb
    and not exists (select 1 from app.announcement_emails e where e.status = 'sending'));
  r := public.announcement_email_claim(v_secret, 25);
  perform pg_temp.check('emails: the test first, then the rest; someone who turned offers off is skipped',
    (r ->> 'ok')::boolean and jsonb_array_length(r -> 'emails') = 7 and (r ->> 'pending')::int = 0
      and (r -> 'emails' -> 0 ->> 'test')::boolean and r -> 'emails' -> 0 ->> 'email' = 'boss@sellio.sg'
      and (select e.status from app.announcement_emails e where e.announcement_id = v_id and e.email = 'b1@mail.sg') = 'skipped', r::text);
  perform pg_temp.check('emails: each with its address''s unsubscribe token, the same for one address',
    (select count(*) from jsonb_array_elements(r -> 'emails') x where x ->> 'token' ~ '^[0-9a-f]{32}$') = 7
      and (select count(distinct x ->> 'token') from jsonb_array_elements(r -> 'emails') x where x ->> 'email' = 'boss@sellio.sg') = 1
      and (select count(distinct x ->> 'token') from jsonb_array_elements(r -> 'emails') x) = 6
      and (select count(*) from app.offer_tokens) = 6, r::text);
  perform pg_temp.check('emails: the words come with them',
    (select x ->> 'title' || '|' || (x ->> 'message') || '|' || (x ->> 'link') from jsonb_array_elements(r -> 'emails') x where x ->> 'email' = 'h1@mail.sg')
      = 'Weekend treats|Fresh bakes from home bakers.|/explore');
  for v_n in select (x ->> 'id')::int from jsonb_array_elements(r -> 'emails') x loop
    perform public.announcement_email_done(v_secret, v_n,
      case when v_n = (select (x ->> 'id')::int from jsonb_array_elements(r -> 'emails') x where x ->> 'email' = 'id1@mail.sg') then 'refused' end);
  end loop;
  perform pg_temp.check('emails: done notes sent or failed; a wrong secret changes nothing',
    not public.announcement_email_done(repeat('c', 64), 1, null)
      and app.announcement_json(v_id) -> 'emails' = '{"sent": 5, "failed": 1, "waiting": 0, "skipped": 1}'::jsonb, (app.announcement_json(v_id) -> 'emails')::text);
  select count(*) into v_mail_before from net.requests where url like '%/announce-email';
  perform app.announcement_tick();
  perform pg_temp.check('emails: once none wait, the next run asks for none and removes the job',
    not exists (select 1 from cron.job j where j.jobname = 'sellio-announcements')
      and (select count(*) from net.requests where url like '%/announce-email') = v_mail_before);

  -- The unsubscribe link.
  select t.token into v_tok from app.offer_tokens t where t.email = 'h1@mail.sg';
  perform set_config('request.jwt.claims', '', true);
  r := public.offers_by_token(v_tok);
  perform pg_temp.check('unsubscribe: turns that address''s offers off, shown hidden',
    r = '{"ok": true, "on": false, "email": "h…@mail.sg"}'::jsonb
      and (select o.offers::text || o.via from app.offer_prefs o where o.email = 'h1@mail.sg') = 'falseemail', r::text);
  r := public.offers_by_token(v_tok, true);
  perform pg_temp.check('unsubscribe: and back on', r ->> 'on' = 'true' and (select o.offers from app.offer_prefs o where o.email = 'h1@mail.sg'));
  perform pg_temp.check('unsubscribe: a link that isn''t one does nothing',
    public.offers_by_token(repeat('0', 32)) = '{"ok": false}'::jsonb and public.offers_by_token('x'' or 1=1') = '{"ok": false}'::jsonb
      and public.offers_by_token(null) = '{"ok": false}'::jsonb);

  -- Scheduled: set, changed, cancelled.
  perform set_config('request.jwt.claims', '{"email":"boss@sellio.sg"}', true);
  r := public.announcement_send('Later', 'Soon', null, 'home', array['SG'], true, false, v_at, null);
  v_id2 := (r ->> 'id')::uuid;
  perform pg_temp.check('schedule: waits, and the job is set to its minute (UTC)',
    r ->> 'status' = 'scheduled' and (r ->> 'send_at')::timestamptz = v_at
      and (select j.schedule from cron.job j where j.jobname = 'sellio-announcements')
          = to_char(v_at at time zone 'UTC', 'FMMI FMHH24 FMDD FMMM') || ' *', r::text);
  r := public.announcement_send('Later!', 'Sooner', '/store/h1-bakes', 'home', array['SG', 'MY'], false, false, v_at - interval '1 hour', v_id2);
  perform pg_temp.check('schedule: changed in place, and the job follows',
    (r ->> 'id')::uuid = v_id2 and r ->> 'title' = 'Later!' and r ->> 'link' = '/store/h1-bakes' and r -> 'countries' = '["MY", "SG"]'::jsonb
      and not (r ->> 'push')::boolean and (r ->> 'send_at')::timestamptz = v_at - interval '1 hour'
      and (select count(*) from app.announcements a where a.title like 'Later%') = 1
      and (select j.schedule from cron.job j where j.jobname = 'sellio-announcements')
          = to_char((v_at - interval '1 hour') at time zone 'UTC', 'FMMI FMHH24 FMDD FMMM') || ' *', r::text);
  r := public.announcement_send('Later!', 'Sooner', null, 'home', array['SG'], true, false,
         (((now() at time zone 'Asia/Singapore')::date + 3) + time '23:15') at time zone 'Asia/Singapore', v_id2);
  perform pg_temp.check('schedule: a time in quiet hours moves to 9 am',
    (r ->> 'send_at')::timestamptz = (((now() at time zone 'Asia/Singapore')::date + 4) + time '09:00') at time zone 'Asia/Singapore', r::text);
  begin
    perform public.announcement_send('x', 'y', null, 'home', array['SG'], true, false, now() + interval '61 days', null);
    perform pg_temp.check('schedule: within 60 days', false);
  exception when sqlstate '22023' then
    perform pg_temp.check('schedule: within 60 days', sqlerrm = 'Schedule it within the next 60 days.', sqlerrm);
  end;
  begin
    perform public.announcement_send('x', 'y', null, 'alerts', array['SG'], true, false, null, null);
    perform pg_temp.check('send: only the four audiences', false);
  exception when sqlstate '22023' then
    perform pg_temp.check('send: only the four audiences', sqlerrm = 'Choose who it’s for.', sqlerrm);
  end;
  begin
    perform public.announcement_send('x', 'y', null, 'home', array['XX'], true, false, null, null);
    perform pg_temp.check('send: at least one country', false);
  exception when sqlstate '22023' then
    perform pg_temp.check('send: at least one country', sqlerrm = 'Choose at least one country.', sqlerrm);
  end;

  -- The list: scheduled first, then newest first.
  r := public.announcement_list();
  perform pg_temp.check('list: scheduled first, then the newest',
    jsonb_array_length(r) = 4 and (r -> 0 ->> 'id')::uuid = v_id2 and r -> 3 ->> 'audience' = 'alerts', r::text);

  r := public.announcement_cancel(v_id2);
  perform pg_temp.check('cancel: cancelled, and the job is gone with nothing left to do',
    r ->> 'status' = 'cancelled' and r ->> 'cancelled_at' is not null
      and not exists (select 1 from cron.job j where j.jobname = 'sellio-announcements'), r::text);
  begin
    perform public.announcement_cancel(v_id2);
    perform pg_temp.check('cancel: only while scheduled', false);
  exception when sqlstate '22023' then
    perform pg_temp.check('cancel: only while scheduled', sqlerrm = 'That one has already gone out or was cancelled.');
  end;
  begin
    perform public.announcement_send('x', 'y', null, 'home', array['SG'], true, false, v_at, v_id2);
    perform pg_temp.check('change: only while scheduled', false);
  exception when sqlstate '22023' then
    perform pg_temp.check('change: only while scheduled', sqlerrm = 'That one has already gone out or was cancelled.');
  end;

  -- The job: what's due goes, a missed time sets the job going again.
  r := public.announcement_send('Due', 'Now due', null, 'everyone', array['SG', 'MY', 'ID'], true, false, v_at, null);
  v_id2 := (r ->> 'id')::uuid;
  update app.announcements a set send_at = now() - interval '5 minutes' where a.id = v_id2;
  delete from cron.job;
  r := public.announcement_list();
  perform pg_temp.check('job: a missed time sets it to every minute',
    (select j.schedule from cron.job j where j.jobname = 'sellio-announcements') = '* * * * *');
  update app.offer_prefs set offers = true where email = 'b1@mail.sg';
  update app.announcements a set sent_at = now() - interval '4 days' where a.id = v_id;
  perform app.announcement_tick();
  r := app.announcement_json(v_id2);
  perform pg_temp.check('job: sends what''s due (the 3 days counted from when the last went), then stops',
    r ->> 'status' = 'sent' and (r ->> 'people')::int = 8 and (r ->> 'phone')::int = 3 and (r ->> 'inbox')::int = 0
      and not exists (select 1 from cron.job j where j.jobname = 'sellio-announcements'), r::text);

  -- Phone alerts: an announcement alerts only when it says so; everything else as before.
  select count(*) into v_push_before from net.requests where url like '%/send-push';
  insert into public.notifications (user_email, type, title, message, data) values
    ('b1@mail.sg', 'promotion', 'a', 'b', '{"push": false}'),
    ('b1@mail.sg', 'promotion', 'a', 'b', '{}'),
    ('b1@mail.sg', 'promotion', 'a', 'b', null),
    ('b2@mail.sg', 'promotion', 'a', 'b', '{"push": true}');
  perform pg_temp.check('alerts: none for an announcement that doesn''t ask, or for someone without alerts',
    (select count(*) from net.requests where url like '%/send-push') = v_push_before);
  insert into public.notifications (user_email, type, title, message, data) values
    ('b1@mail.sg', 'promotion', 'a', 'b', '{"push": true}'),
    ('b1@mail.sg', 'new_order', 'New order #12', 'b', '{"order_id": "o1"}'),
    ('h1@mail.sg', 'chat_message', 'a', 'b', null);
  perform pg_temp.check('alerts: one for an announcement that asks, and for everything else as before',
    (select count(*) from net.requests where url like '%/send-push') = v_push_before + 3);

  -- A failure in the job marks that one failed instead of trying every minute.
  r := public.announcement_send('Breaks', 'It will', null, 'everyone', array['SG'], true, false, v_at, null);
  v_id2 := (r ->> 'id')::uuid;
  update app.announcements a set send_at = now() - interval '1 minute' where a.id = v_id2;
  update app.announcements a set sent_at = now() - interval '4 days' where a.status = 'sent' and a.audience <> 'alerts';
  alter table public.notifications add constraint t_no_breaks check (title <> 'Breaks');
  perform app.announcement_tick();
  perform pg_temp.check('job: one that fails is marked failed, with why',
    (select a.status from app.announcements a where a.id = v_id2) = 'failed'
      and (select a.last_error from app.announcements a where a.id = v_id2) like '%t_no_breaks%'
      and not exists (select 1 from cron.job j where j.jobname = 'sellio-announcements'));
end $$;

do $$
begin
  raise exception 'TEST RESULTS %', (
    select jsonb_build_object(
      'passed', count(*) filter (where ok),
      'failed', coalesce(jsonb_agg(name || coalesce(' — ' || detail, '') order by n) filter (where not ok), '[]'::jsonb))
      from t_results);
end $$;
