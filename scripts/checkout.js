// ShapeKeeper checkout page logic.
//
// This code MUST stay in an external file: vercel.json serves a strict CSP
// (script-src 'self' ... without 'unsafe-inline'), so an inline <script>
// block on checkout.html is silently blocked and the pay button never gains
// a handler. External script = CSP 'self' = allowed.
//
// Config (window.PAYSTACK_PUBLIC_KEY, PAYSTACK_VERIFY_URL,
// PAYSTACK_AMOUNT_KOBO) is loaded as an external script (config.js) BEFORE
// this file, so the globals are ready here. Fetching + evaluating config
// text via a Function constructor would also be CSP-blocked ('unsafe-eval').

function initPaystack() {
    const msg = document.getElementById('msg');
    const btn = document.getElementById('pay');
    const keyDisplay = document.getElementById('keyDisplay');

    const publicKey = window.PAYSTACK_PUBLIC_KEY || '';
    const verifyUrl = window.PAYSTACK_VERIFY_URL || '';
    const amountKobo = window.PAYSTACK_AMOUNT_KOBO || 1800;
    const emailInput = document.getElementById('email');

    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    function buyerEmail() {
        const value = emailInput ? emailInput.value.trim() : '';
        return EMAIL_RE.test(value) ? value : '';
    }

    if (!publicKey) {
        msg.textContent = 'Payments are not configured yet. Please check back later.';
        btn.disabled = true;
        btn.textContent = 'Store not ready';
        return;
    }

    if (!verifyUrl) {
        msg.textContent = 'Verification service missing. Payments are paused.';
        btn.disabled = true;
        return;
    }

    function wireButton() {
        btn.disabled = false;
        btn.textContent = 'Pay R18 with Paystack';
        msg.textContent = '';

        if (btn.dataset.wired === 'true') return;
        btn.dataset.wired = 'true';
        btn.addEventListener('click', async () => {
            const email = buyerEmail();
            if (!email) {
                msg.textContent =
                    'Enter the email for your receipt first — Paystack needs it to start the payment.';
                if (emailInput) emailInput.focus();
                return;
            }
            btn.disabled = true;
            msg.textContent = 'Opening payment modal…';
            keyDisplay.classList.remove('show');
            keyDisplay.textContent = '';

            try {
                const handler = window.PaystackPop.setup({
                    key: publicKey,
                    email: email, // Required: Paystack cannot start a transaction without it
                    amount: amountKobo, // In kobo (1800 = R18.00)
                    currency: 'ZAR',
                    ref: 'sk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
                    metadata: {
                        product: 'shapekeeper-unlock',
                        levels: '20-100',
                    },
                    // NB: Paystack's inline.js validator identifies functions with
                    // Object.prototype.toString — '[object Function]' — which async
                    // functions fail ('[object AsyncFunction]') and setup() throws
                    // 'Attribute callback must be a valid function'. Keep these plain.
                    callback: function (response) {
                        verifyAndDeliverKey(response.reference);
                    },
                    onClose: function () {
                        msg.textContent = 'Payment window closed. No charge was made.';
                        btn.disabled = false;
                        btn.textContent = 'Pay R18 with Paystack';
                    },
                });
                handler.openIframe();
            } catch (err) {
                msg.textContent =
                    'The payment gateway did not open. Please try again, or contact support. (' +
                    (err && err.message ? err.message : 'unknown error') +
                    ')';
                btn.disabled = false;
                btn.textContent = 'Pay R18 with Paystack';
            }
        });
    }

    async function verifyAndDeliverKey(reference) {
        msg.textContent = 'Verifying payment…';
        try {
            const verifyRes = await fetch(verifyUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reference }),
            });
            const data = await verifyRes.json();
            if (!verifyRes.ok) throw new Error(data.reason || 'Verification failed');

            if (data.ok && data.key) {
                keyDisplay.textContent = 'Your licence key: ' + data.key;
                keyDisplay.classList.add('show');
                msg.textContent =
                    'Payment verified! Your unlock is already active in this tab — and the key above works if you play on another device.';
                // Hand the licence to the game: on next load, UnlockGate's
                // adoptSessionLicence() verifies + persists it to localStorage.
                sessionStorage.setItem('paystack_licence_key', data.key);
                sessionStorage.setItem('paystack_licence_reference', reference);
            } else {
                throw new Error(data.reason || 'Payment could not be verified');
            }
        } catch (err) {
            msg.textContent =
                err.message ||
                'Verification failed. Please contact support with your reference: ' + reference;
            keyDisplay.classList.remove('show');
        } finally {
            btn.disabled = false;
            btn.textContent = 'Pay R18 with Paystack';
        }
    }

    // Load Paystack inline script if it is not here yet, then wire the button.
    if (window.PaystackPop) {
        wireButton();
    } else {
        msg.textContent = 'Loading payment gateway…';
        const script = document.createElement('script');
        script.src = 'https://js.paystack.co/v1/inline.js';
        script.onload = wireButton;
        script.onerror = () => {
            msg.textContent = 'Could not load payment gateway. Check your connection.';
            btn.disabled = true;
        };
        document.head.appendChild(script);
    }
}

// On return from Paystack (redirect flow): verify the reference in the URL.
function checkRedirectReference() {
    let reference = '';
    try {
        const urlParams = new URLSearchParams(window.location.search);
        reference = (urlParams.get('reference') || urlParams.get('trxref') || '').trim();
    } catch {
        return;
    }
    if (!reference) return;

    const msg = document.getElementById('msg');
    const keyDisplay = document.getElementById('keyDisplay');
    const verifyUrl = window.PAYSTACK_VERIFY_URL || '';
    if (!msg || !verifyUrl) return;

    msg.textContent = 'Checking payment…';
    fetch(verifyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference }),
    })
        .then((r) => r.json())
        .then((data) => {
            if (data && data.ok && data.key) {
                keyDisplay.textContent = 'Your licence key: ' + data.key;
                keyDisplay.classList.add('show');
                msg.textContent = 'Payment verified! Your unlock is already active in this tab.';
                sessionStorage.setItem('paystack_licence_key', data.key);
                sessionStorage.setItem('paystack_licence_reference', reference);
            } else {
                msg.textContent =
                    'Payment not confirmed yet. It can take a few seconds. Reference: ' + reference;
            }
        })
        .catch(() => {
            msg.textContent = 'Could not check status yet. Reference: ' + reference;
        });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        initPaystack();
        checkRedirectReference();
    });
} else {
    initPaystack();
    checkRedirectReference();
}
