import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    bridgeRecordLicenceHandler,
    bridgeRevokeLicenceHandler,
    verifyPaymentHandler,
} from '../convex/http.ts';
import { deriveLicenceKey } from '../convex/derive.ts';
import { LevelsProgress } from '../src/ui/LevelsProgress.js';
import { revalidateStoredLicense } from '../src/ui/UnlockGate.js';
import captureOrderHandler from '../api/paypal/capture-order.js';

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

describe('Wave 2 payment & bridge regression gates', () => {
    const savedEnv = { ...process.env };

    beforeEach(() => {
        localStorage.clear();
        vi.restoreAllMocks();
    });

    afterEach(() => {
        process.env = { ...savedEnv };
    });

    it('in-memory license-store tracks refund tombstones consistently without KV', async () => {
        delete process.env.KV_REST_API_URL;
        delete process.env.KV_REST_API_TOKEN;
        vi.resetModules();
        const store = await import('../api/lib/license-store.js');
        await store.markRefunded('ref_mem_refund_1');
        expect(await store.isRefunded('ref_mem_refund_1')).toBe(true);
        const minted = await store.mintLicence('ref_mem_refund_1', 'a@b.com', 1800);
        expect(minted.status).toBe('refunded');
        expect(minted.key).toBe('');
    });

    it('Convex bridge accepts server-to-server POST without Origin header when bridge token matches', async () => {
        process.env.BRIDGE_TOKEN = 'a'.repeat(40);
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_bridge';
        vi.resetModules();
        const { bridgeRecordLicenceHandler: brh, bridgeRevokeLicenceHandler: brvh } =
            await import('../convex/http.ts');

        const ctx = {
            runMutation: vi.fn(async () => ({ created: true, status: 'active' })),
        };
        const req = new Request('https://example.convex.site/bridge/record-licence', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-bridge-token': 'a'.repeat(40) },
            body: JSON.stringify({ reference: 'ref_s2s_1234', amountKobo: 1800 }),
        });
        const res = await brh(ctx, req);
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.ok).toBe(true);
        expect(data.minted).toBe(true);

        const revokeReq = new Request('https://example.convex.site/bridge/revoke-licence', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-bridge-token': 'a'.repeat(40) },
            body: JSON.stringify({ reference: 'ref_s2s_1234' }),
        });
        const revokeRes = await brvh(ctx, revokeReq);
        expect(revokeRes.status).toBe(200);
    });

    it('Convex verifyPaymentHandler returns deterministic derived key (not empty string)', async () => {
        process.env.PAYSTACK_SECRET_KEY = 'sk_test_det_convex';
        process.env.PAYSTACK_AMOUNT_KOBO = '1800';
        vi.resetModules();
        const { verifyPaymentHandler: vph } = await import('../convex/http.ts');
        const ref = 'ref_det_convex_1';
        const expectedKey = await deriveLicenceKey(ref, process.env.PAYSTACK_SECRET_KEY);

        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({
                ok: true,
                json: async () => ({
                    data: {
                        status: 'success',
                        amount: 1800,
                        currency: 'ZAR',
                        customer: { email: 'x@y.com' },
                    },
                }),
            }))
        );

        const ctx = {
            runQuery: vi.fn(async () => false),
            runMutation: vi.fn(async (_fn, args) => {
                if (args && 'action' in args)
                    return { allowed: true, remaining: 10, resetMs: 60000 };
                return { created: true, key: '', status: 'active' };
            }),
        };
        const req = new Request('https://example.convex.site/paystack/verify', {
            method: 'POST',
            headers: {
                origin: 'https://shape-keeper.vercel.app',
                'content-type': 'application/json',
            },
            body: JSON.stringify({ reference: ref }),
        });
        const res = await vph(ctx, req);
        expect(res.status).toBe(200);
        const payload = await res.json();
        expect(payload.ok).toBe(true);
        expect(payload.key).toBe(expectedKey);
    });

    it('api/paypal/capture-order rejects path traversal orderID with 400', async () => {
        process.env.PAYPAL_CLIENT_ID = 'id';
        process.env.PAYPAL_CLIENT_SECRET = 'sec';
        const res = createRes();
        await captureOrderHandler(
            { method: 'POST', headers: {}, body: { orderID: '../v1/oauth2/token' } },
            res
        );
        expect(res.statusCode).toBe(400);
    });

    it('LevelsProgress.setEntitled(false) persists revocation and UnlockGate ignores transient 503', async () => {
        LevelsProgress.setEntitled(true);
        expect(LevelsProgress.getState().unlockedLevel).toBe(20);
        LevelsProgress.setEntitled(false);
        expect(LevelsProgress.getState().entitled).toBe(false);

        LevelsProgress.setEntitled(true);
        localStorage.setItem(
            'shapekeeper_paystack_licence_v1',
            JSON.stringify({ key: 'SK-ABCD-EFGH-JKLM-NPQR' })
        );
        window.PAYWALL_ENABLED = true;
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => ({ ok: false, status: 503 }))
        );
        const reval = await revalidateStoredLicense();
        expect(reval.checked).toBe(false);
        expect(LevelsProgress.isEntitled()).toBe(true);
        window.PAYWALL_ENABLED = false;
    });
});
