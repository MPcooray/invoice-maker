import { cents } from './domain';
import { requireSupabase } from './lib/supabase';
import type { Database } from './lib/database.types';

export type Customer = Database['public']['Tables']['customers']['Row'];
export type Product = Database['public']['Tables']['products']['Row'];
export type Invitation = Database['public']['Tables']['business_invitations']['Row'];
export type TeamMember = Database['public']['Functions']['list_business_members']['Returns'][number];
export type TeamRole = 'admin' | 'staff';

function fail(error: { message: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback);
}

export async function loadCatalogs(businessId: string): Promise<{ customers: Customer[]; products: Product[] }> {
  const client = requireSupabase();
  const [customers, products] = await Promise.all([
    client.from('customers').select('*').eq('business_id', businessId).order('name'),
    client.from('products').select('*').eq('business_id', businessId).eq('active', true).order('name'),
  ]);
  if (customers.error) fail(customers.error, 'Could not load customers.');
  if (products.error) fail(products.error, 'Could not load products.');
  return { customers: customers.data, products: products.data };
}

export async function saveCustomer(businessId: string, customer: Pick<Customer, 'id' | 'name' | 'email' | 'address'>): Promise<Customer> {
  const client = requireSupabase();
  const values = { business_id: businessId, name: customer.name.trim(), email: customer.email.trim(), address: customer.address.trim() };
  const result = customer.id
    ? await client.from('customers').update(values).eq('id', customer.id).eq('business_id', businessId).select('*').single()
    : await client.from('customers').insert(values).select('*').single();
  if (result.error) fail(result.error, 'Could not save customer.');
  return result.data;
}

export async function deleteCustomer(businessId: string, id: string): Promise<void> {
  const result = await requireSupabase().from('customers').delete().eq('id', id).eq('business_id', businessId);
  if (result.error) fail(result.error, 'Could not delete customer.');
}

export async function saveProduct(businessId: string, product: { id: string; name: string; description: string; rate: string; currency: string }): Promise<Product> {
  const client = requireSupabase();
  const values = { business_id: businessId, name: product.name.trim(), description: product.description.trim(), unit_price_minor: cents(product.rate), currency: product.currency, active: true };
  const result = product.id
    ? await client.from('products').update(values).eq('id', product.id).eq('business_id', businessId).select('*').single()
    : await client.from('products').insert(values).select('*').single();
  if (result.error) fail(result.error, 'Could not save product.');
  return result.data;
}

export async function archiveProduct(businessId: string, id: string): Promise<void> {
  const result = await requireSupabase().from('products').update({ active: false }).eq('id', id).eq('business_id', businessId);
  if (result.error) fail(result.error, 'Could not archive product.');
}

export async function loadTeam(businessId: string): Promise<{ members: TeamMember[]; invitations: Invitation[] }> {
  const client = requireSupabase();
  const [members, invitations] = await Promise.all([
    client.rpc('list_business_members', { target_business_id: businessId }),
    client.from('business_invitations').select('*').eq('business_id', businessId).is('accepted_at', null).order('created_at', { ascending: false }),
  ]);
  if (members.error) fail(members.error, 'Could not load team members.');
  // Staff can list members but intentionally cannot inspect pending invitations.
  if (invitations.error && !/permission|row-level security/i.test(invitations.error.message)) fail(invitations.error, 'Could not load invitations.');
  return { members: members.data, invitations: invitations.data ?? [] };
}

export async function createInvitation(businessId: string, email: string, role: TeamRole): Promise<Invitation> {
  const result = await requireSupabase().rpc('create_business_invitation', { target_business_id: businessId, invite_email: email.trim().toLowerCase(), invite_role: role });
  if (result.error) fail(result.error, 'Could not create invitation.');
  return result.data;
}

export async function cancelInvitation(id: string): Promise<void> {
  const result = await requireSupabase().from('business_invitations').delete().eq('id', id);
  if (result.error) fail(result.error, 'Could not cancel invitation.');
}

export async function acceptInvitation(token: string): Promise<void> {
  const result = await requireSupabase().rpc('accept_business_invitation', { invite_token: token.trim() });
  if (result.error) fail(result.error, 'Could not accept invitation.');
}
