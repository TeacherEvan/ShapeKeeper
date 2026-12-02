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

    // Paid unlock. Levels 1..19 are free; one purchase opens 20..100.
    // ON since 2026-10-29 (owner decision). UNLOCK_CHECKOUT_URL stays empty until
    // the Lemon Squeezy store is approved; the gate shows the price and says so
    // rather than presenting a buy button that goes nowhere.
    if (typeof window.PAYWALL_ENABLED !== 'boolean') {
        window.PAYWALL_ENABLED = true;
    }
    if (typeof window.UNLOCK_CHECKOUT_URL !== 'string') {
        window.UNLOCK_CHECKOUT_URL = '';
    }
    if (typeof window.UNLOCK_PRICE_LABEL !== 'string') {
        // The Lemon Squeezy store's currency is ZAR (product 1361446 = ZAR 129.00).
        // A USD figure here would be a false price, not a translation.
        window.UNLOCK_PRICE_LABEL = 'ZAR 129.00 — one time, every level';
    }
    if (typeof window.LICENSE_VALIDATE_URL !== 'string') {
        window.LICENSE_VALIDATE_URL = 'https://api.lemonsqueezy.com/v1/licenses/validate';
    }

    // Optional tip jar. Every level is open; this never unlocks anything.
    // Replace with a Ko-fi / PayFast / Buy Me a Coffee URL when one exists.
    // Empty string disables the prompt entirely. The local page is a policy-safe
    // fallback until a real donation rail is connected.
    if (typeof window.DONATION_URL !== 'string') {
        window.DONATION_URL = 'donate.html';
    }

    // Optional Wise tip link, shown beside the Ozow rail in the support modal.
    // It is an account link, not a storefront: Wise sends no per-payment webhook,
    // so a gift sent there cannot be detected or confirmed in-game. Empty string
    // disables the option; non-http(s) values are rejected by getWiseDonationUrl().
    if (typeof window.WISE_DONATION_URL !== 'string') {
        window.WISE_DONATION_URL = 'https://wise.com/pay/me/ewaldtb';
    }

    // PayPal client ID for the JavaScript SDK. Empty string disables PayPal.
    // Set to sandbox client ID for testing, live client ID for production.
    if (typeof window.PAYPAL_CLIENT_ID !== 'string') {
        window.PAYPAL_CLIENT_ID = '';
    }
})();
