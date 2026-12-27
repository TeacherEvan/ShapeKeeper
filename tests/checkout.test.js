import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../scripts/checkout.js';

const VALID_PK = 'pk_live_' + 'a'.repeat(40);

function mountCheckoutDom() {
    document.body.innerHTML = `
        <main class="card">
            <input id="email" type="email" value="" />
            <button id="pay" type="button">Pay R18 with Paystack</button>
            <p id="msg" role="status"></p>
            <div id="keyDisplay" class="key-display"></div>
            <div id="postPurchaseActions" hidden>
                <button id="copyKeyBtn" type="button">Copy licence key</button>
                <a id="returnToGameLink" href="/">Return</a>
            </div>
        </main>
    `;
}

describe('scripts/checkout.js', () => {
    beforeEach(() => {
        document.body.innerHTML = '';
        sessionStorage.clear();
        window.history.replaceState({}, '', '/checkout.html');
        window.PAYSTACK_PUBLIC_KEY = VALID_PK;
        window.PAYSTACK_VERIFY_URL = '/api/paystack/verify';
        window.PAYSTACK_AMOUNT_KOBO = 1800;
        delete window.PaystackPop;
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        delete window.PAYSTACK_PUBLIC_KEY;
        delete window.PAYSTACK_VERIFY_URL;
        delete window.PAYSTACK_AMOUNT_KOBO;
        delete window.PaystackPop;
        document.head.querySelectorAll('script[src*="paystack"]').forEach((el) => el.remove());
    });

    it('P1-3: keeps #pay disabled and status intact when inline.js finishes loading mid-redirect verify', async () => {
        mountCheckoutDom();
        window.history.replaceState({}, '', '/checkout.html?reference=SK-redirectRace123');
        let resolveVerify;
        vi.stubGlobal(
            'fetch',
            vi.fn(
                () =>
                    new Promise((res) => {
                        resolveVerify = res;
                    })
            )
        );

        window.ShapeKeeperInitCheckout();
        const btn = document.getElementById('pay');
        const msg = document.getElementById('msg');
        expect(btn.disabled).toBe(true);
        expect(msg.textContent).toBe('Checking payment…');
        expect(window.location.search).toBe('');

        // Simulate Paystack inline.js finishing load while redirect verify is still in flight
        const injected = document.head.querySelector(
            'script[src="https://js.paystack.co/v1/inline.js"]'
        );
        expect(injected).not.toBeNull();
        window.PaystackPop = { setup: vi.fn() };
        if (typeof injected.onload === 'function') injected.onload();
        expect(btn.disabled).toBe(true);
        expect(msg.textContent).toBe('Checking payment…');

        resolveVerify({
            ok: true,
            json: async () => ({ ok: true, key: 'SK-ABCD-EFGH-JKLM-NPQR' }),
        });
        await new Promise((r) => setTimeout(r, 15));

        expect(document.getElementById('keyDisplay').textContent).toContain(
            'SK-ABCD-EFGH-JKLM-NPQR'
        );
        expect(btn.disabled).toBe(false);
        expect(sessionStorage.getItem('paystack_licence_key')).toBe('SK-ABCD-EFGH-JKLM-NPQR');
    });

    it('P1-3: rejects SKTIP- and kp- references in redirect URL without calling verify', () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);

        for (const badRef of ['SKTIP-abcd123456', 'kp-lea-ZAR-' + 'a'.repeat(32)]) {
            mountCheckoutDom();
            window.PaystackPop = { setup: vi.fn() };
            window.history.replaceState({}, '', `/checkout.html?reference=${badRef}`);
            window.ShapeKeeperInitCheckout();
            expect(document.getElementById('msg').textContent).toContain(
                'Invalid payment reference'
            );
        }
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('P1-3: validates email, uses plain callbacks, and sends metadata.levels=21-130', async () => {
        mountCheckoutDom();
        let captured = null;
        window.PaystackPop = {
            setup(opts) {
                captured = opts;
                return { openIframe: vi.fn() };
            },
        };
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({
                ok: true,
                json: async () => ({ ok: true, key: 'SK-WXYZ-2345-6789-ABCD' }),
            }))
        );

        window.ShapeKeeperInitCheckout();
        const btn = document.getElementById('pay');
        const email = document.getElementById('email');

        email.value = 'not-an-email';
        btn.click();
        expect(captured).toBeNull();

        email.value = 'buyer@example.com';
        btn.click();
        expect(captured).not.toBeNull();
        expect(captured.metadata.levels).toBe('21-130');
        expect(Object.prototype.toString.call(captured.callback)).toBe('[object Function]');
        expect(Object.prototype.toString.call(captured.onClose)).toBe('[object Function]');

        captured.callback({ reference: captured.ref });
        captured.onClose();
        expect(document.getElementById('msg').textContent).toBe('Verifying payment…');
        await new Promise((r) => setTimeout(r, 15));
        expect(document.getElementById('keyDisplay').textContent).toContain(
            'SK-WXYZ-2345-6789-ABCD'
        );
    });

    it('Finding 2a: still verifies redirect reference when PAYSTACK_PUBLIC_KEY is cleared', async () => {
        mountCheckoutDom();
        window.PAYSTACK_PUBLIC_KEY = '';
        window.history.replaceState({}, '', '/checkout.html?reference=SK-pausedRedirect1');
        const fetchSpy = vi.fn(async () => ({
            ok: true,
            json: async () => ({ ok: true, key: 'SK-PAUS-ED23-4567-89AB' }),
        }));
        vi.stubGlobal('fetch', fetchSpy);

        window.ShapeKeeperInitCheckout();
        await new Promise((r) => setTimeout(r, 15));

        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(document.getElementById('keyDisplay').textContent).toContain(
            'SK-PAUS-ED23-4567-89AB'
        );
        expect(document.getElementById('pay').disabled).toBe(true);
        expect(document.getElementById('pay').textContent).toBe('Store not ready');
        expect(
            document.head.querySelector('script[src="https://js.paystack.co/v1/inline.js"]')
        ).toBeNull();

        // Without a redirect reference, show store-not-ready message and keep button disabled.
        mountCheckoutDom();
        window.history.replaceState({}, '', '/checkout.html');
        window.ShapeKeeperInitCheckout();
        expect(document.getElementById('msg').textContent).toBe(
            'Payments are not configured yet. Please check back later.'
        );
        expect(document.getElementById('pay').disabled).toBe(true);
        expect(document.getElementById('pay').textContent).toBe('Store not ready');
    });

    it('Finding 2b: keeps #pay disabled after redirect verify if inline.js failed to load', async () => {
        mountCheckoutDom();
        window.history.replaceState({}, '', '/checkout.html?reference=SK-inlineFailRef1');
        let resolveVerify;
        vi.stubGlobal(
            'fetch',
            vi.fn(
                () =>
                    new Promise((res) => {
                        resolveVerify = res;
                    })
            )
        );

        window.ShapeKeeperInitCheckout();
        const injected = document.head.querySelector(
            'script[src="https://js.paystack.co/v1/inline.js"]'
        );
        expect(injected).not.toBeNull();
        if (typeof injected.onerror === 'function') injected.onerror();
        expect(document.getElementById('pay').disabled).toBe(true);

        resolveVerify({
            ok: true,
            json: async () => ({ ok: true, key: 'SK-FAIL-LOAD-1234-5678' }),
        });
        await new Promise((r) => setTimeout(r, 15));

        expect(document.getElementById('keyDisplay').textContent).toContain(
            'SK-FAIL-LOAD-1234-5678'
        );
        expect(document.getElementById('pay').disabled).toBe(true);
    });

    it('Finding 8: handles fetch AbortError/timeout in both redirect and modal verify flows', async () => {
        // 1. Redirect verify timeout while inline.js has not loaded
        mountCheckoutDom();
        window.history.replaceState({}, '', '/checkout.html?reference=SK-timeoutRedir1');
        const abortErr = new DOMException('The operation was aborted', 'AbortError');
        const redirectFetch = vi.fn(async () => {
            throw abortErr;
        });
        vi.stubGlobal('fetch', redirectFetch);

        window.ShapeKeeperInitCheckout();
        await new Promise((r) => setTimeout(r, 15));

        expect(redirectFetch).toHaveBeenCalledTimes(1);
        expect(redirectFetch.mock.calls[0][1].signal).toBeDefined();
        expect(document.getElementById('msg').textContent).toContain('SK-timeoutRedir1');
        expect(document.getElementById('keyDisplay').classList.contains('show')).toBe(false);
        expect(document.getElementById('pay').disabled).toBe(true);

        // 2. Modal verify timeout when inline.js is loaded and wired
        mountCheckoutDom();
        window.history.replaceState({}, '', '/checkout.html');
        let captured = null;
        window.PaystackPop = {
            setup(opts) {
                captured = opts;
                return { openIframe: vi.fn() };
            },
        };
        const modalFetch = vi.fn(async () => {
            throw abortErr;
        });
        vi.stubGlobal('fetch', modalFetch);

        window.ShapeKeeperInitCheckout();
        const email = document.getElementById('email');
        email.value = 'buyer@example.com';
        document.getElementById('pay').click();
        expect(captured).not.toBeNull();
        captured.callback({ reference: 'SK-timeoutModal1' });
        await new Promise((r) => setTimeout(r, 15));

        expect(modalFetch).toHaveBeenCalledTimes(1);
        expect(modalFetch.mock.calls[0][1].signal).toBeDefined();
        expect(document.getElementById('msg').textContent).toContain('SK-timeoutModal1');
        expect(document.getElementById('keyDisplay').classList.contains('show')).toBe(false);
        expect(document.getElementById('pay').disabled).toBe(false);
    });
});
