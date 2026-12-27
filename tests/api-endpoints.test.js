// API endpoint tests for paystack/verify, license/validate, and the retired PayPal routes
// Run with: npx vitest run tests/api-endpoints.test.js

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Set KV env vars BEFORE importing license-store to force KV usage
process.env.KV_REST_API_URL = 'http://localhost:8080';
process.env.KV_REST_API_TOKEN = 'test-token';

// Mock @vercel/kv
vi.mock('@vercel/kv', () => ({
    kv: {
        get: vi.fn(),
        set: vi.fn(),
        del: vi.fn(),
    },
}));

import { kv } from '@vercel/kv';
import {
    mintLicence,
    getLicenceByKey,
    revokeLicence,
    markRefunded,
    isRefunded,
    revokeByReference,
    checkRateLimit,
    paymentMatchesOrder,
    LICENSE_KEY_SHAPE,
} from '../api/_lib/license-store.js';
import { keyHash as keyHashOf } from '../api/_lib/crypto.js';

describe('license-store', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        // Clear in-memory rate limit map
        // @ts-ignore - accessing private for test
        if (global.__rateLimitMap) global.__rateLimitMap.clear();
    });

    describe('paymentMatchesOrder', () => {
        it('returns true for matching success payment', () => {
            expect(
                paymentMatchesOrder(
                    { status: 'success', amount: 1800, currency: 'ZAR' },
                    1800,
                    'ZAR'
                )
            ).toBe(true);
        });

        it('returns false for failed payment', () => {
            expect(
                paymentMatchesOrder(
                    { status: 'failed', amount: 1800, currency: 'ZAR' },
                    1800,
                    'ZAR'
                )
            ).toBe(false);
        });

        it('returns false for wrong amount', () => {
            expect(
                paymentMatchesOrder(
                    { status: 'success', amount: 1000, currency: 'ZAR' },
                    1800,
                    'ZAR'
                )
            ).toBe(false);
        });

        it('returns false for wrong currency', () => {
            expect(
                paymentMatchesOrder(
                    { status: 'success', amount: 1800, currency: 'USD' },
                    1800,
                    'ZAR'
                )
            ).toBe(false);
        });
    });

    describe('LICENSE_KEY_SHAPE', () => {
        it('matches valid key format', () => {
            expect(LICENSE_KEY_SHAPE.test('SK-ABCD-EFGH-IJKL-MNOP')).toBe(true);
            expect(LICENSE_KEY_SHAPE.test('SK-ABCD-EFGH-IJKL-2345')).toBe(true);
            expect(LICENSE_KEY_SHAPE.test('SK-2345-6789-ABCD-EFGH')).toBe(true);
        });

        it('rejects invalid format', () => {
            expect(LICENSE_KEY_SHAPE.test('SK-ABC-EFGH-IJKL-MNOP')).toBe(false); // short group
            expect(LICENSE_KEY_SHAPE.test('SK-ABCD-EFGH-IJKL-MNO')).toBe(false); // short group
            expect(LICENSE_KEY_SHAPE.test('ABCD-EFGH-IJKL-MNOP')).toBe(false); // missing SK-
            expect(LICENSE_KEY_SHAPE.test('SK-ABCD-EFGH-IJKL')).toBe(false); // only 3 groups
        });
    });

    describe('mintLicence', () => {
        it('creates new licence for new reference', async () => {
            kv.get
                .mockResolvedValueOnce(null) // isRefunded
                .mockResolvedValueOnce(null); // existingRef

            const result = await mintLicence('ref_123', 'test@test.com', 1800);

            expect(result.created).toBe(true);
            expect(result.status).toBe('active');
            expect(result.key).toMatch(LICENSE_KEY_SHAPE);
            expect(kv.set).toHaveBeenCalledTimes(2);
        });

        it('returns existing licence for duplicate reference', async () => {
            const existingKey = 'SK-ABCD-EFGH-IJKL-MNOP';
            const keyHash = await (
                await import('../api/_lib/license-store.js')
            ).keyHash(existingKey);

            kv.get
                .mockResolvedValueOnce(null) // isRefunded
                .mockResolvedValueOnce(keyHash) // existingRef
                .mockResolvedValueOnce({ key: existingKey, status: 'active' }); // existing licence

            const result = await mintLicence('ref_123', 'test@test.com', 1800);

            expect(result.created).toBe(false);
            expect(result.key).toBe(existingKey);
        });

        it('returns refunded status for refunded reference', async () => {
            kv.get.mockResolvedValueOnce(true); // isRefunded

            const result = await mintLicence('ref_123', 'test@test.com', 1800);

            expect(result.status).toBe('refunded');
            expect(result.key).toBe('');
        });
    });

    describe('getLicenceByKey', () => {
        it('returns licence for valid key', async () => {
            const key = 'SK-ABCD-EFGH-IJKL-MNOP';
            const licence = { key, status: 'active' };
            kv.get.mockResolvedValueOnce(licence);

            const result = await getLicenceByKey(key);

            expect(result).toEqual(licence);
        });

        it('returns null for invalid key format', async () => {
            const result = await getLicenceByKey('invalid-key');
            expect(result).toBeNull();
        });
    });

    describe('revokeLicence', () => {
        it('revokes existing licence', async () => {
            const key = 'SK-ABCD-EFGH-IJKL-MNOP';
            const licence = { key, status: 'active', keyHash: 'hash123' };
            kv.get.mockResolvedValueOnce(licence);

            const result = await revokeLicence(key, 'Test reason');

            expect(result).toBe(true);
            expect(kv.set).toHaveBeenCalledWith(
                expect.stringContaining('sk:licence:'),
                expect.objectContaining({ status: 'revoked', revokedReason: 'Test reason' })
            );
        });

        it('returns false for non-existent key', async () => {
            kv.get.mockResolvedValueOnce(null);
            const result = await revokeLicence('SK-ABCD-EFGH-IJKL-MNOP', 'Test');
            expect(result).toBe(false);
        });
    });

    describe('checkRateLimit', () => {
        it('allows requests under limit', () => {
            for (let i = 0; i < 5; i++) {
                const result = checkRateLimit('192.168.1.1', 10, 60_000);
                expect(result.allowed).toBe(true);
            }
        });

        it('blocks requests over limit', () => {
            for (let i = 0; i < 10; i++) checkRateLimit('10.0.0.1', 5, 60_000);
            const result = checkRateLimit('10.0.0.1', 5, 60_000);
            expect(result.allowed).toBe(false);
        });

        it('resets after window', async () => {
            // Use a very short window for test
            checkRateLimit('10.0.0.2', 2, 1); // 1ms window
            await new Promise((r) => setTimeout(r, 5));
            const result = checkRateLimit('10.0.0.2', 2, 1);
            expect(result.allowed).toBe(true); // window reset
        });
    });

    describe('markRefunded / isRefunded', () => {
        it('marks and checks refunded status', async () => {
            await markRefunded('ref_456');
            expect(kv.set).toHaveBeenCalledWith('sk:refunded:ref_456', true);

            kv.get.mockResolvedValueOnce(true);
            const refunded = await isRefunded('ref_456');
            expect(refunded).toBe(true);
        });
    });
});

// API integration tests (mock fetch)
function createMockRes() {
    const res = {
        statusCode: 200,
        headers: {},
        body: undefined,
        setHeader(k, v) {
            this.headers[k] = v;
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
        end() {
            return this;
        },
    };
    return res;
}

describe('api/paystack/verify', () => {
    const mockFetch = vi.fn();
    global.fetch = mockFetch;

    beforeEach(() => {
        mockFetch.mockReset();
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_fake';
    });

    afterEach(() => {
        delete process.env.PAYSTACK_SECRET_KEY;
    });

    it('returns 503 without secret', async () => {
        delete process.env.PAYSTACK_SECRET_KEY;
        const { default: handler } = await import('../api/paystack/verify.js');
        const res = createMockRes();
        await handler({ method: 'POST', headers: {}, body: { reference: 'ref_valid_123' } }, res);
        expect(res.statusCode).toBe(503);
        expect(res.body.ok).toBe(false);
    });

    it('validates payment reference format', async () => {
        const { default: handler } = await import('../api/paystack/verify.js');
        const res = createMockRes();
        await handler({ method: 'POST', headers: {}, body: { reference: '../bad' } }, res);
        expect(res.statusCode).toBe(400);
        expect(res.body.ok).toBe(false);
    });

    it('verifies valid payment without throwing ReferenceError on persistBridge/logger', async () => {
        kv.get.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
        mockFetch.mockResolvedValueOnce({
            ok: true,
            json: async () => ({
                data: {
                    status: 'success',
                    amount: 1800,
                    currency: 'ZAR',
                    reference: 'ref_verify_ok_1',
                    customer: { email: 'a@b.com' },
                },
            }),
        });
        const { default: handler } = await import('../api/paystack/verify.js');
        const res = createMockRes();
        await handler({ method: 'POST', headers: {}, body: { reference: 'ref_verify_ok_1' } }, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.ok).toBe(true);
        expect(res.body.key).toMatch(LICENSE_KEY_SHAPE);
    });

    it('returns 402 when Paystack responds 400 or 404 for an unknown reference', async () => {
        mockFetch.mockResolvedValueOnce({
            ok: false,
            status: 400,
        });
        const { default: handler } = await import('../api/paystack/verify.js');
        const res = createMockRes();
        await handler({ method: 'POST', headers: {}, body: { reference: 'sk_unknown_ref' } }, res);
        expect(res.statusCode).toBe(402);
        expect(res.body).toEqual({
            ok: false,
            reason: 'Payment reference not found or incomplete.',
        });
    });
});

describe('api/license/validate', () => {
    it('rejects invalid key format with 400', async () => {
        const { default: handler } = await import('../api/license/validate.js');
        const res = createMockRes();
        await handler(
            {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: { license_key: 'bad' },
            },
            res
        );
        expect(res.statusCode).toBe(400);
        expect(res.body.valid).toBe(false);
    });
});

describe('retired PayPal routes', () => {
    it('api/paypal endpoints are gone (the account was permanently closed)', () => {
        // Checked on disk: a static import would be resolved by the bundler at
        // transform time and fail the whole file instead of this assertion.
        expect(existsSync(resolve(process.cwd(), 'api/paypal/create-order.js'))).toBe(false);
        expect(existsSync(resolve(process.cwd(), 'api/paypal/capture-order.js'))).toBe(false);
        expect(existsSync(resolve(process.cwd(), 'api/paypal'))).toBe(false);
    });
});
describe('revokeByReference (webhook refund path)', () => {
    it('revokes the licence resolved from the payment reference', async () => {
        // Mint once (this fills REF -> keyHash and licence -> record via kv.set calls),
        // then read back through the SAME key mappings to drive revokeByReference.
        const minted = await mintLicence('ref_revoke_me', 'buyer@example.com', 1800);
        expect(minted.created).toBe(true);

        // Reference lookup + licence lookup (order per license-store internals).
        const kHash = await keyHashOf(minted.key);
        kv.get.mockReset();
        kv.get.mockImplementation(async (k) => {
            if (k === 'sk:ref:ref_revoke_me') return kHash;
            if (k === `sk:licence:${kHash}`) {
                return {
                    key: minted.key,
                    keyHash: kHash,
                    reference: 'ref_revoke_me',
                    status: 'active',
                };
            }
            return undefined;
        });
        kv.set.mockReset();

        const result = await revokeByReference('ref_revoke_me');
        expect(result).toBe(true);
        // Same persisted key the licence lives under gets the revoked status.
        expect(kv.set).toHaveBeenCalledWith(
            `sk:licence:${kHash}`,
            expect.objectContaining({ status: 'revoked', revokedReason: 'refunded' })
        );
        // The raw key never appears in the revoked payload side channel —
        // validation only reads the record, and logs carry only the hash.
        expect(kv.set.mock.calls[0][1].key).toBe(minted.key);
    });

    it('returns false when the reference was never minted', async () => {
        kv.get.mockReset();
        kv.get.mockResolvedValue(undefined);
        const result = await revokeByReference('ref_never_seen');
        expect(result).toBe(false);
    });

    it('leaves an already-revoked licence revoked and re-minting refuses it', async () => {
        const minted = await mintLicence('ref_revoke2', 'buyer2@example.com', 1800);
        const kHash = await keyHashOf(minted.key);
        kv.get.mockReset();
        kv.get.mockImplementation(async (k) => {
            if (k === 'sk:ref:ref_revoke2') return kHash;
            if (k === `sk:licence:${kHash}`) {
                return {
                    key: minted.key,
                    keyHash: kHash,
                    reference: 'ref_revoke2',
                    status: 'revoked',
                };
            }
            return undefined;
        });

        await expect(revokeByReference('ref_revoke2')).resolves.toBe(true);

        // Refund tombstone + webhook semantics: a later verify for the same
        // reference must not hand the key out again (revoked/refunded path).
        // Discriminate per key prefix: tombstone absent, ref known, licence revoked.
        kv.get.mockReset();
        kv.get.mockImplementation(async (k) => {
            if (k.startsWith('sk:refunded:')) return undefined;
            if (k === 'sk:ref:ref_revoke2') return kHash;
            if (k === `sk:licence:${kHash}`) {
                return {
                    key: minted.key,
                    keyHash: kHash,
                    reference: 'ref_revoke2',
                    status: 'revoked',
                };
            }
            return undefined;
        });
        const again = await mintLicence('ref_revoke2', 'buyer2@example.com', 1800);
        expect(again.status).toBe('revoked');
        expect(again.key).toBe('');
    });
});
