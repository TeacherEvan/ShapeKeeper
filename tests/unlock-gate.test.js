import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    LICENSE_STORAGE_KEY,
    getValidateUrl,
    isPaywallEnabled,
    openUnlockGate,
    revalidateStoredLicense,
    validateLicenseKey,
} from '../src/ui/UnlockGate.js';

describe('UnlockGate licence validation', () => {
    const originalFetch = global.fetch;

    beforeEach(() => {
        localStorage.clear();
        window.PAYWALL_ENABLED = undefined;
        window.LICENSE_VALIDATE_URL = undefined;
    });

    afterEach(() => {
        global.fetch = originalFetch;
        vi.restoreAllMocks();
    });

    it('stays off unless the flag is exactly true', () => {
        expect(isPaywallEnabled()).toBe(false);
        window.PAYWALL_ENABLED = 'true';
        expect(isPaywallEnabled()).toBe(false);
        window.PAYWALL_ENABLED = true;
        expect(isPaywallEnabled()).toBe(true);
    });

    it('defaults to the same-origin licence endpoint (Lemon Squeezy rail excluded)', () => {
        expect(getValidateUrl()).toBe('/api/license/validate');
    });

    it('accepts a key the seller reports valid', async () => {
        global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ valid: true }) }));
        await expect(validateLicenseKey('ABC-123')).resolves.toEqual({ valid: true, reason: '' });

        expect(global.fetch).toHaveBeenCalledTimes(1);
        const [url, init] = global.fetch.mock.calls[0];
        expect(url).toBe('/api/license/validate');
        expect(init.method).toBe('POST');
        expect(init.body).toBe('license_key=ABC-123');
    });

    it('rejects a key the seller reports inactive', async () => {
        global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ valid: false }) }));
        const result = await validateLicenseKey('NOPE');
        expect(result.valid).toBe(false);
        expect(result.reason).toMatch(/not active/);
    });

    it('does not turn a network failure into a purchase', async () => {
        global.fetch = vi.fn(async () => {
            throw new Error('offline');
        });
        const result = await validateLicenseKey('ABC-123');
        expect(result.valid).toBe(false);
        expect(result.reason).toMatch(/Could not reach/);
    });

    it('refuses an empty key without touching the network', async () => {
        global.fetch = vi.fn();
        const result = await validateLicenseKey('   ');
        expect(result.valid).toBe(false);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('P1-06: persists the submitted key even if input is cleared during validation fetch', async () => {
        document.body.innerHTML = '';
        window.PAYWALL_ENABLED = true;
        let resolveFetch;
        global.fetch = vi.fn(
            () =>
                new Promise((res) => {
                    resolveFetch = res;
                })
        );
        const onUnlocked = vi.fn();
        openUnlockGate({ onUnlocked });

        const dialog = document.querySelector('[data-testid="unlock-gate"]');
        const input = dialog?.querySelector('input[data-testid="unlock-gate-key"]');
        const form = dialog?.querySelector('form');
        expect(input).not.toBeNull();
        expect(form).not.toBeNull();
        input.value = '  SK-ABCD-EFGH-JKLM-NPQR  ';
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        // User clears input while validation is in flight
        input.value = '';
        resolveFetch({ ok: true, json: async () => ({ valid: true }) });
        await new Promise((r) => setTimeout(r, 15));

        expect(localStorage.getItem('shapekeeper_license.v1')).toContain('SK-ABCD-EFGH-JKLM-NPQR');
        expect(onUnlocked).toHaveBeenCalledTimes(1);
    });

    it('P2-4: revalidateStoredLicense deletes revoked key from localStorage but keeps it on transient 503', async () => {
        window.PAYWALL_ENABLED = true;
        localStorage.setItem(
            LICENSE_STORAGE_KEY,
            JSON.stringify({ key: 'SK-ABCD-EFGH-JKLM-NPQR' })
        );

        global.fetch = vi.fn(async () => ({ ok: false, status: 503 }));
        const transient = await revalidateStoredLicense();
        expect(transient.checked).toBe(false);
        expect(localStorage.getItem(LICENSE_STORAGE_KEY)).not.toBeNull();

        global.fetch = vi.fn(async () => ({ ok: true, json: async () => ({ valid: false }) }));
        const revoked = await revalidateStoredLicense();
        expect(revoked).toEqual({ checked: true, valid: false });
        expect(localStorage.getItem(LICENSE_STORAGE_KEY)).toBeNull();
    });
});
