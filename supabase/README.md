# Aplymac credits: database

Credits pay for AI upscaling only. Plain watermarking stays free and unlimited.

## Set up (one time)

1. Create a project at supabase.com.
2. Open **SQL Editor**, paste `migrations/0001_credits.sql` and run it.
3. Turn on a sign-in method under **Authentication > Providers** (email or Google).

## The rules the database enforces

- A balance can never go below zero.
- Every change is written to an append-only ledger (`credit_ledger`).
- Spending is atomic: ten taps at once on the last credit charge exactly one.
- A payment, refund or job id can only be applied once (`unique (reason, ref)`), so a webhook delivered twice, or a retried upscale, never charges or credits twice.
- Signed-in people can read their own balance, ledger and payments. They cannot write to them.
- Only the server (service role key) can add credits: `grant_credits(user, amount, reason, ref)`.
- Every new account gets 5 free welcome credits (change the `5` in `give_welcome_credits`).

## Functions

| Function | Who | What |
| --- | --- | --- |
| `spend_credits(amount, job_id)` | signed-in person | Spends their own credits. Safe to retry with the same `job_id`. |
| `grant_credits(user, amount, reason, ref)` | server only | Credits a verified payment (`purchase`), a failed job (`refund`) or a gift. |

## Tests

Run against any empty Postgres (this wipes its `public` and `auth` schemas, so never point it at a real project):

```
psql -v ON_ERROR_STOP=1 -f supabase/tests/credits.test.sql <database>
```

## Next in the credit build

1. Sign-in screen and credit balance in the app (uses `@supabase/supabase-js`).
2. Paystack checkout and webhook (a Vercel function that checks the signature, then calls `grant_credits`).
3. Spend credits when AI upscaling runs; refund if the job fails.
