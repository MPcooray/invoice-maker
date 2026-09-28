import { Business, Data, Invoice, cents, decodeData, initialData, totals, uid, validDate, today } from './domain';

export type Expense = { id: string; description: string; date: string; amount: string; currency: string };
export type Profile = { id: string; data: Data; expenses: Expense[] };
export type Workspace = { version: 2; activeId: string; profiles: Profile[] };
export function createProfile(business: Business = { ...initialData.business }): Profile {
  return { id: uid(), data: { ...initialData, business: { ...business }, invoices: [] }, expenses: [] };
}
export function createWorkspace(legacy?: Data): Workspace {
  const profile = createProfile();
  if (legacy) profile.data = legacy;
  return { version: 2, activeId: profile.id, profiles: [profile] };
}
export function activeProfile(workspace: Workspace): Profile {
  const profile = workspace.profiles.find(p => p.id === workspace.activeId);
  if (!profile) throw new Error('Business profile not found.');
  return profile;
}
export function updateProfile(workspace: Workspace, id: string, update: (p: Profile) => Profile): Workspace {
  if (!workspace.profiles.some(p => p.id === id)) throw new Error('Business profile not found.');
  return { ...workspace, profiles: workspace.profiles.map(p => p.id === id ? update(p) : p) };
}
export function saveRecord(data: Data, invoice: Invoice): Data {
  const existing = data.invoices.find(i => i.id === invoice.id);
  if (existing?.status === 'Paid') throw new Error('Reopen the paid invoice before editing it.');
  if (existing) return { ...data, invoices: data.invoices.map(i => i.id === invoice.id ? { ...invoice, number: existing.number } : i) };
  let sequence = data.nextNumber;
  while (data.invoices.some(i => i.number === String(sequence).padStart(3, '0'))) sequence++;
  return { ...data, nextNumber: sequence + 1, invoices: [{ ...invoice, number: String(sequence).padStart(3, '0') }, ...data.invoices] };
}
export function validateExpense(expense: Expense): string | null {
  if (!expense.description.trim()) return 'Describe the expense.';
  if (!validDate(expense.date)) return 'Use a valid date in YYYY-MM-DD format.';
  if (!['USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED'].includes(expense.currency)) return 'Select a supported currency.';
  try { if (cents(expense.amount) <= 0) return 'Expense must be greater than zero.'; } catch { return 'Use an amount with at most two decimal places.'; }
  return null;
}
export function recordPayment(data: Data, id: string, date: string, method: string, reference: string): Data {
  const invoice = data.invoices.find(i => i.id === id);
  if (!invoice) throw new Error('Invoice not found.');
  // Repeated taps/retries are a no-op, never a second receipt.
  if (invoice.payment) return data;
  if (!validDate(date) || date > today() || date < invoice.issueDate) throw new Error('Payment date must be between the issue date and today.');
  if (!['Cash', 'Bank transfer', 'Card', 'Other'].includes(method)) throw new Error('Select a payment method.');
  return { ...data, invoices: data.invoices.map(i => i.id === id ? { ...i, status: 'Paid', updatedAt: new Date().toISOString(), payment: { date, method, reference: reference.trim(), amount: totals(i).total, currency: i.business.currency } } : i) };
}
export function reopenInvoice(data: Data, id: string): Data {
  return { ...data, invoices: data.invoices.map(i => i.id === id ? { ...i, status: 'Sent', payment: undefined, updatedAt: new Date().toISOString() } : i) };
}
export function cashSummary(profile: Profile, currency: string, from = '', to = today()) {
  const received = profile.data.invoices.filter(i => i.status === 'Paid' && i.payment?.currency === currency && i.payment.date >= from && i.payment.date <= to).reduce((sum, i) => sum + i.payment!.amount, 0);
  const expenses = profile.expenses.filter(e => e.currency === currency && e.date >= from && e.date <= to).reduce((sum, e) => sum + cents(e.amount), 0);
  const undated = profile.data.invoices.filter(i => i.status === 'Paid' && !i.payment && i.business.currency === currency).length;
  return { received, expenses, balance: received - expenses, undated };
}
export function profitLoss(profile: Profile, currency: string, from = '', to = '9999-12-31') {
  const inPeriod = (date: string) => date >= from && date <= to;
  // Invoice-date reporting: recognize sent/paid invoices, exclude drafts and sales tax.
  const revenue = profile.data.invoices.filter(i => i.business.currency === currency && i.status !== 'Draft' && inPeriod(i.issueDate)).reduce((sum, i) => { const t = totals(i); return sum + t.subtotal - t.discount; }, 0);
  const expenses = profile.expenses.filter(e => e.currency === currency && inPeriod(e.date)).reduce((sum, e) => sum + cents(e.amount), 0);
  return { revenue, expenses, profit: revenue - expenses };
}
export function decodeWorkspace(raw: string): Workspace {
  const value = JSON.parse(raw) as Workspace;
  if (!value || value.version !== 2 || !Array.isArray(value.profiles) || !value.profiles.length || typeof value.activeId !== 'string') throw new Error('Invalid business workspace.');
  const ids = new Set<string>();
  for (const p of value.profiles) {
    if (!p || typeof p.id !== 'string' || ids.has(p.id) || !Array.isArray(p.expenses)) throw new Error('Invalid business profile.');
    ids.add(p.id); decodeData(JSON.stringify(p.data));
    const expenses = new Set<string>();
    for (const e of p.expenses) {
      if (!e || !['id', 'description', 'date', 'amount', 'currency'].every(k => typeof (e as unknown as Record<string, unknown>)[k] === 'string') || expenses.has(e.id) || validateExpense(e)) throw new Error('Invalid expense.');
      expenses.add(e.id);
    }
  }
  activeProfile(value); return value;
}
