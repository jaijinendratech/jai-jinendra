-- Invoice numbers in the format JJW-MMYY-XXXX (e.g. JJW-1226-A7K2):
--   MMYY  = month and 2-digit year (India time) when the order was paid
--   XXXX  = 4 random uppercase letters/digits, unique across all orders
-- Assigned by trigger the first time an order becomes paid, so every payment
-- path (verify-payment, webhook, admin) gets one. Orders paid before this
-- migration keep invoice_number NULL and the app falls back to INV-<order_number>.

alter table public.orders
  add column if not exists invoice_number text;

create unique index if not exists orders_invoice_number_key
  on public.orders (invoice_number)
  where invoice_number is not null;

create or replace function public.generate_invoice_number(p_at timestamptz default now())
returns text
language plpgsql
volatile
set search_path = public
as $$
declare
  -- No 0/O or 1/I, so codes read unambiguously on paper and over the phone.
  chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  prefix text := 'JJW-' || to_char(p_at at time zone 'Asia/Kolkata', 'MMYY') || '-';
  candidate text;
begin
  loop
    candidate := prefix || (
      select string_agg(substr(chars, 1 + floor(random() * length(chars))::int, 1), '')
      from generate_series(1, 4)
    );
    exit when not exists (
      select 1 from public.orders where invoice_number = candidate
    );
  end loop;
  return candidate;
end;
$$;

create or replace function public.assign_invoice_number()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.payment_status = 'paid'
     and new.invoice_number is null
     and (tg_op = 'INSERT' or old.payment_status is distinct from 'paid') then
    new.invoice_number := public.generate_invoice_number(now());
  end if;
  return new;
end;
$$;

drop trigger if exists orders_assign_invoice_number on public.orders;
create trigger orders_assign_invoice_number
  before insert or update of payment_status on public.orders
  for each row execute function public.assign_invoice_number();

revoke all on function public.generate_invoice_number(timestamptz) from public, anon, authenticated;
