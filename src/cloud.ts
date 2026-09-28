import type { User } from '@supabase/supabase-js';
import { Business, Invoice, cents, totals } from './domain';
import { Expense, Profile, Workspace, createWorkspace } from './workspace';
import { requireSupabase } from './lib/supabase';
import type { Database } from './lib/database.types';

type BusinessRow = Database['public']['Tables']['businesses']['Row'];
type InvoiceRow = Database['public']['Tables']['invoices']['Row'];
type ItemRow = Database['public']['Tables']['invoice_items']['Row'];
type PaymentRow = Database['public']['Tables']['payments']['Row'];
type ExpenseRow = Database['public']['Tables']['expenses']['Row'];
type PaymentMethod = Database['public']['Enums']['payment_method'];
type CloudInvoice = InvoiceRow & { invoice_items: ItemRow[]; payments: PaymentRow[] | PaymentRow | null };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const statusToCloud = (value: Invoice['status']): 'draft' | 'sent' => value === 'Draft' ? 'draft' : 'sent';
const methodToCloud = (value: string): PaymentMethod => value === 'Cash' ? 'cash' : value === 'Card' ? 'card' : value === 'Other' ? 'other' : 'bank_transfer';
const methodFromCloud = (value: PaymentMethod): string => value === 'cash' ? 'Cash' : value === 'card' ? 'Card' : value === 'other' ? 'Other' : 'Bank transfer';
const decimal = (minor: number) => (minor / 100).toFixed(2);
const percent = (basisPoints: number) => (basisPoints / 100).toFixed(2).replace(/\.00$/, '');

function failure(error: { message: string } | null, fallback: string): never {
  throw new Error(error?.message || fallback);
}

function businessFromRow(row: BusinessRow): Business {
  return { name: row.name, email: row.email, address: row.address, paymentDetails: row.payment_details, currency: row.currency };
}

function invoiceFromRow(row: CloudInvoice): Invoice {
  const payment = Array.isArray(row.payments) ? row.payments[0] : row.payments;
  return {
    id: row.id,
    number: String(row.invoice_number).padStart(3, '0'),
    client: row.customer_name,
    clientEmail: row.customer_email,
    clientAddress: row.customer_address,
    issueDate: row.issue_date,
    dueDate: row.due_date,
    items: [...row.invoice_items].sort((a, b) => a.position - b.position).map(item => ({ id: item.id, description: item.description, quantity: String(item.quantity), rate: decimal(item.unit_price_minor) })),
    tax: percent(row.tax_bps),
    discount: percent(row.discount_bps),
    notes: row.notes,
    templateId: row.template_id,
    status: payment ? 'Paid' : row.status === 'draft' ? 'Draft' : 'Sent',
    business: { name: row.business_name, email: row.business_email, address: row.business_address, paymentDetails: row.payment_details, currency: row.currency },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    payment: payment ? { date: payment.paid_at, method: methodFromCloud(payment.method), reference: payment.reference, amount: payment.amount_minor, currency: payment.currency } : undefined,
  };
}

function invoiceValues(invoice: Invoice, businessId: string) {
  const calculated = totals(invoice);
  return {
    business_id: businessId,
    invoice_number: 1,
    status: statusToCloud(invoice.status),
    issue_date: invoice.issueDate,
    due_date: invoice.dueDate,
    currency: invoice.business.currency,
    template_id: invoice.templateId,
    customer_name: invoice.client,
    customer_email: invoice.clientEmail,
    customer_address: invoice.clientAddress,
    business_name: invoice.business.name,
    business_email: invoice.business.email,
    business_address: invoice.business.address,
    payment_details: invoice.business.paymentDetails,
    notes: invoice.notes,
    discount_bps: cents(invoice.discount),
    tax_bps: cents(invoice.tax),
    subtotal_minor: calculated.subtotal,
    discount_minor: calculated.discount,
    tax_minor: calculated.tax,
    total_minor: calculated.total,
  };
}

async function saveInvoiceRecord(invoice: Invoice, businessId: string, invoiceId?: string): Promise<Invoice> {
  const client = requireSupabase();
  const saved = await client.rpc('save_invoice', {
    target_invoice_id: invoiceId ?? null as unknown as string,
    target_business_id: businessId,
    invoice_payload: invoiceValues(invoice, businessId),
    item_payload: invoice.items.map(item => ({
      description: item.description,
      quantity: Number(item.quantity),
      unit_price_minor: cents(item.rate),
    })),
  });
  if (saved.error) failure(saved.error, 'Could not save invoice.');
  const itemResult = await client.from('invoice_items').select('id, description, quantity, unit_price_minor, position').eq('invoice_id', saved.data.id).order('position');
  if (itemResult.error) failure(itemResult.error, 'Invoice saved, but its items could not be refreshed.');
  const items = itemResult.data.map(item => ({
    id: item.id,
    description: item.description,
    quantity: String(item.quantity),
    rate: decimal(item.unit_price_minor),
  }));
  return { ...invoice, id: saved.data.id, number: String(saved.data.invoice_number).padStart(3, '0'), items, status: saved.data.status === 'draft' ? 'Draft' : 'Sent', createdAt: saved.data.created_at, updatedAt: saved.data.updated_at };
}

async function insertInvoice(invoice: Invoice, businessId: string): Promise<Invoice> {
  let saved = await saveInvoiceRecord(invoice, businessId);
  if (invoice.payment) saved = await addPayment(saved, invoice.payment.date, invoice.payment.method, invoice.payment.reference);
  return saved;
}

async function addPayment(invoice: Invoice, date: string, method: string, reference: string): Promise<Invoice> {
  const result = await requireSupabase().rpc('record_invoice_payment', { target_invoice_id: invoice.id, payment_date: date, payment_method: methodToCloud(method), payment_reference: reference });
  if (result.error) failure(result.error, 'Could not record invoice payment.');
  return { ...invoice, status: 'Paid', payment: { date: result.data.paid_at, method: methodFromCloud(result.data.method), reference: result.data.reference, amount: result.data.amount_minor, currency: result.data.currency }, updatedAt: new Date().toISOString() };
}

async function syncInvoices(previous: Invoice[], desired: Invoice[], businessId: string): Promise<Invoice[]> {
  const client = requireSupabase();
  const desiredIds = new Set(desired.filter(invoice => uuidPattern.test(invoice.id)).map(invoice => invoice.id));
  for (const old of previous) {
    if (uuidPattern.test(old.id) && !desiredIds.has(old.id)) {
      const removed = await client.from('invoices').delete().eq('id', old.id);
      if (removed.error) failure(removed.error, 'Could not delete invoice.');
    }
  }

  const synced: Invoice[] = [];
  for (const invoice of desired.slice().reverse()) {
    const old = previous.find(value => value.id === invoice.id);
    if (!old || !uuidPattern.test(invoice.id)) {
      synced.unshift(await insertInvoice(invoice, businessId));
      continue;
    }
    if (JSON.stringify(old) === JSON.stringify(invoice)) { synced.unshift(invoice); continue; }

    let working = invoice;
    if (old.payment && !invoice.payment) {
      const reopened = await client.rpc('reopen_paid_invoice', { target_invoice_id: invoice.id });
      if (reopened.error) failure(reopened.error, 'Could not reopen invoice.');
      working = { ...working, status: 'Sent', payment: undefined };
    }
    working = await saveInvoiceRecord(working, businessId, invoice.id);
    if (!old.payment && invoice.payment) working = await addPayment(working, invoice.payment.date, invoice.payment.method, invoice.payment.reference);
    synced.unshift(working);
  }
  return synced;
}

async function syncExpenses(previous: Expense[], desired: Expense[], businessId: string, user: User): Promise<Expense[]> {
  const client = requireSupabase();
  const desiredIds = new Set(desired.filter(item => uuidPattern.test(item.id)).map(item => item.id));
  for (const old of previous) {
    if (uuidPattern.test(old.id) && !desiredIds.has(old.id)) {
      const removed = await client.from('expenses').delete().eq('id', old.id);
      if (removed.error) failure(removed.error, 'Could not delete expense.');
    }
  }
  const synced: Expense[] = [];
  for (const expense of desired) {
    const values = { business_id: businessId, description: expense.description, expense_date: expense.date, amount_minor: cents(expense.amount), currency: expense.currency };
    if (!uuidPattern.test(expense.id) || !previous.some(value => value.id === expense.id)) {
      const inserted = await client.from('expenses').insert({ ...values, created_by: user.id }).select('id').single();
      if (inserted.error) failure(inserted.error, 'Could not create expense.');
      synced.push({ ...expense, id: inserted.data.id });
    } else {
      const updated = await client.from('expenses').update(values).eq('id', expense.id);
      if (updated.error) failure(updated.error, 'Could not update expense.');
      synced.push(expense);
    }
  }
  return synced;
}

async function syncProfile(previous: Profile | undefined, desired: Profile, user: User): Promise<Profile> {
  const client = requireSupabase();
  if (!desired.data.business.name.trim()) return desired;
  let businessId = desired.id;
  if (!uuidPattern.test(businessId)) {
    const created = await client.rpc('create_business', { business_name: desired.data.business.name.trim(), business_currency: desired.data.business.currency });
    if (created.error) failure(created.error, 'Could not create cloud business.');
    businessId = created.data.id;
    previous = undefined;
  }
  const business = desired.data.business;
  const businessChanged = !previous || JSON.stringify(previous.data.business) !== JSON.stringify(business) || previous.data.templateId !== desired.data.templateId;
  if (businessChanged) {
    const updated = await client.from('businesses').update({ name: business.name.trim(), email: business.email, address: business.address, payment_details: business.paymentDetails, currency: business.currency, default_template_id: desired.data.templateId }).eq('id', businessId);
    if (updated.error) failure(updated.error, 'Could not update cloud business.');
  }
  const invoices = await syncInvoices(previous?.data.invoices ?? [], desired.data.invoices, businessId);
  const expenses = await syncExpenses(previous?.expenses ?? [], desired.expenses, businessId, user);
  const refreshedBusiness = await client.from('businesses').select('*').eq('id', businessId).single();
  if (refreshedBusiness.error) failure(refreshedBusiness.error, 'Could not refresh cloud business.');
  return { id: businessId, expenses, data: { ...desired.data, business: businessFromRow(refreshedBusiness.data), invoices, nextNumber: refreshedBusiness.data.next_invoice_number, templateId: refreshedBusiness.data.default_template_id } };
}

export async function syncCloudWorkspace(previous: Workspace, desired: Workspace, user: User): Promise<Workspace> {
  const profiles: Profile[] = [];
  const idMap = new Map<string, string>();
  for (const profile of desired.profiles) {
    const synced = await syncProfile(previous.profiles.find(value => value.id === profile.id), profile, user);
    profiles.push(synced); idMap.set(profile.id, synced.id);
  }
  return { version: 2, profiles, activeId: idMap.get(desired.activeId) ?? desired.activeId };
}

export async function loadCloudWorkspace(preferredActiveId?: string): Promise<Workspace | null> {
  const client = requireSupabase();
  const businesses = await client.from('businesses').select('*').order('created_at');
  if (businesses.error) failure(businesses.error, 'Could not load businesses.');
  if (!businesses.data.length) return null;
  const profiles: Profile[] = [];
  for (const business of businesses.data) {
    const [invoiceResult, expenseResult] = await Promise.all([
      client.from('invoices').select('*, invoice_items(*), payments(*)').eq('business_id', business.id).order('invoice_number', { ascending: false }),
      client.from('expenses').select('*').eq('business_id', business.id).order('expense_date', { ascending: false }),
    ]);
    if (invoiceResult.error) failure(invoiceResult.error, 'Could not load invoices.');
    if (expenseResult.error) failure(expenseResult.error, 'Could not load expenses.');
    const invoices = (invoiceResult.data as unknown as CloudInvoice[]).map(invoiceFromRow);
    const expenses = (expenseResult.data as ExpenseRow[]).map(row => ({ id: row.id, description: row.description, date: row.expense_date, amount: decimal(row.amount_minor), currency: row.currency }));
    profiles.push({ id: business.id, expenses, data: { version: 1, invoices, business: businessFromRow(business), nextNumber: business.next_invoice_number, templateId: business.default_template_id } });
  }
  return { version: 2, profiles, activeId: profiles.some(profile => profile.id === preferredActiveId) ? preferredActiveId! : profiles[0]!.id };
}

export function emptyCloudBaseline(): Workspace {
  return createWorkspace();
}
