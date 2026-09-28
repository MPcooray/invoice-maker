create or replace function private.save_invoice_impl(
  target_invoice_id uuid,
  target_business_id uuid,
  invoice_payload jsonb,
  item_payload jsonb
)
returns public.invoices
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved_invoice public.invoices;
  subtotal_value bigint;
  discount_value bigint;
  tax_value bigint;
  discount_rate integer := (invoice_payload->>'discount_bps')::integer;
  tax_rate integer := (invoice_payload->>'tax_bps')::integer;
  requested_status public.invoice_status := (invoice_payload->>'status')::public.invoice_status;
begin
  if (select auth.uid()) is null or not private.is_business_member(target_business_id) then
    raise exception 'Not authorized for this business';
  end if;
  if requested_status = 'paid' then
    raise exception 'Use record_invoice_payment to mark an invoice paid';
  end if;
  if jsonb_typeof(item_payload) <> 'array' or jsonb_array_length(item_payload) = 0 then
    raise exception 'At least one invoice item is required';
  end if;
  if discount_rate not between 0 and 10000 or tax_rate not between 0 and 10000 then
    raise exception 'Tax and discount must be between 0 and 100 percent';
  end if;
  if exists (
    select 1 from jsonb_array_elements(item_payload) item
    where length(btrim(item->>'description')) = 0
      or (item->>'quantity')::numeric <= 0
      or (item->>'unit_price_minor')::bigint < 0
  ) then
    raise exception 'Invalid invoice item';
  end if;

  select coalesce(sum(round((item->>'quantity')::numeric * (item->>'unit_price_minor')::bigint)::bigint), 0)
  into subtotal_value
  from jsonb_array_elements(item_payload) item;
  discount_value := round(subtotal_value::numeric * discount_rate / 10000)::bigint;
  tax_value := round((subtotal_value - discount_value)::numeric * tax_rate / 10000)::bigint;

  if target_invoice_id is null then
    insert into public.invoices (
      business_id, invoice_number, status, issue_date, due_date, currency, template_id,
      customer_name, customer_email, customer_address, business_name, business_email,
      business_address, payment_details, notes, discount_bps, tax_bps,
      subtotal_minor, discount_minor, tax_minor, total_minor
    ) values (
      target_business_id, 1, requested_status,
      (invoice_payload->>'issue_date')::date, (invoice_payload->>'due_date')::date,
      invoice_payload->>'currency', invoice_payload->>'template_id',
      invoice_payload->>'customer_name', coalesce(invoice_payload->>'customer_email', ''),
      coalesce(invoice_payload->>'customer_address', ''), invoice_payload->>'business_name',
      coalesce(invoice_payload->>'business_email', ''), coalesce(invoice_payload->>'business_address', ''),
      coalesce(invoice_payload->>'payment_details', ''), coalesce(invoice_payload->>'notes', ''),
      discount_rate, tax_rate, subtotal_value, discount_value, tax_value,
      subtotal_value - discount_value + tax_value
    ) returning * into saved_invoice;
  else
    update public.invoices set
      status = requested_status,
      issue_date = (invoice_payload->>'issue_date')::date,
      due_date = (invoice_payload->>'due_date')::date,
      currency = invoice_payload->>'currency',
      template_id = invoice_payload->>'template_id',
      customer_name = invoice_payload->>'customer_name',
      customer_email = coalesce(invoice_payload->>'customer_email', ''),
      customer_address = coalesce(invoice_payload->>'customer_address', ''),
      business_name = invoice_payload->>'business_name',
      business_email = coalesce(invoice_payload->>'business_email', ''),
      business_address = coalesce(invoice_payload->>'business_address', ''),
      payment_details = coalesce(invoice_payload->>'payment_details', ''),
      notes = coalesce(invoice_payload->>'notes', ''),
      discount_bps = discount_rate,
      tax_bps = tax_rate,
      subtotal_minor = subtotal_value,
      discount_minor = discount_value,
      tax_minor = tax_value,
      total_minor = subtotal_value - discount_value + tax_value
    where id = target_invoice_id and business_id = target_business_id
    returning * into saved_invoice;
    if saved_invoice.id is null then raise exception 'Invoice not found'; end if;
  end if;

  delete from public.invoice_items where invoice_id = saved_invoice.id;
  insert into public.invoice_items (invoice_id, business_id, position, description, quantity, unit_price_minor)
  select saved_invoice.id, target_business_id, (entry.ordinality - 1)::integer,
    entry.item->>'description', (entry.item->>'quantity')::numeric,
    (entry.item->>'unit_price_minor')::bigint
  from jsonb_array_elements(item_payload) with ordinality as entry(item, ordinality);

  return saved_invoice;
end;
$$;

revoke all on function private.save_invoice_impl(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function private.save_invoice_impl(uuid, uuid, jsonb, jsonb) to authenticated;

create or replace function public.save_invoice(
  target_invoice_id uuid,
  target_business_id uuid,
  invoice_payload jsonb,
  item_payload jsonb
)
returns public.invoices
language sql
security invoker
set search_path = ''
as $$
  select private.save_invoice_impl(target_invoice_id, target_business_id, invoice_payload, item_payload);
$$;

revoke all on function public.save_invoice(uuid, uuid, jsonb, jsonb) from public, anon;
grant execute on function public.save_invoice(uuid, uuid, jsonb, jsonb) to authenticated;
