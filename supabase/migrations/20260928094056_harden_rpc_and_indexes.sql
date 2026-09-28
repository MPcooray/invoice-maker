-- Keep externally callable RPCs security-invoker. Privileged implementation
-- details live in the unexposed private schema and perform explicit auth checks.

create index invoice_items_invoice_business_idx
  on public.invoice_items(invoice_id, business_id);
create index invoices_customer_business_idx
  on public.invoices(customer_id, business_id)
  where customer_id is not null;
create index payments_created_by_idx
  on public.payments(created_by);
create index payments_invoice_business_idx
  on public.payments(invoice_id, business_id);

create or replace function private.create_business_impl(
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

create or replace function private.record_invoice_payment_impl(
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

create or replace function private.reopen_paid_invoice_impl(target_invoice_id uuid)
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

revoke all on function private.create_business_impl(text, text) from public, anon, authenticated;
revoke all on function private.record_invoice_payment_impl(uuid, date, public.payment_method, text) from public, anon, authenticated;
revoke all on function private.reopen_paid_invoice_impl(uuid) from public, anon, authenticated;
grant execute on function private.create_business_impl(text, text) to authenticated;
grant execute on function private.record_invoice_payment_impl(uuid, date, public.payment_method, text) to authenticated;
grant execute on function private.reopen_paid_invoice_impl(uuid) to authenticated;

create or replace function public.create_business(
  business_name text,
  business_currency text default 'USD'
)
returns public.businesses
language sql
security invoker
set search_path = ''
as $$
  select private.create_business_impl(business_name, business_currency);
$$;

create or replace function public.record_invoice_payment(
  target_invoice_id uuid,
  payment_date date,
  payment_method public.payment_method,
  payment_reference text default ''
)
returns public.payments
language sql
security invoker
set search_path = ''
as $$
  select private.record_invoice_payment_impl(target_invoice_id, payment_date, payment_method, payment_reference);
$$;

create or replace function public.reopen_paid_invoice(target_invoice_id uuid)
returns public.invoices
language sql
security invoker
set search_path = ''
as $$
  select private.reopen_paid_invoice_impl(target_invoice_id);
$$;
