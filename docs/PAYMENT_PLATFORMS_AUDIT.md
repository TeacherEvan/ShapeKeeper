# Payment & donation platform audit — TeacherEvan games

**Date:** 2026-12-24
**Mailbox checked:** ewiebotha@gmail.com (40,068 messages, via the MATONAI `google-mail` connection)
**Sites probed:** live Vercel deployments, Vercel project env (names only), repo source

## What each platform is actually doing

| Platform | State | Evidence |
|---|---|---|
| **Paystack** | **LIVE — the only working merchant rail** | "Your Paystack integration is live! … business LeBothas approved" (1 Dec 2026). ShapeKeeper `/api/paystack/verify` answers 402 for an unknown reference (route alive). Kiepie `/api/paystack/config` → `enabled:true`. Secret key present in both Vercel projects. |
| **Wise** | **LIVE — manual, no webhook** | `wise.com/pay/me/ewaldtb` → HTTP 200. Used by ShapeKeeper (`WISE_DONATION_URL`) and Kiepie (`KIEPIE_DONATE_WISE_URL`). Tax-residency confirmation still outstanding (21 Oct 2026). |
| **Ko-fi** | Page exists; payout unclear | `ko-fi.com/et890601`, account created 18 Aug 2026, Stripe connected 14 Sep. Cloudflare blocks scripted checks, so payout status is unverified. Wired into `donate.html` as a tile. |
| **PayPal** | **DEAD — account permanently closed** | "บัญชีถูกปิดใช้งานอย่างถาวรแล้ว" (18 Aug 2026) after 3+ years of inactivity. All PayPal code removed from ShapeKeeper; no app should ship a PayPal button. |
| **Lemon Squeezy** | Not usable | `pikaboo.lemonsqueezy.com` → "This store has not been activated." Stores 474579/474581 asked to be deactivated, 474582 kept. Payouts moved to Stripe 5 Nov 2026. |
| **Buy Me a Coffee** | Stalled | "Action Required: Set Up Your Payout to Go Live" (18 Aug 2026) never completed. |
| **Ozow** | Pending verification | Sign-up started 27 Nov 2026; email verification not completed. |
| **PayFast** | Incomplete | Registration drop-off reminder 20 Oct 2026. |
| **Zapper** | **Merchant onboarding blocked on Zapper** | Support ticket #31046 opened 27 Nov 2026; Zapper replied the Merchant Portal was down (3 & 4 Dec), asked for FICA docs (ID, proof of address, proof of bank, CIPC), sent the merchant information form (29 Nov). Ticket closed "for now" 21 Dec 2026. The consumer "you can now pay with Zapper" mail (1 Dec) is a *buyer* account, not a merchant one. Integration is already written and waiting: `payments/zapper/` (32 tests, Hosted Payment Page V3.1) needs `ZAPPER_MERCHANT_ID` / `ZAPPER_SITE_ID` / `ZAPPER_API_KEY` from `mp.zapper.com`. |
| **Stitch** | Consumer wallet, **not a merchant rail** | "You're in — Welcome to Stitch" + payment method updated, both 27 Nov 2026. Stitch Money (Pty) Ltd, Cape Town. Cashback / Pay Later account — can receive nothing on behalf of a game. |
| **Swyft** | **No mail in this mailbox** | `swyft`, `swyft*`, `swy*`, `in:anywhere swyft`, `in:spam/trash/sent` → 0 hits; 400-message metadata scan over the last 8 months → 0. |
| **Yoco** | Marketing mail only | One sales email ("Your online store deserves this upgrade"), no account. |

## Consequences for the games

- The shared donation hub is `https://shape-keeper.vercel.app/donate.html`, with `?game=<id>` attribution.
  Live rails on it: **Paystack tip (R10–R200, ZAR)**, **Wise manual link**, **Ko-fi tile**.
- PayPal was removed from ShapeKeeper (code, config, tests). No other repo referenced it.
- Stitch and Swyft are not donation rails and need no integration.
- Everything else (Ozow, PayFast, Ko-fi payout, BMC payout, Wise tax residency) is a **human KYC step**, not code.

## Human follow-ups (blocked on account owners)

1. Ozow — confirm the email address, finish the application.
2. Zapper — reply to ticket #31046 / re-open it once `mp.zapper.com` is back up, send the FICA pack, then collect Merchant ID / Site ID / API key and set the `ZAPPER_*` env vars; `payments/zapper/` is ready to go live.
3. PayFast — complete the abandoned registration, or close it.
4. Ko-fi — connect/confirm the payout method (Stripe was linked 14 Sep; verify it is still active).
5. Buy Me a Coffee — connect a payout method or delete the page.
6. Wise — submit the tax-residency confirmation requested 21 Oct 2026.
7. Lemon Squeezy — finish deactivating the two unused stores; the remaining storefront is inactive.
