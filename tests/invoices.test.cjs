const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initialData, newInvoice, totals, validate, decodeData, status, templates, cents } = require('../.test-build/domain');
const { invoiceHtml } = require('../.test-build/document');
function fixture() { return { ...newInvoice(initialData), business: { ...initialData.business, name: 'Studio & Partners' }, client: 'Client', items: [{ id: 'one', description: 'Consulting', quantity: '2.5', rate: '19.99' }], discount: '10', tax: '18' }; }
test('rounds lines then applies discount before tax in cents', () => {
  assert.deepEqual(totals(fixture()), { lines: [4998], subtotal: 4998, discount: 500, tax: 810, total: 5308 });
});
test('decimal cents do not accumulate floating point drift', () => {
  const i = fixture(); i.items = Array.from({ length: 100 }, (_, n) => ({ id: String(n), description: 'Item', quantity: '1', rate: '0.10' })); i.tax = '0'; i.discount = '0';
  assert.equal(totals(i).total, 1000);
});
test('100% discount has no tax or amount due', () => { const i = fixture(); i.discount = '100'; assert.equal(totals(i).total, 0); });
test('invalid monetary input is rejected', () => { for (const value of ['-1', 'Infinity', 'NaN', '1e4', '', '12.999', '12abc']) assert.throws(() => cents(value)); });
test('out of range percentages and totals are rejected', () => { const i = fixture(); i.tax = '101'; assert.match(validate(i), /between/); i.tax = '0'; i.items[0].rate = '9999999999999'; assert.ok(validate(i)); });
test('requires positive quantity, description and at least one item', () => { const i = fixture(); i.items[0].quantity = '0'; assert.ok(validate(i)); i.items[0].quantity = '1'; i.items[0].description = ''; assert.ok(validate(i)); i.items = []; assert.ok(validate(i)); });
test('rejects impossible dates and due dates before issue', () => { const i = fixture(); i.issueDate = '2026-02-30'; assert.ok(validate(i)); i.issueDate = '2026-09-28'; i.dueDate = '2026-09-27'; assert.ok(validate(i)); });
test('only sent unpaid invoices become overdue', () => { const i = fixture(); i.dueDate = '2026-01-01'; assert.equal(status(i, '2026-02-01'), 'Draft'); i.status = 'Sent'; assert.equal(status(i, '2026-02-01'), 'Overdue'); i.status = 'Paid'; assert.equal(status(i, '2026-02-01'), 'Paid'); });
test('due today is not overdue', () => { const i = fixture(); i.status = 'Sent'; assert.equal(status(i, i.dueDate), 'Sent'); });
test('business snapshots are independent of settings', () => { const data = structuredClone(initialData); const i = newInvoice(data); data.business.name = 'Changed'; assert.equal(i.business.name, ''); });
test('automatic invoice numbers skip existing collisions', () => { const data = { ...initialData, invoices: [{ ...fixture(), number: '001' }] }; assert.equal(newInvoice(data).number, '002'); });
test('saved data round trips with records and preferences', () => { const data = { ...initialData, invoices: [fixture()], templateId: 'modern', nextNumber: 2 }; assert.deepEqual(decodeData(JSON.stringify(data)), data); });
test('saved premium template preference remains readable after restart', () => { const data = { ...initialData, templateId: 'corporate' }; assert.deepEqual(decodeData(JSON.stringify(data)), data); });
test('corrupt or future data fails without returning empty records', () => { for (const raw of ['oops', 'null', '{}', JSON.stringify({ ...initialData, version: 2 }), JSON.stringify({ ...initialData, business: {} }), JSON.stringify({ ...initialData, invoices: [null] })]) assert.throws(() => decodeData(raw)); });
test('duplicate IDs are rejected on load', () => { const i = fixture(); assert.throws(() => decodeData(JSON.stringify({ ...initialData, invoices: [i, i] }))); });
test('HTML escapes customer, item, notes and business text', () => { const i = fixture(); i.client = '<script>alert(1)</script>'; i.notes = '<img src=x>'; const html = invoiceHtml(i); assert.ok(!html.includes('<script>')); assert.ok(!html.includes('<img src=x>')); assert.ok(html.includes('Studio &amp; Partners')); assert.ok(html.includes('&lt;script&gt;')); });
test('all ten templates render full documents with totals', () => { assert.equal(templates.length, 10); assert.equal(templates.filter(t => !t.pro).length, 3); for (const t of templates) { const html = invoiceHtml({ ...fixture(), templateId: t.id }); assert.ok(html.startsWith('<!DOCTYPE html>')); assert.ok(html.includes(`class="${t.id}"`)); assert.ok(html.includes('$53.08')); assert.ok(html.includes('Consulting')); } });
test('sample documents are visibly labeled and paid invoices show zero due', () => { const i = fixture(); i.status = 'Paid'; assert.ok(invoiceHtml(i, true).includes('Not an invoice for payment')); assert.ok(invoiceHtml(i).includes('Amount due</span><span>$0.00')); });
