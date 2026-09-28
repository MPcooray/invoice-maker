drop policy invoices_delete on public.invoices;
create policy invoices_delete on public.invoices for delete to authenticated
using (status <> 'paid' and (select private.is_business_member(business_id)));
