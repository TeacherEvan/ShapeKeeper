import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import { cspReportHandler } from '../convex/http.ts';
import { deriveLicenceKey } from '../convex/derive.ts';
import { LevelsProgress } from '../src/ui/LevelsProgress.js';
import { getCheckoutUrl, getValidateUrl } from '../src/ui/UnlockGate.js';
import { initializePayShortcut } from '../src/ui/PayShortcut.js';

function createRes() {
    return {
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
}

function mockWebhookReq(rawBody, headers = {}) {
    const stream = Readable.from([Buffer.from(rawBody, 'utf8')]);
    stream.method = 'POST';
    stream.headers = { 'content-type': 'application/json', ...headers };
    return stream;
}

async function hmac512Hex(secret, message) {
    const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-512' },
        false,
        ['sign']
    );
    const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
    return Array.from(new Uint8Array(bytes))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

describe('Payment security audit regressions', () => {
    const savedEnv = { ...process.env };

    beforeEach(() => {
        localStorage.clear();
        vi.restoreAllMocks();
    });

    afterEach(() => {
        process.env = { ...savedEnv };
        delete window.UNLOCK_CHECKOUT_URL;
        delete window.LICENSE_VALIDATE_URL;
        delete window.DONATION_URL;
        delete window.PAYWALL_ENABLED;
        document.body.innerHTML = '';
    });

    it('rejects disallowed Origin with 403 and no ACAO header across Vercel payment APIs', async () => {
        const { default: verify } = await import('../api/paystack/verify.js');
        const { default: validate } = await import('../api/license/validate.js');

        for (const handler of [verify, validate]) {
            const res = createRes();
            await handler(
                { method: 'POST', headers: { origin: 'https://evil.example' }, body: {} },
                res
            );
            expect(res.statusCode).toBe(403);
            expect(res.headers['Access-Control-Allow-Origin']).toBeUndefined();
            expect(res.headers['Cache-Control']).toBe('no-store');
            expect(res.headers['X-Content-Type-Options']).toBe('nosniff');
        }
    });

    it('reflects allowlisted Origin and sets Vary: Origin + no-store headers', async () => {
        const { default: validate } = await import('../api/license/validate.js');
        const res = createRes();
        await validate(
            {
                method: 'POST',
                headers: { origin: 'https://shape-keeper.vercel.app' },
                body: { license_key: 'bad' },
            },
            res
        );
        expect(res.statusCode).toBe(400);
        expect(res.headers['Access-Control-Allow-Origin']).toBe('https://shape-keeper.vercel.app');
        expect(res.headers['Vary']).toBe('Origin');
        expect(res.headers['Cache-Control']).toBe('no-store');
    });

    it('license-store stores hash-only (no plaintext key or email) when secret is set and re-derives deterministically', async () => {
        delete process.env.KV_REST_API_URL;
        delete process.env.KV_REST_API_TOKEN;
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_hash_only_secret';
        vi.resetModules();
        const store = await import('../api/_lib/license-store.js');

        const first = await store.mintLicence('ref_hash_only_1', 'buyer@example.com', 1800);
        expect(first.created).toBe(true);
        const stored = await store.getLicenceByKey(first.key);
        expect(stored).toBeTruthy();
        expect(stored.key).toBeUndefined();
        expect(stored.email).toBeUndefined();
        expect(stored.keyHash).toMatch(/^[0-9a-f]{64}$/);

        const second = await store.mintLicence('ref_hash_only_1', 'buyer@example.com', 1800);
        expect(second.created).toBe(false);
        expect(second.key).toBe(first.key);
    });

    it('persistBridge rejects insecure non-localhost HTTP URLs and short tokens', async () => {
        process.env.CONVEX_BRIDGE_URL = 'http://evil.example.com';
        process.env.CONVEX_BRIDGE_TOKEN = 't'.repeat(40);
        vi.resetModules();
        const store = await import('../api/_lib/license-store.js');
        const badUrl = await store.persistBridge('ref_bridge_1', 1800);
        expect(badUrl.bridged).toBe(false);
        expect(badUrl.reason).toBe('invalid bridge url');

        process.env.CONVEX_BRIDGE_URL = 'https://precise-ladybug-504.convex.site';
        process.env.CONVEX_BRIDGE_TOKEN = 'short';
        const badToken = await store.persistBridge('ref_bridge_1', 1800);
        expect(badToken.bridged).toBe(false);
        expect(badToken.reason).toBe('invalid bridge token');
    });

    it('Convex paystackWebhookHandler handles refund.processed using transaction_reference', async () => {
        const secret = 'sk_test_convex_refund_processed';
        process.env.PAYSTACK_SECRET_KEY = secret;
        vi.resetModules();
        const { paystackWebhookHandler: pwh } = await import('../convex/http.ts');

        const mutations = [];
        const ctx = {
            runMutation: vi.fn(async (_fn, args) => {
                mutations.push(args);
                return { revoked: true };
            }),
            runQuery: vi.fn(),
        };
        const raw = JSON.stringify({
            event: 'refund.processed',
            data: { transaction_reference: 'ref_refund_proc_1' },
        });
        const sig = (await hmac512Hex(secret, raw)).toUpperCase();
        const req = new Request('https://example.convex.site/paystack/webhook', {
            method: 'POST',
            headers: { 'x-paystack-signature': sig },
            body: raw,
        });
        const res = await pwh(ctx, req);
        expect(res.status).toBe(200);
        expect(mutations).toEqual([{ reference: 'ref_refund_proc_1' }]);
    });

    it('Vercel api/paystack/webhook handles refund.processed and uppercase 128-hex signatures', async () => {
        const secret = 'sk_test_vercel_refund_processed';
        process.env.PAYSTACK_SECRET_KEY = secret;
        const raw = JSON.stringify({
            event: 'refund.processed',
            data: { transaction_reference: 'ref_v_refund_1' },
        });
        const sig = (await hmac512Hex(secret, raw)).toUpperCase();

        vi.resetModules();
        vi.doMock('../api/_lib/license-store.js', () => ({
            markRefunded: vi.fn(async () => true),
            revokeByReference: vi.fn(async () => true),
            isRefunded: vi.fn(async () => false),
            persistBridgeRevoke: vi.fn(async () => ({ bridged: true })),
        }));
        const store = await import('../api/_lib/license-store.js');
        const { default: webhook } = await import('../api/paystack/webhook.js');
        const res = createRes();
        await webhook(mockWebhookReq(raw, { 'x-paystack-signature': sig }), res);
        expect(res.statusCode).toBe(200);
        expect(store.markRefunded).toHaveBeenCalledWith('ref_v_refund_1');
        expect(store.revokeByReference).toHaveBeenCalledWith('ref_v_refund_1');
        expect(store.persistBridgeRevoke).toHaveBeenCalledWith('ref_v_refund_1');

        // Voluntary tip refunds must not tombstone licences or invoke bridge revoke.
        const tipRefundRaw = JSON.stringify({
            event: 'refund.processed',
            data: { transaction_reference: 'SKTIP-v_tip_refund_1' },
        });
        const tipRefundSig = await hmac512Hex(secret, tipRefundRaw);
        const tipRes = createRes();
        await webhook(
            mockWebhookReq(tipRefundRaw, { 'x-paystack-signature': tipRefundSig }),
            tipRes
        );
        expect(tipRes.statusCode).toBe(200);
        expect(store.markRefunded).toHaveBeenCalledTimes(1);
        expect(store.persistBridgeRevoke).toHaveBeenCalledTimes(1);
        vi.doUnmock('../api/_lib/license-store.js');
    });

    it('rejects [SENSITIVE] placeholder PAYSTACK_SECRET_KEY across Vercel and Convex handlers', async () => {
        process.env.PAYSTACK_SECRET_KEY = '[SENSITIVE]';
        vi.resetModules();
        const { default: verify } = await import('../api/paystack/verify.js');
        const { default: webhook } = await import('../api/paystack/webhook.js');
        const { verifyPaymentHandler: vph, paystackWebhookHandler: pwh } =
            await import('../convex/http.ts');

        const verifyRes = createRes();
        await verify(
            {
                method: 'POST',
                headers: { origin: 'https://shape-keeper.vercel.app', 'x-real-ip': '203.0.113.71' },
                body: { kind: 'tip', reference: 'SKTIP-placeholder1', amountKobo: 2000 },
            },
            verifyRes
        );
        expect(verifyRes.statusCode).toBe(503);

        const webhookRes = createRes();
        await webhook(mockWebhookReq('{"event":"ping.probe","data":{}}', {}), webhookRes);
        expect(webhookRes.statusCode).toBe(503);

        const convexVerifyRes = await vph(
            { runMutation: vi.fn(async () => ({ allowed: true })) },
            new Request('https://example.convex.site/paystack/verify', {
                method: 'POST',
                headers: {
                    origin: 'https://shape-keeper.vercel.app',
                    'content-type': 'application/json',
                },
                body: JSON.stringify({ reference: 'SK-placeholder123' }),
            })
        );
        expect(convexVerifyRes.status).toBe(503);

        const raw = JSON.stringify({ event: 'ping.probe', data: {} });
        const forgedSig = await hmac512Hex('[SENSITIVE]', raw);
        const convexWebhookRes = await pwh(
            {},
            new Request('https://example.convex.site/paystack/webhook', {
                method: 'POST',
                headers: { 'x-paystack-signature': forgedSig },
                body: raw,
            })
        );
        expect(convexWebhookRes.status).toBe(401);
    });

    it('Convex bridgeRecordLicenceHandler sanitizes internal errors without leaking stack/stage', async () => {
        process.env.BRIDGE_TOKEN = 'b'.repeat(40);
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_bridge_err';
        vi.resetModules();
        const { bridgeRecordLicenceHandler: brh } = await import('../convex/http.ts');
        const ctx = {
            runMutation: vi.fn(async () => {
                throw new Error('sensitive db internals');
            }),
        };
        const req = new Request('https://example.convex.site/bridge/record-licence', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-bridge-token': 'b'.repeat(40) },
            body: JSON.stringify({ reference: 'ref_err_1234', amountKobo: 1800 }),
        });
        const res = await brh(ctx, req);
        expect(res.status).toBe(500);
        const body = await res.json();
        expect(body).toEqual({ ok: false, reason: 'Internal error' });
        expect(body.stage).toBeUndefined();
        expect(body.error).toBeUndefined();
    });

    it('Convex cspReportHandler drops oversized payloads (> 16 KiB) with 204', async () => {
        const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
        const oversized = JSON.stringify({ pad: 'a'.repeat(20000) });
        const req = new Request('https://example.convex.site/csp-report', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: oversized,
        });
        const res = await cspReportHandler({}, req);
        expect(res.status).toBe(204);
        expect(logSpy).not.toHaveBeenCalled();
    });

    it('UnlockGate & PayShortcut reject javascript: URLs and hide Unlock when entitled', () => {
        window.UNLOCK_CHECKOUT_URL = 'javascript:alert(1)';
        window.LICENSE_VALIDATE_URL = 'javascript:alert(2)';
        expect(getCheckoutUrl()).toBe('');
        expect(getValidateUrl()).toBe('/api/license/validate');

        document.body.innerHTML = `
            <a id="brandPlateLink" href="/checkout.html">Logo</a>
            <div id="payShortcut" hidden>
                <a id="payShortcutUnlock" href="/checkout.html" hidden>Unlock</a>
                <a id="payShortcutTip" href="donate.html" hidden>Tip</a>
            </div>
        `;
        window.PAYWALL_ENABLED = true;
        window.UNLOCK_CHECKOUT_URL = '/checkout.html';
        window.DONATION_URL = 'javascript:alert(3)';

        LevelsProgress.setEntitled(false);
        initializePayShortcut();
        expect(document.getElementById('brandPlateLink').getAttribute('href')).toBe(
            '/checkout.html'
        );

        LevelsProgress.setEntitled(true);
        const result = initializePayShortcut();
        expect(result.initialized).toBe(true);
        expect(document.getElementById('payShortcutUnlock').hidden).toBe(true);
        expect(document.getElementById('payShortcutTip').getAttribute('href')).toBe('donate.html');
        expect(document.getElementById('brandPlateLink').getAttribute('href')).toBe('donate.html');
    });

    it('Convex webhook and bridge reject/ignore SKTIP- tip references without minting licences', async () => {
        const prevSecret = process.env.PAYSTACK_SECRET_KEY;
        const prevBridge = process.env.BRIDGE_TOKEN;
        const prevAmount = process.env.PAYSTACK_AMOUNT_KOBO;
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_' + 'a'.repeat(40);
        process.env.BRIDGE_TOKEN = 'b'.repeat(40);
        process.env.PAYSTACK_AMOUNT_KOBO = '2000';
        vi.resetModules();
        const { paystackWebhookHandler: pwh, bridgeRecordLicenceHandler: brh } =
            await import('../convex/http.ts');
        try {
            const payload = JSON.stringify({
                event: 'charge.success',
                data: {
                    reference: 'SKTIP-webhook999',
                    status: 'success',
                    amount: 2000,
                    currency: 'ZAR',
                },
            });
            const sig = await hmac512Hex(process.env.PAYSTACK_SECRET_KEY, payload);
            const runMutation = vi.fn();
            const webhookRes = await pwh(
                { runMutation },
                new Request('https://example.convex.site/paystack/webhook', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-paystack-signature': sig,
                    },
                    body: payload,
                })
            );
            expect(webhookRes.status).toBe(200);
            expect(runMutation).not.toHaveBeenCalled();

            const bridgeRes = await brh(
                { runMutation },
                new Request('https://example.convex.site/bridge/record-licence', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-bridge-token': 'b'.repeat(40),
                    },
                    body: JSON.stringify({ reference: 'SKTIP-bridge999', amountKobo: 2000 }),
                })
            );
            expect(bridgeRes.status).toBe(400);
            expect(runMutation).not.toHaveBeenCalled();

            // Tip refund webhook must also be ignored without touching licence tombstones.
            const refundPayload = JSON.stringify({
                event: 'charge.refunded',
                data: { reference: 'SKTIP-webhook999' },
            });
            const refundSig = await hmac512Hex(process.env.PAYSTACK_SECRET_KEY, refundPayload);
            const refundWebhookRes = await pwh(
                { runMutation },
                new Request('https://example.convex.site/paystack/webhook', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-paystack-signature': refundSig,
                    },
                    body: refundPayload,
                })
            );
            expect(refundWebhookRes.status).toBe(200);
            expect(runMutation).not.toHaveBeenCalled();
        } finally {
            if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
            else process.env.PAYSTACK_SECRET_KEY = prevSecret;
            if (prevBridge === undefined) delete process.env.BRIDGE_TOKEN;
            else process.env.BRIDGE_TOKEN = prevBridge;
            if (prevAmount === undefined) delete process.env.PAYSTACK_AMOUNT_KOBO;
            else process.env.PAYSTACK_AMOUNT_KOBO = prevAmount;
        }
    });

    it('deriveLicenceKey stays identical across Vercel and Convex modules', async () => {
        const { deriveLicenceKey: vercelDerive } = await import('../api/_lib/derive.mjs');
        const secret = 'sk_test_parity_check';
        const ref = 'SK-TestRef_12345';
        expect(await vercelDerive(ref, secret)).toBe(await deriveLicenceKey(ref, secret));
    });

    it('paystack verify supports kind:tip without minting a licence and keeps SKTIP- refs isolated', async () => {
        const prevSecret = process.env.PAYSTACK_SECRET_KEY;
        const prevCurrency = process.env.PAYSTACK_CURRENCY;
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_' + 'a'.repeat(40);
        process.env.PAYSTACK_CURRENCY = 'ZAR';
        try {
            const { default: verifyHandler } = await import('../api/paystack/verify.js');

            // 1. Valid tip succeeds without key
            vi.stubGlobal(
                'fetch',
                vi.fn(async (url) => ({
                    ok: true,
                    status: 200,
                    json: async () => ({
                        status: true,
                        data: {
                            status: 'success',
                            amount: 2000,
                            currency: 'ZAR',
                            reference: decodeURIComponent(String(url).split('/').pop() || ''),
                        },
                    }),
                }))
            );
            const okRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.51',
                    },
                    body: { kind: 'tip', reference: 'SKTIP-abcd1234', amountKobo: 2000 },
                },
                okRes
            );
            expect(okRes.statusCode).toBe(200);
            expect(okRes.body).toEqual({
                ok: true,
                tip: true,
                amountKobo: 2000,
                currency: 'ZAR',
                unlocked: false,
            });
            expect(okRes.body.key).toBeUndefined();

            // 2. Non-SKTIP ref rejected on kind:'tip'
            const badRefRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.52',
                    },
                    body: { kind: 'tip', reference: 'SK-UNLOCK1234', amountKobo: 2000 },
                },
                badRefRes
            );
            expect(badRefRes.statusCode).toBe(400);

            // 3. Unlisted tip amount rejected
            const badAmtRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.53',
                    },
                    body: { kind: 'tip', reference: 'SKTIP-abcd1234', amountKobo: 1800 },
                },
                badAmtRes
            );
            expect(badAmtRes.statusCode).toBe(400);

            // 4. SKTIP- ref cannot be used to unlock levels
            const unlockAttemptRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.54',
                    },
                    body: { reference: 'SKTIP-abcd1234' },
                },
                unlockAttemptRes
            );
            expect(unlockAttemptRes.statusCode).toBe(400);

            // 5. Redirect return without explicit amountKobo still validates against ALLOWED_TIP_KOBO
            const redirectRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.55',
                    },
                    body: { kind: 'tip', reference: 'SKTIP-redirect99' },
                },
                redirectRes
            );
            expect(redirectRes.statusCode).toBe(200);
            expect(redirectRes.body.tip).toBe(true);
        } finally {
            vi.unstubAllGlobals();
            if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
            else process.env.PAYSTACK_SECRET_KEY = prevSecret;
            if (prevCurrency === undefined) delete process.env.PAYSTACK_CURRENCY;
            else process.env.PAYSTACK_CURRENCY = prevCurrency;
        }
    });

    it('P0-01: Vercel webhook returns 502 on bridge revoke failure and verify returns 502 if bridge fails after retry', async () => {
        const prevSecret = process.env.PAYSTACK_SECRET_KEY;
        const prevBridgeUrl = process.env.CONVEX_BRIDGE_URL;
        const prevBridgeToken = process.env.CONVEX_BRIDGE_TOKEN;
        const prevAmount = process.env.PAYSTACK_AMOUNT_KOBO;
        const prevCurrency = process.env.PAYSTACK_CURRENCY;
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_' + 'c'.repeat(40);
        process.env.CONVEX_BRIDGE_URL = 'https://example.convex.site';
        process.env.CONVEX_BRIDGE_TOKEN = 'b'.repeat(32);
        process.env.PAYSTACK_AMOUNT_KOBO = '1800';
        process.env.PAYSTACK_CURRENCY = 'ZAR';
        try {
            const { default: webhookHandler } = await import('../api/paystack/webhook.js');
            const { default: verifyHandler } = await import('../api/paystack/verify.js');

            vi.stubGlobal(
                'fetch',
                vi.fn(async (url) => {
                    if (String(url).includes('api.paystack.co')) {
                        return {
                            ok: true,
                            status: 200,
                            json: async () => ({
                                data: {
                                    status: 'success',
                                    amount: 1800,
                                    currency: 'ZAR',
                                    reference: 'SK-bridge_fail_verify_1',
                                },
                            }),
                        };
                    }
                    // Bridge fails with 500
                    return { ok: false, status: 500, json: async () => ({ ok: false }) };
                })
            );

            // 1. Webhook refund with failing bridge must return 502 so Paystack retries
            const refundRaw = JSON.stringify({
                event: 'charge.refunded',
                data: { reference: 'SK-bridge_fail_refund_1' },
            });
            const sig = await hmac512Hex(process.env.PAYSTACK_SECRET_KEY, refundRaw);
            const wRes = createRes();
            await webhookHandler(mockWebhookReq(refundRaw, { 'x-paystack-signature': sig }), wRes);
            expect(wRes.statusCode).toBe(502);

            // 2. Verify with failing bridge must return 502 and preserve buyer's reference
            const vRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.77',
                    },
                    body: { reference: 'SK-bridge_fail_verify_1' },
                },
                vRes
            );
            expect(vRes.statusCode).toBe(502);
            expect(vRes.body.ok).toBe(false);
            expect(vRes.body.reference).toBe('SK-bridge_fail_verify_1');
        } finally {
            vi.unstubAllGlobals();
            if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
            else process.env.PAYSTACK_SECRET_KEY = prevSecret;
            if (prevBridgeUrl === undefined) delete process.env.CONVEX_BRIDGE_URL;
            else process.env.CONVEX_BRIDGE_URL = prevBridgeUrl;
            if (prevBridgeToken === undefined) delete process.env.CONVEX_BRIDGE_TOKEN;
            else process.env.CONVEX_BRIDGE_TOKEN = prevBridgeToken;
            if (prevAmount === undefined) delete process.env.PAYSTACK_AMOUNT_KOBO;
            else process.env.PAYSTACK_AMOUNT_KOBO = prevAmount;
            if (prevCurrency === undefined) delete process.env.PAYSTACK_CURRENCY;
            else process.env.PAYSTACK_CURRENCY = prevCurrency;
        }
    });

    it('P0-02: license-store trims PAYSTACK_SECRET_KEY to match Convex deriveLicenceKey and http.ts trims BRIDGE_TOKEN', async () => {
        const prevSecret = process.env.PAYSTACK_SECRET_KEY;
        const prevBridge = process.env.BRIDGE_TOKEN;
        const cleanSecret = 'sk_test_trimmed_parity_0000000000000000';
        process.env.PAYSTACK_SECRET_KEY = `  ${cleanSecret}\n`;
        process.env.BRIDGE_TOKEN = `  ${'z'.repeat(32)}\n`;
        try {
            const { mintLicence } = await import('../api/_lib/license-store.js');
            const minted = await mintLicence('SK-trim_parity_ref_1', undefined, 1800);
            expect(minted.key).toBe(await deriveLicenceKey('SK-trim_parity_ref_1', cleanSecret));

            const { bridgeRevokeLicenceHandler } = await import('../convex/http.ts');
            const okRes = await bridgeRevokeLicenceHandler(
                { runMutation: vi.fn(async () => ({ revoked: true })) },
                new Request('https://example.convex.site/bridge/revoke-licence', {
                    method: 'POST',
                    headers: {
                        'x-bridge-token': 'z'.repeat(32),
                        'content-type': 'application/json',
                    },
                    body: JSON.stringify({ reference: 'SK-trim_parity_ref_1' }),
                })
            );
            expect(okRes.status).toBe(200);

            // Oversized x-bridge-token (>256 chars) is rejected immediately
            const dosRes = await bridgeRevokeLicenceHandler(
                { runMutation: vi.fn() },
                new Request('https://example.convex.site/bridge/revoke-licence', {
                    method: 'POST',
                    headers: {
                        'x-bridge-token': 'z'.repeat(512),
                        'content-type': 'application/json',
                    },
                    body: JSON.stringify({ reference: 'SK-trim_parity_ref_1' }),
                })
            );
            expect(dosRes.status).toBe(401);
        } finally {
            if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
            else process.env.PAYSTACK_SECRET_KEY = prevSecret;
            if (prevBridge === undefined) delete process.env.BRIDGE_TOKEN;
            else process.env.BRIDGE_TOKEN = prevBridge;
        }
    });

    it('P0-03: convex/licences revokeByReference atomically writes tombstone and getByHash rejects refunded active rows', async () => {
        const { revokeByReferenceHandler, getByHashHandler } =
            await import('../convex/licences.ts');
        const licences = [
            { _id: 'lic1', keyHash: 'hash_1', reference: 'SK-atomic_ref_1', status: 'active' },
        ];
        const refunds = [];
        const db = {
            query: (table) => ({
                withIndex: (_idx, build) => {
                    const f = {};
                    build({ eq: (k, v) => (f[k] = v) });
                    const rows = table === 'paystackLicences' ? licences : refunds;
                    return {
                        first: async () =>
                            rows.find((r) => Object.entries(f).every(([k, v]) => r[k] === v)) ??
                            null,
                    };
                },
            }),
            insert: async (table, doc) => {
                if (table === 'paystackRefunds') refunds.push({ _id: 'ref1', ...doc });
            },
            patch: async (id, patch) => {
                const row = licences.find((r) => r._id === id);
                if (row) Object.assign(row, patch);
            },
        };
        await revokeByReferenceHandler({ db }, { reference: 'SK-atomic_ref_1' });
        expect(refunds).toHaveLength(1);
        expect(licences[0].status).toBe('revoked');

        // Even if a stale row remained active, getByHash must reject if tombstone exists
        licences[0].status = 'active';
        expect(await getByHashHandler({ db }, { keyHash: 'hash_1' })).toEqual({ valid: false });
    });

    it('P0-1: bridge rejects revoked licences (402), mismatched amountKobo (400), kp- refs (400), and verify short-circuits 402 without retry + fails closed in prod', async () => {
        const prevSecret = process.env.PAYSTACK_SECRET_KEY;
        const prevBridgeUrl = process.env.CONVEX_BRIDGE_URL;
        const prevBridgeToken = process.env.CONVEX_BRIDGE_TOKEN;
        const prevAmount = process.env.PAYSTACK_AMOUNT_KOBO;
        const prevCurrency = process.env.PAYSTACK_CURRENCY;
        const prevVercelEnv = process.env.VERCEL_ENV;
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_' + 'd'.repeat(40);
        process.env.BRIDGE_TOKEN = 'b'.repeat(40);
        process.env.CONVEX_BRIDGE_URL = 'https://example.convex.site';
        process.env.CONVEX_BRIDGE_TOKEN = 'b'.repeat(40);
        process.env.PAYSTACK_AMOUNT_KOBO = '1800';
        process.env.PAYSTACK_CURRENCY = 'ZAR';
        try {
            vi.resetModules();
            const { bridgeRecordLicenceHandler, bridgeRevokeLicenceHandler } =
                await import('../convex/http.ts');

            const revokedCtx = {
                runMutation: vi.fn(async () => ({
                    created: false,
                    status: 'revoked',
                    key: '',
                })),
            };
            const revokedRes = await bridgeRecordLicenceHandler(
                revokedCtx,
                new Request('https://example.convex.site/bridge/record-licence', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-bridge-token': 'b'.repeat(40),
                    },
                    body: JSON.stringify({ reference: 'SK-revoked_bridge_1', amountKobo: 1800 }),
                })
            );
            expect(revokedRes.status).toBe(402);
            expect(await revokedRes.json()).toMatchObject({ ok: false, status: 'revoked' });

            const badAmtRes = await bridgeRecordLicenceHandler(
                revokedCtx,
                new Request('https://example.convex.site/bridge/record-licence', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-bridge-token': 'b'.repeat(40),
                    },
                    body: JSON.stringify({ reference: 'SK-bad_amt_bridge_1', amountKobo: 500 }),
                })
            );
            expect(badAmtRes.status).toBe(400);

            const kpRecRes = await bridgeRecordLicenceHandler(
                revokedCtx,
                new Request('https://example.convex.site/bridge/record-licence', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-bridge-token': 'b'.repeat(40),
                    },
                    body: JSON.stringify({
                        reference: 'kp-lea-ZAR-' + 'a'.repeat(32),
                        amountKobo: 1800,
                    }),
                })
            );
            expect(kpRecRes.status).toBe(400);

            const kpRevRes = await bridgeRevokeLicenceHandler(
                revokedCtx,
                new Request('https://example.convex.site/bridge/revoke-licence', {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-bridge-token': 'b'.repeat(40),
                    },
                    body: JSON.stringify({ reference: 'kp-lea-ZAR-' + 'a'.repeat(32) }),
                })
            );
            expect(kpRevRes.status).toBe(400);

            // verify.js must NOT retry 402 from bridge, must revoke local cache, and return 402
            delete process.env.KV_REST_API_URL;
            delete process.env.KV_REST_API_TOKEN;
            vi.resetModules();
            const store = await import('../api/_lib/license-store.js');
            const { default: verifyHandler } = await import('../api/paystack/verify.js');

            let bridgeCalls = 0;
            vi.stubGlobal(
                'fetch',
                vi.fn(async (url) => {
                    if (String(url).includes('api.paystack.co')) {
                        return {
                            ok: true,
                            status: 200,
                            json: async () => ({
                                data: {
                                    status: 'success',
                                    amount: 1800,
                                    currency: 'ZAR',
                                    reference: 'SK-revoked_verify_1',
                                },
                            }),
                        };
                    }
                    bridgeCalls++;
                    return {
                        ok: false,
                        status: 402,
                        json: async () => ({
                            ok: false,
                            status: 'revoked',
                            reason: 'Licence was revoked',
                        }),
                    };
                })
            );

            const vRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.88',
                    },
                    body: { reference: 'SK-revoked_verify_1' },
                },
                vRes
            );
            expect(bridgeCalls).toBe(1);
            expect(vRes.statusCode).toBe(402);
            expect(vRes.body.ok).toBe(false);
            expect(vRes.body.key).toBeUndefined();
            const derived = await deriveLicenceKey(
                'SK-revoked_verify_1',
                process.env.PAYSTACK_SECRET_KEY
            );
            const cached = await store.getLicenceByKey(derived);
            expect(cached?.status).toBe('revoked');

            // refunded bridge response marks refund tombstone
            let refundBridgeCalls = 0;
            vi.stubGlobal(
                'fetch',
                vi.fn(async (url) => {
                    if (String(url).includes('api.paystack.co')) {
                        return {
                            ok: true,
                            status: 200,
                            json: async () => ({
                                data: {
                                    status: 'success',
                                    amount: 1800,
                                    currency: 'ZAR',
                                    reference: 'SK-refunded_verify_1',
                                },
                            }),
                        };
                    }
                    refundBridgeCalls++;
                    return {
                        ok: false,
                        status: 402,
                        json: async () => ({
                            ok: false,
                            status: 'refunded',
                            reason: 'Reference was refunded',
                        }),
                    };
                })
            );
            const vRefRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.89',
                    },
                    body: { reference: 'SK-refunded_verify_1' },
                },
                vRefRes
            );
            expect(refundBridgeCalls).toBe(1);
            expect(vRefRes.statusCode).toBe(402);
            expect(await store.isRefunded('SK-refunded_verify_1')).toBe(true);

            // production without CONVEX_BRIDGE_URL fails closed with 503
            process.env.VERCEL_ENV = 'production';
            delete process.env.CONVEX_BRIDGE_URL;
            const prodRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.90',
                    },
                    body: { reference: 'SK-prod_nobridge_1' },
                },
                prodRes
            );
            expect(prodRes.statusCode).toBe(503);
            expect(prodRes.body.ok).toBe(false);
        } finally {
            vi.unstubAllGlobals();
            if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
            else process.env.PAYSTACK_SECRET_KEY = prevSecret;
            if (prevBridgeUrl === undefined) delete process.env.CONVEX_BRIDGE_URL;
            else process.env.CONVEX_BRIDGE_URL = prevBridgeUrl;
            if (prevBridgeToken === undefined) delete process.env.CONVEX_BRIDGE_TOKEN;
            else process.env.CONVEX_BRIDGE_TOKEN = prevBridgeToken;
            if (prevAmount === undefined) delete process.env.PAYSTACK_AMOUNT_KOBO;
            else process.env.PAYSTACK_AMOUNT_KOBO = prevAmount;
            if (prevCurrency === undefined) delete process.env.PAYSTACK_CURRENCY;
            else process.env.PAYSTACK_CURRENCY = prevCurrency;
            if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
            else process.env.VERCEL_ENV = prevVercelEnv;
            delete process.env.BRIDGE_TOKEN;
        }
    });

    it('P1-1: binds data.reference and rejects kp- refs and tip/foreign-app metadata on verify and Convex charge.success', async () => {
        const prevSecret = process.env.PAYSTACK_SECRET_KEY;
        const prevAmount = process.env.PAYSTACK_AMOUNT_KOBO;
        const prevCurrency = process.env.PAYSTACK_CURRENCY;
        const prevBridgeUrl = process.env.CONVEX_BRIDGE_URL;
        const prevVercelEnv = process.env.VERCEL_ENV;
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_' + 'e'.repeat(40);
        process.env.PAYSTACK_AMOUNT_KOBO = '1800';
        process.env.PAYSTACK_CURRENCY = 'ZAR';
        delete process.env.CONVEX_BRIDGE_URL;
        delete process.env.VERCEL_ENV;
        try {
            vi.resetModules();
            const { default: verifyHandler } = await import('../api/paystack/verify.js');
            const { verifyPaymentHandler, paystackWebhookHandler } =
                await import('../convex/http.ts');

            // 1. kp- reference rejected on both Vercel and Convex
            const kpRef = 'kp-lea-ZAR-' + 'a'.repeat(32);
            const vKp = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.101',
                    },
                    body: { reference: kpRef },
                },
                vKp
            );
            expect(vKp.statusCode).toBe(400);

            const cKp = await verifyPaymentHandler(
                { runMutation: vi.fn(async () => ({ allowed: true })) },
                new Request('https://example.convex.site/paystack/verify', {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'content-type': 'application/json',
                    },
                    body: JSON.stringify({ reference: kpRef }),
                })
            );
            expect(cKp.status).toBe(400);

            // 2. Case-mismatched data.reference rejected with 402
            vi.stubGlobal(
                'fetch',
                vi.fn(async () => ({
                    ok: true,
                    status: 200,
                    json: async () => ({
                        data: {
                            status: 'success',
                            amount: 1800,
                            currency: 'ZAR',
                            reference: 'SK-ABC123',
                        },
                    }),
                }))
            );
            const vCase = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.102',
                    },
                    body: { reference: 'sk-abc123' },
                },
                vCase
            );
            expect(vCase.statusCode).toBe(402);

            const cCase = await verifyPaymentHandler(
                { runMutation: vi.fn(async () => ({ allowed: true })) },
                new Request('https://example.convex.site/paystack/verify', {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'content-type': 'application/json',
                    },
                    body: JSON.stringify({ reference: 'sk-abc123' }),
                })
            );
            expect(cCase.status).toBe(402);

            // 3. Tip metadata & foreign-app metadata rejected on unlock verify
            for (const metadata of [
                { kind: 'voluntary-tip' },
                { product: 'shapekeeper-tip' },
                { app: 'kiepie-quad' },
            ]) {
                vi.stubGlobal(
                    'fetch',
                    vi.fn(async () => ({
                        ok: true,
                        status: 200,
                        json: async () => ({
                            data: {
                                status: 'success',
                                amount: 1800,
                                currency: 'ZAR',
                                reference: 'SK-meta_test_1',
                                metadata,
                            },
                        }),
                    }))
                );
                const vMeta = createRes();
                await verifyHandler(
                    {
                        method: 'POST',
                        headers: {
                            origin: 'https://shape-keeper.vercel.app',
                            'x-real-ip': '203.0.113.103',
                        },
                        body: { reference: 'SK-meta_test_1' },
                    },
                    vMeta
                );
                expect(vMeta.statusCode).toBe(402);

                const cMeta = await verifyPaymentHandler(
                    { runMutation: vi.fn(async () => ({ allowed: true })) },
                    new Request('https://example.convex.site/paystack/verify', {
                        method: 'POST',
                        headers: {
                            origin: 'https://shape-keeper.vercel.app',
                            'content-type': 'application/json',
                        },
                        body: JSON.stringify({ reference: 'SK-meta_test_1' }),
                    })
                );
                expect(cMeta.status).toBe(402);
            }

            // 4. Convex charge.success webhook ignores foreign app / tip metadata / kp- refs
            const runMutation = vi.fn();
            for (const data of [
                {
                    reference: kpRef,
                    status: 'success',
                    amount: 1800,
                    currency: 'ZAR',
                },
                {
                    reference: 'SK-foreign_meta_1',
                    status: 'success',
                    amount: 1800,
                    currency: 'ZAR',
                    metadata: { app: 'kiepie-quad' },
                },
                {
                    reference: 'SK-tip_meta_1',
                    status: 'success',
                    amount: 1800,
                    currency: 'ZAR',
                    metadata: { kind: 'voluntary-tip' },
                },
            ]) {
                const raw = JSON.stringify({ event: 'charge.success', data });
                const sig = await hmac512Hex(process.env.PAYSTACK_SECRET_KEY, raw);
                const res = await paystackWebhookHandler(
                    { runMutation, runQuery: vi.fn() },
                    new Request('https://example.convex.site/paystack/webhook', {
                        method: 'POST',
                        headers: { 'x-paystack-signature': sig },
                        body: raw,
                    })
                );
                expect(res.status).toBe(200);
            }
            expect(runMutation).not.toHaveBeenCalled();
        } finally {
            vi.unstubAllGlobals();
            if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
            else process.env.PAYSTACK_SECRET_KEY = prevSecret;
            if (prevAmount === undefined) delete process.env.PAYSTACK_AMOUNT_KOBO;
            else process.env.PAYSTACK_AMOUNT_KOBO = prevAmount;
            if (prevCurrency === undefined) delete process.env.PAYSTACK_CURRENCY;
            else process.env.PAYSTACK_CURRENCY = prevCurrency;
            if (prevBridgeUrl === undefined) delete process.env.CONVEX_BRIDGE_URL;
            else process.env.CONVEX_BRIDGE_URL = prevBridgeUrl;
            if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
            else process.env.VERCEL_ENV = prevVercelEnv;
        }
    });

    it('P1-2: both Vercel and Convex webhooks handle refund.success and charge.dispute.* with nested data.transaction.reference', async () => {
        const prevSecret = process.env.PAYSTACK_SECRET_KEY;
        const prevBridgeUrl = process.env.CONVEX_BRIDGE_URL;
        const secret = 'sk_test_dispute_' + 'f'.repeat(32);
        process.env.PAYSTACK_SECRET_KEY = secret;
        delete process.env.CONVEX_BRIDGE_URL;
        try {
            vi.resetModules();
            vi.doMock('../api/_lib/license-store.js', () => ({
                markRefunded: vi.fn(async () => true),
                revokeByReference: vi.fn(async () => true),
                isRefunded: vi.fn(async () => false),
                persistBridgeRevoke: vi.fn(async () => ({ bridged: true })),
            }));
            const store = await import('../api/_lib/license-store.js');
            const { default: vercelWebhook } = await import('../api/paystack/webhook.js');
            const { paystackWebhookHandler } = await import('../convex/http.ts');

            const disputeRaw = JSON.stringify({
                event: 'charge.dispute.create',
                data: { transaction: { reference: 'SK-dispute_nested_1' } },
            });
            const disputeSig = await hmac512Hex(secret, disputeRaw);
            const vDisputeRes = createRes();
            await vercelWebhook(
                mockWebhookReq(disputeRaw, { 'x-paystack-signature': disputeSig }),
                vDisputeRes
            );
            expect(vDisputeRes.statusCode).toBe(200);
            expect(store.markRefunded).toHaveBeenCalledWith('SK-dispute_nested_1');
            expect(store.revokeByReference).toHaveBeenCalledWith('SK-dispute_nested_1');

            const refundSuccessRaw = JSON.stringify({
                event: 'refund.success',
                data: { transaction_reference: 'SK-refund_ok_1' },
            });
            const refundSuccessSig = await hmac512Hex(secret, refundSuccessRaw);
            const vRefundRes = createRes();
            await vercelWebhook(
                mockWebhookReq(refundSuccessRaw, { 'x-paystack-signature': refundSuccessSig }),
                vRefundRes
            );
            expect(vRefundRes.statusCode).toBe(200);
            expect(store.markRefunded).toHaveBeenCalledWith('SK-refund_ok_1');
            expect(store.revokeByReference).toHaveBeenCalledWith('SK-refund_ok_1');

            const cMutations = [];
            const cCtx = {
                runMutation: vi.fn(async (_fn, args) => {
                    cMutations.push(args);
                }),
                runQuery: vi.fn(),
            };
            const cDisputeRes = await paystackWebhookHandler(
                cCtx,
                new Request('https://example.convex.site/paystack/webhook', {
                    method: 'POST',
                    headers: { 'x-paystack-signature': disputeSig },
                    body: disputeRaw,
                })
            );
            expect(cDisputeRes.status).toBe(200);
            const cRefundRes = await paystackWebhookHandler(
                cCtx,
                new Request('https://example.convex.site/paystack/webhook', {
                    method: 'POST',
                    headers: { 'x-paystack-signature': refundSuccessSig },
                    body: refundSuccessRaw,
                })
            );
            expect(cRefundRes.status).toBe(200);
            expect(cMutations).toEqual([
                { reference: 'SK-dispute_nested_1' },
                { reference: 'SK-refund_ok_1' },
            ]);
            vi.doUnmock('../api/_lib/license-store.js');
        } finally {
            if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
            else process.env.PAYSTACK_SECRET_KEY = prevSecret;
            if (prevBridgeUrl === undefined) delete process.env.CONVEX_BRIDGE_URL;
            else process.env.CONVEX_BRIDGE_URL = prevBridgeUrl;
        }
    });

    it('P1-4 / P2-3 / P3-2: getClientIp, SHAPEKEEPER_SITE_ORIGIN, per-ref/per-key RL, raw form body, and logger redaction', async () => {
        const prevSkOrigin = process.env.SHAPEKEEPER_SITE_ORIGIN;
        const prevKpOrigin = process.env.KIEPIE_SITE_ORIGIN;
        const prevSecret = process.env.PAYSTACK_SECRET_KEY;
        const prevBridge = process.env.CONVEX_BRIDGE_URL;
        const prevVercelEnv = process.env.VERCEL_ENV;
        const prevAmount = process.env.PAYSTACK_AMOUNT_KOBO;
        const prevCurrency = process.env.PAYSTACK_CURRENCY;
        process.env.SHAPEKEEPER_SITE_ORIGIN = 'https://custom-sk.example';
        process.env.KIEPIE_SITE_ORIGIN = 'https://kiepie-other.example';
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_' + 'g'.repeat(40);
        process.env.PAYSTACK_AMOUNT_KOBO = '1800';
        process.env.PAYSTACK_CURRENCY = 'ZAR';
        delete process.env.CONVEX_BRIDGE_URL;
        delete process.env.VERCEL_ENV;
        try {
            vi.resetModules();
            const httpSec = await import('../api/_lib/http-security.js');
            expect(
                httpSec.getClientIp({
                    headers: {
                        'x-vercel-forwarded-for': '203.0.113.10, 198.51.100.2',
                        'x-forwarded-for': '9.9.9.9, 8.8.8.8',
                    },
                })
            ).toBe('198.51.100.2');

            const origins = httpSec.getAllowedOrigins();
            expect(origins).toContain('https://custom-sk.example');
            expect(origins).not.toContain('https://kiepie-other.example');
            expect(httpSec.resolveSiteOrigin).toBeUndefined();

            // verify.js enforces per-reference cap across rotated IPs (429 on 11th request)
            const { default: verifyHandler } = await import('../api/paystack/verify.js');
            vi.stubGlobal(
                'fetch',
                vi.fn(async () => ({
                    ok: true,
                    status: 200,
                    json: async () => ({
                        data: {
                            status: 'success',
                            amount: 1800,
                            currency: 'ZAR',
                            reference: 'SK-rl_per_ref_1',
                        },
                    }),
                }))
            );
            for (let i = 0; i < 10; i++) {
                const r = createRes();
                await verifyHandler(
                    {
                        method: 'POST',
                        headers: {
                            origin: 'https://shape-keeper.vercel.app',
                            'x-real-ip': `198.51.100.${i + 1}`,
                        },
                        body: { reference: 'SK-rl_per_ref_1' },
                    },
                    r
                );
                expect(r.statusCode).toBe(200);
            }
            const eleventh = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '198.51.100.200',
                    },
                    body: { reference: 'SK-rl_per_ref_1' },
                },
                eleventh
            );
            expect(eleventh.statusCode).toBe(429);

            // validate.js parses raw form-urlencoded string body and enforces per-key RL
            const { default: validateHandler } = await import('../api/license/validate.js');
            const rawFormRes = createRes();
            await validateHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'content-type': 'application/x-www-form-urlencoded',
                        'x-real-ip': '192.0.2.1',
                    },
                    body: 'license_key=SK-ABCD-EFGH-JKLM-NPQR',
                },
                rawFormRes
            );
            expect(rawFormRes.statusCode).toBe(200);
            expect(rawFormRes.body.valid).toBe(false);

            for (let i = 0; i < 19; i++) {
                const r = createRes();
                await validateHandler(
                    {
                        method: 'POST',
                        headers: {
                            origin: 'https://shape-keeper.vercel.app',
                            'content-type': 'application/x-www-form-urlencoded',
                            'x-real-ip': `192.0.2.${i + 10}`,
                        },
                        body: 'license_key=SK-ABCD-EFGH-JKLM-NPQR',
                    },
                    r
                );
                expect(r.statusCode).toBe(200);
            }
            const blockedKey = createRes();
            await validateHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'content-type': 'application/x-www-form-urlencoded',
                        'x-real-ip': '192.0.2.250',
                    },
                    body: 'license_key=SK-ABCD-EFGH-JKLM-NPQR',
                },
                blockedKey
            );
            expect(blockedKey.statusCode).toBe(429);

            // logger redacts signature and cookie while preserving diagnostic fields
            const logSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
            const { logger } = await import('../api/_lib/logger.js');
            logger.info('redaction probe', {
                signature: 'deadbeef',
                cookie: 'session=secret',
                hasSignature: true,
                signatureLength: 64,
                signatureMatch: false,
            });
            expect(logSpy).toHaveBeenCalledTimes(1);
            const emitted = JSON.parse(logSpy.mock.calls[0][0]);
            expect(emitted.signature).toBe('[REDACTED]');
            expect(emitted.cookie).toBe('[REDACTED]');
            expect(emitted.hasSignature).toBe(true);
            expect(emitted.signatureLength).toBe(64);
            expect(emitted.signatureMatch).toBe(false);
        } finally {
            vi.unstubAllGlobals();
            if (prevSkOrigin === undefined) delete process.env.SHAPEKEEPER_SITE_ORIGIN;
            else process.env.SHAPEKEEPER_SITE_ORIGIN = prevSkOrigin;
            if (prevKpOrigin === undefined) delete process.env.KIEPIE_SITE_ORIGIN;
            else process.env.KIEPIE_SITE_ORIGIN = prevKpOrigin;
            if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
            else process.env.PAYSTACK_SECRET_KEY = prevSecret;
            if (prevBridge === undefined) delete process.env.CONVEX_BRIDGE_URL;
            else process.env.CONVEX_BRIDGE_URL = prevBridge;
            if (prevVercelEnv === undefined) delete process.env.VERCEL_ENV;
            else process.env.VERCEL_ENV = prevVercelEnv;
            if (prevAmount === undefined) delete process.env.PAYSTACK_AMOUNT_KOBO;
            else process.env.PAYSTACK_AMOUNT_KOBO = prevAmount;
            if (prevCurrency === undefined) delete process.env.PAYSTACK_CURRENCY;
            else process.env.PAYSTACK_CURRENCY = prevCurrency;
        }
    });

    it('Finding 1: bridgeRecordLicenceHandler rejects omitted, null, string, and float amountKobo with 400', async () => {
        const prevSecret = process.env.PAYSTACK_SECRET_KEY;
        const prevBridge = process.env.BRIDGE_TOKEN;
        const prevAmount = process.env.PAYSTACK_AMOUNT_KOBO;
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_' + '1'.repeat(40);
        process.env.BRIDGE_TOKEN = 'b'.repeat(40);
        process.env.PAYSTACK_AMOUNT_KOBO = '1800';
        try {
            vi.resetModules();
            const { bridgeRecordLicenceHandler } = await import('../convex/http.ts');
            const runMutation = vi.fn(async () => ({ created: true, status: 'active' }));
            const payloads = [
                { reference: 'SK-omit_amt_1' },
                { reference: 'SK-null_amt_1', amountKobo: null },
                { reference: 'SK-str_amt_1', amountKobo: '1800' },
                { reference: 'SK-str_amt_2', amountKobo: '500' },
                { reference: 'SK-flt_amt_1', amountKobo: 1799.6 },
                { reference: 'SK-flt_amt_2', amountKobo: 1800.4 },
            ];
            for (const payload of payloads) {
                const res = await bridgeRecordLicenceHandler(
                    { runMutation },
                    new Request('https://example.convex.site/bridge/record-licence', {
                        method: 'POST',
                        headers: {
                            'content-type': 'application/json',
                            'x-bridge-token': 'b'.repeat(40),
                        },
                        body: JSON.stringify(payload),
                    })
                );
                expect(res.status).toBe(400);
            }
            expect(runMutation).not.toHaveBeenCalled();
        } finally {
            if (prevSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
            else process.env.PAYSTACK_SECRET_KEY = prevSecret;
            if (prevBridge === undefined) delete process.env.BRIDGE_TOKEN;
            else process.env.BRIDGE_TOKEN = prevBridge;
            if (prevAmount === undefined) delete process.env.PAYSTACK_AMOUNT_KOBO;
            else process.env.PAYSTACK_AMOUNT_KOBO = prevAmount;
        }
    });

    it('Finding 3: verify confirms bridge before writing active local cache, short-circuits local revoked/refunded, and checks prod CONVEX_BRIDGE_TOKEN length', async () => {
        const prevEnv = { ...process.env };
        delete process.env.KV_REST_API_URL;
        delete process.env.KV_REST_API_TOKEN;
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_' + '3'.repeat(40);
        process.env.PAYSTACK_AMOUNT_KOBO = '1800';
        process.env.PAYSTACK_CURRENCY = 'ZAR';
        process.env.CONVEX_BRIDGE_URL = 'https://example.convex.site';
        try {
            // 1. prod with missing or short CONVEX_BRIDGE_TOKEN returns 503 without calling fetch
            process.env.VERCEL_ENV = 'production';
            const fetchSpy = vi.fn();
            vi.stubGlobal('fetch', fetchSpy);
            vi.resetModules();
            const { default: prodVerify } = await import('../api/paystack/verify.js');

            delete process.env.CONVEX_BRIDGE_TOKEN;
            const missingTokRes = createRes();
            await prodVerify(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.131',
                    },
                    body: { reference: 'SK-prod_missing_tok' },
                },
                missingTokRes
            );
            expect(missingTokRes.statusCode).toBe(503);

            process.env.CONVEX_BRIDGE_TOKEN = 'too-short';
            const shortTokRes = createRes();
            await prodVerify(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.132',
                    },
                    body: { reference: 'SK-prod_short_tok' },
                },
                shortTokRes
            );
            expect(shortTokRes.statusCode).toBe(503);
            expect(fetchSpy).not.toHaveBeenCalled();

            // 2. When bridge fails with 500 -> 502, local cache must NOT contain an active licence
            delete process.env.VERCEL_ENV;
            process.env.CONVEX_BRIDGE_TOKEN = 'b'.repeat(32);
            vi.resetModules();
            const store = await import('../api/_lib/license-store.js');
            const { default: verifyHandler } = await import('../api/paystack/verify.js');

            vi.stubGlobal(
                'fetch',
                vi.fn(async (url) => {
                    if (String(url).includes('api.paystack.co')) {
                        return {
                            ok: true,
                            status: 200,
                            json: async () => ({
                                data: {
                                    status: 'success',
                                    amount: 1800,
                                    currency: 'ZAR',
                                    reference: 'SK-bridge_502_clean',
                                },
                            }),
                        };
                    }
                    return { ok: false, status: 500, json: async () => ({ ok: false }) };
                })
            );
            const res502 = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.133',
                    },
                    body: { reference: 'SK-bridge_502_clean' },
                },
                res502
            );
            expect(res502.statusCode).toBe(502);
            const derived502 = await deriveLicenceKey(
                'SK-bridge_502_clean',
                process.env.PAYSTACK_SECRET_KEY
            );
            expect(await store.getLicenceByKey(derived502)).toBeUndefined();

            // 3. During in-flight bridge call returning 402 revoked, local cache is NOT active yet;
            //    afterwards it is persisted as revoked.
            const derivedInFlight = await deriveLicenceKey(
                'SK-inflight_rev_1',
                process.env.PAYSTACK_SECRET_KEY
            );
            let statusDuringBridge = 'not-checked';
            vi.stubGlobal(
                'fetch',
                vi.fn(async (url) => {
                    if (String(url).includes('api.paystack.co')) {
                        return {
                            ok: true,
                            status: 200,
                            json: async () => ({
                                data: {
                                    status: 'success',
                                    amount: 1800,
                                    currency: 'ZAR',
                                    reference: 'SK-inflight_rev_1',
                                },
                            }),
                        };
                    }
                    const cachedNow = await store.getLicenceByKey(derivedInFlight);
                    statusDuringBridge = cachedNow?.status ?? undefined;
                    return {
                        ok: false,
                        status: 402,
                        json: async () => ({
                            ok: false,
                            status: 'revoked',
                            reason: 'Licence was revoked',
                        }),
                    };
                })
            );
            const revRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.134',
                    },
                    body: { reference: 'SK-inflight_rev_1' },
                },
                revRes
            );
            expect(revRes.statusCode).toBe(402);
            expect(statusDuringBridge).toBeUndefined();
            expect((await store.getLicenceByKey(derivedInFlight))?.status).toBe('revoked');

            // 4. Already locally refunded or revoked reference returns 402 WITHOUT calling bridge
            let bridgeCalledForLocal = 0;
            vi.stubGlobal(
                'fetch',
                vi.fn(async (url) => {
                    if (String(url).includes('api.paystack.co')) {
                        const ref = decodeURIComponent(String(url).split('/').pop() || '');
                        return {
                            ok: true,
                            status: 200,
                            json: async () => ({
                                data: {
                                    status: 'success',
                                    amount: 1800,
                                    currency: 'ZAR',
                                    reference: ref,
                                },
                            }),
                        };
                    }
                    bridgeCalledForLocal++;
                    return { ok: true, status: 200, json: async () => ({ ok: true }) };
                })
            );
            await store.markRefunded('SK-local_refunded_1');
            const localRefRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.135',
                    },
                    body: { reference: 'SK-local_refunded_1' },
                },
                localRefRes
            );
            expect(localRefRes.statusCode).toBe(402);

            const localRevRes = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.136',
                    },
                    body: { reference: 'SK-inflight_rev_1' },
                },
                localRevRes
            );
            expect(localRevRes.statusCode).toBe(402);
            expect(bridgeCalledForLocal).toBe(0);
        } finally {
            vi.unstubAllGlobals();
            process.env = prevEnv;
        }
    });

    it('Finding 4: fails closed on missing data.reference and rejects stringified JSON tip/foreign-app metadata', async () => {
        const prevEnv = { ...process.env };
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_' + '4'.repeat(40);
        process.env.PAYSTACK_AMOUNT_KOBO = '1800';
        process.env.PAYSTACK_CURRENCY = 'ZAR';
        delete process.env.CONVEX_BRIDGE_URL;
        delete process.env.VERCEL_ENV;
        try {
            vi.resetModules();
            const payment = await import('../api/_lib/payment.js');
            for (const badRef of [undefined, null, '', 12345]) {
                expect(
                    payment.paymentMatchesOrder(
                        { status: 'success', amount: 1800, currency: 'ZAR', reference: badRef },
                        1800,
                        'ZAR',
                        'SK-EXPECTED1'
                    )
                ).toBe(false);
            }
            expect(payment.isNonUnlockMetadata({ metadata: '{"kind":"voluntary-tip"}' })).toBe(
                true
            );
            expect(payment.isNonUnlockMetadata({ metadata: '{"product":"shapekeeper-tip"}' })).toBe(
                true
            );
            expect(payment.isNonUnlockMetadata({ metadata: '{"app":"kiepie-quad"}' })).toBe(true);
            expect(payment.isNonUnlockMetadata({ metadata: '{"app":"shapekeeper"}' })).toBe(false);
            expect(payment.isNonUnlockMetadata({ metadata: 'not-json' })).toBe(false);

            const { default: verifyHandler } = await import('../api/paystack/verify.js');
            const { verifyPaymentHandler } = await import('../convex/http.ts');

            // End-to-end: omitted reference rejected with 402 on both rails
            vi.stubGlobal(
                'fetch',
                vi.fn(async () => ({
                    ok: true,
                    status: 200,
                    json: async () => ({
                        data: { status: 'success', amount: 1800, currency: 'ZAR' },
                    }),
                }))
            );
            const vMissing = createRes();
            await verifyHandler(
                {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'x-real-ip': '203.0.113.141',
                    },
                    body: { reference: 'SK-missing_ref_1' },
                },
                vMissing
            );
            expect(vMissing.statusCode).toBe(402);

            const cMissing = await verifyPaymentHandler(
                { runMutation: vi.fn(async () => ({ allowed: true })) },
                new Request('https://example.convex.site/paystack/verify', {
                    method: 'POST',
                    headers: {
                        origin: 'https://shape-keeper.vercel.app',
                        'content-type': 'application/json',
                    },
                    body: JSON.stringify({ reference: 'SK-missing_ref_1' }),
                })
            );
            expect(cMissing.status).toBe(402);

            // End-to-end: stringified tip/foreign-app metadata rejected with 402 on both rails
            for (const metadata of [
                '{"kind":"voluntary-tip"}',
                '{"product":"shapekeeper-tip"}',
                '{"app":"kiepie-quad"}',
            ]) {
                vi.stubGlobal(
                    'fetch',
                    vi.fn(async () => ({
                        ok: true,
                        status: 200,
                        json: async () => ({
                            data: {
                                status: 'success',
                                amount: 1800,
                                currency: 'ZAR',
                                reference: 'SK-strmeta_1',
                                metadata,
                            },
                        }),
                    }))
                );
                const vStr = createRes();
                await verifyHandler(
                    {
                        method: 'POST',
                        headers: {
                            origin: 'https://shape-keeper.vercel.app',
                            'x-real-ip': '203.0.113.142',
                        },
                        body: { reference: 'SK-strmeta_1' },
                    },
                    vStr
                );
                expect(vStr.statusCode).toBe(402);

                const cStr = await verifyPaymentHandler(
                    { runMutation: vi.fn(async () => ({ allowed: true })) },
                    new Request('https://example.convex.site/paystack/verify', {
                        method: 'POST',
                        headers: {
                            origin: 'https://shape-keeper.vercel.app',
                            'content-type': 'application/json',
                        },
                        body: JSON.stringify({ reference: 'SK-strmeta_1' }),
                    })
                );
                expect(cStr.status).toBe(402);
            }
        } finally {
            vi.unstubAllGlobals();
            process.env = prevEnv;
        }
    });

    it('Finding 5: handles charge.dispute.resolve (skipping declined), ignores charge.dispute.success, and fails closed in prod webhook without bridge', async () => {
        const prevEnv = { ...process.env };
        const secret = 'sk_test_dispute5_' + '5'.repeat(32);
        process.env.PAYSTACK_SECRET_KEY = secret;
        delete process.env.CONVEX_BRIDGE_URL;
        delete process.env.CONVEX_BRIDGE_TOKEN;
        delete process.env.VERCEL_ENV;
        try {
            vi.resetModules();
            vi.doMock('../api/_lib/license-store.js', () => ({
                markRefunded: vi.fn(async () => true),
                revokeByReference: vi.fn(async () => true),
                isRefunded: vi.fn(async () => false),
                persistBridgeRevoke: vi.fn(async () => ({ bridged: true })),
            }));
            const store = await import('../api/_lib/license-store.js');
            const { default: vercelWebhook } = await import('../api/paystack/webhook.js');
            const { paystackWebhookHandler } = await import('../convex/http.ts');

            const cMutations = [];
            const cCtx = {
                runMutation: vi.fn(async (_fn, args) => {
                    cMutations.push(args);
                }),
                runQuery: vi.fn(),
            };

            const sendBoth = async (payload) => {
                const raw = JSON.stringify(payload);
                const sig = await hmac512Hex(secret, raw);
                const vRes = createRes();
                await vercelWebhook(mockWebhookReq(raw, { 'x-paystack-signature': sig }), vRes);
                const cRes = await paystackWebhookHandler(
                    cCtx,
                    new Request('https://example.convex.site/paystack/webhook', {
                        method: 'POST',
                        headers: { 'x-paystack-signature': sig },
                        body: raw,
                    })
                );
                return { vRes, cRes };
            };

            // 1. charge.dispute.resolve (merchant-accepted and omitted resolution) revokes on both rails
            const r1 = await sendBoth({
                event: 'charge.dispute.resolve',
                data: {
                    resolution: 'merchant-accepted',
                    transaction: { reference: 'SK-dispute_res_1' },
                },
            });
            expect(r1.vRes.statusCode).toBe(200);
            expect(r1.cRes.status).toBe(200);

            const r2 = await sendBoth({
                event: 'charge.dispute.resolve',
                data: { transaction: { reference: 'SK-dispute_res_2' } },
            });
            expect(r2.vRes.statusCode).toBe(200);
            expect(r2.cRes.status).toBe(200);

            // 2. charge.dispute.resolve (declined = merchant won) must NOT revoke
            const rWon = await sendBoth({
                event: 'charge.dispute.resolve',
                data: {
                    resolution: 'declined',
                    transaction: { reference: 'SK-dispute_won_1' },
                },
            });
            expect(rWon.vRes.statusCode).toBe(200);
            expect(rWon.cRes.status).toBe(200);

            // 3. nonexistent charge.dispute.success must NOT revoke
            const rBad = await sendBoth({
                event: 'charge.dispute.success',
                data: { transaction: { reference: 'SK-dispute_fake_1' } },
            });
            expect(rBad.vRes.statusCode).toBe(200);
            expect(rBad.cRes.status).toBe(200);

            expect(store.markRefunded).toHaveBeenCalledTimes(2);
            expect(store.markRefunded).toHaveBeenCalledWith('SK-dispute_res_1');
            expect(store.markRefunded).toHaveBeenCalledWith('SK-dispute_res_2');
            expect(store.revokeByReference).toHaveBeenCalledTimes(2);
            expect(cMutations).toEqual([
                { reference: 'SK-dispute_res_1' },
                { reference: 'SK-dispute_res_2' },
            ]);

            // 4. Vercel webhook in production returns 503 when CONVEX_BRIDGE_URL or valid token is missing
            process.env.VERCEL_ENV = 'production';
            delete process.env.CONVEX_BRIDGE_URL;
            const prodNoUrlRaw = JSON.stringify({
                event: 'charge.refunded',
                data: { reference: 'SK-prod_wh_nourl' },
            });
            const prodNoUrlSig = await hmac512Hex(secret, prodNoUrlRaw);
            const prodNoUrlRes = createRes();
            await vercelWebhook(
                mockWebhookReq(prodNoUrlRaw, { 'x-paystack-signature': prodNoUrlSig }),
                prodNoUrlRes
            );
            expect(prodNoUrlRes.statusCode).toBe(503);
            expect(prodNoUrlRes.body.received).toBe(false);
            expect(store.markRefunded).toHaveBeenCalledWith('SK-prod_wh_nourl');
            expect(store.revokeByReference).toHaveBeenCalledWith('SK-prod_wh_nourl');

            process.env.CONVEX_BRIDGE_URL = 'https://example.convex.site';
            process.env.CONVEX_BRIDGE_TOKEN = 'short';
            const prodShortTokRaw = JSON.stringify({
                event: 'charge.dispute.create',
                data: { transaction: { reference: 'SK-prod_wh_shorttok' } },
            });
            const prodShortTokSig = await hmac512Hex(secret, prodShortTokRaw);
            const prodShortTokRes = createRes();
            await vercelWebhook(
                mockWebhookReq(prodShortTokRaw, { 'x-paystack-signature': prodShortTokSig }),
                prodShortTokRes
            );
            expect(prodShortTokRes.statusCode).toBe(503);
            expect(prodShortTokRes.body.received).toBe(false);
            expect(store.markRefunded).toHaveBeenCalledWith('SK-prod_wh_shorttok');
            expect(store.revokeByReference).toHaveBeenCalledWith('SK-prod_wh_shorttok');
            vi.doUnmock('../api/_lib/license-store.js');
        } finally {
            process.env = prevEnv;
        }
    });

    it('Finding 8: api/license/validate parses raw JSON string bodies with mixed-case Content-Type', async () => {
        vi.resetModules();
        const { default: validateHandler } = await import('../api/license/validate.js');
        const res = createRes();
        await validateHandler(
            {
                method: 'POST',
                headers: {
                    origin: 'https://shape-keeper.vercel.app',
                    'content-type': 'Application/JSON; charset=utf-8',
                    'x-real-ip': '203.0.113.181',
                },
                body: '{"license_key":"SK-ABCD-EFGH-JKLM-NPQR"}',
            },
            res
        );
        expect(res.statusCode).toBe(200);
        expect(res.body.valid).toBe(false);
    });
});
