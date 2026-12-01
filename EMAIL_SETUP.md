# Transactional email setup (Brevo)

SIMS uses Brevo's transactional email API for invitation, password-reset, contract-status, review-scheduled, and test emails. The integration uses the platform `fetch` API; it requires no new package.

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

The supplier invitation route needs a server-only Supabase key for its user-account writes. In Supabase, open **Project Settings → API Keys** and copy the project's **Secret key** (recommended), or its legacy `service_role` key. Save it as `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`. The project URL is in the dashboard's **Connect** dialog and is already configured for this app as `NEXT_PUBLIC_SUPABASE_URL`.

These elevated keys bypass Row Level Security: never give them a `NEXT_PUBLIC_` prefix, put them in browser code, commit them, or send them in chat. If an elevated key is exposed, rotate it in Supabase immediately. Restart the Next.js server after updating `.env.local`.
