-- A switch for staff and chats (Alvin, 23 Dec 2026: "a setting for owners so that they can switch it
-- on or off for staff to access the chats"). Until now chats came with a role's "View orders"
-- (orders.view); they have a permission of their own now, 'chats.view': "Chat with Buyers" in User
-- Management → Roles. Owners always have their shop's chats. No role lists it yet, so it starts off
-- for staff until the owner switches it on for their role.
--
-- What it covers: reading, answering, archiving and deleting the shop's chats, their photos and
-- live updates (app.chat_is_seller), the chat list and its count (app.chat_seller_tenants), who is
-- alerted about a buyer's message, and whose being online the buyer sees.
--
-- What it leaves alone: alerts about new and cancelled orders and ratings. Those go to
-- app.chat_seller_emails, whose name is older than its use: it stays "who can see orders".
--
-- Changes four functions and adds one. No table or data changes.

-- Whoever may answer the shop's buyers.
create function app.chat_team_emails(p_tenant_id text)
returns setof text
language sql
stable security definer
set search_path to ''
as $function$
  select distinct lower(btrim(tu.user_email))
    from public.tenant_users tu
    left join public.roles r on r.id = tu.role_id and r.tenant_id = tu.tenant_id
   where tu.tenant_id = p_tenant_id
     and tu.status = 'active'
     and nullif(btrim(coalesce(tu.user_email, '')), '') is not null
     and (coalesce(tu.is_owner, false)
          or coalesce(r.permissions, '[]'::jsonb) ? 'chats.view'
          or coalesce(r.permissions, '[]'::jsonb) ? '*')
$function$;
revoke all on function app.chat_team_emails(text) from public, anon, authenticated;

create or replace function app.chat_is_seller(p_tenant_id text)
returns boolean
language sql
stable security definer
set search_path to ''
as $function$
  select app.has_permission(p_tenant_id, 'chats.view')
$function$;

create or replace function app.chat_seller_tenants()
returns table(tenant_id text)
language sql
stable security definer
set search_path to ''
as $function$
  select distinct tu.tenant_id
    from public.tenant_users tu
    left join public.roles r on r.id = tu.role_id and r.tenant_id = tu.tenant_id
   where lower(tu.user_email) = app.jwt_email()
     and tu.status = 'active'
     and (coalesce(tu.is_owner, false)
          or coalesce(r.permissions, '[]'::jsonb) ? 'chats.view'
          or coalesce(r.permissions, '[]'::jsonb) ? '*')
$function$;

create or replace function app.chat_presence(p_tenant_id text, p_buyer_email text, p_viewer_role text)
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  select jsonb_build_object(
    'online', coalesce(bool_or(up.online and up.last_seen_at > now() - interval '2 minutes'), false),
    'last_seen_at', max(up.last_seen_at))
    from (
      select e.email from app.chat_team_emails(p_tenant_id) as e(email) where p_viewer_role = 'buyer'
      union
      select p_buyer_email where p_viewer_role <> 'buyer'
    ) who
    join public.user_presence up on up.email = who.email
$function$;

-- As it was (20261114103000_chat_buyer_alerts.sql), but a buyer's message alerts chat_team_emails.
create or replace function public.chat_send(p_conversation_id text default null, p_product_id text default null, p_body text default null, p_image_path text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_email text := app.jwt_email();
  v_uid text := auth.uid()::text;
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  v_path text := nullif(btrim(coalesce(p_image_path, '')), '');
  v_listing record;
  v_name text;
  c public.chat_conversations%rowtype;
  v_role text;
  m public.chat_messages%rowtype;
  v_preview text;
begin
  if v_email is null or v_uid is null then
    raise exception 'Sign in to send messages.' using errcode = '42501', hint = 'sign_in';
  end if;
  if v_body is null and v_path is null then
    raise exception 'Type a message or add a photo.' using errcode = '22023', hint = 'empty';
  end if;
  if char_length(v_body) > 2000 then
    raise exception 'Messages can be up to 2,000 characters.' using errcode = '22023', hint = 'too_long';
  end if;
  if v_path is not null and (
       v_path !~ ('^' || v_uid || '/[A-Za-z0-9_-]{8,64}\.(jpg|jpeg|png|webp)$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'chat-images' and o.name = v_path)) then
    raise exception 'That photo couldn''t be sent. Try adding it again.' using errcode = '22023', hint = 'bad_image';
  end if;

  if p_conversation_id is not null then
    select * into c from public.chat_conversations where id = p_conversation_id for update;
    if found and c.buyer_email = v_email then
      v_role := 'buyer';
    elsif found and app.chat_is_seller(c.tenant_id) then
      v_role := 'seller';
    else
      raise exception 'This chat isn''t available.' using errcode = 'P0002', hint = 'not_found';
    end if;
  elsif p_product_id is not null then
    select p.id, p.tenant_id, btrim(p.name) as name, nullif(btrim(coalesce(p.image_url, '')), '') as image_url
      into v_listing
      from public.products p
      join public.tenants t on t.id = p.tenant_id
     where p.id = p_product_id
       and t.is_public
       and t.slug is not null
       and app.can_sell(t.id)
       and coalesce(p.is_active, true);
    if not found then
      raise exception 'This listing isn''t available any more.' using errcode = 'P0002', hint = 'listing_unavailable';
    end if;
    if app.is_member(v_listing.tenant_id) then
      raise exception 'This is your own listing.' using errcode = '22023', hint = 'own_listing';
    end if;
    select * into c from public.chat_conversations
     where product_id = v_listing.id and buyer_email = v_email for update;
    if not found then
      if (select count(*) from public.chat_conversations
           where buyer_email = v_email and created_at > now() - interval '1 hour') >= 30 then
        raise exception 'You''ve started a lot of chats. Try again a little later.' using errcode = 'P0001', hint = 'rate_limited';
      end if;
      v_name := coalesce(
        (select nullif(btrim(u.full_name), '') from public.app_users u
          where lower(u.email) = v_email order by u.created_date limit 1),
        nullif(btrim(coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name',
                              auth.jwt() -> 'user_metadata' ->> 'name', '')), ''));
      insert into public.chat_conversations (tenant_id, product_id, buyer_email, buyer_name, product_name, product_image_url)
      values (v_listing.tenant_id, v_listing.id, v_email, v_name, coalesce(v_listing.name, 'Listing'), v_listing.image_url)
      on conflict (product_id, buyer_email) where product_id is not null do nothing;
      select * into c from public.chat_conversations
       where product_id = v_listing.id and buyer_email = v_email for update;
    end if;
    v_role := 'buyer';
  else
    raise exception 'Choose a chat first.' using errcode = '22023', hint = 'no_chat';
  end if;

  -- Rate limits: a buyer's messages across their chats, and a shop's replies.
  if v_role = 'buyer' and (
       select count(*) from public.chat_messages cm
         join public.chat_conversations cc on cc.id = cm.conversation_id
        where cc.buyer_email = v_email
          and cc.last_message_at > now() - interval '1 minute'
          and cm.sender_role = 'buyer'
          and cm.created_at > now() - interval '1 minute') >= 20 then
    raise exception 'You''re sending messages very quickly. Wait a moment and try again.' using errcode = 'P0001', hint = 'rate_limited';
  end if;
  if v_role = 'seller' and (
       select count(*) from public.chat_messages cm
         join public.chat_conversations cc on cc.id = cm.conversation_id
        where cc.tenant_id = c.tenant_id
          and cc.last_message_at > now() - interval '1 minute'
          and cm.sender_role = 'seller'
          and cm.created_at > now() - interval '1 minute') >= 60 then
    raise exception 'You''re sending messages very quickly. Wait a moment and try again.' using errcode = 'P0001', hint = 'rate_limited';
  end if;

  insert into public.chat_messages (conversation_id, sender_role, body, image_path)
  values (c.id, v_role, v_body, v_path)
  returning * into m;

  v_preview := coalesce(left(regexp_replace(v_body, '\s+', ' ', 'g'), 140), 'Photo');
  update public.chat_conversations set
    last_message_at = m.created_at,
    last_message_preview = v_preview,
    last_sender = v_role,
    buyer_unread = case when v_role = 'seller' then buyer_unread + 1 else 0 end,
    seller_unread = case when v_role = 'buyer' then seller_unread + 1 else 0 end,
    buyer_read_at = case when v_role = 'buyer' then m.created_at else buyer_read_at end,
    seller_read_at = case when v_role = 'seller' then m.created_at else seller_read_at end
  where id = c.id;

  -- Tell the shop when a buyer writes and nothing was waiting yet (one alert per
  -- unread stretch, not one per message).
  if v_role = 'buyer' and c.seller_unread = 0 then
    insert into public.notifications (tenant_id, user_email, type, title, message, link, data, priority)
    select c.tenant_id, e, 'chat_message',
           'New message about ' || left(c.product_name, 60),
           coalesce(c.buyer_name, 'A buyer') || ': ' || v_preview,
           '/Chats?c=' || c.id,
           jsonb_build_object('conversation_id', c.id),
           'normal'
      from app.chat_team_emails(c.tenant_id) as e;
  end if;

  -- Tell the buyer when the shop replies and nothing was waiting yet (one alert per
  -- unread stretch, as for the shop). No shop on it (tenant_id null): only the buyer
  -- reads it, and the phone alert goes to the buyer's devices.
  if v_role = 'seller' and c.buyer_unread = 0 then
    insert into public.notifications (tenant_id, user_email, type, title, message, link, data, priority)
    values (null, c.buyer_email, 'chat_message',
            'New message about ' || left(c.product_name, 60),
            coalesce((select nullif(btrim(t.name), '') from public.tenants t where t.id = c.tenant_id), 'The seller')
              || ': ' || v_preview,
            '/explore/chats/' || c.id,
            jsonb_build_object('conversation_id', c.id),
            'normal');
  end if;

  return jsonb_build_object(
    'conversation_id', c.id,
    'message', jsonb_build_object('id', m.id, 'sender_role', m.sender_role, 'from_me', true,
                                  'body', m.body, 'image_path', m.image_path, 'created_at', m.created_at));
end $function$;
