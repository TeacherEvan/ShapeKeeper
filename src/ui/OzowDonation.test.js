/**
 * Tests for OzowDonation.js — run with Vitest in Node (jsdom).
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

describe('OzowDonation utilities', () => {
    it('formats ZAR cents correctly', async () => {
        const { formatZAR } = await import('./OzowDonation.js');
        expect(formatZAR(500)).toBe('R5.00');
        expect(formatZAR(2000)).toBe('R20.00');
        expect(formatZAR(5000)).toBe('R50.00');
        expect(formatZAR(12900)).toBe('R129.00');
    });

    it('shouldShowOzowDonationPrompt returns false when PAYWALL_ENABLED', async () => {
        global.window.PAYWALL_ENABLED = true;
        const { shouldShowOzowDonationPrompt } = await import('./OzowDonation.js');
        expect(shouldShowOzowDonationPrompt(5)).toBe(false);
    });

    it('shouldShowOzowDonationPrompt returns false for non-multiple-of-5 levels', async () => {
        global.window.PAYWALL_ENABLED = false;
        global.localStorage.getItem.mockReturnValue(null);
        const { shouldShowOzowDonationPrompt } = await import('./OzowDonation.js');
        expect(shouldShowOzowDonationPrompt(1)).toBe(false);
        expect(shouldShowOzowDonationPrompt(2)).toBe(false);
        expect(shouldShowOzowDonationPrompt(3)).toBe(false);
        expect(shouldShowOzowDonationPrompt(4)).toBe(false);
        expect(shouldShowOzowDonationPrompt(5)).toBe(true);
        expect(shouldShowOzowDonationPrompt(10)).toBe(true);
    });

    it('shouldShowOzowDonationPrompt respects force flag', async () => {
        global.window.PAYWALL_ENABLED = false;
        global.localStorage.getItem.mockReturnValue(null);
        const { shouldShowOzowDonationPrompt } = await import('./OzowDonation.js');
        expect(shouldShowOzowDonationPrompt(1, { force: true })).toBe(true);
    });

    it('shouldShowOzowDonationPrompt returns false for dismissed levels', async () => {
        global.window.PAYWALL_ENABLED = false;
        global.localStorage.getItem.mockReturnValue(
            JSON.stringify({ lastPromptLevel: 5, dismissedUntil: 0 })
        );
        const { shouldShowOzowDonationPrompt } = await import('./OzowDonation.js');
        expect(shouldShowOzowDonationPrompt(5)).toBe(false);
    });

    it('shouldShowOzowDonationPrompt returns false when dismissedUntil is in future', async () => {
        global.window.PAYWALL_ENABLED = false;
        global.localStorage.getItem.mockReturnValue(
            JSON.stringify({ lastPromptLevel: 0, dismissedUntil: Date.now() + 86400000 })
        );
        const { shouldShowOzowDonationPrompt } = await import('./OzowDonation.js');
        expect(shouldShowOzowDonationPrompt(5)).toBe(false);
    });
});

describe('getWiseDonationUrl validation', () => {
    it('accepts a well-formed https Wise link', async () => {
        global.window.WISE_DONATION_URL = 'https://wise.com/pay/me/ewaldtb';
        const { getWiseDonationUrl } = await import('./OzowDonation.js');
        expect(getWiseDonationUrl()).toBe('https://wise.com/pay/me/ewaldtb');
    });

    it('trims surrounding whitespace', async () => {
        global.window.WISE_DONATION_URL = '  https://wise.com/pay/me/ewaldtb  ';
        const { getWiseDonationUrl } = await import('./OzowDonation.js');
        expect(getWiseDonationUrl()).toBe('https://wise.com/pay/me/ewaldtb');
    });

    it.each([
        ['unset', undefined],
        ['empty', ''],
        ['whitespace only', '   '],
        ['non-string', 12345],
        ['javascript scheme', 'javascript:alert(1)'],
        ['data scheme', 'data:text/html,<script>alert(1)</script>'],
        ['malformed', 'not a url at all'],
    ])('returns empty for %s', async (_label, value) => {
        if (value === undefined) delete global.window.WISE_DONATION_URL;
        else global.window.WISE_DONATION_URL = value;
        const { getWiseDonationUrl } = await import('./OzowDonation.js');
        expect(getWiseDonationUrl()).toBe('');
    });

    it('returns empty when window is undefined (SSR/no-DOM)', async () => {
        const savedWindow = global.window;
        // @ts-expect-error - simulating a non-browser environment
        global.window = undefined;
        try {
            const { getWiseDonationUrl } = await import('./OzowDonation.js');
            expect(getWiseDonationUrl()).toBe('');
        } finally {
            global.window = savedWindow;
        }
    });
});
