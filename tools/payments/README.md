# Yoco webhook adapter (offline groundwork)

Source: `yoco_adapter.py` · Tests: `test_yoco_adapter.py`

## Scope

This module provides four primitives, with no network calls and no credentials:

- `verify_webhook_signature(headers, raw_body, secret)` — verifies Yoco's
  `webhook-id.webhook-timestamp.raw_body` HMAC-SHA256 signature, using the
  `whsec_`-prefixed secret, a 180-second replay window, constant-time comparison
  and support for multiple `v1,<signature>` values.
- `authorize_payment(...)` — fail-closed check for exact amount, currency and
  success status. ShapeKeeper's value is currently 1800 cents / ZAR / success.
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
