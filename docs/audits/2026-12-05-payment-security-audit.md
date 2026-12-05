# ShapeKeeper Payment Enablement & Security Audit (2026-12-05)

## 1. Payment Feature Inventory

| Feature / Rail | Status | Live Credentials / Config | Key Files |
| --- | --- | --- | --- |
| **Paystack R18 Unlock (Levels 20–100)** | **Enabled** (`PAYWALL_ENABLED: true`) | `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_SECRET_KEY`, `CONVEX_BRIDGE_URL`, `CONVEX_BRIDGE_TOKEN` on Vercel + `PAYSTACK_SECRET_KEY`, `BRIDGE_TOKEN`, `PAYSTACK_AMOUNT_KOBO=1800`, `PAYSTACK_CURRENCY=ZAR` on Convex prod | [config.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/config.js), [checkout.html](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/checkout.html), [scripts/checkout.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/scripts/checkout.js), [api/paystack/verify.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/api/paystack/verify.js), [api/paystack/webhook.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/api/paystack/webhook.js), [convex/http.ts](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/convex/http.ts) |
| **Wise Manual Tip QR** | **Enabled** | `WISE_DONATION_URL = 'https://wise.com/pay/me/ewaldtb'` + `/assets/wise-tip-qr.png` | [donate.html](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/donate.html), [scripts/donation-wise.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/scripts/donation-wise.js) |
| **PayPal Tip Jar (USD 1/3/5/10)** | **Wired (credential-gated -> HTTP 503)** | `PAYPAL_DONATION_ENDPOINT = '/api/paypal/create-order'`; awaiting `PAYPAL_CLIENT_ID` & `PAYPAL_CLIENT_SECRET` in Vercel Production env | [api/paypal/create-order.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/api/paypal/create-order.js), [api/paypal/capture-order.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/api/paypal/capture-order.js), [scripts/donation-paypal.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/scripts/donation-paypal.js) |
| **Python Standalone Adapters (PayPal / Zapper / Yoco)** | **Ready (standalone / offline)** | No hosted Python runtime on Vercel; tested locally with zero `ResourceWarning`s | [payments/router.py](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/payments/router.py), [payments/zapper/server.py](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/payments/zapper/server.py), [tools/payments/yoco_adapter.py](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/tools/payments/yoco_adapter.py) |
| **Lemon Squeezy** | **Retired / Excluded** | Refused 2026-10-29, sunset 2026-11-16; unused `LEMONSQUEEZY_*` env vars remain on Convex prod for cleanup | [src/ui/UnlockGate.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/src/ui/UnlockGate.js) |

---

## 2. Security Audit Findings & Remediations

### High / Critical Findings
1. **Permissive CORS fallback on Vercel payment/licence APIs (`CWE-942`, OWASP API8)**
   - **Before:** `api/paystack/verify.js`, `api/license/validate.js`, `api/paypal/create-order.js`, `api/paypal/capture-order.js` fell back to `allowedOrigins[0]` instead of rejecting disallowed `Origin` headers.
   - **Fix:** Centralized strict `applyCors()` in [api/lib/http-security.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/api/lib/http-security.js) and rejected disallowed `Origin` requests with HTTP `403` and no `Access-Control-Allow-Origin` header.
2. **SSRF / Credential Exfiltration via `PAYPAL_API_URL` (`CWE-918`, OWASP API7)**
   - **Before:** `api/paypal/create-order.js` and `api/paypal/capture-order.js` accepted any `process.env.PAYPAL_API_URL` string and sent Basic auth (`client_id:client_secret`) to it.
   - **Fix:** `resolvePaypalApiBase()` restricts `PAYPAL_API_URL` strictly to `https://api-m.paypal.com` or `https://api-m.sandbox.paypal.com` with `redirect: 'error'`. `approve_url` is validated server-side against `https://(*.).paypal.com` before returning to the browser.
3. **Plaintext Licence Key & Buyer Email Retention in Vercel Store (`CWE-312`, OWASP API3)**
   - **Before:** `api/lib/license-store.js` stored plaintext `key` and `email` in KV/in-memory records and forwarded `email` over the Convex bridge.
   - **Fix:** When `PAYSTACK_SECRET_KEY` is present, only `keyHash` (SHA-256) is stored and keys are re-derived deterministically via `deriveLicenceKey()` on duplicate verification; buyer `email` is neither stored nor sent over the bridge.
4. **Convex Production Bridge Desync (Operational / Availability)**
   - **Finding:** `POST https://precise-ladybug-504.convex.site/bridge/record-licence` without `Origin` currently returns `403 Origin not allowed` on `prod:precise-ladybug-504` because `convex/http.ts` (`649d24e`) has not yet been deployed to production.
   - **Action Required:** Deploy `convex/` to `prod:precise-ladybug-504` after owner approval.
5. **Claim Token Leakage in Python Zapper Access Logs (`CWE-532`)**
   - **Before:** Python 3.14 `BaseHTTPRequestHandler.log_request()` formatted `self.requestline` directly, leaking `/api/order?id=...&claim=<token>` to stderr despite `log_message` overrides.
   - **Fix:** Overrode `log_request()` in [payments/zapper/server.py](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/payments/zapper/server.py) to strip all query strings and added rate limiting + `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Cache-Control: no-store`.

### Medium Findings
6. **`refund.processed` Event Not Revoking Licences (`CWE-840`)**
   - **Fix:** Both [api/paystack/webhook.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/api/paystack/webhook.js) and [convex/http.ts](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/convex/http.ts) now tombstone and revoke licences on `refund.processed` (reading `data.transaction_reference || data.reference`) in addition to `charge.refunded`.
7. **Unvalidated Bridge URL / Redirect Leak (`CWE-601` / `CWE-918`)**
   - **Fix:** `persistBridge()` / `persistBridgeRevoke()` now enforce `token.length >= 32`, HTTPS (or localhost in non-production), no URL userinfo, and `redirect: 'error'`.
8. **Missing `Cache-Control: no-store` on Sensitive Payment/Licence Responses (`CWE-525`)**
   - **Fix:** Enforced via `applySecurityHeaders()` in Vercel handlers, `vercel.json` `"/api/(.*)"` headers, and `json()` / webhook responses in `convex/http.ts`.
9. **Internal Error Detail Leakage & Unbounded CSP Report Body (`CWE-209` / `CWE-400`)**
   - **Fix:** `bridgeRecordLicenceHandler` / `bridgeRevokeLicenceHandler` return `{ ok: false, reason: 'Internal error' }` on unexpected throws; `cspReportHandler` caps input at 16 KiB; [vercel.json](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/vercel.json) `report-uri` now points to `https://precise-ladybug-504.convex.site/csp-report`.
10. **URL Prefix Bypass in Python Config & Client Redirect Guards (`CWE-20` / `CWE-601`)**
    - **Fix:** Parsed URL hostnames strictly in [payments/zapper/config.py](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/payments/zapper/config.py) and [payments/paypal/config.py](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/payments/paypal/config.py) (rejecting `http://localhost.evil.example`); added `sanitizeUrl()` / `isSafeVerifyUrl()` / `safeRedirectUrl()` in frontend checkout and gate modules; removed unused [api/test.js](file:///home/leandi-duplessis/github/workspaces/ShapeKeeper/api/test.js).

---

## 3. Operational Checklist (Owner Approval Required)
1. Deploy Convex backend to `prod:precise-ladybug-504` (`npx convex deploy --yes` with `CONVEX_DEPLOYMENT=prod:precise-ladybug-504`) to enable S2S `/bridge/record-licence` and `/bridge/revoke-licence`.
2. Push `main` to GitHub (`git push origin main`) to auto-deploy Vercel Production.
3. Optional cleanup: remove retired `LEMONSQUEEZY_PRODUCT_IDS`, `LEMONSQUEEZY_STORE_ID`, and `LEMONSQUEEZY_WEBHOOK_SECRET` from `prod:precise-ladybug-504`.
4. Optional activation: add `PAYPAL_CLIENT_ID` and `PAYPAL_CLIENT_SECRET` in Vercel Production env to enable live PayPal tips (no code changes needed).
