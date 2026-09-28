-- Invoxa initial schema.
-- Money is stored in the currency's minor unit (for example cents) to avoid
-- floating-point rounding. Percentages are stored as basis points (10000 = 100%).

create extension if not exists pgcrypto;
create schema if not exists private;

create type public.business_role as enum ('owner', 'admin', 'staff');
create type public.invoice_status as enum ('draft', 'sent', 'paid');
create type public.payment_method as enum ('cash', 'bank_transfer', 'card', 'other');

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  email text not null default '',
  address text not null default '',
  payment_details text not null default '',
  currency text not null default 'USD' check (currency in ('USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED')),
  default_template_id text not null default 'simple' check (default_template_id in ('simple', 'modern', 'professional', 'minimal', 'elegant', 'corporate', 'creative', 'bold', 'service', 'product')),
  next_invoice_number bigint not null default 1 check (next_invoice_number > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.business_members (
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role public.business_role not null default 'staff',
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  email text not null default '',
  address text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, business_id)
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid,
  invoice_number bigint not null check (invoice_number > 0),
  status public.invoice_status not null default 'draft',
  issue_date date not null,
  due_date date not null check (due_date >= issue_date),
  currency text not null check (currency in ('USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED')),
  template_id text not null default 'simple' check (template_id in ('simple', 'modern', 'professional', 'minimal', 'elegant', 'corporate', 'creative', 'bold', 'service', 'product')),
  customer_name text not null check (length(btrim(customer_name)) between 1 and 160),
  customer_email text not null default '',
  customer_address text not null default '',
  business_name text not null check (length(btrim(business_name)) between 1 and 120),
  business_email text not null default '',
  business_address text not null default '',
  payment_details text not null default '',
  notes text not null default '',
  discount_bps integer not null default 0 check (discount_bps between 0 and 10000),
  tax_bps integer not null default 0 check (tax_bps between 0 and 10000),
  subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null default 0 check (total_minor >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, invoice_number),
  unique (id, business_id),
  foreign key (customer_id, business_id) references public.customers(id, business_id),
  check (total_minor = subtotal_minor - discount_minor + tax_minor)
);

create table public.invoice_items (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null,
  business_id uuid not null,
  position integer not null check (position >= 0),
  description text not null check (length(btrim(description)) between 1 and 500),
  quantity numeric(14,2) not null check (quantity > 0),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  line_total_minor bigint generated always as (round(quantity * unit_price_minor)::bigint) stored,
  created_at timestamptz not null default now(),
  foreign key (invoice_id, business_id) references public.invoices(id, business_id) on delete cascade,
  unique (invoice_id, position)
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null unique,
  business_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency in ('USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED')),
  paid_at date not null,
  method public.payment_method not null,
  reference text not null default '',
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key (invoice_id, business_id) references public.invoices(id, business_id) on delete cascade
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  description text not null check (length(btrim(description)) between 1 and 500),
  category text not null default 'General',
  expense_date date not null,
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency in ('USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index business_members_user_id_idx on public.business_members(user_id);
create index customers_business_id_idx on public.customers(business_id);
create index invoices_business_status_idx on public.invoices(business_id, status);
create index invoices_business_issue_date_idx on public.invoices(business_id, issue_date desc);
create index invoices_customer_id_idx on public.invoices(customer_id) where customer_id is not null;
create index invoice_items_business_id_idx on public.invoice_items(business_id);
create index payments_business_paid_at_idx on public.payments(business_id, paid_at desc);
create index expenses_business_expense_date_idx on public.expenses(business_id, expense_date desc);
create index expenses_created_by_idx on public.expenses(created_by);

create or replace function private.is_business_member(target_business_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.business_members
    where business_id = target_business_id
      and user_id = (select auth.uid())
  );
$$;

create or replace function private.has_business_role(target_business_id uuid, allowed_roles public.business_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.business_members
    where business_id = target_business_id
      and user_id = (select auth.uid())
      and role = any(allowed_roles)
  );
$$;

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger businesses_set_updated_at before update on public.businesses
for each row execute function private.set_updated_at();
create trigger customers_set_updated_at before update on public.customers
for each row execute function private.set_updated_at();
create trigger invoices_set_updated_at before update on public.invoices
for each row execute function private.set_updated_at();
create trigger expenses_set_updated_at before update on public.expenses
for each row execute function private.set_updated_at();

create or replace function private.assign_invoice_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assigned_number bigint;
begin
  if (select auth.uid()) is null or not private.is_business_member(new.business_id) then
    raise exception 'Not authorized for this business';
  end if;
  if new.status = 'paid' then
    raise exception 'Create the invoice first, then use record_invoice_payment';
  end if;

  select next_invoice_number into assigned_number
  from public.businesses
  where id = new.business_id
  for update;

  if assigned_number is null then
    raise exception 'Business not found';
  end if;

  new.invoice_number := assigned_number;
  update public.businesses
  set next_invoice_number = assigned_number + 1
  where id = new.business_id;
  return new;
end;
$$;

create trigger invoices_assign_number before insert on public.invoices
for each row execute function private.assign_invoice_number();

create or replace function private.protect_invoice()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id or new.business_id <> old.business_id or new.invoice_number <> old.invoice_number then
    raise exception 'Invoice identity and number cannot be changed';
  end if;
  if old.status = 'paid' and current_setting('invoxa.allow_payment_transition', true) <> 'on' then
    raise exception 'Reopen the paid invoice before editing it';
  end if;
  if old.status <> 'paid' and new.status = 'paid' and current_setting('invoxa.allow_payment_transition', true) <> 'on' then
    raise exception 'Use record_invoice_payment to mark an invoice paid';
  end if;
  return new;
end;
$$;

create trigger invoices_protect before update on public.invoices
for each row execute function private.protect_invoice();

create or replace function private.protect_invoice_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_status public.invoice_status;
  new_status public.invoice_status;
begin
  if tg_op <> 'INSERT' then
    select status into old_status from public.invoices where id = old.invoice_id;
    if old_status = 'paid' then raise exception 'Reopen the paid invoice before editing its items'; end if;
  end if;
  if tg_op <> 'DELETE' then
    select status into new_status from public.invoices where id = new.invoice_id;
    if new_status = 'paid' then raise exception 'Reopen the paid invoice before editing its items'; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger invoice_items_protect before insert or update or delete on public.invoice_items
for each row execute function private.protect_invoice_item();

create or replace function public.create_business(
  business_name text,
  business_currency text default 'USD'
)
returns public.businesses
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  created_business public.businesses;
begin
  if caller_id is null then raise exception 'Authentication required'; end if;
  if length(btrim(business_name)) not between 1 and 120 then raise exception 'Invalid business name'; end if;
  if business_currency not in ('USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED') then raise exception 'Unsupported currency'; end if;

  insert into public.businesses (name, currency)
  values (btrim(business_name), business_currency)
  returning * into created_business;

  insert into public.business_members (business_id, user_id, role)
  values (created_business.id, caller_id, 'owner');
  return created_business;
end;
$$;

create or replace function public.record_invoice_payment(
  target_invoice_id uuid,
  payment_date date,
  payment_method public.payment_method,
  payment_reference text default ''
)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  target_invoice public.invoices;
  created_payment public.payments;
begin
  if caller_id is null then raise exception 'Authentication required'; end if;

  select * into target_invoice from public.invoices
  where id = target_invoice_id
  for update;

  if target_invoice.id is null or not private.is_business_member(target_invoice.business_id) then
    raise exception 'Invoice not found';
  end if;
  if payment_date < target_invoice.issue_date or payment_date > current_date then
    raise exception 'Invalid payment date';
  end if;

  insert into public.payments (invoice_id, business_id, amount_minor, currency, paid_at, method, reference, created_by)
  values (target_invoice.id, target_invoice.business_id, target_invoice.total_minor, target_invoice.currency, payment_date, payment_method, btrim(payment_reference), caller_id)
  on conflict (invoice_id) do update set invoice_id = excluded.invoice_id
  returning * into created_payment;

  perform set_config('invoxa.allow_payment_transition', 'on', true);
  update public.invoices set status = 'paid' where id = target_invoice.id;
  return created_payment;
end;
$$;

create or replace function public.reopen_paid_invoice(target_invoice_id uuid)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_invoice public.invoices;
begin
  if (select auth.uid()) is null then raise exception 'Authentication required'; end if;
  select * into target_invoice from public.invoices where id = target_invoice_id for update;
  if target_invoice.id is null or not private.has_business_role(target_invoice.business_id, array['owner', 'admin']::public.business_role[]) then
    raise exception 'Invoice not found or insufficient permission';
  end if;

  delete from public.payments where invoice_id = target_invoice.id;
  perform set_config('invoxa.allow_payment_transition', 'on', true);
  update public.invoices set status = 'sent' where id = target_invoice.id returning * into target_invoice;
  return target_invoice;
end;
$$;

alter table public.businesses enable row level security;
alter table public.business_members enable row level security;
alter table public.customers enable row level security;
alter table public.invoices enable row level security;
alter table public.invoice_items enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;

create policy businesses_select on public.businesses for select to authenticated
using ((select private.is_business_member(id)));
create policy businesses_update on public.businesses for update to authenticated
using ((select private.has_business_role(id, array['owner', 'admin']::public.business_role[])))
with check ((select private.has_business_role(id, array['owner', 'admin']::public.business_role[])));
create policy businesses_delete on public.businesses for delete to authenticated
using ((select private.has_business_role(id, array['owner']::public.business_role[])));

create policy members_select on public.business_members for select to authenticated
using (user_id = (select auth.uid()) or (select private.has_business_role(business_id, array['owner', 'admin']::public.business_role[])));
create policy members_insert on public.business_members for insert to authenticated
with check ((select private.has_business_role(business_id, array['owner']::public.business_role[])));
create policy members_update on public.business_members for update to authenticated
using ((select private.has_business_role(business_id, array['owner']::public.business_role[])))
with check ((select private.has_business_role(business_id, array['owner']::public.business_role[])));
create policy members_delete on public.business_members for delete to authenticated
using ((select private.has_business_role(business_id, array['owner']::public.business_role[])) and user_id <> (select auth.uid()));

create policy customers_select on public.customers for select to authenticated using ((select private.is_business_member(business_id)));
create policy customers_insert on public.customers for insert to authenticated with check ((select private.is_business_member(business_id)));
create policy customers_update on public.customers for update to authenticated using ((select private.is_business_member(business_id))) with check ((select private.is_business_member(business_id)));
create policy customers_delete on public.customers for delete to authenticated using ((select private.is_business_member(business_id)));

create policy invoices_select on public.invoices for select to authenticated using ((select private.is_business_member(business_id)));
create policy invoices_insert on public.invoices for insert to authenticated with check ((select private.is_business_member(business_id)));
create policy invoices_update on public.invoices for update to authenticated using ((select private.is_business_member(business_id))) with check ((select private.is_business_member(business_id)));
create policy invoices_delete on public.invoices for delete to authenticated using (status = 'draft' and (select private.is_business_member(business_id)));

create policy invoice_items_select on public.invoice_items for select to authenticated using ((select private.is_business_member(business_id)));
create policy invoice_items_insert on public.invoice_items for insert to authenticated with check ((select private.is_business_member(business_id)));
create policy invoice_items_update on public.invoice_items for update to authenticated using ((select private.is_business_member(business_id))) with check ((select private.is_business_member(business_id)));
create policy invoice_items_delete on public.invoice_items for delete to authenticated using ((select private.is_business_member(business_id)));

create policy payments_select on public.payments for select to authenticated using ((select private.is_business_member(business_id)));

create policy expenses_select on public.expenses for select to authenticated using ((select private.is_business_member(business_id)));
create policy expenses_insert on public.expenses for insert to authenticated with check ((select private.is_business_member(business_id)) and created_by = (select auth.uid()));
create policy expenses_update on public.expenses for update to authenticated using ((select private.is_business_member(business_id))) with check ((select private.is_business_member(business_id)));
create policy expenses_delete on public.expenses for delete to authenticated using ((select private.is_business_member(business_id)));

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.is_business_member(uuid) to authenticated;
grant execute on function private.has_business_role(uuid, public.business_role[]) to authenticated;

revoke all on all tables in schema public from anon, authenticated;
grant select, update, delete on public.businesses to authenticated;
grant select, insert, update, delete on public.business_members to authenticated;
grant select, insert, update, delete on public.customers to authenticated;
grant select, insert, update, delete on public.invoices to authenticated;
grant select, insert, update, delete on public.invoice_items to authenticated;
grant select on public.payments to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;

revoke all on function public.create_business(text, text) from public, anon;
revoke all on function public.record_invoice_payment(uuid, date, public.payment_method, text) from public, anon;
revoke all on function public.reopen_paid_invoice(uuid) from public, anon;
grant execute on function public.create_business(text, text) to authenticated;
grant execute on function public.record_invoice_payment(uuid, date, public.payment_method, text) to authenticated;
grant execute on function public.reopen_paid_invoice(uuid) to authenticated;
