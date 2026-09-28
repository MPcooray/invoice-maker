// Run after npm test. Generates QA documents, not user invoices.
const fs = require('node:fs');
const path = require('node:path');
const { newInvoice, initialData, templates } = require('../.test-build/domain');
const { invoiceHtml } = require('../.test-build/document');
const { recordPayment } = require('../.test-build/workspace');
const output = path.resolve('tmp/pdfs');
fs.mkdirSync(output, { recursive: true });
const invoice = { ...newInvoice(initialData), number: 'INV-QA-001', business: { name: 'Lanka Design Studio', email: 'hello@example.com', address: '24 Flower Road\nColombo, Sri Lanka', currency: 'LKR', paymentDetails: 'Bank transfer\nAccount name: Lanka Design Studio\nReference: invoice number' }, client: 'Northstar Trading', clientEmail: 'accounts@example.com', clientAddress: '120 Lake Road\nKandy, Sri Lanka', items: [{ id: '1', description: 'Brand design and consultation', quantity: '2.5', rate: '15000.00' }, { id: '2', description: 'Print-ready artwork and project handover', quantity: '1', rate: '8000.00' }], tax: '18', discount: '10', notes: 'Thank you for your business. Please use your invoice number as the payment reference.' };
for (const template of templates) fs.writeFileSync(path.join(output, `${template.id}.html`), invoiceHtml({ ...invoice, templateId: template.id }));
const paid = recordPayment({ ...initialData, invoices: [invoice] }, invoice.id, invoice.issueDate, 'Bank transfer', 'BANK-2026-001').invoices[0];
fs.writeFileSync(path.join(output, 'paid.html'), invoiceHtml(paid));
fs.writeFileSync(path.join(output, 'long.html'), invoiceHtml({ ...invoice, templateId: 'professional', items: Array.from({ length: 55 }, (_, n) => ({ id: String(n), description: `Item ${n + 1}: consulting, artwork revisions and handover with a longer description to test wrapping.`, quantity: '2', rate: '1000.50' })) }));
console.log(`Generated 10 template fixtures and a 55-line invoice in ${output}`);
