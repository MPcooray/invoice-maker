-- Customer/product catalogs and secure business invitations.
-- Customer records already exist in the initial schema; this migration adds
-- reusable products and an invitation flow that never exposes auth.users.

create table public.products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 160),
  description text not null default '' check (length(description) <= 500),
  unit_price_minor bigint not null default 0 check (unit_price_minor >= 0),
  currency text not null check (currency in ('USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.business_invitations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and length(email) between 3 and 320),
  role public.business_role not null check (role in ('admin', 'staff')),
  token uuid not null unique default gen_random_uuid(),
  invited_by uuid not null references auth.users(id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  check ((accepted_at is null and accepted_by is null) or (accepted_at is not null and accepted_by is not null))
);

create index products_business_active_idx on public.products(business_id, active, name);
create index business_invitations_business_created_idx on public.business_invitations(business_id, created_at desc);
create index business_invitations_invited_by_idx on public.business_invitations(invited_by);
create index business_invitations_accepted_by_idx on public.business_invitations(accepted_by) where accepted_by is not null;
create unique index business_invitations_pending_email_idx
  on public.business_invitations(business_id, email)
  where accepted_at is null;

create trigger products_set_updated_at before update on public.products
for each row execute function private.set_updated_at();

alter table public.products enable row level security;
alter table public.business_invitations enable row level security;

create policy products_select on public.products for select to authenticated
using ((select private.is_business_member(business_id)));
create policy products_insert on public.products for insert to authenticated
with check ((select private.is_business_member(business_id)));
create policy products_update on public.products for update to authenticated
using ((select private.is_business_member(business_id)))
with check ((select private.is_business_member(business_id)));
create policy products_delete on public.products for delete to authenticated
using ((select private.is_business_member(business_id)));

create policy invitations_select on public.business_invitations for select to authenticated
using ((select private.has_business_role(business_id, array['owner', 'admin']::public.business_role[])));
create policy invitations_delete on public.business_invitations for delete to authenticated
using ((select private.has_business_role(business_id, array['owner', 'admin']::public.business_role[])));

create or replace function public.create_business_invitation(
  target_business_id uuid,
  invite_email text,
  invite_role public.business_role default 'staff'
)
returns public.business_invitations
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  clean_email text := lower(btrim(invite_email));
  created_invitation public.business_invitations;
begin
  if caller_id is null then raise exception 'Authentication required'; end if;
  if not private.has_business_role(target_business_id, array['owner', 'admin']::public.business_role[]) then
    raise exception 'Only business owners and admins can invite team members';
  end if;
  if invite_role not in ('admin', 'staff') then raise exception 'Invite role must be admin or staff'; end if;
  if clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'Invalid email address'; end if;

  delete from public.business_invitations
  where business_id = target_business_id and email = clean_email and accepted_at is null;

  insert into public.business_invitations (business_id, email, role, invited_by)
  values (target_business_id, clean_email, invite_role, caller_id)
  returning * into created_invitation;
  return created_invitation;
end;
$$;

create or replace function public.accept_business_invitation(invite_token uuid)
returns public.businesses
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := (select auth.uid());
  caller_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  invitation public.business_invitations;
  joined_business public.businesses;
begin
  if caller_id is null then raise exception 'Authentication required'; end if;

  select * into invitation
  from public.business_invitations
  where token = invite_token
  for update;

  if invitation.id is null then raise exception 'Invitation not found'; end if;
  if invitation.accepted_at is not null then raise exception 'Invitation has already been used'; end if;
  if invitation.expires_at <= now() then raise exception 'Invitation has expired'; end if;
  if caller_email = '' or caller_email <> invitation.email then
    raise exception 'Sign in with the email address that was invited';
  end if;

  insert into public.business_members (business_id, user_id, role)
  values (invitation.business_id, caller_id, invitation.role)
  on conflict (business_id, user_id) do nothing;

  update public.business_invitations
  set accepted_at = now(), accepted_by = caller_id
  where id = invitation.id;

  select * into joined_business from public.businesses where id = invitation.business_id;
  return joined_business;
end;
$$;

create or replace function public.list_business_members(target_business_id uuid)
returns table(user_id uuid, email text, role public.business_role, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'Authentication required'; end if;
  if not private.is_business_member(target_business_id) then raise exception 'Business not found'; end if;

  return query
  select member.user_id, coalesce(account.email, ''), member.role, member.created_at
  from public.business_members member
  join auth.users account on account.id = member.user_id
  where member.business_id = target_business_id
  order by member.created_at;
end;
$$;

revoke all on public.products from anon, authenticated;
revoke all on public.business_invitations from anon, authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select, delete on public.business_invitations to authenticated;

revoke all on function public.create_business_invitation(uuid, text, public.business_role) from public, anon;
revoke all on function public.accept_business_invitation(uuid) from public, anon;
revoke all on function public.list_business_members(uuid) from public, anon;
grant execute on function public.create_business_invitation(uuid, text, public.business_role) to authenticated;
grant execute on function public.accept_business_invitation(uuid) to authenticated;
grant execute on function public.list_business_members(uuid) to authenticated;
