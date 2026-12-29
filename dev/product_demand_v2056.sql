-- V2.0.56: read-only product-demand snapshot. No changes to product or transaction rows.
-- The private helper is deliberately gated by the SAME server-side report permission
-- used by transaction RLS. Only product status changes are projected, never actor data.
create or replace function pos_private.product_demand_data_v2056(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
 if auth.uid() is null or not coalesce(pos_private.can_view_full_reports(), false) then
   raise exception 'Full report permission required' using errcode = '42501';
 end if;
 if p_from is not null and p_to is not null and p_from > p_to then
   raise exception 'Invalid report dates' using errcode = '22023';
 end if;
 with catalog as (
   select p.id, p.name, p.category, p.price, p.active, p.is_special,
          (p.created_at at time zone 'Asia/Jerusalem')::date as created_date
   from public.products p
   where p.environment = 'live' and not p.legacy_demo
 ), real_lines as (
   select i.product_id, (t.created_at at time zone 'Asia/Jerusalem')::date as day,
          i.quantity, i.line_total,
          (t.kind = 'refund' or i.line_total < 0) as refund
   from public.transaction_items i
   join public.transactions t on t.id = i.transaction_id
   where not t.is_test and not i.is_test and coalesce(i.test_code,'') <> 'D'
     and i.archived_deleted_at is null and t.environment = 'live' and i.environment = 'live'
 ), history as (
   select r.product_id, min(r.day) filter (where not refund) as first_sale,
          max(r.day) filter (where not refund) as last_sale,
          max(r.day) filter (where not refund and r.day < c.created_date) as last_sale_before_creation
   from real_lines r left join catalog c on c.id=r.product_id group by r.product_id
 ), selected_lines as (
   select * from real_lines r
   where (p_from is null or r.day >= p_from) and (p_to is null or r.day <= p_to)
 ), daily as (
   select s.product_id, s.day,
          coalesce(sum(abs(s.quantity)) filter (where not s.refund),0) as sold,
          coalesce(sum(abs(s.quantity)) filter (where s.refund),0) as refunded,
          sum(s.line_total) as net_amount
   from selected_lines s join catalog c on c.id=s.product_id
   group by s.product_id,s.day
 ), lifecycle as (
   select a.entity_id as product_id,a.action,
          (a.changed_at at time zone 'Asia/Jerusalem')::date as day,
          a.new_values->>'active' = 'true' as active,
          a.old_values->>'active' = 'true' as old_active,
          a.id
   from public.pos_audit_log a join catalog c on c.id=a.entity_id
   where a.entity_type='product' and a.action in ('created','activated','deactivated')
     and a.new_values ? 'active'
 )
 select jsonb_build_object(
   'products', coalesce((select jsonb_agg(to_jsonb(c) || jsonb_build_object('first_sale',h.first_sale,'last_sale',h.last_sale,'last_sale_before_creation',h.last_sale_before_creation) order by c.id)
                         from catalog c left join history h on h.product_id=c.id),'[]'::jsonb),
   'events', coalesce((select jsonb_agg(to_jsonb(l)-'id' order by l.id) from lifecycle l),'[]'::jsonb),
   'daily', coalesce((select jsonb_agg(to_jsonb(d) order by d.day,d.product_id) from daily d),'[]'::jsonb),
   'open_days',coalesce((select jsonb_agg(o.day order by o.day) from (select distinct day from selected_lines where not refund) o),'[]'::jsonb)
 ) into result;
 return result;
end;
$$;
revoke all on function pos_private.product_demand_data_v2056(date,date) from public, anon, authenticated;
grant execute on function pos_private.product_demand_data_v2056(date,date) to authenticated;

-- The exposed RPC is an invoker wrapper; the security-definer implementation remains private.
create or replace function public.pos_product_demand_data_v2056(p_from date default null,p_to date default null)
returns jsonb language sql stable security invoker set search_path = '' as $$
 select pos_private.product_demand_data_v2056(p_from,p_to);
$$;
revoke all on function public.pos_product_demand_data_v2056(date,date) from public, anon, authenticated;
grant execute on function public.pos_product_demand_data_v2056(date,date) to authenticated;
