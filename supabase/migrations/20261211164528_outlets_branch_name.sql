-- Outlets: an outlet's name in the list is the branch name its store page shows
-- (settings.branch_name: Business profile, and Settings › Outlets keeps both in step), else
-- outlet_name. Before, outlet_name came first, so a branch renamed in Business profile kept its
-- old name in the list.
create or replace function public.my_outlets(p_tenant_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_main text;
  v_main_row public.tenants%rowtype;
  v_sub public.subscriptions%rowtype;
  v_plan text;
  v_max integer;
  v_count integer;
  v_owner boolean;
  v_gate boolean;
begin
  if not app.is_member(p_tenant_id) then
    raise exception 'Not a member of this store' using errcode = '42501';
  end if;
  select coalesce(t.main_tenant_id, t.id) into v_main from public.tenants t where t.id = p_tenant_id;
  select * into v_main_row from public.tenants t where t.id = v_main;
  select * into v_sub from public.subscriptions s where s.tenant_id = v_main;
  v_plan := app.tenant_plan(v_main);
  v_max := app.entitlement_limit(v_main, 'max_branches');
  select 1 + count(*) into v_count
    from public.tenants t where t.main_tenant_id = v_main and t.outlet_closed_at is null;
  v_owner := app.is_owner(v_main);
  v_gate := coalesce(app.entitled(v_main, 'can_add_outlets'), false);

  return jsonb_build_object(
    'main', v_main,
    'mainName', v_main_row.name,
    'country', v_main_row.country,
    'plan', v_plan,
    'cycle', v_sub.billing_cycle,
    'periodEnd', v_sub.current_period_end,
    'count', v_count,
    'max', v_max,
    'isOwner', v_owner,
    'gate', v_gate,
    'canAdd', v_owner and v_gate and v_plan in ('growth', 'pro')
              and v_sub.stripe_subscription_id is not null
              and (v_max is null or v_count < v_max),
    'outlets', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', t.id,
               'name', t.name,
               'outletName', coalesce(nullif(btrim(t.settings ->> 'branch_name'), ''), t.outlet_name),
               'address', t.address,
               'slug', t.slug,
               'main', t.main_tenant_id is null)
             order by (t.main_tenant_id is not null), t.created_date)
        from public.tenants t
       where (t.id = v_main or t.main_tenant_id = v_main)
         and t.outlet_closed_at is null
         and app.is_member(t.id)), '[]'::jsonb)
  );
end
$$;
