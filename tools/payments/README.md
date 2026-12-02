# Yoco webhook adapter (offline groundwork)

Source: `yoco_adapter.py` · Tests: `test_yoco_adapter.py`

## Scope

This module provides four primitives, with no network calls and no credentials:

- `verify_webhook_signature(headers, raw_body, secret)` — verifies Yoco's
  `webhook-id.webhook-timestamp.raw_body` HMAC-SHA256 signature, using the
  `whsec_`-prefixed secret, a 180-second replay window, constant-time comparison
  and support for multiple `v1,<signature>` values.
- `authorize_payment(...)` — fail-closed check for exact amount, currency and
  success status. This legacy ZAR adapter still checks 1800 cents / ZAR /
  success; canonical pricing is now USD 1.00 in `pricing.py`, so Yoco should
  consume `price_for("ZAR", env)` before live enablement.
- `first_time_seen(event_id, seen_ids)` — in-memory idempotency helper.
- `VerificationResult` — structured pass/fail with a reason code.

## Limits — read before wiring live

1. **Idempotency store:** `first_time_seen` mutates the set supplied by the
   caller. In a serverless deployment that set will not survive invocations.
   Wire it to a persistent store keyed by `webhook-id` before enabling checkout.
2. **Payload mapping:** this module does not parse a Yoco payment payload into
   the `authorize_payment` arguments. Yoco's published webhook reference gives
   the envelope (`id`, `type`, `payload`) but the exact success amount/currency
   fields must be confirmed from a real test event before mapping is written.
3. **No live account action:** no signup, key fetch, payment or refund is
   performed here. The paywall remains archived.

## Verification

```bash
python3 -m unittest discover -s tools/payments -p 'test_*.py' -v
python3 -m py_compile tools/payments/yoco_adapter.py tools/payments/test_yoco_adapter.py
```

The suite was written first (RED: import failure), then implemented (GREEN).
A mutation check that widened the replay window from 180s to 9999s made exactly
`test_stale_timestamp_is_rejected` fail, confirming that assertion has teeth.

## PayPal Orders-v2 adapter

Source: `paypal_adapter.py` · Tests: `test_paypal_adapter.py`

Required environment variables (names only — values stay in `.env`):

- `PAYPAL_CLIENT_ID`
- `PAYPAL_CLIENT_SECRET`
- `PAYPAL_WEBHOOK_ID`
- `PAYPAL_MODE` — `sandbox` (default) or `live`
- `PAYPAL_CURRENCY` — default `USD`
- `SHAPEKEEPER_FX_<CURRENCY>` — e.g. `SHAPEKEEPER_FX_ZAR=18.00`

Canonical price is **USD 1.00** (`pricing.py`). Other currencies are derived as
`1.00 × SHAPEKEEPER_FX_<CURRENCY>` with correct minor units, and a missing or
invalid rate fails closed. With `PAYPAL_CURRENCY=USD` the order is exactly
`1.00 USD`; with ZAR rate 18.00 the order is exactly `18.00 ZAR`.

**Important:** the `#PayPal` block in `~/.hermes/.env` contains only
`USERNAME`/`PASSWORD`. That is an account login pair, not REST API
credentials, and is deliberately rejected by `PayPalConfig.from_env()`.
OAuth client ID/secret must come from the PayPal Developer Dashboard and be
stored as the names above.

The adapter provides OAuth token acquisition, Orders-v2 create/capture,
webhook-signature verification via PayPal's verify endpoint, and fail-closed
exact R18/ZAR capture authorization with event-id idempotency. No network
call occurs at import or construction; all tests use an injected fake
transport. The paywall remains archived.

## Wise Wisetag tip — manual only

`config.js` defines `window.WISE_DONATION_URL` and `donate.html` renders a QR
from `assets/wise-tip-qr.png` beside the PayPal option. `scripts/donation-wise.js`
reveals the block only when the URL is `https://wise.com/pay/me/...`; a bad or
lookalike URL hides it. Tests: `test_wise_tip.py`. Regenerate the QR after any
URL change with `PYTHONPATH=... python3 tools/payments/generate_wise_qr.py`
(requires `segno`); the generator refuses invalid hosts.

This is deliberately **not** a payment rail. Wise payment requests have no
webhook, no server-verifiable receipt and no amount enforcement; the sender
pays by manual bank transfer. ShapeKeeper grants nothing for it — no unlock,
perk, status, bonus or priority. Do not add Wise bank details, account numbers
or other private identifiers to the repo. Keep the QR asset and the configured
URL in sync; changing one means changing the other and re-running the suite.
