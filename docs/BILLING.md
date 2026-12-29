# Paid users on Radar and Campaign

$200 a month per user on each platform (Olivier, 2026-12-29). Everybody is free until an administrator switches them. A plan never blocks or changes a feature.

## How it works

1. An administrator opens **radar.gershon.ai/admin-billing** (All campaigns > Plans & payments): everybody on Radar and Campaign, by company.
2. "Switch to paid" asks who pays (name and email) and gives a personal payment link. Nothing is emailed; the administrator passes the link on.
3. The link shows the price; its button opens Stripe's payment page. The payer needs no account.
4. Stripe tells the `billing` function, with a signed message, and the line turns to Paid. It renews every month.
5. "Switch to free" ends the subscription after the month already paid, without a refund. If a payment had failed, it ends at once.

One subscription per person and platform. One Stripe customer per payer email, so a company that pays for several people has one card and one history.

## Where things are

| Part | Place |
| --- | --- |
| Rules | `supabase/functions/_shared/billing.js` |
| Server function (deploy with `verify_jwt` OFF) | `supabase/functions/billing/index.ts` |
| Tables and the list of people | `supabase/migrations/202612290003_billing.sql` |
| Who is an administrator, page API | `functions/_lib/billing.js`, `functions/api/admin-billing.js` |
| Payment link | `functions/pay.js` (`/pay?k=...`) |
| Own plan | Radar: `/api/billing`; Campaign: `campaign_my_plan()` in the campaign repository |
| Tests | `tests/billing.test.mjs` |

Administrators: `users.is_admin` on an active account, checked in the database at every request. The cookie's admin stamp and `ADMIN_EMAILS` do not open this page.

## Switching on (each step needs Olivier's OK)

1. Apply the migration, deploy `billing`, merge this branch, then the campaign one (its migration needs `billing_users`).
2. Test mode, in the chosen Stripe account: a restricted **test** key (write: Customers, Checkout Sessions, Subscriptions, Prices, Products) and a webhook to `https://pkzeeqehwmtnqxdpdesl.supabase.co/functions/v1/billing/webhook` with snapshot events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed` and `customer.subscription.created / updated / deleted / paused / resumed`. Olivier pastes both values himself in Supabase > Edge Functions > Secrets, as `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`. Nobody else sees them.
3. Pay once with a Stripe test card, let one fail, switch back to free.
4. Live: the live key and the live webhook secret in the same two places, `BILLING_LIVE` = `on`, then "Create the two $200 prices" on the page. Test plans vanish; everybody starts free; the companies stay.

Without both secrets, or with a live key and no `BILLING_LIVE`, the page can be read but nobody can be switched to paid.

## Good to know

- A person who loses access while still paying stays on the page as "No longer has access", so nobody is charged unseen.
- Stripe's own emails (receipts, failed cards) follow the settings of the Stripe account.
- No sales tax is added.
