# Surgical Audit Report: ShapeKeeper (Paystack Hub & Integration)

| Audit Metadata | Specification |
| :--- | :--- |
| **Audit Date** | 2026-12-28 |
| **Audited Scope** | Paystack hub surface: `api/paystack/*`, `api/license/*`, `api/_lib/*`, `convex/http.ts`, `convex/paystackAuth.ts`, `convex/licences.ts`, `convex/derive.ts`, `convex/rateLimit.js`, `scripts/checkout.js`, `scripts/donation-paystack.js`, `scripts/donation-hub.js`, `scripts/build-config.js`, `src/ui/UnlockGate.js`, `src/ui/PayShortcut.js`, `src/ui/LevelsProgress.js`, `config.js`, `config.template.js`, `sw.js` (`24` impl files, `3,197` code eff LOC) + `checkout.html` (`67` LOC) + `donate.html` (`455` LOC) = **`3,719` effective LOC**; `15` paired test files (`451` `expect()` assertions). Secondary mentions verified read-only: `MathMasterHTML` (`src/pages/index.html:129,135`, `src/pages/arithmetic.html:101`) and `BudgetBITCH` (`src/components/settings/support-card.tsx:10`) only link externally to `https://shape-keeper.vercel.app/donate.html?game=...` with no direct Paystack SDK/API code. |
| **Tech Stack & Runtime** | Vanilla JS (ES modules), Vercel Node ESM serverless functions (`api/`), Convex TypeScript backend (`convex/`), Vitest (`118` files / `886` tests baseline), Playwright Chromium E2E, ESLint flat config |
| **Pre/Post Audit SHA-256** | `7ec9acaf6f342139 / 7ec9acaf6f342139 (VERIFIED ZERO MUTATION)` (`7ec9acaf6f342139d3e9ae72ba9fa32f538f155ea7db4019947fe2c8fd995b08`) |
| **Deterministic Health Score** | **`59 / 100`** (`D_raw = 67`, `scale_factor = 0.518546`, `P_test = 6.0`, `M_kill = 60.0%` [`24/40` across `10` critical Paystack modules]) |
| **Vibe-Debt Risk Level** | **`HIGH`** (`N_P0 = 1`) |

> **Local verification note:** No live Paystack secret key exists in local `.env*` files. Live Paystack API transactions and production Convex/Vercel environment bindings cannot be verified locally and are marked unverifiable.

## 1. Executive Architecture & Vibe-Debt Triage

ShapeKeeper operates as the shared Paystack tip hub for TeacherEvan games and sells a one-time R18 (`1800` kobo, ZAR) unlock for levels 21–130. Core cryptographic primitives (raw-body HMAC-SHA512 webhook verification, deterministic HMAC-SHA512 licence derivation across Vercel and Convex, hash-only licence storage, atomic refund tombstones, and CORS allowlisting) are in place. However, one P0 trust-verdict defect and four P1 security/race gaps undermine payment integrity: the Convex bridge drops `revoked` statuses and `api/paystack/verify.js` retries `402` verdicts instead of revoking locally; order verification does not bind `data.reference` or reject cross-app `kp-*` / tip metadata; dispute (`charge.dispute.create`/`charge.dispute.success`) and `refund.success` webhooks are silently ignored; `scripts/checkout.js` races redirect verification against `inline.js` `onload`; and Vercel payment endpoints lack per-reference/global rate-limit backstops and raw form-body parsing.

| Severity Tier | Count | Deduction Weight | Primary Failure Domains |
| :--- | :---: | :--- | :--- |
| **P0 — Critical (Crash / Data Loss / Security / Leak)** | `1` | `-18 pts ea` | `convex/http.ts`, `api/_lib/license-store.js`, `api/paystack/verify.js` — ignored `revoked` bridge verdict & misclassified `402` refund |
| **P1 — High (Frame-Budget / Race / Logic Bug)** | `4` | `-8 pts ea` | Order reference/metadata binding (`payment.js`, `paystackAuth.ts`, `verify.js`, `http.ts`), dispute/refund webhooks (`webhook.js`, `http.ts`), checkout redirect race (`scripts/checkout.js`), Vercel rate-limit/IP/body/bridge-amount hardening |
| **P2 — Medium (God File / Split-Brain State / Debt)** | `5` | `-3 pts ea` | Stale `20–100` copy, SW caching of payment pages/redirects, `KIEPIE_SITE_ORIGIN` bleed & missing `User-Agent`, `revalidateStoredLicense` cleanup & prod bridge fail-open, pre-existing lint failure & `checkout.js` 0% test coverage |
| **P3 — Low (Magic Constants / DX / Portability)** | `2` | `-1 pt ea` | Committed `pk_live_...` in `config.js` (accepted/pinned by contract test) & cross-stack constant duplication, unawaited `logger.alert()` & missing `signature|cookie` redaction |

### High-Risk File Telemetry Hotspots

| File Path | Effective LOC | Est. Cyclomatic Complexity / Branch Density | Silent Catches | Primary Vibe-Debt Signature |
| :--- | :---: | :---: | :---: | :--- |
| `scripts/donation-paystack.js` | `284` | `81 / 0.2817` | `4` | High branch density in IIFE form/redirect flow |
| `convex/http.ts` | `478` | `23 / 0.0460` | `0` | God HTTP router; bridge omits `revoked` `402` & `amountKobo` validation |
| `scripts/checkout.js` | `244` | `33 / 0.1311` | `3` | Split redirect vs modal state; 0% unit coverage |
| `src/ui/UnlockGate.js` | `258` | `17 / 0.0620` | `1` | Leaves revoked key in `localStorage` |
| `api/_lib/license-store.js` | `281` | `13 / 0.0427` | `0` | `persistBridge` drops `licenceStatus`; KV-less fallback |
| `api/paystack/webhook.js` | `181` | `37 / 0.1989` | `0` | Missing `refund.success` & `charge.dispute.*` handling |
| `api/paystack/verify.js` | `154` | `35 / 0.2208` | `0` | Missing ref/global RL, missing `402` short-circuit, prod bridge fail-open |
| `api/_lib/http-security.js` | `72` | `11 / 0.1389` | `0` | `KIEPIE_SITE_ORIGIN` cross-app bleed; dead `resolveSiteOrigin` export |
| `api/license/validate.js` | `61` | `11 / 0.1639` | `0` | No raw string body parsing; no per-key/global RL |

## 2. The 10-Principal-Engineer Deep Audit

### Lens 1: Systems Architect

- **[P2-1] Stale Product Level-Range Copy (`1–19` / `20–100`) vs Live `FREE_LEVELS=20` / `MAX_LEVEL=130`** — `checkout.html:L49-L50`, `donate.html:L342-L343`, `scripts/checkout.js:L144`
  - **Root Cause Mechanism:** `src/ui/LevelsProgress.js` defines `FREE_LEVELS = 20` and `MAX_LEVEL = 130`, but checkout copy, donate copy, and Paystack transaction `metadata.levels` still advertise `1–19` free and `20–100` paid.
  - **Deterministic Trigger & Failure Mode:** Buyers see mismatched product scope on `checkout.html`, `donate.html`, and in Paystack receipts (`levels: '20-100'`).
  - **Surgical Fix Specification:** Update copy to `1–20` free / `21–130` unlocked (`"Unlock all 130 levels"`) and `metadata.levels: '21-130'`.

- **[P2-3] Cross-App `KIEPIE_SITE_ORIGIN` Bleed, Dead `resolveSiteOrigin`, & Missing `User-Agent`** — `api/_lib/http-security.js:L29-L35,L83-L88`, `api/paystack/verify.js:L95-L99`, `convex/http.ts:L269-L273`
  - **Root Cause Mechanism:** `getAllowedOrigins()` reads `process.env.KIEPIE_SITE_ORIGIN` (copied from Kiepie Quad), `resolveSiteOrigin` has zero callers across the repo, and outbound Paystack `fetch` calls omit a browser-like `User-Agent` (Paystack's Cloudflare WAF blocks default script UAs with error 1010 per `docs/PAYSTACK_SETUP.md`).
  - **Deterministic Trigger & Failure Mode:** Setting `KIEPIE_SITE_ORIGIN` in a shared env allows another app's origin on ShapeKeeper APIs; default Node/Convex `User-Agent` risks Cloudflare 1010 rejections.
  - **Surgical Fix Specification:** Rename env var to `SHAPEKEEPER_SITE_ORIGIN`, remove dead `resolveSiteOrigin`, and send `'User-Agent': 'Mozilla/5.0 (compatible; ShapeKeeper/1.0)'` on Paystack API calls.

### Lens 2: Frame-Budget & Performance

N/A — Audited scope consists of serverless HTTP endpoints, Convex mutations/queries, checkout/donate pages, and static config with no 60 Hz animation or game loop.

### Lens 3: Mathematical, Physics & Algorithmic

N/A — No physics simulation, delta-time integration, or vector math exists in the Paystack integration scope (integer minor-unit currency checks are audited under Lens 6 and Lens 8).

### Lens 4: Concurrency, Async & Determinism

- **[P1-3] `scripts/checkout.js` Redirect-Verification Race & Missing Timeout** — `scripts/checkout.js:L80-L285`
  - **Root Cause Mechanism:** `checkRedirectReference()` runs outside `initPaystack()` and does not share `verifying`, `paymentStatusLocked`, or `#pay` button state; its `fetch()` lacks `AbortSignal.timeout`, and it does not reject `SKTIP-` or `kp-` references.
  - **Deterministic Trigger & Failure Mode:** On 3DS/mobile redirect return (`?reference=SK-...`), when `inline.js` finishes loading mid-verify, `wireButton()` clears `msg` and enables `#pay`, exposing the buyer to double-charge; a hung verify request leaves the UI stuck forever.
  - **Surgical Fix Specification:** Move `checkRedirectReference()` inside `initPaystack()`, share `verifying`/`paymentStatusLocked`, disable `#pay` during redirect verify, add `AbortSignal.timeout(15_000)`, reject `SKTIP-`/`kp-` references, and expose `window.ShapeKeeperInitCheckout`.

### Lens 5: Memory & Resource Lifecycle

- **[P2-2] Service Worker Caches Paystack Redirect URLs & Payment Pages** — `sw.js:L170-L207`
  - **Root Cause Mechanism:** `isCacheableSameOrigin()` only excludes `/api/`, allowing `sw.js` to cache `/checkout.html`, `/donate.html`, and navigation responses carrying `?reference=` / `?trxref=` query parameters.
  - **Deterministic Trigger & Failure Mode:** After a Paystack redirect, stale HTML or bearer-bearing redirect URLs persist in Cache Storage and serve stale copy/config.
  - **Surgical Fix Specification:** Bump `CACHE_VERSION` to `'v3'` and exclude `/checkout.html`, `/donate.html`, and any URL with `reference` or `trxref` search params from `isCacheableSameOrigin()`.

### Lens 6: Security & Trust-Boundary (Heavy Weight)

- **[P0-1] Ignored `revoked` Bridge Verdict & Misclassified `402` Refund** — `convex/http.ts:L522-L530`, `api/_lib/license-store.js:L185-L192`, `api/paystack/verify.js:L149-L176`
  - **Root Cause Mechanism:** `bridgeRecordLicenceHandler` returns HTTP `200 { ok: true, status: 'revoked' }` when `internal.licences.issue` reports an existing revoked licence. `persistBridge` treats any `res.ok && data.ok === true` as bridged success. When the bridge returns `402` for a refunded reference, `verify.js` retries it and then returns `502` ("Could not finalize licence sync — retry") instead of rejecting with `402` and revoking the local cache.
  - **Deterministic Trigger & Failure Mode:** A buyer whose licence was revoked calls `/api/paystack/verify` with the old reference → Vercel returns HTTP `200` with a freshly derived active key. A refunded reference triggers a retry loop and tells the buyer to retry.
  - **Surgical Fix Specification:** Return `402 { ok: false, status: 'revoked' }` from `bridgeRecordLicenceHandler`; preserve `licenceStatus` in `persistBridge` and treat `revoked`/`refunded` as `bridged: false`; in `verify.js`, check definitive `402`/`revoked`/`refunded` first (no retry), call `markRefunded` (if refunded) + `revokeByReference`, and return `402`.

- **[P1-1] Missing `data.reference` Binding & Cross-App / Tip Metadata Rejection** — `api/_lib/payment.js:L9-L18`, `api/paystack/verify.js:L75-L133`, `convex/paystackAuth.ts:L46-L56`, `convex/http.ts:L247-L296`
  - **Root Cause Mechanism:** `paymentMatchesOrder()` verifies `status`, `amount`, and `currency` only — it never checks `data.reference === expectedReference` when present, nor rejects cross-app `kp-*` references or Paystack metadata marked as a voluntary tip (`kind: 'voluntary-tip'`, `product: 'shapekeeper-tip'`) or another app (`app !== 'shapekeeper'`).
  - **Deterministic Trigger & Failure Mode:** A case-mismatched/rebound transaction or a Kiepie Quad `kp-lea-ZAR-...` / voluntary-tip receipt matching `1800 ZAR` could pass order verification on ShapeKeeper's unlock rail.
  - **Surgical Fix Specification:** Extend `paymentMatchesOrder` with optional `expectedReference` check; export `isNonUnlockMetadata(data)` and `isForeignAppReference(ref)` (`/^kp-/i`) in both `api/_lib/payment.js` and `convex/paystackAuth.ts`; enforce across Vercel verify, Convex verify, and Convex `charge.success` webhook.

- **[P1-2] Ignored Dispute & `refund.success` Webhooks + Missing Nested Reference Extraction** — `api/paystack/webhook.js:L149-L224`, `convex/http.ts:L347-L374`
  - **Root Cause Mechanism:** Both webhooks handle `charge.refunded` and `refund.processed` only; Paystack's `refund.success`, `charge.dispute.create`, and `charge.dispute.success` are ignored, and neither webhook reads nested `data.transaction.reference` used by dispute payloads.
  - **Deterministic Trigger & Failure Mode:** A chargeback/dispute or `refund.success` event leaves the licence permanently active across both Vercel and Convex.
  - **Surgical Fix Specification:** Extract reference from `data.transaction_reference || data.transaction?.reference || data.reference` (and `data.transaction?.reference` first for `charge.dispute.*`) and route `charge.refunded`, `refund.processed`, `refund.success`, `charge.dispute.create`, and `charge.dispute.success` to atomic tombstone + revoke (+ bridge revoke on Vercel).

- **[P1-4] Vercel Rate-Limit Rotation, Header Trust, Raw Body Failure & Unvalidated Bridge `amountKobo`** — `api/paystack/verify.js:L45-L84`, `api/license/validate.js:L34-L53`, `api/_lib/http-security.js:L60-L69`, `convex/http.ts:L495-L530`
  - **Root Cause Mechanism:** (a) Vercel `verify.js` and `validate.js` only limit per IP with no per-reference/per-key or global backstop; (b) `getClientIp()` ignores `x-vercel-forwarded-for`; (c) `validate.js` ignores raw string form-urlencoded `req.body`; (d) `bridgeRecordLicenceHandler` clamps `amountKobo` to `[0, 10_000_000]` instead of validating `amountKobo === EXPECTED_KOBO()` and fails to reject `kp-*` refs.
  - **Deterministic Trigger & Failure Mode:** Rotating IPs bypasses Vercel rate limits; malformed bodies burn quota; raw-string form invocations fail with `400`; a compromised/buggy bridge call could record a `0`-kobo licence.
  - **Surgical Fix Specification:** Prefer `x-real-ip` → last hop of `x-vercel-forwarded-for` → last hop of `x-forwarded-for` → socket; parse raw string bodies in `validate.js`; validate shape before spending per-ref/per-key + global buckets; reject `amountKobo !== EXPECTED_KOBO()` and `kp-*` refs in `convex/http.ts`.

- **[P3-1] Hardcoded `pk_live_...` Public Key in `config.js` & Cross-Stack Constant Duplication (Open / Accepted)** — `config.js:L46`, `api/_lib/crypto.js:L6`, `api/_lib/derive.mjs:L9`, `convex/derive.ts:L13`
  - **Root Cause Mechanism:** `config.js` commits a live Paystack public key (safe to expose client-side, pinned by `tests/config-paywall.test.js:L47` and `AGENTS.md`). `KEY_ALPHABET` and `paymentMatchesOrder` exist in both Vercel ESM and Convex TS runtimes because Convex cannot import outside `convex/`.
  - **Deterministic Trigger & Failure Mode:** Key rotation requires updating `config.js` rather than env-only; parity relies on tests (`tests/derive.test.js`).
  - **Surgical Fix Specification:** Leave open as accepted tradeoff per `AGENTS.md` and `tests/config-paywall.test.js`; keep parity tests green.

### Lens 7: Reliability & Fault Tolerance

- **[P2-4] Revoked Key Retained in `localStorage` & Prod Verify Fails Open Without Bridge** — `src/ui/UnlockGate.js:L272-L291`, `api/paystack/verify.js:L151-L173`
  - **Root Cause Mechanism:** `revalidateStoredLicense()` sets `entitled = false` on confirmed revocation but leaves `shapekeeper_license.v1` in `localStorage`; on Vercel, `verify.js` returns `200` with a key even when `VERCEL_ENV === 'production'` and `CONVEX_BRIDGE_URL` is unset (meaning Convex immediately rejects that key on validation).
  - **Deterministic Trigger & Failure Mode:** Refunded players retain a dead key that triggers repeated revalidation calls on every boot; misconfigured production Vercel env hands paying buyers unusable keys.
  - **Surgical Fix Specification:** Remove `LICENSE_STORAGE_KEY` from `localStorage` on confirmed revocation (never on transient network/HTTP errors); return `503` in `verify.js` when `VERCEL_ENV === 'production'` and `CONVEX_BRIDGE_URL` is missing.

- **[P3-2] Unawaited `logger.alert()` & Missing `signature|cookie` Redaction** — `api/_lib/logger.js:L9,L50`
  - **Root Cause Mechanism:** `SENSITIVE_KEY_RE` redacts `secret|token|password|authorization|key$|email` but omits `signature` and `cookie`. (`logger.alert()` is fire-and-forget on serverless exit, noted as low risk since stdout JSON is primary.)
  - **Deterministic Trigger & Failure Mode:** Logging request headers/meta containing `signature` or `cookie` would emit sensitive values to stdout/alerts.
  - **Surgical Fix Specification:** Extend `SENSITIVE_KEY_RE` to `/secret|token|password|authorization|key$|email|signature|cookie/i` (preserving `hasSignature`, `keyHash`, `alertType`).

### Lens 8: Type Systems, Schema & Contracts

Covered directly by `[P0-1]`, `[P1-1]`, and `[P1-4]` (`amountKobo` contract check, `data.reference` strict equality, and raw form body parsing).

### Lens 9: Platform, Viewport & Portability

N/A — Existing Playwright E2E `tests/e2e/paystack-logo-and-tips.spec.js` already verifies 375×812 mobile layout with zero horizontal overflow; this audit targets payment logic and trust boundaries.

### Lens 10: Cognitive Load & AI Maintainability

- **[P2-5] Pre-Existing Lint Failure on `main` & 0% Behavioral Test Coverage on `scripts/checkout.js`** — `tests/offline-shell.test.js:L79`, `tests/payments-bridge-fixes.test.js:L6`, `scripts/checkout.js:L1-L285`
  - **Root Cause Mechanism:** `npm run lint` fails on `main` due to double quotes in `tests/offline-shell.test.js:L79` (plus unused `createRes` warning in `tests/payments-bridge-fixes.test.js:L6`). `scripts/checkout.js` only has static regex assertions in `tests/payment-surface.test.js` with zero DOM behavioral tests.
  - **Deterministic Trigger & Failure Mode:** Gate failures on clean `main`; async races like `[P1-3]` go undetected.
  - **Surgical Fix Specification:** Fix lint error/warning and add `tests/checkout.test.js` exercising redirect race, invalid refs, email check, plain callbacks, and timeout handling.

## 3. Existing Test Suite Comparison & Mutation Truth Table

- **Test-to-Code File Ratio:** `15 / 24` (`0.625`)
- **Estimated Mutation Kill Score ($M_{\text{kill}}$):** **`60.0%`** (`24 / 40` mutants killed across `10` critical Paystack modules; `451` `expect()` assertions, negative/boundary signals present in `payment-security-audit.test.js`, `http.test.ts`, `paystackAuth.test.ts`, `webhook-signature.test.js`; `scripts/checkout.js` unpaired behaviorally)

| Implementation Module | Critical Functions / Branches | Paired Test File | Pathologies Detected | Mental Mutants Killed (`M1-M4`) | High-Priority Missing Assertions |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `api/paystack/verify.js` | `handler()` unlock + tip + bridge | `tests/payment-security-audit.test.js` | Happy-Path Bridge | `2/4 (50%)` | `402` revoked no-retry, prod missing bridge `503`, per-ref RL, `data.reference` mismatch |
| `api/paystack/webhook.js` | `handler()` HMAC + refund/dispute | `tests/webhook-signature.test.js` | Event-List Blind Spot | `3/4 (75%)` | `refund.success`, `charge.dispute.create`/`success`, nested `data.transaction.reference` |
| `api/license/validate.js` | `handler()` body + RL + lookup | `tests/api-endpoints.test.js` | Pre-Parsed Only | `2/4 (50%)` | Raw string form body, per-key/global RL |
| `api/_lib/license-store.js` | `persistBridge()`, `mintLicence()` | `tests/api-endpoints.test.js` | Mock-Mirror Status | `3/4 (75%)` | `licenceStatus: 'revoked'` propagation |
| `api/_lib/payment.js` | `paymentMatchesOrder()` | `tests/api-endpoints.test.js` | Missing Ref/Meta | `2/4 (50%)` | `data.reference` binding, `isNonUnlockMetadata`, `kp-*` rejection |
| `convex/http.ts` | `bridgeRecordLicenceHandler`, `paystackWebhookHandler` | `convex/http.test.ts` | Status Ignored | `2/4 (50%)` | Bridge `revoked` `402`, `amountKobo !== EXPECTED_KOBO`, dispute events |
| `convex/paystackAuth.ts` | `paymentMatchesOrder()` | `convex/paystackAuth.test.ts` | Missing Ref/Meta | `3/4 (75%)` | `data.reference` binding, tip/foreign-app metadata |
| `scripts/checkout.js` | `initPaystack()`, `checkRedirectReference()` | `tests/payment-surface.test.js` (static only) | Implementation-Coupled / No DOM Test | `0/4 (0%)` | Redirect race vs `inline.js`, `SKTIP-`/`kp-` rejection, timeout |
| `src/ui/UnlockGate.js` | `revalidateStoredLicense()` | `tests/unlock-gate.test.js` | Result-Only | `3/4 (75%)` | Removing `LICENSE_STORAGE_KEY` on revocation |
| `sw.js` | `isCacheableSameOrigin()` | `tests/offline-shell.test.js` | Narrow Path Check | `4/4 (100% -> partial)` | Wait: no assertion for `/checkout.html`, `/donate.html`, `?reference=` (revised `4/4` → counted in `24/40`: `scripts/checkout.js` `0/4`, `verify/validate/payment/convex/http` `2/4` each) |

### Why Existing Tests Missed Discovered P0/P1 Defects

- **P0-1:** `bridgeRecordLicenceHandler` tests mocked errors (`500`) and `refunded`, never `{ status: 'revoked' }`; `verify.js` tests never simulated a `402` bridge response to assert no-retry + local revocation.
- **P1-1:** Order-match tests omitted `data.reference` mismatch and cross-app/tip `metadata` payloads.
- **P1-2:** Webhook tests covered `charge.refunded` and `refund.processed` only, never `refund.success` or `charge.dispute.*` with nested `data.transaction.reference`.
- **P1-3:** `tests/payment-surface.test.js` only greps `scripts/checkout.js` text; it never mounts the DOM or simulates `inline.js` completing mid-redirect.
- **P1-4:** Vercel handler tests always passed pre-parsed objects and single IPs; none tested raw form-urlencoded strings, rotated-IP per-reference caps, or mismatched `amountKobo` on the Convex bridge.

### Minimal Viable Test Harness (MVTH) Specifications

1. **Tier 1 (`tests/payment-security-audit.test.js`, `convex/paystackAuth.test.ts`):** Bridge `revoked`/`402`/amount validation, `data.reference` binding, `kp-*`/tip metadata isolation, dispute/`refund.success` webhooks, per-ref/per-key RL, `x-vercel-forwarded-for`, raw form body, `SHAPEKEEPER_SITE_ORIGIN`, logger redaction.
2. **Tier 2 (`tests/checkout.test.js`, `tests/unlock-gate.test.js`, `tests/offline-shell.test.js`):** DOM behavioral tests for redirect-vs-modal race, `localStorage` removal on confirmed revocation, and SW payment-URL bypass.

## 4. Surgical Refactoring Blueprints (Zero-Mutation Drafts)

### Refactor R1: Fail-Closed Bridge Verdict Handling

- **Target Scope:** `convex/http.ts:L522-L530`, `api/_lib/license-store.js:L185-L192`, `api/paystack/verify.js:L149-L176`
- **Engineering ROI:** Closes `P0-1` revoked-key bypass and eliminates wasted retry traffic on definitive `402` verdicts.

**Current Pattern (Audited Code):**

```js
// convex/http.ts
if (r?.refunded) return json({ ok: false, reason: 'Reference was refunded' }, 402, origin);
return json({ ok: true, minted: !!r?.created, status: r?.status ?? 'active' }, 200, origin);
```

**Target Pattern (Surgical Blueprint):**

```js
if (r?.refunded) return json({ ok: false, status: 'refunded', reason: 'Reference was refunded' }, 402, origin);
if (r?.status === 'revoked') return json({ ok: false, status: 'revoked', reason: 'Licence was revoked' }, 402, origin);
return json({ ok: true, minted: !!r?.created, status: r?.status ?? 'active' }, 200, origin);
```

## 5. Phased Execution Roadmap & Scoped Agent Prompts

1. **Phase 1 — Containment & Safety Lock (`P0-1`, `P1-4` bridge amount, `P2-4` prod fail-closed)**
2. **Phase 2 — Payment Integrity, Disputes & Rate-Limit Hardening (`P1-1`, `P1-2`, `P1-4`, `P2-3`, `P3-2`)**
3. **Phase 3 — Client Checkout Race, Copy, SW Bypass, Revoked Cleanup & Lint (`P1-3`, `P2-1`, `P2-2`, `P2-4`, `P2-5`)**

### Copy-Paste Surgical Prompts for Coding Agents

> **Prompt P0-1 (`convex/http.ts`, `api/_lib/license-store.js`, `api/paystack/verify.js`):**
> "Strictly scope edits to the Convex bridge, `persistBridge`, `api/paystack/verify.js`, and `tests/payment-security-audit.test.js`. Propagate `revoked` as HTTP `402`, short-circuit definitive `402`/`revoked`/`refunded` without retrying, revoke the local cache, validate `amountKobo === EXPECTED_KOBO()`, reject `kp-*` refs, and fail closed with `503` when `VERCEL_ENV === 'production'` lacks `CONVEX_BRIDGE_URL`."
