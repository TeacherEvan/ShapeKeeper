/**
 * Wise tip link guard.
 *
 * The Wise option is a MANUAL tip only: no checkout API, no webhook, no
 * entitlement. This script only reveals the QR block when config.js supplies
 * an https wise.com/pay/me/... URL. A bad or lookalike URL hides the block.
 * No key, token, or secret is ever read from the browser.
 */
(function configureWiseTipModule() {
    function configureWiseTip() {
        const section = document.getElementById('wiseDonation');
        if (!section) {
            return;
        }

        const url = window.WISE_DONATION_URL;
        if (typeof url !== 'string' || url.length === 0) {
            section.hidden = true;
            return;
        }

        let parsed;
        try {
            parsed = new URL(url);
        } catch (_) {
            section.hidden = true;
            return;
        }

        const isAllowed =
            parsed.protocol === 'https:' &&
            parsed.hostname === 'wise.com' &&
            parsed.pathname.startsWith('/pay/me/') &&
            parsed.username === '' &&
            parsed.password === '';

        if (!isAllowed) {
            section.hidden = true;
            return;
        }

        const link = document.getElementById('wiseDonationLink');
        if (!link) {
            section.hidden = true;
            return;
        }
        link.href = parsed.href;
        section.hidden = false;
    }

    window.ShapeKeeperConfigureWiseTip = configureWiseTip;
    configureWiseTip();
})();
