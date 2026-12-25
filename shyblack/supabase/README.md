# Login and payments

The phone talks to one function, `billing`. Razorpay talks to `razorpay-webhook`. Trial, price and paid-until are decided on the server only.

1. Apply `migrations/`, deploy both functions (`verify_jwt = false`, see `config.toml`).
2. Auth: email provider on, custom SMTP set, and the Magic Link and Confirm signup templates must show `{{ .Token }}` (the app asks for the code, not a link).
3. Function secrets, typed in the Supabase dashboard, never committed: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
4. Razorpay webhook: `https://<project>.supabase.co/functions/v1/razorpay-webhook`, event `payment_link.paid`, same webhook secret.
5. Put the project URL and publishable key in `src/config/account.js`. While they are empty, login and payments are off.
