# Transactional email setup (Brevo)

SIMS uses Brevo's transactional email API for password-reset, contract-status, review-scheduled, and test emails. Supplier credentials are now set by an administrator and shared with the supplier manually, so supplier setup does not depend on email delivery. The Brevo integration uses the platform `fetch` API; it requires no new package.

## Sender requirements

Add and verify an approved sender in Brevo before sending. If this project sends USPS-branded invitations, use only a sender address authorized by your organization. Do not use an `@usps.gov` address unless you have approval to send for that domain. Check Brevo's current account limits and sender verification requirements in its dashboard and documentation.

## Configure the app

1. Create a Brevo API key in your Brevo account.
2. Verify an approved sender address in Brevo. A custom domain may be required for sender authentication and better deliverability; check the current Brevo account requirements.
3. Add these server-only values to the root `.env.local` file. Use the verified sender address for `BREVO_FROM_EMAIL`.

   ```dotenv
   BREVO_API_KEY=your_brevo_api_key
   BREVO_FROM_EMAIL=verified-sender@example.com
   BREVO_FROM_NAME=SIMS Notifications
   EMAIL_TEST_TOKEN=use-a-long-random-secret-here
   ```

4. Keep these values private; do not use a `NEXT_PUBLIC_` prefix or commit `.env.local`.
5. Restart the Next.js development server so it loads the new environment values.
6. Test with `POST /api/email/test`, a JSON body such as `{ "to": "your-address@example.com" }`, and the header `Authorization: Bearer <EMAIL_TEST_TOKEN>`. The test route only reports whether configuration exists and never returns API-key contents.

## Supplier credentials without email

From Supplier Management, add a supplier with an email address or choose **Set Login** on an existing supplier. An administrator enters and confirms a temporary password (minimum 12 characters) and re-enters their own password to authorize the change. The server verifies that account is an active administrator. SIMS stores only a bcrypt hash, then displays the supplier email, chosen password, and portal URL so the administrator can copy them and share through an approved secure channel. SIMS does not email this password. Ask the supplier to change it after the first sign-in.

The supplier credential route needs a server-only Supabase key for its user-account writes and administrator verification. In Supabase, open **Project Settings → API Keys** and copy the project's **Secret key** (recommended), or its legacy `service_role` key. Save it as `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`. The project URL is in the dashboard's **Connect** dialog and is already configured for this app as `NEXT_PUBLIC_SUPABASE_URL`. Run the server-only grants in `supabase/migration_fix_permissions.sql` so the role can read `users` and `roles`, and update supplier status.

These elevated keys bypass Row Level Security: never give them a `NEXT_PUBLIC_` prefix, put them in browser code, commit them, or send them in chat. If an elevated key is exposed, rotate it in Supabase immediately. Restart the Next.js server after updating `.env.local`.
