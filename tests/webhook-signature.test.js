// Webhook signature scheme tests for api/paystack/webhook.js
// Run with: npx vitest run tests/webhook-signature.test.js
//
// Paystack signs the RAW request body with HMAC-SHA512(secret) as 128 hex
// chars. These tests pin that exact scheme:
//   - a correctly signed raw body is accepted;
//   - an HMAC computed over re-serialised JSON (the old broken behaviour)
//     is rejected;
//   - non-128-hex or wrong signatures are rejected before any store work;
//   - charge.refunded marks the refund tombstone AND revokes the licence.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Readable } from 'node:stream';

vi.mock('../api/_lib/license-store.js', () => ({
    markRefunded: vi.fn(async () => true),
    revokeByReference: vi.fn(async () => true),
    revokeLicence: vi.fn(async () => true),
    isRefunded: vi.fn(async () => false),
    getLicenceByKey: vi.fn(async () => null),
    persistBridgeRevoke: vi.fn(async () => ({ bridged: false })),
}));

vi.mock('../api/_lib/logger.js', () => ({
    logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    },
    alertSignatureFailure: vi.fn(),
    alertRefundedCharge: vi.fn(),
    alertUnhandledEvent: vi.fn(),
    alertWebhookError: vi.fn(),
}));

const SECRET = 'sk_test_webhooksignaturetestsecret0000000000000000';

function mockReq(rawBody, headers = {}) {
    const stream = Readable.from([Buffer.from(rawBody, 'utf8')]);
    stream.method = headers.__method || 'POST';
    stream.headers = headers;
    return stream;
}

function mockRes() {
    const res = {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
        end: vi.fn(),
    };
    return res;
}

async function hmac512Hex(message) {
    const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(SECRET),
        { name: 'HMAC', hash: 'SHA-512' },
        false,
        ['sign']
    );
    const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
    return Array.from(new Uint8Array(bytes))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

async function callHandler(rawBody, signature) {
    const { default: handler } = await import('../api/paystack/webhook.js');
    const req = mockReq(rawBody, {
        'content-type': 'application/json',
        'x-paystack-signature': signature,
    });
    const res = mockRes();
    await handler(req, res);
    return res;
}

const chargeSuccessBody = JSON.stringify({
    event: 'charge.success',
    data: { reference: 'ref_abc123', amount: 1800, currency: 'ZAR', status: 'success' },
});

describe('Paystack webhook signature (api/paystack/webhook.js)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        process.env.PAYSTACK_SECRET_KEY = SECRET;
    });

    afterEach(() => {
        delete process.env.PAYSTACK_SECRET_KEY;
    });

    it('accepts an HMAC-SHA512 signature over the exact raw body', async () => {
        const sig = await hmac512Hex(chargeSuccessBody);
        const res = await callHandler(chargeSuccessBody, sig);
        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual({ received: true });
    });

    it('rejects a signature computed over re-serialised JSON (old bug)', async () => {
        const parsed = JSON.parse(chargeSuccessBody);
        const reordered = JSON.stringify({ data: parsed.data, event: parsed.event });
        expect(reordered).not.toBe(chargeSuccessBody);
        const wrongSig = await hmac512Hex(reordered);
        const res = await callHandler(chargeSuccessBody, wrongSig);
        expect(res.statusCode).toBe(401);
    });

    it('rejects a plain SHA-512 concatenation (old bug, not HMAC)', async () => {
        const digest = await crypto.subtle.digest(
            'SHA-512',
            new TextEncoder().encode(chargeSuccessBody + SECRET)
        );
        const plain = Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
        const res = await callHandler(chargeSuccessBody, plain);
        expect(res.statusCode).toBe(401);
    });

    it('rejects a tampered payload even with a signature present', async () => {
        const sig = await hmac512Hex(chargeSuccessBody);
        const tampered = chargeSuccessBody.replace('1800', '10');
        const res = await callHandler(tampered, sig);
        expect(res.statusCode).toBe(401);
    });

    it('rejects non-128-hex signatures before comparing', async () => {
        const shortSig = 'a'.repeat(64);
        const res = await callHandler(chargeSuccessBody, shortSig);
        expect(res.statusCode).toBe(401);

        const junkSig = 'not-hex-at-all';
        const res2 = await callHandler(chargeSuccessBody, junkSig);
        expect(res2.statusCode).toBe(401);
    });

    it('rejects a missing signature', async () => {
        const { default: handler } = await import('../api/paystack/webhook.js');
        const req = mockReq(chargeSuccessBody, { 'content-type': 'application/json' });
        const res = mockRes();
        await handler(req, res);
        expect(res.statusCode).toBe(401);
    });

    it('returns 503 when the secret is not configured', async () => {
        delete process.env.PAYSTACK_SECRET_KEY;
        const res = await callHandler(chargeSuccessBody, 'f'.repeat(128));
        expect(res.statusCode).toBe(503);
    });

    it('returns 405 for non-POST', async () => {
        const { default: handler } = await import('../api/paystack/webhook.js');
        const req = mockReq(chargeSuccessBody, { __method: 'GET' });
        const res = mockRes();
        await handler(req, res);
        expect(res.statusCode).toBe(405);
    });

    it('returns 400 for signed but malformed JSON', async () => {
        const bad = 'this is not json';
        const sig = await hmac512Hex(bad);
        const res = await callHandler(bad, sig);
        expect(res.statusCode).toBe(400);
    });

    it('marks refund tombstone AND revokes the licence on charge.refunded', async () => {
        const store = await import('../api/_lib/license-store.js');
        const body = JSON.stringify({
            event: 'charge.refunded',
            data: { reference: 'ref_abc123', amount: 1800, currency: 'ZAR' },
        });
        const sig = await hmac512Hex(body);
        const res = await callHandler(body, sig);

        expect(res.statusCode).toBe(200);
        expect(store.markRefunded).toHaveBeenCalledWith('ref_abc123');
        expect(store.revokeByReference).toHaveBeenCalledWith('ref_abc123');
        // Tombstone lands BEFORE the revoke (out-of-order late charge.success
        // must never mint active licences for refunded money).
        const tombstoneCall = store.markRefunded.mock.invocationCallOrder[0];
        const revokeCall = store.revokeByReference.mock.invocationCallOrder[0];
        expect(tombstoneCall).toBeLessThan(revokeCall);
    });

    it('does not mint or mutate state on charge.success (verify endpoint owns minting)', async () => {
        const store = await import('../api/_lib/license-store.js');
        const sig = await hmac512Hex(chargeSuccessBody);
        const res = await callHandler(chargeSuccessBody, sig);
        expect(res.statusCode).toBe(200);
        expect(store.markRefunded).not.toHaveBeenCalled();
        expect(store.revokeByReference).not.toHaveBeenCalled();
    });

    it('acknowledges unhandled event types with 200 but alerts', async () => {
        const loggerMod = await import('../api/_lib/logger.js');
        const body = JSON.stringify({
            event: 'subscription.create',
            data: { reference: 'ref_abc123' },
        });
        const sig = await hmac512Hex(body);
        const res = await callHandler(body, sig);
        expect(res.statusCode).toBe(200);
        expect(loggerMod.alertUnhandledEvent).toHaveBeenCalledWith(
            'subscription.create',
            expect.anything()
        );
    });
});
