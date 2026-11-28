# ShapeKeeper Zapper Checkout

A small Python service that sells the **R18 one-off unlock** (levels 20–100) through
Zapper's Hosted Payment Page V3.1. No third-party Python packages; standard library only.

Contracts were taken from `zapper.gitbook.io/integrations`:

- `POST https://gateway.zapper.com/api/v3.1/sessions` — create a hosted session (`web/hosted-payment-page`).
- `GET https://gateway.zapper.com/api/v3.1/payments?sessionId=...` — optional reconciliation lookup.
- Webhook signature = `SHA256(apiKey|sessionId|amount|currencyISOCode|merchantOrderId|paymentReference|paymentStatus|paymentUTCDate|userMessage)`, compared case-insensitively (`web/hosted-payment-page`, "Signature Validation"). Missing or explicit-null signed fields hash as empty strings, matching Zapper's `userMessage || ""` example.
- `paymentStatus` accepts both documented representations: numeric `1`/`2` and the example bodies' `"Success"`/`"Failed"` (case-insensitive). Unknown statuses are acknowledged with `ignored` rather than rejected, so Zapper does not retry a notification we can never fulfil. API-level `status != Success` is likewise ignored; it never writes to the ledger.

## Why this design

- **The signed webhook is the only authority that marks an order paid.** A GET from
  Zapper can report a status but can never issue a licence. This prevents a
  client-side spoof from unlocking levels.
- **Idempotent:** a replayed webhook returns the same licence; it cannot create a
  second order or overwrite a failure.
- **No plain keys at rest:** SQLite stores only `SHA256(licence key)`. The key is
  deterministically derived from `ZAPPER_LICENCE_SECRET` + order id and revealed
  only to the browser holding the single-use `claimToken` created at checkout.
- **Fixed price server-side:** the browser posts a product id, never an amount.

## Setup

1. Complete Zapper merchant verification (the email verification link is in
   `ewiebotha@gmail.com`; open it from the merchant inbox, then request a **site
   API key** and test account from `support@zapper.com`).
2. From the Zapper Merchant Portal (`mp.zapper.com`, Settings → Integrations)
   collect **Merchant ID**, **Site ID**, and **Merchant Site API Key (V3.1)**.
3. Configure environment:

```bash
export ZAPPER_MERCHANT_ID=...
export ZAPPER_SITE_ID=...
export ZAPPER_API_KEY=...                 # site API key, also used for webhook signature
export ZAPPER_LICENCE_SECRET=...          # long random string; changing it invalidates keys
export ZAPPER_NOTIFICATION_URL=https://your-public-host/webhook
export ZAPPER_RETURN_URL=https://your-public-host/?zapperReturn=1
export ZAPPER_CANCEL_URL=https://shape-keeper.vercel.app/donate.html
export ZAPPER_ORIGIN=https://shape-keeper.vercel.app
export ZAPPER_HOST=127.0.0.1              # bind localhost; put TLS in front for production
export ZAPPER_PORT=8001
```

4. Run: `python3 -m payments.zapper.server`
5. Open `http://127.0.0.1:8001/` and pay with a Zapper test account.

Tell Zapper support that the notification URL is `/webhook` on your public host.
The webhook must be reachable over HTTPS in production; do not expose this
localhost port directly to the internet.

## API

| Route | Method | Body / query | Response |
|---|---|---|---|
| `/health` | GET | — | `{"status":"ok"}` |
| `/api/checkout` | POST | `{"productId":"shapekeeper-unlock"}` | 201: `orderId`, `claimToken`, `redirectUrl`, `amountCents` |
| `/webhook` | POST | Zapper notification incl. `signature` | 200: `orderId`, `status`, `licenceKey` on success |
| `/api/order?id=…&claim=…` | GET | order id + claim token | `status`, and `licenceKey` once paid |
| `/checkout.js` | GET | — | browser checkout script (served same-origin under CSP) |

The webhook accepts a payment only when **all** of these hold: the V3.1
signature is valid, the order exists, currency is ZAR, the notification's
`sessionId` matches the order's stored session, and the amount matches the
server-side price. Unauthenticated `/api/checkout` is limited to **5 sessions
per client IP per 60 seconds**; a 6th call returns HTTP 429.

## Tests

```bash
python3 -m unittest discover -s payments/zapper/tests -v
```

32 tests cover signature field order against a fixture computed independently
from Zapper's documentation, tamper rejection, API request shape, idempotent
webhooks, licence privacy, and a real HTTP checkout → webhook → licence flow.
