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
});
