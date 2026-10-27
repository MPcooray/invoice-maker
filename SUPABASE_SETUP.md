# Supabase setup

The app uses Supabase Auth and cloud persistence, with an account-scoped device
cache. Do not put a secret key or legacy `service_role` key in the mobile app.

1. In Supabase, open **Connect** and copy the project URL and **publishable key**.
2. Copy `.env.example` to `.env` and replace the two placeholder values.
3. Authenticate the Supabase CLI and link this folder to the correct project:

   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   ```

4. Review the target project, then apply the version-controlled migration:

   ```sh
   npx supabase db push
   ```

5. Enable Email under **Authentication > Providers**. In **Authentication > URL
   Configuration**, add `invoxa://auth/callback` to **Redirect URLs**. While
   testing in Expo Go, also add `exp://**`; remove that wildcard before release.
   The app includes the correct development or installed-app redirect in signup
   and resend requests, then securely creates the session when the confirmation
   link opens Invoxa. Do not leave the hosted project's Site URL set to
   `http://localhost:3000` for production.

The migrations create businesses, team memberships and invitations, customer and
product catalogs, invoices, invoice items, payments, and expenses. Every exposed table has row-level security.
Invoice numbers are allocated atomically per business, so concurrent devices cannot
both receive `001`. Invoice headers and items save in one transaction. Recording a
payment is idempotent and is the only normal way to change an invoice to `paid`.

Before release, verify the policies against at least two separate test users and
confirm that neither user can read or modify the other user's business.
