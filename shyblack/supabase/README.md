# Login and payments

The phone talks to one function, `billing`. Razorpay talks to `razorpay-webhook`. Trial, price, admin and paid-until are decided on the server only.

1. **Google.** In Firebase: Authentication, Sign-in method, turn on Google. Add the SHA-1 and SHA-256 of every key the app is signed with, then download `google-services.json` into `android/app/`. Without it the app builds, but the Google button says login is not ready.
2. **Supabase database and functions.** Apply `migrations/`, deploy both functions (`verify_jwt = false`, see `config.toml`).
3. **Supabase Auth.** Turn the Google provider on and put the *web* client ID (`client_type: 3` in `google-services.json`) first in Client IDs. Keep the nonce check on. Turn the Email provider off.
4. **Razorpay**, once in live mode and once in test mode: make two plans, ₹99 every 1 month and ₹999 every 1 year. Add a webhook to `https://<project>.supabase.co/functions/v1/razorpay-webhook` for all `subscription.*` events. Use a different webhook secret in each mode.
5. **Function secrets**, typed in the Supabase dashboard, never committed. Each exists twice, with `LIVE` and with `TEST`: `RAZORPAY_LIVE_KEY_ID`, `RAZORPAY_LIVE_KEY_SECRET`, `RAZORPAY_LIVE_WEBHOOK_SECRET`, `RAZORPAY_LIVE_PLAN_MONTHLY`, `RAZORPAY_LIVE_PLAN_YEARLY`.
6. Put the project URL and publishable key in `src/config/account.js`. While they are empty, login and payments are off.

## Admin

Everyone who signs in is a normal user and pays for real. To make someone an admin (Razorpay test payments), let them sign in once, then run this in the Supabase SQL editor:

```sql
update public.account_access set is_admin = true
where user_id = (select id from auth.users where email = 'name@example.com');
```
