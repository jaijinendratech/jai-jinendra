-- 1) Invoice numbers become JJW-MMYY-NNNNN: MMYY = month/year (India time) the
--    invoice was issued, NNNNN = one running sequence across all invoices
--    (00001, 00002, ...; it never resets, so every number is unique).
--    Issued when an online order is paid, or when a cash-on-delivery order is
--    placed (COD is invoiced at order time, not when the cash is collected).
-- 2) reserve_cod_order_stock: stock for a COD order, all-or-nothing, WITHOUT
--    marking it paid (confirm_order_payment would set payment_status = 'paid').

create sequence if not exists public.invoice_number_seq as bigint start with 1 minvalue 1;

create or replace function public.generate_invoice_number(p_at timestamptz default now())
returns text
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  prefix text := 'JJW-' || to_char(p_at at time zone 'Asia/Kolkata', 'MMYY') || '-';
  n bigint;
  candidate text;
begin
  loop
    n := nextval('public.invoice_number_seq');
    -- Five digits, growing past 99999 instead of truncating.
    candidate := prefix || case when n < 100000 then lpad(n::text, 5, '0') else n::text end;
    exit when not exists (select 1 from public.orders where invoice_number = candidate);
  end loop;
  return candidate;
end;
$$;

revoke all on function public.generate_invoice_number(timestamptz) from public, anon, authenticated;
grant execute on function public.generate_invoice_number(timestamptz) to service_role;

create or replace function public.assign_invoice_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.invoice_number is null and (
       (new.payment_status = 'paid'
        and (tg_op = 'INSERT' or old.payment_status is distinct from 'paid'))
    or (new.payment_method = 'cod' and new.status = 'cod_confirmed'
        and (tg_op = 'INSERT' or old.status is distinct from 'cod_confirmed'))
  ) then
    new.invoice_number := public.generate_invoice_number(now());
  end if;
  return new;
end;
$$;

drop trigger if exists orders_assign_invoice_number on public.orders;
create trigger orders_assign_invoice_number
  before insert or update of payment_status, status on public.orders
  for each row execute function public.assign_invoice_number();

-- Renumber invoices issued under the short-lived random format (JJW-MMYY-XXXX)
-- into the sequence, oldest first, keeping each one's month.
do $$
declare
  r record;
begin
  for r in
    select id, substr(invoice_number, 5, 4) as mmyy
    from public.orders
    where invoice_number ~ '^JJW-[0-9]{4}-[A-Z0-9]{4}$'
    order by created_at
  loop
    update public.orders
    set invoice_number = 'JJW-' || r.mmyy || '-' || lpad(nextval('public.invoice_number_seq')::text, 5, '0')
    where id = r.id;
  end loop;
end;
$$;

create or replace function public.reserve_cod_order_stock(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_item record;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  if v_order.payment_method <> 'cod' then
    raise exception 'Not a cash-on-delivery order';
  end if;

  -- decrement_stock is idempotent per order+variant and raises when stock is
  -- short; the raise rolls back every decrement made in this call.
  for v_item in
    select variant_id, qty from public.order_items
    where order_id = p_order_id and variant_id is not null
  loop
    perform public.decrement_stock(v_item.variant_id, v_item.qty, p_order_id);
  end loop;

  return v_order;
end;
$$;

revoke all on function public.reserve_cod_order_stock(uuid) from public, anon, authenticated;

-- 3) Security: these SECURITY DEFINER functions have no auth check inside and
--    were executable by anon/authenticated through the public REST API, letting
--    anyone mark an order paid, drain stock, burn coupon uses or read revenue.
--    The app only calls them with the service-role key, which keeps access.
revoke execute on function public.confirm_order_payment(uuid, text) from public, anon, authenticated;
revoke execute on function public.decrement_stock(uuid, integer, uuid) from public, anon, authenticated;
revoke execute on function public.admin_dashboard_kpis() from public, anon, authenticated;
revoke execute on function public.redeem_coupon(uuid, integer) from public, anon, authenticated;

grant execute on function public.confirm_order_payment(uuid, text) to service_role;
grant execute on function public.decrement_stock(uuid, integer, uuid) to service_role;
grant execute on function public.admin_dashboard_kpis() to service_role;
grant execute on function public.redeem_coupon(uuid, integer) to service_role;
grant execute on function public.reserve_cod_order_stock(uuid) to service_role;
