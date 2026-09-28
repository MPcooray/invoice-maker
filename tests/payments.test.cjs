const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initialData, newInvoice, today, validate } = require('../.test-build/domain');
const { recordPayment, reopenInvoice, cashSummary, createProfile, saveRecord, decodeWorkspace, createWorkspace } = require('../.test-build/workspace');
const { invoiceHtml } = require('../.test-build/document');
function fixture() {
  const invoice = { ...newInvoice(initialData), number: '001', status: 'Sent', issueDate: '2026-01-01', dueDate: '2026-01-15', client: 'Client', business: { ...initialData.business, name: 'Business' }, items: [{ id: '1', description: 'Work', quantity: '1', rate: '100' }], tax: '10' };
  return { ...initialData, nextNumber: 2, invoices: [invoice] };
}
test('recording payment preserves number, identity, items, template and counter', () => {
  const d = fixture(); const before = d.invoices[0]; const next = recordPayment(d, before.id, today(), 'Cash', 'ref'); const after = next.invoices[0];
  assert.equal(after.status, 'Paid'); assert.equal(after.payment.amount, 11000); assert.equal(next.nextNumber, 2);
  for (const key of ['id', 'number', 'items', 'business', 'templateId']) assert.deepEqual(after[key], before[key]);
  assert.equal(validate(after), null);
});
test('repeated recording does not duplicate payment or change original receipt', () => {
  let d = fixture(); d = recordPayment(d, d.invoices[0].id, today(), 'Cash', 'first');
  assert.equal(recordPayment(d, d.invoices[0].id, today(), 'Card', 'second'), d);
  const p = createProfile(); p.data = d; assert.equal(cashSummary(p, 'USD').received, 11000);
});
test('cash receipts are grouped by payment date and currency, never counted as expenses', () => {
  const d = fixture(); const p = createProfile(); p.data = recordPayment(d, d.invoices[0].id, today(), 'Card', '');
  p.expenses = [{ id: 'e', date: today(), description: 'Cost', amount: '30', currency: 'USD' }];
  assert.deepEqual(cashSummary(p, 'USD', today(), today()), { received: 11000, expenses: 3000, balance: 8000, undated: 0 });
  assert.equal(cashSummary(p, 'USD', '2026-01-01', '2026-01-02').received, 0);
  assert.equal(cashSummary(p, 'LKR').received, 0);
});
test('reopen removes payment and stamp; re-record counts once', () => {
  let d = fixture(); const id = d.invoices[0].id; d = recordPayment(d, id, today(), 'Cash', ''); d = reopenInvoice(d, id);
  assert.equal(d.invoices[0].payment, undefined); assert.equal(d.invoices[0].status, 'Sent');
  assert.ok(!invoiceHtml(d.invoices[0]).includes('class="paid-seal"'));
  const p = createProfile(); p.data = recordPayment(d, id, today(), 'Card', 'corrected'); assert.equal(cashSummary(p, 'USD').received, 11000);
});
test('paid records cannot be edited without reopening', () => { let d = fixture(); d = recordPayment(d, d.invoices[0].id, today(), 'Cash', ''); assert.throws(() => saveRecord(d, { ...d.invoices[0], notes: 'edit' }), /Reopen/); });
test('payment date and method validation', () => { const d = fixture(); for (const date of ['2025-12-31', '2099-01-01', '2026-02-30']) assert.throws(() => recordPayment(d, d.invoices[0].id, date, 'Cash', '')); assert.throws(() => recordPayment(d, d.invoices[0].id, today(), 'bad', '')); });
test('paid PDF has stamp, date, escaped reference and zero balance', () => { let d = fixture(); d = recordPayment(d, d.invoices[0].id, today(), 'Bank transfer', '<ref>'); const html = invoiceHtml(d.invoices[0]); assert.ok(html.includes('class="paid-seal">PAID')); assert.ok(html.includes(`Date: ${today()}`)); assert.ok(html.includes('&lt;ref&gt;')); assert.ok(html.includes('Amount due</span><span>$0.00')); });
test('legacy paid records remain readable and report missing dates without inventing one', () => { const d = fixture(); d.invoices[0].status = 'Paid'; const w = createWorkspace(d); assert.deepEqual(decodeWorkspace(JSON.stringify(w)), w); assert.equal(cashSummary(w.profiles[0], 'USD').undated, 1); assert.equal(cashSummary(w.profiles[0], 'USD').received, 0); });
test('payment persists across storage round trip and invalid amounts are rejected', () => { let d = fixture(); d = recordPayment(d, d.invoices[0].id, today(), 'Other', 'r'); const w = createWorkspace(d); assert.deepEqual(decodeWorkspace(JSON.stringify(w)), w); w.profiles[0].data.invoices[0].payment.amount = 1; assert.throws(() => decodeWorkspace(JSON.stringify(w))); });
