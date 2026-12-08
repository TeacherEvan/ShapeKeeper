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

    const raw =
        typeof window.PAYPAL_DONATION_ENDPOINT === 'string'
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
            return (
                url.protocol === 'https:' &&
                url.username === '' &&
                url.password === '' &&
                /(^|\.)paypal\.com$/i.test(url.hostname)
            );
        } catch (_) {
            return false;
        }
    }

    if (!validEndpoint(raw)) {
        button.disabled = true;
        status.textContent =
            'PayPal donations are not enabled yet. The game stays free either way.';
        return;
    }

    button.disabled = false;
    status.textContent = 'You will be redirected to PayPal. Nothing is unlocked by donating.';

    form.addEventListener('submit', async function onDonate(event) {
        event.preventDefault();
        const amount = form.elements.amount_usd.value;
        const reference =
            window.crypto && typeof window.crypto.randomUUID === 'function'
                ? window.crypto.randomUUID()
                : `${Date.now()}-${Math.random().toString(16).slice(2)}`;

        button.disabled = true;
        status.textContent = 'Opening PayPal…';
        try {
            const response = await fetch(raw, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                signal:
                    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
                        ? AbortSignal.timeout(15_000)
                        : undefined,
                body: JSON.stringify({ amount_usd: amount, reference_id: reference }),
            });
            if (response.status === 503) throw new Error('not_configured');
            if (!response.ok) throw new Error('endpoint_failed');
            const data = await response.json();
            if (!validPaypalUrl(data.approve_url)) throw new Error('bad_redirect');
            window.location.assign(data.approve_url);
        } catch (err) {
            status.textContent =
                err && err.message === 'not_configured'
                    ? 'PayPal tips are not enabled on this server yet — Paystack (ZAR) and Wise tips on this page work right now.'
                    : 'Could not open PayPal just now. The game remains free — please try again later.';
            button.disabled = false;
        }
    });
})();

/*
 * Capture on return from PayPal.
 *
 * PayPal redirects back to /donate.html?paypal=success&token=<order id>
 * (the {token} substitution configured in api/paypal/create-order.js). An
 * approved order is NOT money until it is captured — uncaptured orders
 * auto-void after ~3 days — so this handler finishes the tip server-side.
 */
(function capturePaypalReturn() {
    'use strict';

    let params;
    try {
        params = new URLSearchParams(window.location.search);
    } catch (_) {
        return;
    }
    const outcome = params.get('paypal');
    if (!outcome) return;

    const status = document.getElementById('paypalDonationStatus');
    function scrubPaypalParams() {
        try {
            if (window.history && typeof window.history.replaceState === 'function') {
                window.history.replaceState(
                    {},
                    document.title,
                    window.location.pathname || '/donate.html'
                );
            }
        } catch (_) {
            // Ignore history restrictions in embedded/sandboxed frames
        }
    }
    if (outcome === 'cancel') {
        if (status)
            status.textContent =
                'PayPal donation cancelled. Nothing was charged — thank you for looking anyway!';
        // Clean the URL so a refresh does not re-report the old outcome.
        scrubPaypalParams();
        return;
    }
    if (outcome !== 'success') return;

    const orderID = (params.get('token') || '').trim();
    if (!orderID || !/^[A-Z0-9]{10,32}$/i.test(orderID)) {
        if (status)
            status.textContent =
                'Returned from PayPal but no order token was found. If you were charged, contact support with your PayPal receipt.';
        scrubPaypalParams();
        return;
    }

    const finish = function (message) {
        if (status) status.textContent = message;
        scrubPaypalParams();
    };

    fetch('/api/paypal/capture-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        signal:
            typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
                ? AbortSignal.timeout(15_000)
                : undefined,
        body: JSON.stringify({ orderID: orderID }),
    })
        .then(function (response) {
            if (!response.ok) throw new Error('capture_failed');
            return response.json();
        })
        .then(function (data) {
            if (data && (data.status === 'COMPLETED' || data.captureId)) {
                finish('Tip received — thank you for supporting ShapeKeeper! 💛');
            } else {
                finish('PayPal has the tip pending. It can take a moment; thank you either way!');
            }
        })
        .catch(function () {
            // The order status is authoritative server-side; a transient
            // hiccup here must not double-capture. Report and stop.
            finish(
                'Could not confirm the tip just now. If PayPal charged you, it is safe — email the receipt to lea4botha@gmail.com and we will check.'
            );
        });
})();
