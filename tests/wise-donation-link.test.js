/**
 * Integration tests for the Wise tip link inside the support modal.
 *
 * SECOND PASS: these tests exercise the REAL modal built by OzowDonation.js
 * (ensureModal -> buildModalHTML). No hand-built fake DOM — a fake would pass
 * even if the production code never rendered the Wise button at all.
 *
 * Wise has NO per-payment webhook. Two properties are pinned: the option is an
 * external link that opens safely, and resolving it can never be mistaken for
 * a confirmed donation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getWiseDonationUrl, maybeShowOzowDonationPrompt } from '../src/ui/OzowDonation.js';

const MODAL_ID = 'ozowDonationModal';
const WISE_ID = 'wiseDonationOption';
const CLOSE_ID = 'ozowDonationClose';
const WISE_URL = 'https://wise.com/pay/me/ewaldtb';

describe('Wise link in the REAL support modal', () => {
    beforeEach(() => {
        localStorage.clear();
        // Empty body: the module must construct its own modal from buildModalHTML().
        document.body.innerHTML = '';
        window.PAYWALL_ENABLED = false;
        window.WISE_DONATION_URL = WISE_URL;
        window.open = vi.fn(() => null);
        window.ShapeKeeperConvexShared = { runMutation: vi.fn() };
    });

    afterEach(() => {
        vi.restoreAllMocks();
        delete window.WISE_DONATION_URL;
        document.body.innerHTML = '';
    });

    it('buildModalHTML renders the Wise button beside the three Ozow tiers', async () => {
        const promise = maybeShowOzowDonationPrompt({ level: 5, force: true });
        const modal = document.getElementById(MODAL_ID);
        expect(modal).not.toBeNull();

        const products = modal.querySelectorAll('.ozow-donation-product');
        expect(products.length).toBe(3);
        expect([...products].map((b) => b.dataset.productId)).toEqual([
            'shapekeeper-donation-small',
            'shapekeeper-donation-medium',
            'shapekeeper-donation-large',
        ]);

        const wise = modal.querySelector(`#${WISE_ID}`);
        expect(wise).not.toBeNull();
        expect(wise.textContent).toContain('Send via Wise');
        expect(wise.closest('.ozow-donation-other')).not.toBeNull();
        document.getElementById(CLOSE_ID).click();
        await promise;
    });

    it('opens the REAL Wise button in a new tab with noopener/noreferrer', async () => {
        const promise = maybeShowOzowDonationPrompt({ level: 5, force: true });
        document.getElementById(WISE_ID).click();
        const result = await promise;

        expect(window.open).toHaveBeenCalledWith(WISE_URL, '_blank', 'noopener,noreferrer');
        expect(result).toBe('opened-wise');
    });

    it('never calls Convex or reports "donated" for a Wise click', async () => {
        const promise = maybeShowOzowDonationPrompt({ level: 5, force: true });
        document.getElementById(WISE_ID).click();
        const result = await promise;

        expect(window.ShapeKeeperConvexShared.runMutation).not.toHaveBeenCalled();
        expect(result).not.toBe('donated');
        expect(result).not.toBe('received');
    });

    it.each(['', 'javascript:alert(1)', 'data:text/html,x', 'not a url', 'ftp://wise.com/x'])(
        'renders NO Wise button for invalid config %j (fail-closed at build time)',
        async (badUrl) => {
            window.WISE_DONATION_URL = badUrl;
            const promise = maybeShowOzowDonationPrompt({ level: 5, force: true });
            const modal = document.getElementById(MODAL_ID);
            expect(modal).not.toBeNull();
            expect(modal.querySelector(`#${WISE_ID}`)).toBeNull();
            expect(getWiseDonationUrl()).toBe('');
            // Ozow tiers must still be present — disabling Wise never disables Ozow.
            expect(modal.querySelectorAll('.ozow-donation-product').length).toBe(3);
            document.getElementById(CLOSE_ID).click();
            await promise;
        }
    );

    it('keeps the Wise button as a real focusable inside the modal', async () => {
        const promise = maybeShowOzowDonationPrompt({ level: 5, force: true });
        const wise = document.getElementById(WISE_ID);
        const close = document.getElementById(CLOSE_ID);
        const products = [...document.querySelectorAll('.ozow-donation-product')];

        // Structural proof: the button is a native, enabled, tabbable control
        // inside the same dialog as the Ozow tiers (jsdom has no native Tab
        // traversal, so a keydown-based "tab moves focus" assertion is vacuous).
        expect(wise.tagName).toBe('BUTTON');
        expect(wise.disabled).toBe(false);
        expect(wise.getAttribute('tabindex')).not.toBe('-1');
        expect(wise.closest(`#${MODAL_ID}`)).not.toBeNull();
        wise.focus();
        expect(document.activeElement).toBe(wise);

        // Boundary wrap: the last element is close, the first is a product.
        close.focus();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        expect(document.activeElement).toBe(products[0]);
        products[0].focus();
        document.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true })
        );
        expect(document.activeElement).toBe(close);

        close.click();
        await promise;
    });

    it('stays dormant in the paid edition — a paid game must not ask for tips', async () => {
        // config.js sets PAYWALL_ENABLED=true (owner decision 2026-10-29).
        // The guard runs BEFORE force, so neither Ozow nor Wise may appear.
        window.PAYWALL_ENABLED = true;
        const result = await maybeShowOzowDonationPrompt({ level: 5, force: true });
        expect(result).toBe('skipped');
        expect(window.open).not.toHaveBeenCalled();
        expect(getWiseDonationUrl()).toBe(WISE_URL); // config intact, UI suppressed
    });

    it('removes the Wise listener after closing so reopening does not stack', async () => {
        const first = maybeShowOzowDonationPrompt({ level: 5, force: true });
        document.getElementById(CLOSE_ID).click();
        await first;

        const second = maybeShowOzowDonationPrompt({ level: 10, force: true });
        const openSpyBefore = window.open.mock.calls.length;
        document.getElementById(WISE_ID).click();
        await second;

        expect(window.open.mock.calls.length).toBe(openSpyBefore + 1);
    });
});
