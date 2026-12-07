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
   link opens InvoiceFlow. Do not leave the hosted project's Site URL set to
   `http://localhost:3000` for production.

## Google sign-in

The mobile Google OAuth button is implemented with Supabase Auth and Expo's
system-browser session. To activate it:

1. In Google Auth Platform, configure Branding, Audience and the `openid`,
   `userinfo.email`, and `userinfo.profile` scopes.
2. Create a **Web application** OAuth client. Add
   `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback` as its authorized
   redirect URI. Copy its client ID and secret.
3. For Android release testing, also create an **Android** OAuth client for
   package `com.invoxa.app` using the SHA-1 fingerprint of each signing key
   used for development, EAS/Play testing and production.
4. In **Supabase > Authentication > Providers > Google**, enable Google. Add
   the web client ID first, then any Android client IDs, and add the web client
   secret.
5. In **Supabase > Authentication > URL Configuration**, keep
   `invoxa://auth/callback` in Additional Redirect URLs. `exp://**` may be used
   only while testing with Expo Go and should be removed before release.

Google sign-in identifies an account by its verified identity. Using a
different Google email creates a different InvoiceFlow account and will not expose
another account's businesses; share a business through Team invitations when
two accounts need access.

The migrations create businesses, team memberships and invitations, customer and
product catalogs, invoices, invoice items, payments, and expenses. Every exposed table has row-level security.
Invoice numbers are allocated atomically per business, so concurrent devices cannot
both receive `001`. Invoice headers and items save in one transaction. Recording a
payment is idempotent and is the only normal way to change an invoice to `paid`.

Before release, verify the policies against at least two separate test users and
confirm that neither user can read or modify the other user's business.
