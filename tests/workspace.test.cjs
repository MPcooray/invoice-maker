const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initialData, newInvoice } = require('../.test-build/domain');
const { createWorkspace, createProfile, activeProfile, updateProfile, saveRecord, profitLoss, decodeWorkspace, validateExpense } = require('../.test-build/workspace');
function record(data) { return { ...newInvoice(data), client: 'Client', business: { ...data.business, name: 'Business' }, items: [{ id: 'x', description: 'Service', quantity: '1', rate: '100' }], tax: '18', discount: '10' }; }
test('businesses maintain independent invoice sequences and records', () => {
  let w = createWorkspace(); const a = activeProfile(w); const b = createProfile(); w.profiles.push(b);
  w = updateProfile(w, a.id, p => ({ ...p, data: saveRecord(p.data, record(p.data)) }));
  w = updateProfile(w, a.id, p => ({ ...p, data: saveRecord(p.data, record(p.data)) }));
  w = updateProfile(w, b.id, p => ({ ...p, data: saveRecord(p.data, record(p.data)) }));
  assert.deepEqual(w.profiles[0].data.invoices.map(i => i.number), ['002', '001']);
  assert.deepEqual(w.profiles[1].data.invoices.map(i => i.number), ['001']);
});
test('editing retains number, deletion does not reuse it, cancellation consumes no number', () => {
  let d = structuredClone(initialData); record(d); assert.equal(d.nextNumber, 1);
  d = saveRecord(d, record(d)); d = saveRecord(d, { ...d.invoices[0], number: '999', client: 'Edited' });
  assert.equal(d.invoices[0].number, '001'); assert.equal(d.nextNumber, 2);
  d.invoices = []; d = saveRecord(d, record(d)); assert.equal(d.invoices[0].number, '002');
});
test('save allocates latest number even for an old unsaved draft', () => {
  let d = structuredClone(initialData); const first = record(d); const second = record(d);
  d = saveRecord(d, first); d = saveRecord(d, second); assert.equal(d.invoices[0].number, '002');
});
test('sequence grows beyond three digits', () => { const d = saveRecord({ ...initialData, nextNumber: 1000 }, record(initialData)); assert.equal(d.invoices[0].number, '1000'); });
test('legacy migration preserves records and counter', () => {
  const old = { ...initialData, nextNumber: 44, invoices: [{ ...record(initialData), number: 'INV-0043' }], templateId: 'modern' };
  const w = createWorkspace(old); assert.deepEqual(activeProfile(w).data, old);
  const next = saveRecord(activeProfile(w).data, record(old)); assert.equal(next.invoices[0].number, '044'); assert.equal(next.invoices[1].number, 'INV-0043');
});
test('profit report excludes drafts and sales tax and separates currencies and periods', () => {
  const p = createProfile(); const i = { ...record(p.data), status: 'Sent', issueDate: '2026-09-01' };
  p.data.invoices = [i, { ...i, id: 'paid', status: 'Paid' }, { ...i, id: 'draft', status: 'Draft' }, { ...i, id: 'lkr', business: { ...i.business, currency: 'LKR' } }, { ...i, id: 'old', issueDate: '2025-01-01' }];
  p.expenses = [{ id: 'a', description: 'Materials', date: '2026-09-01', amount: '200', currency: 'USD' }, { id: 'b', description: 'Other', date: '2026-09-01', amount: '500', currency: 'LKR' }];
  assert.deepEqual(profitLoss(p, 'USD', '2026-09-01', '2026-09-30'), { revenue: 18000, expenses: 20000, profit: -2000 });
});
test('workspace round trip preserves active business and rejects missing references', () => {
  const w = createWorkspace(); const second = createProfile(); w.profiles.push(second); w.activeId = second.id;
  assert.deepEqual(decodeWorkspace(JSON.stringify(w)), w); w.activeId = 'missing'; assert.throws(() => decodeWorkspace(JSON.stringify(w)));
});
test('expense validation rejects zero, negative and invalid dates', () => {
  const e = { id: 'e', description: 'Rent', date: '2026-09-01', amount: '100', currency: 'USD' }; assert.equal(validateExpense(e), null);
  for (const amount of ['0', '-1', 'oops']) assert.ok(validateExpense({ ...e, amount }));
  assert.ok(validateExpense({ ...e, date: '2026-02-30' }));
});
