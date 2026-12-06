import { afterEach, describe, expect, it, vi } from 'vitest';
import './donation-paystack.js';

const VALID_PK = 'pk_live_' + 'a'.repeat(40);

function mountPaystackTipForm() {
    document.body.innerHTML = `
        <form id="paystackDonationForm" novalidate>
            <select id="paystackDonationAmount" name="amount_zar">
                <option value="10">R10</option>
                <option value="20" selected>R20</option>
                <option value="50">R50</option>
                <option value="100">R100</option>
            </select>
            <input id="paystackDonationEmail" name="email" type="email" />
            <button id="paystackDonationButton" type="submit" disabled>Tip R20 with Paystack</button>
            <p id="paystackDonationStatus" role="status"></p>
        </form>
    `;
}

describe('donation-paystack.js', () => {
    afterEach(() => {
        delete window.PAYSTACK_PUBLIC_KEY;
        delete window.PAYSTACK_VERIFY_URL;
        delete window.PaystackPop;
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
        document.body.innerHTML = '';
        sessionStorage.clear();
        localStorage.clear();
    });

    it('disables button when PAYSTACK_PUBLIC_KEY is missing or invalid', () => {
        mountPaystackTipForm();
        window.PAYSTACK_PUBLIC_KEY = 'not_a_key';
        window.ShapeKeeperConfigurePaystackTip();

        const btn = document.getElementById('paystackDonationButton');
        const status = document.getElementById('paystackDonationStatus');
        expect(btn.disabled).toBe(true);
        expect(status.textContent).toContain('not enabled yet');
    });

    it('enables form, updates amount label, rejects bad email, and verifies tip without unlocking', async () => {
        mountPaystackTipForm();
        window.PAYSTACK_PUBLIC_KEY = VALID_PK;
        window.PAYSTACK_VERIFY_URL = '/api/paystack/verify';

        const openIframe = vi.fn();
        let capturedOpts = null;
        window.PaystackPop = {
            setup(opts) {
                capturedOpts = opts;
                return { openIframe };
            },
        };
        const fetchMock = vi.fn(async () => ({
            ok: true,
            status: 200,
            json: async () => ({
                ok: true,
                tip: true,
                amountKobo: 5000,
                currency: 'ZAR',
                unlocked: false,
            }),
        }));
        vi.stubGlobal('fetch', fetchMock);

        window.ShapeKeeperConfigurePaystackTip();

        const form = document.getElementById('paystackDonationForm');
        const select = document.getElementById('paystackDonationAmount');
        const email = document.getElementById('paystackDonationEmail');
        const btn = document.getElementById('paystackDonationButton');
        const status = document.getElementById('paystackDonationStatus');

        expect(btn.disabled).toBe(false);

        select.value = '50';
        select.dispatchEvent(new Event('change'));
        expect(btn.textContent).toBe('Tip R50 with Paystack');

        // Bad email does not invoke PaystackPop.setup
        email.value = 'not-an-email';
        form.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(capturedOpts).toBeNull();
        expect(status.textContent).toContain('email');

        // Valid email opens Paystack with plain callbacks + SKTIP- ref
        email.value = 'supporter@example.com';
        form.dispatchEvent(new Event('submit', { cancelable: true }));
        expect(capturedOpts).not.toBeNull();
        expect(capturedOpts.currency).toBe('ZAR');
        expect(capturedOpts.amount).toBe(5000);
        expect(capturedOpts.ref).toMatch(/^SKTIP-[A-Za-z0-9_-]{8,}$/);
        expect(Object.prototype.toString.call(capturedOpts.callback)).toBe('[object Function]');
        expect(Object.prototype.toString.call(capturedOpts.onClose)).toBe('[object Function]');
        expect(openIframe).toHaveBeenCalledTimes(1);

        // Simulate Paystack callback -> POST kind:'tip' -> zero entitlement writes
        capturedOpts.callback({ reference: capturedOpts.ref });
        await new Promise((r) => setTimeout(r, 10));

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [calledUrl, calledInit] = fetchMock.mock.calls[0];
        expect(calledUrl).toBe('/api/paystack/verify');
        expect(JSON.parse(calledInit.body)).toEqual({
            kind: 'tip',
            reference: capturedOpts.ref,
            amountKobo: 5000,
        });
        expect(status.textContent).toContain('Tip received (R50)');
        expect(sessionStorage.getItem('paystack_licence_key')).toBeNull();
        expect(localStorage.length).toBe(0);
    });
});
