# Invoxa

An offline invoice maker built with Expo SDK 54, React Native and TypeScript.

## Run

```sh
npm install
npx expo start -c
```

Use a matching **SDK 54** Expo Go build on Android: https://expo.dev/go?device=true&platform=android&sdkVersion=54
Keep the phone and development computer on the same network. This project currently targets Android and iOS; the native PDF and preview workflow is not a web app.

## Working features

- Open a saved invoice in Invoices, record the full payment date/method/reference, and mark it paid. The receipt updates received-income totals once; invoice number and counter stay unchanged.
- Paid PDFs include a green PAID seal, payment date/method/reference and zero balance. Previously shared PDFs remain unchanged; share the newly generated paid copy.
- Paid invoices are locked against edits. Correct payment / mark unpaid confirms removal of the receipt before reopening. Duplicating a paid invoice creates an unpaid draft without copying the payment.
- Recorded-payments summaries use payment dates, include tax received, and keep recorded expenses separate. Older paid invoices without payment dates remain readable and are flagged for completion instead of being assigned invented dates. Partial payments and payment processing are not implemented.

- Multiple local business profiles with isolated invoices, templates, expenses, counters and reports; switch/add using the business selector. Separate staff logins remain pending.
- Automatic invoice numbers 001, 002, 003 per business, assigned on save. Editing retains numbers; deleting never rewinds the counter. Existing legacy invoice numbers are preserved.
- Record/edit/delete expenses from Home. Profit/loss uses sent and paid invoice revenue after discounts, excluding sales tax, less recorded costs. Filter all time, this month or this year, per currency, through today. This is an invoice-date summary, not full accounting or cash-flow reporting.
- Existing version-1 data migrates into the first business profile. The original storage key remains untouched as a migration backup.

- Local persistence using AsyncStorage, loaded before the app accepts writes; failed writes show an error and do not replace in-memory records.
- Empty first-run dashboard, real totals grouped by currency, and current dates.
- Business profile, bank/payment instructions and eight currencies including LKR.
- Create, edit, duplicate and delete invoices; duplicate numbers are rejected and deletion requires confirmation.
- Multiple line items, fractional quantities, two-decimal prices, percentage discount and tax.
- Rounded line totals in minor currency units; discount applied before tax. All supported currencies use two decimal places.
- Draft/Sent/Paid statuses and overdue detection for unpaid sent invoices.
- Working client/number search and status filtering.
- Business details saved as snapshots on each invoice, so later profile changes do not rewrite old records.
- Three selectable free templates and seven Pro sample previews with distinct document styles.
- HTML document preview and native PDF generation/sharing. Share cancellation does not change invoice status.
- Unsaved invoice edits prompt before discarding. Saved data remains on the device across app restarts.

## What is not connected

Subscriptions are unavailable; there is no fake purchase or local Pro toggle. Store products, RevenueCat verification, restore purchases and server entitlement enforcement require the real billing integration and development builds. Pro samples are visibly labeled and use sample information only.

Authentication, cloud backup/sync, separate customer/product catalogs, logo/signature uploads, recurring invoices, automated reminders and invoice payment gateways are not implemented. Local records are lost if app storage is cleared or the app is uninstalled. Share PDFs for an external copy. This version does not impose a monthly invoice quota.

## Validation

```sh
npm test
npm run typecheck
EXPO_NO_TELEMETRY=1 npx expo export --platform android --platform ios
```

Tests cover monetary rounding, validation, status rules, number collisions, stored-data round trips/corruption, snapshots and HTML escaping/template output. Bundle export verifies JS/native-module resolution, not an installed application or native sharing UI.

Manual device smoke test:

1. Save Business details and choose LKR.
2. Create an invoice with two items, a discount, tax, dates and payment instructions.
3. Save; force-close and reopen the app. Confirm the saved invoice and business details remain.
4. Edit the invoice, duplicate it, search for it, and mark the original Sent/Paid. Confirm dashboard totals.
5. Preview and share a PDF to Files, email or WhatsApp. Inspect the saved PDF.
6. Preview all three free layouts and the labeled Pro samples. Confirm Pro cannot be activated.
7. Delete the duplicate after confirming; ensure the original remains.

Source: `src/domain.ts` (models/calculations), `src/document.ts` (HTML templates), `src/InvoiceApp.tsx` (mobile UI/storage/PDF workflow).
