import { describe, expect, it, vi } from 'vitest';
import {
    validateLicenseHandler,
    verifyPaymentHandler,
    paystackWebhookHandler,
    cspReportHandler,
} from './http';

const ALLOWED_ORIGIN = 'https://shape-keeper.vercel.app';

describe('convex/http rate limiting and payload bounds', () => {
    it('returns 429 with Retry-After when /paystack/verify exceeds rate limit', async () => {
        const previousSecret = (globalThis as any).process?.env?.PAYSTACK_SECRET_KEY;
        if ((globalThis as any).process?.env) {
            (globalThis as any).process.env.PAYSTACK_SECRET_KEY = '';
        }
        const counts = new Map<string, number>();
        const ctx = {
            runMutation: vi.fn(async (_name: unknown, args: { action: string }) => {
                const count = (counts.get(args.action) ?? 0) + 1;
                counts.set(args.action, count);
                if (args.action === 'httpVerifyPayment' && count > 10) {
                    return { allowed: false, remaining: 0, resetMs: 45000 };
                }
                return { allowed: true, remaining: 9, resetMs: 60000 };
            }),
            runQuery: vi.fn(),
        };
        // Valid-format reference: it must consume quota (junk is rejected
        // before the rate-limit check by design).
        const reference = 'VALID_REF_1234';

        try {
            for (let i = 0; i < 10; i++) {
                const req = new Request('https://example.convex.site/paystack/verify', {
                    method: 'POST',
                    headers: {
                        origin: ALLOWED_ORIGIN,
                        'content-type': 'application/json',
                    },
                    body: JSON.stringify({ reference }),
                });
                const res = await verifyPaymentHandler(ctx, req);
                expect(res.status).toBe(503); // Payments are not configured yet
            }

            const eleventh = new Request('https://example.convex.site/paystack/verify', {
                method: 'POST',
                headers: {
                    origin: ALLOWED_ORIGIN,
                    'content-type': 'application/json',
                },
                body: JSON.stringify({ reference }), // same bucket as the first ten
            });
            const blocked = await verifyPaymentHandler(ctx, eleventh);
            expect(blocked.status).toBe(429);
            expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
        } finally {
            if ((globalThis as any).process?.env && previousSecret !== undefined) {
                (globalThis as any).process.env.PAYSTACK_SECRET_KEY = previousSecret;
            }
        }
    });

    it('returns 429 when /license/validate exceeds rate limit', async () => {
        const ctx = {
            runMutation: vi.fn(async () => ({ allowed: false, remaining: 0, resetMs: 30000 })),
            runQuery: vi.fn(),
        };
        const req = new Request('https://example.convex.site/license/validate', {
            method: 'POST',
            headers: {
                origin: ALLOWED_ORIGIN,
                'content-type': 'application/x-www-form-urlencoded',
            },
            body: 'license_key=SK-TEST-TEST-TEST-TEST',
        });
        const res = await validateLicenseHandler(ctx, req);
        expect(res.status).toBe(429);
        expect(ctx.runQuery).not.toHaveBeenCalled();
    });

    it('rejects junk licence keys with 400 without spending rate-limit quota', async () => {
        const ctx = { runMutation: vi.fn(), runQuery: vi.fn() };
        const req = new Request('https://example.convex.site/license/validate', {
            method: 'POST',
            headers: {
                origin: ALLOWED_ORIGIN,
                'content-type': 'application/x-www-form-urlencoded',
            },
            body: 'license_key=junk',
        });
        const res = await validateLicenseHandler(ctx, req);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
            valid: false,
            reason: 'Enter the key from your receipt',
        });
        expect(ctx.runMutation).not.toHaveBeenCalled();
    });

    it('lets a well-shaped licence key reach the rate-limit mutation', async () => {
        const consume = vi.fn(async () => ({ allowed: false, remaining: 0, resetMs: 30000 }));
        const ctx = { runMutation: consume, runQuery: vi.fn() };
        const req = new Request('https://example.convex.site/license/validate', {
            method: 'POST',
            headers: {
                origin: ALLOWED_ORIGIN,
                'content-type': 'application/x-www-form-urlencoded',
            },
            body: 'license_key=SK-ABCD-EFGH-JKLM-NPQR',
        });
        const res = await validateLicenseHandler(ctx, req);
        expect(res.status).toBe(429); // the mock rate limiter denies the request
        expect(consume).toHaveBeenCalled();
    });

    it('rejects oversized webhook payloads (> 64 KiB) with 413 before HMAC', async () => {
        const ctx = { runMutation: vi.fn(), runQuery: vi.fn() };
        const oversized = 'x'.repeat(70000);
        const req = new Request('https://example.convex.site/paystack/webhook', {
            method: 'POST',
            headers: {
                'x-paystack-signature': 'a'.repeat(128),
            },
            body: oversized,
        });
        const res = await paystackWebhookHandler(ctx, req);
        expect(res.status).toBe(413);
    });
});

describe('convex/http rate-limit keys ignore spoofable IP headers', () => {
    const makeVerifyRequest = (cfIp: string, xff: string, reference: string): Request =>
        new Request('https://example.convex.site/paystack/verify', {
            method: 'POST',
            headers: {
                origin: ALLOWED_ORIGIN,
                'content-type': 'application/json',
                'cf-connecting-ip': cfIp,
                'x-forwarded-for': xff,
            },
            body: JSON.stringify({ reference }),
        });

    const allowAll = vi.fn(async (_name: unknown, _args: { action: string; key: string }) => ({
        allowed: true,
        remaining: 9,
        resetMs: 60000,
    }));

    it('uses the same per-key bucket for the same reference despite rotated spoofed IPs', async () => {
        const consume = allowAll;
        consume.mockClear();
        const ctx = { runMutation: consume, runQuery: vi.fn() };

        await verifyPaymentHandler(ctx, makeVerifyRequest('203.0.113.10', '203.0.113.10, 10.0.0.1', 'REF_BAD_0001'));
        await verifyPaymentHandler(ctx, makeVerifyRequest('198.51.100.7', '198.51.100.7, 10.0.0.2', 'REF_BAD_0001'));

        expect(consume).toHaveBeenCalledTimes(4); // per-key + global per request
        const perKey = consume.mock.calls
            .filter((call) => (call[1] as { action: string }).action === 'httpVerifyPayment')
            .map((call) => (call[1] as { key: string }).key);
        expect(new Set(perKey).size).toBe(1);
        expect(perKey[0]).toMatch(/^[0-9a-f]{64}$/); // SHA-256 of the reference
    });

    it('uses different per-key buckets for different references but ONE shared global bucket', async () => {
        const consume = allowAll;
        consume.mockClear();
        const ctx = { runMutation: consume, runQuery: vi.fn() };

        await verifyPaymentHandler(ctx, makeVerifyRequest('203.0.113.10', '203.0.113.10', 'REF_BAD_0001'));
        await verifyPaymentHandler(ctx, makeVerifyRequest('203.0.113.10', '203.0.113.10', 'REF_OTHER_0002'));

        const perKey = consume.mock.calls
            .filter((call) => (call[1] as { action: string }).action === 'httpVerifyPayment')
            .map((call) => (call[1] as { key: string }).key);
        expect(new Set(perKey).size).toBe(2); // rotated references get fresh per-key buckets

        const globalKeys = consume.mock.calls
            .filter((call) => (call[1] as { action: string }).action === 'httpVerifyPaymentGlobal')
            .map((call) => (call[1] as { key: string }).key);
        expect(new Set(globalKeys).size).toBe(1); // ...but cannot escape the shared cap
        expect(globalKeys[0]).toBe('global');
    });

    it('blocks a request when the global bucket is exhausted even with a fresh reference', async () => {
        const consume = vi.fn(async (_name: unknown, args: { action: string; key: string }) =>
            args.action === 'httpVerifyPaymentGlobal'
                ? { allowed: false, resetMs: 30000 }
                : { allowed: true }
        );
        const ctx = { runMutation: consume, runQuery: vi.fn() };
        const res = await verifyPaymentHandler(ctx, makeVerifyRequest('1.2.3.4', '1.2.3.4', 'FRESH_REF'));
        expect(res.status).toBe(429);
        expect(Number(res.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1);
    });
});

describe('convex/http CORS', () => {
    it('omits Access-Control-Allow-Origin for a disallowed origin', async () => {
        const ctx = { runMutation: vi.fn(), runQuery: vi.fn() };
        const req = new Request('https://example.convex.site/paystack/verify', {
            method: 'POST',
            headers: {
                origin: 'https://evil.example.com',
                'content-type': 'application/json',
            },
            body: JSON.stringify({ reference: 'BAD' }),
        });
        const res = await verifyPaymentHandler(ctx, req);
        expect(res.status).toBe(403);
        expect(res.headers.has('Access-Control-Allow-Origin')).toBe(false);
        expect(ctx.runMutation).not.toHaveBeenCalled();
    });
});

describe('convex/http origin check before body parse (REQ-005)', () => {
    it('rejects disallowed origin on /license/validate without parsing large body', async () => {
        const ctx = { runMutation: vi.fn(), runQuery: vi.fn() };
        // Create a large body that would be expensive to parse
        const largeBody = 'license_key=' + 'x'.repeat(5000);
        const req = new Request('https://example.convex.site/license/validate', {
            method: 'POST',
            headers: {
                origin: 'https://evil.example.com',
                'content-type': 'application/x-www-form-urlencoded',
            },
            body: largeBody,
        });
        const res = await validateLicenseHandler(ctx, req);
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ valid: false, reason: 'Origin not allowed' });
        // runMutation should not be called because origin check fails first
        expect(ctx.runMutation).not.toHaveBeenCalled();
        expect(ctx.runQuery).not.toHaveBeenCalled();
    });

    it('rejects disallowed origin on /paystack/verify without parsing large body', async () => {
        const ctx = { runMutation: vi.fn(), runQuery: vi.fn() };
        // Create a large body that would be expensive to parse
        const largeBody = JSON.stringify({ reference: 'x'.repeat(5000) });
        const req = new Request('https://example.convex.site/paystack/verify', {
            method: 'POST',
            headers: {
                origin: 'https://evil.example.com',
                'content-type': 'application/json',
            },
            body: largeBody,
        });
        const res = await verifyPaymentHandler(ctx, req);
        expect(res.status).toBe(403);
        expect(await res.json()).toEqual({ ok: false, reason: 'Origin not allowed' });
        // runMutation should not be called because origin check fails first
        expect(ctx.runMutation).not.toHaveBeenCalled();
        expect(ctx.runQuery).not.toHaveBeenCalled();
    });

    it('allows allowed origin and then parses body', async () => {
        const ctx = { runMutation: vi.fn(async () => ({ allowed: false, remaining: 0, resetMs: 30000 })), runQuery: vi.fn() };
        const req = new Request('https://example.convex.site/license/validate', {
            method: 'POST',
            headers: {
                origin: ALLOWED_ORIGIN,
                'content-type': 'application/x-www-form-urlencoded',
            },
            body: 'license_key=SK-ABCD-EFGH-JKLM-NPQR',
        });
        const res = await validateLicenseHandler(ctx, req);
        // Should reach rate limiter (which denies in this mock)
        expect(res.status).toBe(429);
        expect(ctx.runMutation).toHaveBeenCalled();
    });
});

describe('convex/http CSP report endpoint', () => {
    it('returns 204 for valid CSP violation report', async () => {
        const ctx = {};
        const violationReport = {
            'csp-report': {
                'document-uri': 'https://shape-keeper.vercel.app/',
                'referrer': '',
                'violated-directive': 'script-src',
                'effective-directive': 'script-src',
                'original-policy': "default-src 'self'; script-src 'self'",
                'blocked-uri': 'https://evil.com/script.js',
                'line-number': 42,
                'column-number': 10,
                'source-file': 'https://shape-keeper.vercel.app/index.html',
                'status-code': 200,
                'script-sample': 'alert(1)',
            },
        };
        const req = new Request('https://example.convex.site/csp-report', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(violationReport),
        });
        const res = await cspReportHandler(ctx, req);
        expect(res.status).toBe(204);
    });

    it('returns 405 for non-POST requests', async () => {
        const ctx = {};
        const req = new Request('https://example.convex.site/csp-report', {
            method: 'GET',
        });
        const res = await cspReportHandler(ctx, req);
        expect(res.status).toBe(405);
    });

    it('returns 204 even for malformed JSON (logs error)', async () => {
        const ctx = {};
        const req = new Request('https://example.convex.site/csp-report', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: 'not valid json',
        });
        const res = await cspReportHandler(ctx, req);
        expect(res.status).toBe(204);
    });
});
