# ShapeKeeper Ozow Instant EFT Integration

## Overview

This integration adds **Ozow Instant EFT** as a donation payment method for ShapeKeeper. Ozow allows South African players to donate via their banking app (Capitec, Standard Bank, FNB, Nedbank, Absa, Investec, Bidvest, African Bank) with instant confirmation and 1.5% transaction fees.

## Architecture

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│   Player    │────▶│  Frontend   │────▶│   Convex    │────▶│    Ozow     │
│  (Browser)  │     │  (Vanilla)  │     │  (Backend)  │     │  (Gateway)  │
└─────────────┘     └─────────────┘     └─────────────┘     └─────────────┘
                           │                    │                    │
                           │  1. Click Support  │                    │
                           │  2. Select Amount  │                    │
                           │  3. POST mutation  │                    │
                           │                    │  4. Create pending │
                           │                    │     payment record │
                           │                    │  5. Generate URL   │
                           │◀───────────────────│  6. Return URL     │
                           │  7. Redirect       │                    │
                           │───────────────────▶│                    │
                           │                    │                    │
                           │                    │  8. Webhook POST   │
                           │                    │◀───────────────────│
                           │                    │  9. Update status  │
                           │                    │ 10. Return 200     │
                           │◀───────────────────│                    │
                           │ 11. Check status   │                    │
                           │    (return URL)    │                    │
                           │───────────────────▶│                    │
```

## Files Added/Modified

### Convex Backend (`/convex/`)

| File | Purpose |
|------|---------|
| `schema.ts` | Added `ozowPayments` table with indexes |
| `ozowPayments.ts` | Internal mutations for payment lifecycle + redirect URL generation |
| `utils/ozowRelay.ts` | Webhook verification logic (HMAC-SHA256) |
| `utils/crypto.ts` | SHA-256/HMAC implementation (shared) |
| `http.ts` | Added `/ozow/webhook` and `/ozow/health` endpoints |
| `payments.ts` | Public mutations: `initiateOzowPayment`, `checkOzowPaymentStatus`, `getProducts` |

### Frontend (`/src/ui/`)

| File | Purpose |
|------|---------|
| `OzowDonation.js` | Donation modal, product selection, Convex integration |
| `OzowDonation.test.js` | Unit tests (6 passing) |
| `menu/eventBindings.js` | Wired "Support ShapeKeeper" button + return URL handler |
| `menu/sessionEvents.js` | Updated level-completion donation trigger |

### Styles (`/styles/`)

| File | Purpose |
|------|---------|
| `donation.css` | Added `.ozow-donation-*` styles (green theme, responsive grid) |
| `menu-layout.css` | Added `.support-btn` styles (pink gradient, shine animation) |

### HTML (`index.html`)

- Added "❤️ Support ShapeKeeper" button to main menu

## Ozow Onboarding Checklist

1. **Sign up at https://dashboard.ozow.com**
   - Select "Individual / Sole Proprietor"
   - Upload: SA ID, proof of address, bank statement, SARS tax number
   - Approval: 1-2 business days

2. **Get credentials from Ozow dashboard**
   - `SITE_CODE` (public)
   - `PRIVATE_KEY` (secret)
   - Set webhook URL: `https://your-convex-deployment.convex.cloud/ozow/webhook`
   - Set `WEBHOOK_SECRET` in Ozow dashboard (random string)

3. **Configure Convex environment variables**
   - `OZOW_SITE_CODE`
   - `OZOW_PRIVATE_KEY`
   - `OZOW_WEBHOOK_SECRET` (must match Ozow dashboard)
   - `CONVEX_SITE_URL` (your production frontend URL)

4. **Test in sandbox mode**
   - `OZOW_SITE_CODE` and `OZOW_PRIVATE_KEY` work in test mode
   - Convex `testMode: true` is set automatically when `NODE_ENV !== 'production'`

## Product Tiers (defined in `convex/payments.ts` and `src/ui/OzowDonation.js`)

| Product ID | Label | Amount | Description |
|------------|-------|--------|-------------|
| `shapekeeper-donation-small` | Supporter | R5.00 | A coffee's worth |
| `shapekeeper-donation-medium` | Champion | R20.00 | Keeps servers humming |
| `shapekeeper-donation-large` | Legend | R50.00 | Fuels next update |
| `devils-delight-donation-small` | Supporter | R5.00 | Devil's Delight support |
| `devils-delight-donation-medium` | Champion | R20.00 | Devil's Delight support |
| `devils-delight-donation-large` | Legend | R50.00 | Devil's Delight support |

## Flow Details

### 1. Initiate Payment (`payments:initiateOzowPayment`)

**Input:**
```typescript
{
  productId: 'shapekeeper-donation-medium',
  sessionId: 'session_1234567890_abc123',
  returnUrl: 'https://shape-keeper.vercel.app/?donation=success&payId='
}
```

**Process:**
- Rate limits: 5 initiations/session/hour
- Creates `ozowPayments` record with `status: 'pending'`
- Generates Ozow redirect URL with SHA-256 hash
- Returns `{ ok: true, payId, redirectUrl, product }`

### 2. Ozow Redirect

Player redirected to `https://api.ozow.com/PostPayment?...` with:
- `siteCode`, `countryCode=ZA`, `currencyCode=ZAR`
- `amount` (e.g., "20.00"), `transactionReference` (payId)
- `isTest`, `cancelUrl`, `errorUrl`, `successUrl`, `notifyUrl`
- `hashCheck` = SHA512 over 17 posted fields + private key, lowercased first (`convex/utils/sha512.ts`, verified byte-for-byte against `node:crypto`)

### 3. Webhook (`/ozow/webhook`)

Ozow POSTs JSON to webhook endpoint:
```json
{
  "TransactionId": "ozow_txn_123",
  "PayId": "ozow_1234567890_abc123",
  "Amount": 20.00,
  "Currency": "ZAR",
  "Status": "Completed",
  "PaymentMethod": "EFT",
  "BankName": "Capitec",
  "CustomerEmail": "player@example.com",
  "CustomerName": "John Doe",
  "TestMode": false,
  "Hash": "sha256_hash_for_verification"
}
```

**Verification:**
- `Hash = SHA512(lowercase(SiteCode + TransactionId + TransactionReference + Amount(2dp) + Status + Optional1..5 + CurrencyCode + IsTest + StatusMessage + PrivateKey))`
- Verified via `timingSafeEqualHex`; the private key is the signing secret (not a separate webhook secret)
- Idempotency via `rawRequestHash` (SHA-256 of raw body)

### 4. Return URL Handling

Player returns to `/?donation=success&payId=ozow_...`
- `handleOzowReturn()` called on page load
- Calls `payments:checkOzowPaymentStatus` with payId
- Shows toast: "Thank you! Your donation was received. ❤️" (or pending/failed/cancelled)

## Security

- **No sensitive data in browser**: Private key only used server-side in Convex
- **Hash verification**: Ozow webhook hash verified via HMAC-SHA256
- **Idempotency**: Raw request hash prevents duplicate webhook processing
- **Terminal status protection**: Completed/failed/cancelled statuses not overwritten
- **Rate limiting**: 5 payment initiations per session per hour
- **Fail-closed**: Missing env vars → payment initiation fails

## Testing

```bash
# Run OzowDonation unit tests
npx vitest run src/ui/OzowDonation.test.js

# Run all tests
npx vitest run

# Local Convex dev (requires .env.local with CONVEX_DEPLOYMENT)
npx convex dev
```

## Deployment

1. Push Convex schema/functions: `npx convex deploy`
2. Set Convex environment variables in dashboard
3. Configure Ozow webhook URL to `https://your-deployment.convex.cloud/ozow/webhook`
4. Verify `/ozow/health` endpoint returns `privateKeyConfigured: true`
5. Test with Ozow sandbox credentials

## Troubleshooting

| Issue | Cause | Fix |
|-------|-------|-----|
| `ozow_not_configured` | Missing env vars | Set `OZOW_SITE_CODE` and `OZOW_PRIVATE_KEY` in Convex |
| `invalid_hash` on webhook | Wrong private key / payload mismatch | Verify `OZOW_PRIVATE_KEY` matches Ozow dashboard; check `WEBHOOK_SECRET` |
| Payment stuck `pending` | Webhook not received | Check Ozow dashboard → Webhooks → delivery logs; verify URL accessible |
| `Convex not initialized` in browser | Browser bundle not loaded | Ensure `<script src="https://unpkg.com/convex@.../browser.bundle.js">` loads before `convex-client.js` |
| CORS error on webhook | Convex HTTP endpoint blocked | Convex HTTP actions accept POST from any origin; check Ozow dashboard logs |

## Wise tip link (external, unconfirmed)

Wise is offered **beside** Ozow as a second, low-friction way to send a tip. It is deliberately not treated as a payment rail:

- **No webhook, no confirmation.** A standard Wise account is a transfer service; there is no self-serve per-payment webhook. The incoming-transfer webhook in Wise's docs belongs to Wise Platform (partner OAuth). The app therefore **cannot** know that a gift arrived. The Wise button opens `window.WISE_DONATION_URL` (default `https://wise.com/pay/me/ewaldtb`) in a new tab with `noopener,noreferrer`, and resolves a distinct `opened-wise` result — never `donated`/`received` — so no caller can record a false gift.
- **Fail-closed config.** `getWiseDonationUrl()` returns `''` (button not rendered) unless `window.WISE_DONATION_URL` is a well-formed absolute `http(s)` URL. `javascript:`, `data:`, relative and malformed values are rejected. Empty string disables the option with no code edit.
- **No perks, no unlocks.** Same rule as Ozow: all 100 levels are open; a tip changes nothing in-game.
- **Currency caveat (measured, 2026-11-30).** Wise receives ZAR by SWIFT only, not local account details. A local donor may pay a cross-border/FX fee — this is a sender-side cost, not a ShapeKeeper charge.
- **Activation gate (measured, real Chrome, 2026-11-30):** `config.js` sets `PAYWALL_ENABLED = true` (owner decision 2026-10-29), and `shouldShowOzowDonationPrompt` checks it **before** the `force` flag. In the shipped build the Support button therefore opens no modal — Ozow **and** Wise are both dormant. That is correct: a paid edition must not also ask for tips, and levels 2–100 are gated behind an empty `UNLOCK_CHECKOUT_URL`. Both rails become visible only if the owner rules a donation edition (`PAYWALL_ENABLED = false`). Do not flip that flag as a side effect of adding a rail. Re-check with a real browser after any flag change; a unit test with `PAYWALL_ENABLED = false` cannot detect this state.
- **Terms caveat (unverified).** Repeated stranger-to-person payments to a personal handle may be reviewed by Wise; not yet checked against current Wise terms. Owner's decision: address it if Wise raises it.

Files: `config.js` (config), `src/ui/OzowDonation.js` (validator + modal button + click handler), `styles/donation.css` (`.ozow-donation-wise-*`), `tests/wise-donation-link.test.js` (integration), `src/ui/OzowDonation.test.js` (validator unit tests).

## Future Enhancements

- [ ] Add Devil's Delight product tier selection in UI
- [ ] Recurring donations via Ozow debit order (DebiCheck)
- [ ] Donor leaderboard (opt-in, anonymous by default)
- [ ] Webhook retry monitoring dashboard
- [ ] Automated refund handling for failed payments