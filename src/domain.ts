export type Business = { name: string; email: string; address: string; paymentDetails: string; currency: string };
export type Item = { id: string; description: string; quantity: string; rate: string };
export type Invoice = {
  payment?: { date: string; method: string; reference: string; amount: number; currency: string };
  id: string; number: string; client: string; clientEmail: string; clientAddress: string;
  issueDate: string; dueDate: string; items: Item[]; tax: string; discount: string;
  notes: string; templateId: string; status: 'Draft' | 'Sent' | 'Paid';
  business: Business; createdAt: string; updatedAt: string;
};
export type Data = { version: 1; invoices: Invoice[]; business: Business; nextNumber: number; templateId: string };
export const templates = [
  { id: 'simple', name: 'Simple', pro: false, accent: '#7254E8', subtitle: 'Classic letter, one accent bar' },
  { id: 'modern', name: 'Modern', pro: false, accent: '#2563EB', subtitle: 'Color header and date chips' },
  { id: 'professional', name: 'Professional', pro: false, accent: '#0F766E', subtitle: 'Ruled letterhead and info strip' },
  { id: 'minimal', name: 'Minimal', pro: true, accent: '#252525', subtitle: 'Editorial number, open space' },
  { id: 'elegant', name: 'Elegant', pro: true, accent: '#927044', subtitle: 'Centered serif invitation' },
  { id: 'corporate', name: 'Corporate', pro: true, accent: '#193B65', subtitle: 'Navy band and boxed totals' },
  { id: 'creative', name: 'Creative', pro: true, accent: '#C65B23', subtitle: 'Warm cards and a round total' },
  { id: 'bold', name: 'Bold', pro: true, accent: '#BE2349', subtitle: 'Giant title and a full-width total' },
  { id: 'service', name: 'Service', pro: true, accent: '#087E96', subtitle: 'Each service on its own row' },
  { id: 'product', name: 'Product', pro: true, accent: '#397342', subtitle: 'Numbered goods sheet' },
] as const;
export const initialData: Data = { version: 1, invoices: [], business: { name: '', email: '', address: '', paymentDetails: '', currency: 'USD' }, nextNumber: 1, templateId: 'simple' };
export const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
export function today(date = new Date()): string { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
export function newInvoice(data: Data): Invoice {
  const due = new Date(); due.setDate(due.getDate() + 14);
  let sequence = data.nextNumber;
  while (data.invoices.some(i => i.number === String(sequence).padStart(3, '0'))) sequence++;
  return { id: uid(), number: String(sequence).padStart(3, '0'), client: '', clientEmail: '', clientAddress: '',
    issueDate: today(), dueDate: today(due), items: [{ id: uid(), description: '', quantity: '1', rate: '' }], tax: '0', discount: '0', notes: '',
    templateId: data.templateId, status: 'Draft', business: { ...data.business }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
}
const decimal = /^(?:\d+)(?:\.\d{1,2})?$/;
export function cents(input: string): number {
  if (!decimal.test(input)) throw new Error('Enter a positive number with at most two decimal places.');
  const [whole = '0', fraction = ''] = input.split('.');
  const value = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(value) || value > 100_000_000_000) throw new Error('Amount is too large.');
  return value;
}
export function totals(invoice: Pick<Invoice, 'items' | 'discount' | 'tax'>) {
  const lines = invoice.items.map(item => Math.round(cents(item.rate) * cents(item.quantity) / 100));
  const subtotal = lines.reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(subtotal) || subtotal > 100_000_000_000) throw new Error('Invoice total is too large.');
  const discountRate = cents(invoice.discount); const taxRate = cents(invoice.tax);
  if (discountRate > 10000 || taxRate > 10000) throw new Error('Tax and discount must be between 0 and 100%.');
  const discount = Math.round(subtotal * discountRate / 10000);
  const tax = Math.round((subtotal - discount) * taxRate / 10000);
  return { lines, subtotal, discount, tax, total: subtotal - discount + tax };
}
export function validDate(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value; }
export function validate(invoice: Invoice): string | null {
  if (invoice.payment) {
    const p = invoice.payment;
    if (invoice.status !== 'Paid' || !validDate(p.date) || p.date > today() || p.date < invoice.issueDate || !['Cash', 'Bank transfer', 'Card', 'Other'].includes(p.method) || typeof p.reference !== 'string' || p.currency !== invoice.business.currency || p.amount !== totals(invoice).total) return 'Invalid invoice payment details.';
  }
  if (!invoice.business.name.trim()) return 'Add your business name.';
  if (!invoice.client.trim()) return 'Add a client name.';
  if (!invoice.number.trim()) return 'Add an invoice number.';
  if (!validDate(invoice.issueDate) || !validDate(invoice.dueDate)) return 'Use valid dates in YYYY-MM-DD format.';
  if (invoice.dueDate < invoice.issueDate) return 'Due date must be on or after the issue date.';
  if (!['USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED'].includes(invoice.business.currency)) return 'Select a supported currency.';
  if (!invoice.items.length) return 'Add at least one item.';
  for (const item of invoice.items) {
    if (!item.description.trim()) return 'Every item needs a description.';
    try { if (cents(item.quantity) <= 0) return 'Item quantity must be greater than zero.'; cents(item.rate); }
    catch { return 'Use valid quantities and prices (maximum two decimal places).'; }
  }
  for (const email of [invoice.clientEmail, invoice.business.email]) if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Check the email addresses.';
  try { totals(invoice); } catch (e) { return (e as Error).message; }
  return null;
}
export const money = (value: number, currency: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(value / 100);
export function status(invoice: Invoice, date = today()) { return invoice.status === 'Sent' && invoice.dueDate < date ? 'Overdue' : invoice.status; }
export function decodeData(raw: string): Data {
  const value = JSON.parse(raw) as Data;
  const strings = (object: unknown, keys: string[]): boolean => !!object && typeof object === 'object' && keys.every(k => typeof (object as Record<string, unknown>)[k] === 'string');
  const businessValid = (b: unknown): b is Business => strings(b, ['name', 'email', 'address', 'paymentDetails', 'currency']) && ['USD', 'LKR', 'EUR', 'GBP', 'AUD', 'CAD', 'INR', 'AED'].includes((b as Business).currency);
  // Premium access controls choosing/exporting a template, not reading valid
  // data that was already saved while the account had Pro access.
  if (!value || value.version !== 1 || !Array.isArray(value.invoices) || !Number.isSafeInteger(value.nextNumber) || value.nextNumber < 1 || !businessValid(value.business) || !templates.some(t => t.id === value.templateId)) throw new Error('Stored data has an unsupported format.');
  const ids = new Set<string>();
  for (const i of value.invoices) {
    if (!strings(i, ['id', 'number', 'client', 'clientEmail', 'clientAddress', 'issueDate', 'dueDate', 'tax', 'discount', 'notes', 'templateId', 'status', 'createdAt', 'updatedAt']) || !businessValid(i.business) || !Array.isArray(i.items) || !i.items.every(item => strings(item, ['id', 'description', 'quantity', 'rate'])) || ids.has(i.id) || !['Draft', 'Sent', 'Paid'].includes(i.status) || validate(i) || !templates.some(t => t.id === i.templateId)) throw new Error('Stored invoice data could not be validated.');
    ids.add(i.id);
  }
  return value;
}
