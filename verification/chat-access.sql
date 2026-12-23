-- "Chat with Buyers" on the live database: run through execute_sql after the migration (or right
-- behind its text, to rehearse it). It ends with an error on purpose, so everything rolls back.
do $check$
declare
  v_shop text; v_staff text; v_role text; v_owner text; v_chat text; v_done text[] := '{}';
  v_buyer constant text := 'buyer-check@example.invalid';
begin
  select tu.tenant_id, lower(tu.user_email), tu.role_id into v_shop, v_staff, v_role
    from public.tenant_users tu join public.roles r on r.id = tu.role_id and r.tenant_id = tu.tenant_id
   where tu.status = 'active' and not coalesce(tu.is_owner, false) and r.permissions ? 'orders.view' and not r.permissions ? 'chats.view' limit 1;
  select lower(tu.user_email) into v_owner from public.tenant_users tu where tu.tenant_id = v_shop and tu.is_owner and tu.status = 'active' limit 1;
  if v_staff is null or v_owner is null then raise exception 'FAIL no staff login to check with'; end if;
  insert into public.chat_conversations (tenant_id, buyer_email, buyer_name, product_name) values (v_shop, v_buyer, 'Buyer check', 'Check') returning id into v_chat;

  -- The buyer writes: the owner is alerted, the staff login is not.
  perform set_config('request.jwt.claims', jsonb_build_object('email', v_buyer, 'sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  perform public.chat_send(p_conversation_id => v_chat, p_body => 'Do you deliver?');
  if not exists (select 1 from public.notifications where data ->> 'conversation_id' = v_chat and lower(user_email) = v_owner) then raise exception 'FAIL owner not alerted'; end if;
  if exists (select 1 from public.notifications where data ->> 'conversation_id' = v_chat and lower(user_email) = v_staff) then raise exception 'FAIL staff alerted while off'; end if;
  v_done := v_done || 'only the owner alerted'::text;

  -- The staff login, off.
  perform set_config('request.jwt.claims', jsonb_build_object('email', v_staff, 'sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  if app.chat_is_seller(v_shop) or app.chat_can_read(v_chat) then raise exception 'FAIL staff can read while off'; end if;
  if jsonb_array_length(public.chat_list('selling', v_shop)) <> 0 or (public.chat_unread() ->> 'selling')::int <> 0 then raise exception 'FAIL staff list while off'; end if;
  begin perform public.chat_thread(v_chat); raise exception 'FAIL staff opened it while off'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin perform public.chat_send(p_conversation_id => v_chat, p_body => 'x'); raise exception 'FAIL staff answered while off'; exception when others then if sqlerrm like 'FAIL%' then raise; end if; end;
  v_done := v_done || 'off: no list, reading or answering'::text;
  if not exists (select 1 from app.chat_seller_emails(v_shop) e where e = v_staff) then raise exception 'FAIL order alerts lost'; end if;
  v_done := v_done || 'order alerts still reach them'::text;

  -- On for their role.
  update public.roles set permissions = permissions || '["chats.view"]'::jsonb where id = v_role and tenant_id = v_shop;
  if not app.chat_is_seller(v_shop) or not app.chat_can_read(v_chat) then raise exception 'FAIL staff cannot read while on'; end if;
  if jsonb_array_length(public.chat_list('selling', v_shop)) <> 1 or (public.chat_unread() ->> 'selling')::int <> 1 then raise exception 'FAIL staff list while on'; end if;
  if public.chat_thread(v_chat) -> 'conversation' ->> 'my_role' <> 'seller' then raise exception 'FAIL staff thread while on'; end if;
  perform public.chat_send(p_conversation_id => v_chat, p_body => 'Yes, we do.');
  if not exists (select 1 from app.chat_team_emails(v_shop) e where e = v_staff) then raise exception 'FAIL not on the chat list'; end if;
  v_done := v_done || 'on: list, reading and answering'::text;

  -- The owner, and the buyer.
  perform set_config('request.jwt.claims', jsonb_build_object('email', v_owner, 'sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  if not app.chat_is_seller(v_shop) or public.chat_thread(v_chat) -> 'conversation' ->> 'my_role' <> 'seller' then raise exception 'FAIL owner'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('email', v_buyer, 'sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  if public.chat_thread(v_chat) -> 'conversation' ->> 'my_role' <> 'buyer' then raise exception 'FAIL buyer'; end if;
  v_done := v_done || 'owner and buyer as before'::text;
  raise exception 'ALL OK (rolled back): %', array_to_string(v_done, '; ');
end $check$;
