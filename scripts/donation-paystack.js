/* ShapeKeeper Paystack ZAR voluntary tip option (CSP-safe external script).
 *
 * Strictly voluntary tip rail: uses SKTIP-* references and posts kind:'tip'
 * to /api/paystack/verify. Never mints a licence key or writes entitlement state.
 */
(function configurePaystackTipModule() {
    'use strict';

    const ALLOWED_AMOUNTS = {
        10: 1000,
        20: 2000,
        50: 5000,
        100: 10000,
    };
    const PUBLIC_KEY_RE = /^pk_(live|test)_[0-9a-f]{40}$/;
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const REF_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

    function generateTipReference() {
        if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
            const bytes = new Uint8Array(16);
            window.crypto.getRandomValues(bytes);
            let body = '';
            for (const byte of bytes) body += REF_ALPHABET[byte % REF_ALPHABET.length];
            return `SKTIP-${body}`;
        }
        return 'SKTIP-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    }

    function isSafeVerifyUrl(rawUrl) {
        if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
        try {
            const parsed = new URL(rawUrl.trim(), window.location.origin);
            if (parsed.username !== '' || parsed.password !== '') return false;
            return parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/');
        } catch (_) {
            return false;
        }
    }

    function configurePaystackTip() {
        const form = document.getElementById('paystackDonationForm');
        const amountSelect = document.getElementById('paystackDonationAmount');
        const emailInput = document.getElementById('paystackDonationEmail');
        const button = document.getElementById('paystackDonationButton');
        const status = document.getElementById('paystackDonationStatus');
        if (!form || !amountSelect || !emailInput || !button || !status) return;

        const publicKey =
            typeof window.PAYSTACK_PUBLIC_KEY === 'string' ? window.PAYSTACK_PUBLIC_KEY.trim() : '';
        const verifyUrl =
            typeof window.PAYSTACK_VERIFY_URL === 'string' && window.PAYSTACK_VERIFY_URL.trim()
                ? window.PAYSTACK_VERIFY_URL.trim()
                : '/api/paystack/verify';

        function selectedZar() {
            const val = String(amountSelect.value || '').trim();
            return Object.prototype.hasOwnProperty.call(ALLOWED_AMOUNTS, val) ? val : '20';
        }

        function updateButtonLabel() {
            button.textContent = `Tip R${selectedZar()} with Paystack`;
        }

        if (!PUBLIC_KEY_RE.test(publicKey) || !isSafeVerifyUrl(verifyUrl)) {
            button.disabled = true;
            status.textContent = 'Paystack tips are not enabled yet. Wise tips below still work.';
            return;
        }

        if (amountSelect.dataset.wired !== 'true') {
            amountSelect.dataset.wired = 'true';
            amountSelect.addEventListener('change', updateButtonLabel);
        }

        function enableForm() {
            button.disabled = false;
            updateButtonLabel();
            if (!status.textContent || status.textContent === 'Loading payment gateway…') {
                status.textContent =
                    'Voluntary tip via Paystack (ZAR). Nothing is unlocked by tipping.';
            }
        }

        async function verifyTip(reference, amountKobo, zarLabel) {
            status.textContent = 'Verifying tip…';
            try {
                const response = await fetch(verifyUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'same-origin',
                    body: JSON.stringify({ kind: 'tip', reference, amountKobo }),
                });
                const data = await response.json().catch(() => null);
                if (!response.ok || !data || !data.ok || !data.tip) {
                    throw new Error((data && data.reason) || 'Could not confirm tip');
                }
                status.textContent = `Tip received (R${zarLabel}) — thank you for supporting ShapeKeeper! ❤️`;
            } catch (err) {
                status.textContent =
                    (err && err.message) ||
                    'Could not confirm the tip just now. If Paystack charged you, your receipt is safe.';
            } finally {
                button.disabled = false;
                updateButtonLabel();
            }
        }

        if (form.dataset.wired !== 'true') {
            form.dataset.wired = 'true';
            form.addEventListener('submit', function onPaystackTipSubmit(event) {
                event.preventDefault();
                const zar = selectedZar();
                const amountKobo = ALLOWED_AMOUNTS[zar];
                const email = String(emailInput.value || '').trim();
                if (!EMAIL_RE.test(email)) {
                    status.textContent =
                        'Enter your email for the Paystack receipt first — Paystack requires it.';
                    emailInput.focus();
                    return;
                }
                if (!window.PaystackPop || typeof window.PaystackPop.setup !== 'function') {
                    status.textContent =
                        'Payment gateway is still loading — try again in a moment.';
                    return;
                }

                button.disabled = true;
                status.textContent = 'Opening Paystack…';
                const ref = generateTipReference();

                try {
                    const handler = window.PaystackPop.setup({
                        key: publicKey,
                        email: email,
                        amount: amountKobo,
                        currency: 'ZAR',
                        ref: ref,
                        metadata: {
                            product: 'shapekeeper-tip',
                            kind: 'voluntary-tip',
                            unlocks: 'none',
                        },
                        // Keep plain functions (never async) for Paystack inline.js Object.prototype.toString check.
                        callback: function (response) {
                            const verifiedRef =
                                response && typeof response.reference === 'string'
                                    ? response.reference
                                    : ref;
                            verifyTip(verifiedRef, amountKobo, zar);
                        },
                        onClose: function () {
                            status.textContent = 'Tip window closed. No charge was made.';
                            button.disabled = false;
                            updateButtonLabel();
                        },
                    });
                    handler.openIframe();
                } catch (err) {
                    status.textContent =
                        'Could not open Paystack (' +
                        (err && err.message ? err.message : 'unknown error') +
                        ').';
                    button.disabled = false;
                    updateButtonLabel();
                }
            });
        }

        if (window.PaystackPop) {
            enableForm();
        } else {
            status.textContent = 'Loading payment gateway…';
            button.disabled = true;
            const existing = document.querySelector(
                'script[src="https://js.paystack.co/v1/inline.js"]'
            );
            if (existing) {
                existing.addEventListener('load', enableForm, { once: true });
            } else {
                const script = document.createElement('script');
                script.src = 'https://js.paystack.co/v1/inline.js';
                script.onload = enableForm;
                script.onerror = function () {
                    status.textContent =
                        'Could not load Paystack just now. Wise tips below still work.';
                    button.disabled = true;
                };
                document.head.appendChild(script);
            }
        }
    }

    window.ShapeKeeperConfigurePaystackTip = configurePaystackTip;
    configurePaystackTip();
})();
