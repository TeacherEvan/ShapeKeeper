import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * The Paystack payment platform IS ready. Levels 1-19 are free.
 * Levels 20-100 require a valid licence key from Paystack checkout (R18).
 * PAYWALL_ENABLED defaults to true when a valid PAYSTACK_PUBLIC_KEY is configured.
 */
describe('runtime config — Paystack level paywall', () => {
    afterEach(() => {
        delete window.PAYWALL_ENABLED;
        delete window.PAYSTACK_PUBLIC_KEY;
        vi.resetModules();
    });

    it('defaults PAYWALL_ENABLED to true with valid public key', async () => {
        delete window.PAYWALL_ENABLED;
        window.PAYSTACK_PUBLIC_KEY = 'pk_test_validkey123456789012345678901234';

        await import('../config.js');

        expect(window.PAYWALL_ENABLED).toBe(true);
    });

    it('defaults PAYWALL_ENABLED to false without public key', async () => {
        delete window.PAYWALL_ENABLED;
        window.PAYSTACK_PUBLIC_KEY = '';

        await import('../config.js');

        expect(window.PAYWALL_ENABLED).toBe(false);
    });

    it('UNLOCK_CHECKOUT_URL points to checkout.html when public key set', async () => {
        window.PAYSTACK_PUBLIC_KEY = 'pk_test_validkey123456789012345678901234';

        await import('../config.js');

        expect(window.UNLOCK_CHECKOUT_URL).toBe('/checkout.html');
    });

    it('shipped config.js enables Paystack checkout and level paywall by default', async () => {
        delete window.PAYWALL_ENABLED;
        delete window.PAYSTACK_PUBLIC_KEY;
        delete window.UNLOCK_CHECKOUT_URL;

        await import('../config.js');

        expect(window.PAYSTACK_PUBLIC_KEY).toMatch(/^pk_live_[0-9a-f]{40}$/);
        expect(window.PAYWALL_ENABLED).toBe(true);
        expect(window.UNLOCK_CHECKOUT_URL).toBe('/checkout.html');
    });
});
