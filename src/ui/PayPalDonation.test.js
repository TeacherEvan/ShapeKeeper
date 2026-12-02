/**
 * Tests for PayPalDonation.js — run with Vitest in Node (jsdom).
 *
 * The module is written for browser globals (window, document, localStorage).
 * We replicate the minimal DOM/API surface needed to exercise the logic.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// Polyfill minimal browser globals for Node
const originalWindow = global.window;
const originalDocument = global.document;
const originalLocalStorage = global.localStorage;
const originalSessionStorage = global.sessionStorage;
const originalURL = global.URL;
const originalFetch = global.fetch;
const originalRequestAnimationFrame = global.requestAnimationFrame;
const originalAddEventListener = global.addEventListener;

beforeEach(() => {
    // Reset modules
    vi.resetModules();

    // Minimal DOM
    global.document = {
        createElement: vi.fn(() => ({
            innerHTML: '',
            firstElementChild: {
                hidden: true,
                querySelectorAll: () => [],
                querySelector: () => null,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            },
            querySelector: vi.fn(),
            querySelectorAll: vi.fn(() => []),
            getElementById: vi.fn(() => ({
                hidden: true,
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
                querySelectorAll: () => [],
                querySelector: () => null,
            })),
            body: { appendChild: vi.fn() },
            activeElement: { focus: vi.fn() },
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
        })),
        getElementById: vi.fn(() => ({
            hidden: true,
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            querySelectorAll: () => [],
            querySelector: () => null,
        })),
        body: { appendChild: vi.fn() },
        activeElement: { focus: vi.fn() },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    };

    global.window = {
        localStorage: { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn() },
        sessionStorage: { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() },
        location: {
            origin: 'https://shape-keeper.vercel.app',
            pathname: '/',
            search: '',
            href: 'https://shape-keeper.vercel.app/',
        },
        history: { replaceState: vi.fn() },
        CONVEX_URL: 'https://test.convex.cloud',
        PAYWALL_ENABLED: false,
        PAYPAL_CLIENT_ID: 'TEST_CLIENT_ID',
        requestAnimationFrame: (cb) => setTimeout(cb, 0),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        toast: vi.fn(),
        ShapeKeeperConvexShared: {
            runMutation: vi.fn(),
        },
    };

    global.localStorage = global.window.localStorage;
    global.sessionStorage = global.window.sessionStorage;
    global.URL = class URL {
        constructor(url, base) {
            const match = String(url).match(/^([a-z][a-z0-9+.-]*):/i);
            // Real new URL() throws for a relative string without a base.
            if (!match && base === undefined) {
                throw new TypeError(`Invalid URL: ${url}`);
            }
            this.href = url;
            this.search = '';
            this.searchParams = new Map();
            this.protocol = match ? `${match[1].toLowerCase()}:` : ':';
        }
    };
    global.fetch = vi.fn();
});

afterEach(() => {
    global.window = originalWindow;
    global.document = originalDocument;
    global.localStorage = originalLocalStorage;
    global.sessionStorage = originalSessionStorage;
    global.URL = originalURL;
    global.fetch = originalFetch;
    global.requestAnimationFrame = originalRequestAnimationFrame;
    global.addEventListener = originalAddEventListener;
});

describe('PayPalDonation utilities', () => {
    it('formats ZAR cents correctly', async () => {
        const { formatZAR } = await import('./PayPalDonation.js');
        expect(formatZAR(500)).toBe('R5.00');
        expect(formatZAR(2000)).toBe('R20.00');
        expect(formatZAR(5000)).toBe('R50.00');
        expect(formatZAR(12900)).toBe('R129.00');
    });

    it('shouldShowPayPalDonationPrompt returns false when PAYWALL_ENABLED', async () => {
        global.window.PAYWALL_ENABLED = true;
        const { shouldShowPayPalDonationPrompt } = await import('./PayPalDonation.js');
        expect(shouldShowPayPalDonationPrompt(5)).toBe(false);
    });

    it('shouldShowPayPalDonationPrompt returns false for non-multiple-of-5 levels', async () => {
        global.window.PAYWALL_ENABLED = false;
        global.localStorage.getItem.mockReturnValue(null);
        const { shouldShowPayPalDonationPrompt } = await import('./PayPalDonation.js');
        expect(shouldShowPayPalDonationPrompt(1)).toBe(false);
        expect(shouldShowPayPalDonationPrompt(2)).toBe(false);
        expect(shouldShowPayPalDonationPrompt(3)).toBe(false);
        expect(shouldShowPayPalDonationPrompt(4)).toBe(false);
        expect(shouldShowPayPalDonationPrompt(5)).toBe(true);
        expect(shouldShowPayPalDonationPrompt(10)).toBe(true);
    });

    it('shouldShowPayPalDonationPrompt respects force flag', async () => {
        global.window.PAYWALL_ENABLED = false;
        global.localStorage.getItem.mockReturnValue(null);
        const { shouldShowPayPalDonationPrompt } = await import('./PayPalDonation.js');
        expect(shouldShowPayPalDonationPrompt(1, { force: true })).toBe(true);
    });

    it('shouldShowPayPalDonationPrompt returns false for dismissed levels', async () => {
        global.window.PAYWALL_ENABLED = false;
        global.localStorage.getItem.mockReturnValue(
            JSON.stringify({ lastPromptLevel: 5, dismissedUntil: 0 })
        );
        const { shouldShowPayPalDonationPrompt } = await import('./PayPalDonation.js');
        expect(shouldShowPayPalDonationPrompt(5)).toBe(false);
    });

    it('shouldShowPayPalDonationPrompt returns false when dismissedUntil is in future', async () => {
        global.window.PAYWALL_ENABLED = false;
        global.localStorage.getItem.mockReturnValue(
            JSON.stringify({ lastPromptLevel: 0, dismissedUntil: Date.now() + 86400000 })
        );
        const { shouldShowPayPalDonationPrompt } = await import('./PayPalDonation.js');
        expect(shouldShowPayPalDonationPrompt(5)).toBe(false);
    });
});
