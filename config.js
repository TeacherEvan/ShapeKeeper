/**
 * ShapeKeeper runtime configuration.
 *
 * Loaded as a regular <script src="config.js"> (NOT inline) so the page
 * can be served with a strict Content-Security-Policy that disallows
 * 'unsafe-inline' for script-src. See vercel.json.
 *
 * window.CONVEX_URL — the Convex deployment the browser should connect to.
 *   For local development, override by setting window.CONVEX_URL in a
 *   separate <script> before this file, or by serving a different config.js
 *   on a different host.
 *
 * window.FEATURE_* — runtime feature flags. The runtime bridge in game.js
 *   copies window.FEATURE_* into the static FEATURE_FLAGS object. Setting
 *   a flag to false (e.g. window.FEATURE_LAVA_TIMER = false) before this
 *   file loads will opt that flag out for the rest of the session.
 */
(function configureShapeKeeper() {
    // Production backend. See README "Deployment" for the dev override path.
    if (typeof window.CONVEX_URL !== 'string' || window.CONVEX_URL.length === 0) {
        window.CONVEX_URL = 'https://precise-ladybug-504.convex.cloud';
    }
    if (typeof window.FEATURE_LAVA_TIMER !== 'boolean') {
        window.FEATURE_LAVA_TIMER = true;
    }
    if (typeof window.FEATURE_SYNC_RESILIENCE !== 'boolean') {
        window.FEATURE_SYNC_RESILIENCE = true;
    }

    // Paid unlock — Paystack R18 volume lane (South Africa).
    // Levels 1..100 stay open unless PAYWALL_ENABLED === true AND a valid
    // PAYSTACK_PUBLIC_KEY is configured. The gate code remains in the source
    // tree so it can be reapplied once the rail is live.
    // Volume lane: R18 (~USD 1), chosen for quantity over margin. Paystack pays
    // directly into the owner's SA bank accounts, no PayPal/Payoneer bridge.
    // Amount in kobo, read by checkout.js before it opens the Paystack modal.
    if (typeof window.PAYSTACK_AMOUNT_KOBO !== 'number') {
        window.PAYSTACK_AMOUNT_KOBO = 1800;
    }
    // Public Paystack key is safe to ship. Set to pk_test_... for testing;
    // pk_live_... for production. While empty the gate keeps its buy button
    // visibly disabled. Get keys from https://paystack.com/dashboard → Settings → API Keys & Webhooks.
    // REAL KEY REQUIRED: Copy via dashboard copy icon (keys are 40 hex chars, not 24).
    // Verify with: curl -s https://api.paystack.co/balance -H "Authorization: Bearer <secret>" -H "User-Agent: Mozilla/5.0"
    if (typeof window.PAYSTACK_PUBLIC_KEY !== 'string') {
        window.PAYSTACK_PUBLIC_KEY = 'pk_live_416cf039c02a2b77a11a069768dc26fbfbecc974'; // Set from Paystack dashboard
    }
    // Enable the paywall only when a valid Paystack public key is configured.
    if (typeof window.PAYWALL_ENABLED !== 'boolean') {
        window.PAYWALL_ENABLED = window.PAYSTACK_PUBLIC_KEY.length > 0;
    }
    // Enable the buy link only once a real public key has been configured.
    if (typeof window.UNLOCK_CHECKOUT_URL !== 'string') {
        window.UNLOCK_CHECKOUT_URL = window.PAYSTACK_PUBLIC_KEY ? '/checkout.html' : '';
    }
    if (typeof window.UNLOCK_PRICE_LABEL !== 'string') {
        window.UNLOCK_PRICE_LABEL = 'R18 (about $1) — once, every level';
    }
    // Convex HTTP actions are served from *.convex.site, NOT *.convex.cloud.
    // LICENSE_VALIDATE points at the DURABLE Convex ledger (survives cold
    // starts; the Vercel /api/license/validate remains as an unused fallback).
    if (typeof window.PAYSTACK_VERIFY_URL !== 'string') {
        window.PAYSTACK_VERIFY_URL = '/api/paystack/verify';
    }
    if (typeof window.LICENSE_VALIDATE_URL !== 'string') {
        window.LICENSE_VALIDATE_URL = 'https://precise-ladybug-504.convex.site/license/validate';
    }

    // Optional tip jar. Every level is open; this never unlocks anything.
    // Replace with a Ko-fi / PayFast / Buy Me a Coffee URL when one exists.
    // Empty string disables the prompt entirely. The local page is a policy-safe
    // fallback until a real donation rail is connected.
    if (typeof window.DONATION_URL !== 'string') {
        window.DONATION_URL = 'donate.html';
    }

    // PayPal donation endpoint. MUST be a same-origin server route that creates
    // Orders v2 sessions with the client secret kept server-side. The endpoint
    // answers 503 "PayPal not configured" until PAYPAL_CLIENT_ID /
    // PAYPAL_CLIENT_SECRET are set in the Vercel project env, and the donate
    // page shows a graceful "not enabled yet" message in the meantime — but
    // the moment those two secrets land, tips start working with no code change.
    if (typeof window.PAYPAL_DONATION_ENDPOINT !== 'string') {
        window.PAYPAL_DONATION_ENDPOINT = '/api/paypal/create-order';
    }

    // Wise Wisetag tip link — MANUAL ONLY. A sender pays by bank transfer;
    // ShapeKeeper receives no webhook and grants nothing for it. The QR asset
    // on donate.html matches this URL. Change both together, and keep the host
    // wise.com so the client guard cannot be tricked into a lookalike domain.
    if (typeof window.WISE_DONATION_URL !== 'string') {
        window.WISE_DONATION_URL = 'https://wise.com/pay/me/ewaldtb';
    }
})();
