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

const REF_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const REF_SHAPE = /^[A-Za-z0-9_-]{6,64}$/;
const TIP_REF_PREFIX = /^SKTIP-/i;
const FOREIGN_REF_PREFIX = /^kp-/i;

function generateReference() {
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        const bytes = new Uint8Array(16);
        window.crypto.getRandomValues(bytes);
        let body = '';
        for (const byte of bytes) body += REF_ALPHABET[byte % REF_ALPHABET.length];
        return `SK-${body}`;
    }
    return 'sk_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function isSafeVerifyUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
    try {
        const parsed = new URL(rawUrl.trim(), window.location.origin);
        if (parsed.username !== '' || parsed.password !== '') return false;
        if (parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/')) {
            return true;
        }
        return parsed.protocol === 'https:' && parsed.hostname.endsWith('.convex.site');
    } catch {
        return false;
    }
}

function presentVerifiedKey(key, reference, msg, keyDisplay) {
    keyDisplay.textContent = 'Your licence key: ' + key;
    keyDisplay.classList.add('show');
    msg.textContent =
        'Payment verified! Your unlock is already active in this tab — and the key above works if you play on another device.';
    try {
        sessionStorage.setItem('paystack_licence_key', key);
        sessionStorage.setItem('paystack_licence_reference', reference);
    } catch {
        // Private browsing or blocked sessionStorage must not hide the key.
    }
    const actions = document.getElementById('postPurchaseActions');
    const copyBtn = document.getElementById('copyKeyBtn');
    if (actions) actions.hidden = false;
    if (copyBtn) {
        copyBtn.dataset.key = key;
        if (copyBtn.dataset.wired !== 'true') {
            copyBtn.dataset.wired = 'true';
            copyBtn.addEventListener('click', async () => {
                const currentKey = copyBtn.dataset.key || '';
                try {
                    if (
                        currentKey &&
                        navigator.clipboard &&
                        typeof navigator.clipboard.writeText === 'function'
                    ) {
                        await navigator.clipboard.writeText(currentKey);
                        copyBtn.textContent = 'Copied!';
                        return;
                    }
                } catch {
                    // Fall through to manual-copy guidance.
                }
                copyBtn.textContent = 'Select and copy the key above';
            });
        }
    }
}

function initPaystack() {
    const msg = document.getElementById('msg');
    const btn = document.getElementById('pay');
    const keyDisplay = document.getElementById('keyDisplay');
    if (!msg || !btn || !keyDisplay) return;

    const publicKey = window.PAYSTACK_PUBLIC_KEY || '';
    const verifyUrl = window.PAYSTACK_VERIFY_URL || '';
    const amountKobo = window.PAYSTACK_AMOUNT_KOBO || 1800;
    const payLabel = `Pay R${Math.round(amountKobo / 100)} with Paystack`;
    const emailInput = document.getElementById('email');
    let paymentStatusLocked = false;
    let verifying = false;

    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    function buyerEmail() {
        const value = emailInput ? emailInput.value.trim() : '';
        return EMAIL_RE.test(value) ? value : '';
    }

    function checkRedirectReference() {
        if (!isSafeVerifyUrl(verifyUrl)) return false;
        let reference = '';
        try {
            const urlParams = new URLSearchParams(window.location.search);
            reference = (urlParams.get('reference') || urlParams.get('trxref') || '').trim();
        } catch {
            return false;
        }
        if (!reference) return false;

        if (
            !REF_SHAPE.test(reference) ||
            TIP_REF_PREFIX.test(reference) ||
            FOREIGN_REF_PREFIX.test(reference)
        ) {
            paymentStatusLocked = true;
            msg.textContent = 'Invalid payment reference in URL.';
            return true;
        }

        try {
            window.history.replaceState({}, document.title, window.location.pathname);
        } catch {
            // Ignore history restrictions.
        }

        verifying = true;
        paymentStatusLocked = true;
        btn.disabled = true;
        msg.textContent = 'Checking payment…';
        fetch(verifyUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal:
                typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
                    ? AbortSignal.timeout(15_000)
                    : undefined,
            body: JSON.stringify({ reference }),
        })
            .then(async (r) => {
                const data = await r.json().catch(() => null);
                return { ok: r.ok, data };
            })
            .then(({ ok, data }) => {
                if (ok && data && data.ok && data.key) {
                    presentVerifiedKey(data.key, reference, msg, keyDisplay);
                } else {
                    msg.textContent =
                        (data && data.reason) ||
                        'Payment not confirmed yet. It can take a few seconds. Reference: ' +
                            reference;
                }
            })
            .catch(() => {
                msg.textContent = 'Could not check status yet. Reference: ' + reference;
            })
            .finally(() => {
                verifying = false;
                if (Boolean(window.PaystackPop) && btn.dataset.wired === 'true') {
                    btn.disabled = false;
                    btn.textContent = payLabel;
                }
            });
        return true;
    }

    if (!isSafeVerifyUrl(verifyUrl)) {
        if (!publicKey) {
            msg.textContent = 'Payments are not configured yet. Please check back later.';
            btn.disabled = true;
            btn.textContent = 'Store not ready';
            return;
        }
        msg.textContent = 'Verification service missing. Payments are paused.';
        btn.disabled = true;
        return;
    }

    // Run redirect verification BEFORE early-returning on !publicKey or loading
    // Paystack so paused stores still deliver keys to returning 3DS buyers and
    // verifying/paymentStatusLocked block inline.js onload from clobbering status.
    const handledRedirect = checkRedirectReference();

    if (!publicKey) {
        btn.disabled = true;
        btn.textContent = 'Store not ready';
        if (!handledRedirect) {
            msg.textContent = 'Payments are not configured yet. Please check back later.';
        }
        return;
    }

    function wireButton() {
        if (!verifying) {
            btn.disabled = false;
        }
        btn.textContent = payLabel;
        if (!paymentStatusLocked) {
            msg.textContent = '';
        }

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
                    ref: generateReference(),
                    metadata: {
                        product: 'shapekeeper-unlock',
                        levels: '21-130',
                    },
                    // NB: Paystack's inline.js validator identifies functions with
                    // Object.prototype.toString — '[object Function]' — which async
                    // functions fail ('[object AsyncFunction]') and setup() throws
                    // 'Attribute callback must be a valid function'. Keep these plain.
                    callback: function (response) {
                        verifying = true;
                        paymentStatusLocked = true;
                        verifyAndDeliverKey(response.reference);
                    },
                    onClose: function () {
                        if (verifying || paymentStatusLocked) return;
                        msg.textContent = 'Payment window closed. No charge was made.';
                        btn.disabled = false;
                        btn.textContent = payLabel;
                    },
                });
                handler.openIframe();
            } catch (err) {
                msg.textContent =
                    'The payment gateway did not open. Please try again, or contact support. (' +
                    (err && err.message ? err.message : 'unknown error') +
                    ')';
                btn.disabled = false;
                btn.textContent = payLabel;
            }
        });
    }

    async function verifyAndDeliverKey(reference) {
        verifying = true;
        paymentStatusLocked = true;
        msg.textContent = 'Verifying payment…';
        try {
            const verifyRes = await fetch(verifyUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal:
                    typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
                        ? AbortSignal.timeout(15_000)
                        : undefined,
                body: JSON.stringify({ reference }),
            });
            const data = await verifyRes.json().catch(() => null);
            if (!verifyRes.ok) {
                throw new Error((data && data.reason) || 'Verification failed');
            }

            if (data && data.ok && data.key) {
                presentVerifiedKey(data.key, reference, msg, keyDisplay);
            } else {
                throw new Error((data && data.reason) || 'Payment could not be verified');
            }
        } catch (err) {
            const baseMsg = (err && err.message) || 'Verification failed.';
            msg.textContent = baseMsg.includes(reference)
                ? baseMsg
                : `${baseMsg} Support reference: ${reference}`;
            keyDisplay.classList.remove('show');
        } finally {
            verifying = false;
            if (Boolean(window.PaystackPop) && btn.dataset.wired === 'true') {
                btn.disabled = false;
                btn.textContent = payLabel;
            }
        }
    }

    // Load Paystack inline script if it is not here yet, then wire the button.
    if (window.PaystackPop) {
        wireButton();
    } else {
        btn.disabled = true;
        if (!paymentStatusLocked) {
            msg.textContent = 'Loading payment gateway…';
        }
        const script = document.createElement('script');
        script.src = 'https://js.paystack.co/v1/inline.js';
        script.onload = wireButton;
        script.onerror = () => {
            if (!paymentStatusLocked) {
                msg.textContent = 'Could not load payment gateway. Check your connection.';
            }
            btn.disabled = true;
        };
        document.head.appendChild(script);
    }
}

window.ShapeKeeperInitCheckout = initPaystack;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
        initPaystack();
    });
} else {
    initPaystack();
}
