# InvoiceFlow

An account-based invoice maker built with Expo SDK 54, React Native, TypeScript and Supabase.

## Run

```sh
npm install
npx expo start -c
```

Use a matching **SDK 54** Expo Go build on Android: https://expo.dev/go?device=true&platform=android&sdkVersion=54
Keep the phone and development computer on the same network. This project currently targets Android and iOS; the native PDF and preview workflow is not a web app.

## Working features

- Email/password and Google OAuth account creation/sign-in, persisted sessions and sign-out through Supabase Auth. Email confirmation and OAuth return securely through the app callback.
- Supabase cloud sync for businesses, invoices, line items, payments and expenses. The first signed-in account can import existing device data; account-specific caches prevent one user's data from being uploaded to another account.
- Cloud writes complete before the device cache is updated. Invoice details and items save atomically, while server-side RLS limits every record to members of its business.
- Multiple cloud business profiles with independent invoice sequences. The database allocates invoice numbers atomically so concurrent devices cannot both receive the same number.

- Open a saved invoice in Invoices, record the full payment date/method/reference, and mark it paid. The receipt updates received-income totals once; invoice number and counter stay unchanged.
- Paid PDFs include a green PAID seal, payment date/method/reference and zero balance. Previously shared PDFs remain unchanged; share the newly generated paid copy.
- Paid invoices are locked against edits. Correct payment / mark unpaid confirms removal of the receipt before reopening. Duplicating a paid invoice creates an unpaid draft without copying the payment.
- Recorded-payments summaries use payment dates, include tax received, and keep recorded expenses separate. Older paid invoices without payment dates remain readable and are flagged for completion instead of being assigned invented dates. Partial payments and payment processing are not implemented.

- Multiple business profiles with isolated invoices, templates, expenses, counters and reports; switch/add using the business selector.
- Per-business customer and product/service catalogs can fill invoice customers and line items with one tap.
- Owner/admin/staff teams with seven-day, email-bound invitation codes. Owners and admins can invite; invitees must sign in with the invited address.
- Automatic invoice numbers 001, 002, 003 per business, assigned on save. Editing retains numbers; deleting never rewinds the counter. Existing legacy invoice numbers are preserved.
- Record/edit/delete expenses from Home. Profit/loss uses sent and paid invoice revenue after discounts, excluding sales tax, less recorded costs. Filter all time, this month or this year, per currency, through today. This is an invoice-date summary, not full accounting or cash-flow reporting.
- Existing version-1 data migrates into the first business profile. The original storage key remains untouched as a migration backup.

- Account-scoped AsyncStorage caching, loaded before the app accepts writes; failed cloud writes show an error and do not replace in-memory records.
- Empty first-run dashboard, real totals grouped by currency, and current dates.
- Business profile, bank/payment instructions and eight currencies including LKR.
- Create, edit, duplicate and delete invoices; duplicate numbers are rejected and deletion requires confirmation.
- Multiple line items, fractional quantities, two-decimal prices, percentage discount and tax.
- Rounded line totals in minor currency units; discount applied before tax. All supported currencies use two decimal places.
- Draft/Sent/Paid statuses and overdue detection for unpaid sent invoices.
- Working client/number search and status filtering.
- Business details saved as snapshots on each invoice, so later profile changes do not rewrite old records.
- Three selectable free templates and seven Pro templates with distinct document styles. RevenueCat unlocks Pro from the `pro` entitlement and supports Google Play purchase restoration.
- HTML document preview and native PDF generation/sharing. Share cancellation does not change invoice status.
- Unsaved invoice edits prompt before discarding. Saved data remains on the device across app restarts.

## Billing setup

The RevenueCat SDK and purchase/restore UI are connected. Create the Android subscription in Google Play Console, import it into RevenueCat, attach it to an offering/package, and map it to an entitlement named `pro`. Add the public `goog_...` SDK key as `EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY`. Real purchases require an Android development or Play test build; Expo Go only supplies RevenueCat preview mode.

## What remains

Logo/signature uploads, recurring invoices, automated email reminders and customer invoice payment gateways are not implemented yet. Customer payments must use a suitable payment provider and are separate from Google Play billing for the app's Pro features. This version does not impose a monthly invoice quota.

## Validation

```sh
npm test
npm run typecheck
EXPO_NO_TELEMETRY=1 npx expo export --platform android --platform ios
```

Tests cover monetary rounding, validation, status rules, number collisions, stored-data round trips/corruption, snapshots and HTML escaping/template output. Bundle export verifies JS/native-module resolution, not an installed application or native sharing UI.

Manual device smoke test:

1. Create an account, confirm the email if requested, sign in, and add a business using LKR.
2. Create an invoice with two items, a discount, tax, dates and payment instructions.
3. Save; force-close and reopen the app. Confirm the session, invoice and business details remain.
4. Edit the invoice, duplicate it, search for it, and mark the original Sent/Paid. Confirm dashboard totals.
5. Sign in on a second device and confirm the same cloud records and invoice numbers appear.
6. Preview and share a PDF to Files, email or WhatsApp. Inspect the saved PDF.
7. Add a customer and catalog item, then use both in a new invoice.
8. Create a staff invitation and accept it from a second test account using the invited email.
9. In a Play testing build, purchase/restore Pro and confirm all ten templates remain available after restart.
10. Delete the duplicate after confirming; ensure the original remains.

Source: `src/domain.ts` (models/calculations), `src/cloud.ts` (Supabase mapping/sync), `src/document.ts` (HTML templates), `src/InvoiceApp.tsx` (auth/mobile UI/cache/PDF workflow).
