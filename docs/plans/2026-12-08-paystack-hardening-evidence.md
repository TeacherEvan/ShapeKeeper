# Paystack Tips, Logo Link & Navigator Skill — Second-Pass Hardening Evidence (2026-12-08)

## Concrete Gaps Found & Fixed

1. **Convex + Vercel `SKTIP-` tip-vs-unlock isolation (`convex/http.ts`, `api/paystack/verify.js`, `api/paystack/webhook.js`)**
   - Added `TIP_REF_PREFIX = /^SKTIP-/i` guards in Convex `verifyPaymentHandler`, `paystackWebhookHandler` (`charge.success`, `charge.refunded`, `refund.processed`), and `bridgeRecordLicenceHandler` / `bridgeRevokeLicenceHandler`.
   - Added `SKTIP-` skip in Vercel `api/paystack/webhook.js` on `charge.refunded` / `refund.processed` so refunding a voluntary tip never writes a licence tombstone or triggers a Convex bridge revoke.
   - Expanded `ALLOWED_TIP_KOBO` to `[1000, 2000, 5000, 10000, 20000]` (R10–R200) and supported redirect returns (`kind: 'tip'` without client `amountKobo`) while constraining verified Paystack amounts strictly to `ALLOWED_TIP_KOBO`.
2. **`[SENSITIVE]` placeholder secret defense (`api/paystack/verify.js`, `api/paystack/webhook.js`, `convex/http.ts`)**
   - Explicitly reject `[SENSITIVE]` / `SENSITIVE` env placeholders (`503` on Vercel verify/webhook and Convex verify/bridge; `401` on forged Convex webhook HMAC signed with `[SENSITIVE]`).
3. **Mobile/3DS redirect return + status-clobber race (`scripts/donation-paystack.js`, `donate.html`)**
   - Added `shapekeeper_pending_tip` persistence in `sessionStorage` and `checkRedirectTipReference()` with `history.replaceState` URL scrubbing.
   - Fixed a status race where loading or failing `https://js.paystack.co/v1/inline.js` overwrote `"Verifying tip…"` / `"Tip received (R…)"` during a redirect return (`tipStatusLocked` + `verifyingTip` + `aria-busy`).
   - Added safe fallback to `/api/paystack/verify` when `window.PAYSTACK_VERIFY_URL` points to a Convex unlock endpoint (`*.convex.site`) while still failing closed on untrusted origins.
   - Added R200 tier, 2-column `.paystack-fields` layout, `aria-live="polite"` on status regions, symmetrical headings/labels, and updated `scripts/donation-paypal.js` `503` fallback to direct users to both Paystack (ZAR) and Wise.
4. **In-app unlock stale logo/shortcut bug (`src/ui/UnlockGate.js`, `welcome.js`, `styles/cosmic-identity.css`)**
   - Previously, unlocking levels inside `UnlockGate` (or returning to `#mainMenuScreen`) left `#payShortcutUnlock` visible and `#brandPlateLink` pointing to `/checkout.html` until a full page reload.
   - `UnlockGate.js` now dispatches `shapekeeper:entitlementChanged`, and `welcome.js` refreshes `initializePayShortcut()` both on `shapekeeper:entitlementChanged` and on returning to `mainMenuScreen`.
   - Added reduced-motion-safe hover feedback on `.brand-plate-link:hover .brand-plate`.
5. **Real browser E2E suite (`tests/e2e/paystack-logo-and-tips.spec.js`)**
   - Fixed `STORAGE_KEY` (`shapekeeper_levels_progress.v1`) and Playwright LIFO route registration order after `gotoApp(page)`.
   - Verifies center-pixel hit-testing on `#mainMenuScreen .brand-plate`, checkout vs donate routing, live in-app entitlement refresh without reload, full Paystack tip verification with zero licence/entitlement writes, mobile/3DS redirect return even when `inline.js` fails, and zero horizontal overflow at `375x812`.
6. **`.hermes` `payment-platform-navigator` skill v1.2.0 (`~/.hermes/skills/payment-platform-navigator/`)**
   - Upgraded `scripts/audit_app_payments.py` to detect `wise` on both ShapeKeeper and Kiepie-quad, enforce per-page Paystack `Permissions-Policy` in `vercel.json`, verify `config.template.js` has zero committed `pk_live_` keys, and check `[SENSITIVE]` secret guards.
   - Updated `scripts/test_audit_app_payments.py`, `SKILL.md`, and `references/app-integration-blueprints.md`.

## Local Verification Results (2026-12-08)

| Gate | Command | Result |
|---|---|---|
| Lint | `npm run lint` | `0 errors, 0 warnings` |
| Convex Typecheck | `npx convex typecheck` | `tsc --noEmit` exit `0` |
| Unit Tests | `npx vitest run` | **115/115 files, 866/866 tests passed** |
| Build | `npm run build` | `exit 0` (`PAYSTACK_PUBLIC_KEY: ***SET***`, `PAYWALL_ENABLED: true`) |
| Playwright E2E | `npx playwright test tests/e2e/smoke.spec.js tests/e2e/brand-identity.spec.js tests/e2e/paywall-level-gate.spec.js tests/e2e/paystack-logo-and-tips.spec.js --project=chromium` | **10/10 passed** (`0` console/page errors) |
| Navigator Skill Tests | `python3 -B ~/.hermes/skills/payment-platform-navigator/scripts/test_audit_app_payments.py -v` | **2/2 OK** |
| Preflight Repo Audit | `python3 -B ~/.hermes/skills/payment-platform-navigator/scripts/audit_app_payments.py --all-known` | ShapeKeeper `0 FAIL` (5 rails detected incl. `wise`), Kiepie-quad `0 FAIL, 0 WARN` (`paypal`, `paystack`, `wise`) |
| Paystack Ops Tests | `python3 -B ~/.hermes/scripts/test_paystack_ops.py -v` | **9/9 OK** |
| Hermes Skill Registry | `hermes skills list` | `payment-platform-navigator`, `paystack-convex-checkout`, `paystack-payments-ops` all `enabled` |
