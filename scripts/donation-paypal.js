/* ShapeKeeper PayPal donation option.
 *
 * No secrets here. The browser posts the chosen amount to a same-origin
 * server endpoint, which creates the Orders v2 session and returns only the
 * PayPal approval URL. The option stays disabled until that endpoint exists.
 */
(function configurePaypalDonation() {
    'use strict';

    const form = document.getElementById('paypalDonationForm');
    const button = document.getElementById('paypalDonationButton');
    const status = document.getElementById('paypalDonationStatus');
    if (!form || !button || !status) return;

    const raw = typeof window.PAYPAL_DONATION_ENDPOINT === 'string'
        ? window.PAYPAL_DONATION_ENDPOINT.trim()
        : '';

    function validEndpoint(value) {
        if (!value) return false;
        try {
            const url = new URL(value, window.location.origin);
            return url.origin === window.location.origin && /^\/api\//.test(url.pathname);
        } catch (_) {
            return false;
        }
    }

    function validPaypalUrl(value) {
        try {
            const url = new URL(value, window.location.origin);
            return url.protocol === 'https:' && /(^|\.)paypal\.com$/i.test(url.hostname);
        } catch (_) {
            return false;
        }
    }

    if (!validEndpoint(raw)) {
        button.disabled = true;
        status.textContent = 'PayPal donations are not enabled yet. The game stays free either way.';
        return;
    }

    button.disabled = false;
    status.textContent = 'You will be redirected to PayPal. Nothing is unlocked by donating.';

    form.addEventListener('submit', async function onDonate(event) {
        event.preventDefault();
        const amount = form.elements.amount_usd.value;
        const reference = (window.crypto && typeof window.crypto.randomUUID === 'function')
            ? window.crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

        button.disabled = true;
        status.textContent = 'Opening PayPal…';
        try {
            const response = await fetch(raw, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                body: JSON.stringify({ amount_usd: amount, reference_id: reference }),
            });
            if (!response.ok) throw new Error('endpoint_failed');
            const data = await response.json();
            if (!validPaypalUrl(data.approve_url)) throw new Error('bad_redirect');
            window.location.assign(data.approve_url);
        } catch (_) {
            status.textContent = 'Could not open PayPal just now. The game remains free — please try again later.';
            button.disabled = false;
        }
    });
})();
