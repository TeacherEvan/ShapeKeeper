# Implementation Plan: ShapeKeeper bank-native payment integration

**Status:** PLAN ONLY — no code, no account access, no external contact, no live checkout.
**Adapter progress (2026-11-27):** `tools/payments/yoco_adapter.py` implements signature verification, replay window, exact R18/ZAR authorization and idempotency; `tools/payments/test_yoco_adapter.py` passes 9/9 with stdlib unittest after review fix (invalid UTF-8 body fails closed). Mutation check confirmed the replay assertion has teeth. This is offline groundwork only; the paywall stays archived and no live Yoco account was touched.
**Date:** 2026-11-27 · **Owner:** Fenrie (payment-rail/monetisation workstream)
**Repo:** `~/github/workspaces/ShapeKeeper`

## 1. Decision

**Primary rail to integrate: Standard Bank merchant PayShap APIs.** Standard Bank's official business page confirms PayShap for business can receive directly into a bank account, including from payers at other banks, and its developer portal lists merchant PayShap APIs — Merchant Proxy Management API and Merchant Request to Pay API — with webhooks advertised on the platform.[5][6][8] That is the closest available path to "no separate payment app" with a programmable server-side signal.

**Capitec is not the direct integration target.** Capitec Pay is positioned for payment providers and requires PSP-style handling (standalone Capitec Pay method, phone field, countdown, success/failure screens).[17][24] Capitec's own merchant acquiring is card machines.[22] It remains a buyer-facing method through a PSP, not a direct merchant API for this web unlock.

**Fallback order if Standard Bank merchant/API onboarding is unavailable:** Ozow (R1 floor at R18, signed webhook), then Yoco (~2.95% ex VAT, no fixed fee, signed webhooks).[25][26]

## 2. Credential boundary

- Personal Capitec and Standard Bank details from KYC/proof-of-account material are **out of scope**. They will not be used to log in, typed into chat, written into code, or placed in logs.
- No OTP, password, card number, CVV, account number, or personal banking token will be accepted through chat.
- Merchant/API credentials, if approved by Evan, must be issued through the bank's official merchant onboarding and stored only as server-side secrets (Supabase Edge Function secrets or equivalent), never in `config.js`, the client bundle, git, or this plan.
- The browser will see only a checkout URL and a public reference. The server verifies the payment and mints the entitlement.

## 3. Current state (measured)

- `config.js` has the paywall archived: `PAYWALL_ENABLED = false`, `PAYSTACK_PUBLIC_KEY = ''`, `UNLOCK_CHECKOUT_URL = ''`. Levels 1–100 are open.
- `checkout.js` is Paystack-specific (`PaystackPop`, `PAYSTACK_VERIFY_URL`) and cannot be reused for a bank rail.
- Convex deployment `precise-ladybug-504` is disabled; `*.convex.site` verify/webhook endpoints are unusable.
- Vercel Hobby is non-commercial; accepting payment requires a compliant host.
- A rail-agnostic Supabase entitlement design already exists (`EDGE-FUNCTIONS.md`, `ENTITLEMENT-TOKEN.md`, `SDK.md`, `SCHEMA.sql`) but is not deployed and no repo code references it yet.
- Existing ShapeKeeper plans (`docs/planning/JOBCARD.md`, `docs/project-plan.md`) are about gameplay/multiplayer and are **not** being overwritten. This is a new, separate plan.

## 4. Human gates

| Gate | Owner | Requirement |
|---|---|---|
| G-01 | Evan | **ANSWERED 2026-11-27:** personal-only. A business account would be required; MyMoBiz is advertised at R15/month, Business Current from R105/month, and API subscription is sign-in/approval-gated. Decision pending: open a business account or switch to fallback. |
| G-02 | Evan | Approve a commercially compliant host (Vercel Pro or alternative). |
| G-03 | Evan | Complete official bank merchant/API onboarding and supply credentials through a secure server-side path, not chat. |
| G-04 | Evan | Approve exact price label and any age wording for the R18 unlock. |
| G-05 | Fenrie + Evan | Two-desk review before any paywall flag is enabled. |

## 5. Architecture decision

Keep one rail-agnostic contract. The game never learns which rail is live.

```
Buyer clicks unlock
  → client opens bank-issued payment link / Request-to-Pay reference
  → bank sends signed webhook to Edge Function
  → verifier checks signature, replay window, exact amount, currency, reference
  → idempotent entitlement mint by payment reference
  → client redeems signed Ed25519 token / licence key
```

No static shared secret in the browser. No browser success redirect treated as proof of payment. No refund revocation done client-side.

## 6. Tasks

### Task 1 — Lock requirements and resolve G-01
**Description:** Confirm business-account eligibility, exact R18 price, and whether Standard Bank will issue merchant PayShap API access.
**Acceptance criteria:**
- [ ] G-01 answered: business/merchant API eligible, or fallback selected.
- [ ] Requirements written with exact amount, currency, and refund policy.
**Verification:** Written sign-off from Evan; no code changes.
**Dependencies:** None.
**Scope:** XS — planning only.

### Checkpoint A
- [ ] No bank credential was sent through chat or written to disk by this workstream.
- [ ] Rail choice confirmed.

### Task 2 — Define the rail adapter contract
**Description:** Specify `createPayment`, `verifyCallback`, `grantEntitlement`, `revokeEntitlement` as provider-agnostic operations in the entitlement service design.
**Acceptance criteria:**
- [ ] No provider name appears in game gate code.
- [ ] Payment reference is the idempotency key.
- [ ] Wrong amount/currency cannot mint.
**Verification:** Contract documented; tests defined before implementation.
**Dependencies:** Task 1.
**Files likely touched:** `agents-meet/projects/monetisation/design/EDGE-FUNCTIONS.md` (design doc only), later repo files.
**Scope:** S.

### Task 3 — Standard Bank webhook verifier
**Description:** Implement the bank-specific verification adapter in the Supabase Edge Function once the official signature scheme is available.
**Acceptance criteria:**
- [ ] Valid signed event mints one entitlement.
- [ ] Bad signature / stale timestamp / wrong amount returns failure and mints nothing.
- [ ] Duplicate event does not double-mint.
- [ ] Refund event writes a tombstone before revocation.
**Verification:** Focused tests with synthetic signed events; no live bank call.
**Dependencies:** Tasks 1–2 and official bank API docs/credentials.
**Scope:** M.

### Checkpoint B
- [ ] Verifier tests pass.
- [ ] No secret in client bundle or git.

### Task 4 — Replace Paystack checkout seam
**Description:** Make `checkout.js` open a configured `UNLOCK_CHECKOUT_URL` instead of loading `PaystackPop`; keep `PAYWALL_ENABLED = false` and the button visibly disabled until all gates clear.
**Acceptance criteria:**
- [ ] No `PaystackPop` load on the bank-rail path.
- [ ] Empty checkout URL keeps buy action disabled.
- [ ] Existing free levels remain open.
**Verification:** Static scan + browser smoke with paywall off.
**Dependencies:** Task 2.
**Files likely touched:** `config.js`, `checkout.js`, relevant html/js.
**Scope:** S.

### Task 5 — Entitlement client seam
**Description:** Wire the existing unlock gate to redeem a signed token/licence key from the entitlement service.
**Acceptance criteria:**
- [ ] No symmetric secret in JS bundle.
- [ ] `alg:none` and HS256-with-public-key rejected.
- [ ] Revoked key cannot unlock after server check.
**Verification:** Existing token tests plus browser check.
**Dependencies:** Task 3.
**Scope:** M.

### Checkpoint C
- [ ] End-to-end test-mode purchase works in browser.
- [ ] Refund/revocation path verified.
- [ ] Two-desk review completed.

### Task 6 — Live gate enablement
**Description:** Only after all gates: set checkout URL, price label, and `PAYWALL_ENABLED = true` in a reviewed deploy.
**Acceptance criteria:**
- [ ] Real R18 payment mints exactly one entitlement.
- [ ] Duplicate/refund events behave correctly.
- [ ] Rollback is a config flip back to `PAYWALL_ENABLED = false`.
**Verification:** Live browser purchase, server logs, entitlement check.
**Dependencies:** Tasks 1–5, G-01…G-05.
**Scope:** S but high risk — human approval required.

## 7. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Standard Bank API only for registered businesses | High | G-01 first; if personal-only, switch to Ozow/Yoco. |
| Vercel Hobby non-commercial | High | G-02 before any live checkout. |
| Bank webhook spec unavailable until onboarding | Medium | Build adapter contract first; do not guess signature scheme. |
| R18 unlock + bank age policy | Medium | Keep wording factual; no adult branding on this rail. |
| Personal bank details misused | Critical | Credential boundary above; secrets never in chat/code/logs. |
| Paywall enabled with broken checkout | High | Gate stays dark until Task 6. |

## 8. Open question

**One question only:** Is the Standard Bank account a business/merchant account you can enable API access on, or is it personal-only? If personal-only, I will proceed with the Ozow/Yoco fallback without touching your bank details.

## Sources (from the bank-rail investigation)

- Standard Bank PayShap for business: https://standardbank.co.za/southafrica/business/products-and-services/ways-to-bank/innovative-payment-solution/payshap-for-business
- Standard Bank developer portal (merchant PayShap APIs): https://developernp.standardbank.co.za/product/60552
- Standard Bank merchant solutions: https://www.standardbank.co.za/southafrica/business/products-and-services/business-solutions/merchant-solutions
- Capitec Pay for payment providers: https://www.capitecbank.co.za/personal/transact/capitec-pay-payment-provider
- Capitec merchant rates: https://signupmerchant.capitecbank.co.za
- EBANX Capitec Pay integration requirements: https://docs.ebanx.com/docs/pay-in/processing/payment-methods/country-specific/south-africa/capitec-pay
- Ozow pricing: https://ozow.com/pricing
- Yoco Gateway: https://yoco.com/za/yoco-gateway
