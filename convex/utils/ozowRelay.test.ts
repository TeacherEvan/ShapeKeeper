import { describe, it, expect, vi } from 'vitest';
import { handleOzowEvent, ozowNotificationHashFields } from './ozowRelay';
import { ozowHash } from './sha512';

const KEY = 'TSTSTE0001-PRIVATE-KEY';

function signedPayload(overrides: Record<string, unknown> = {}) {
    const payload: Record<string, unknown> = {
        SiteCode: 'TSTSTE0001',
        TransactionId: '33857766-f29a-4a3a-a37e-66db3c42e439',
        TransactionReference: 'ORDER-001',
        Amount: 100.55,
        Status: 'Complete',
        Optional1: '', Optional2: '', Optional3: '', Optional4: '', Optional5: '',
        CurrencyCode: 'ZAR',
        IsTest: 'False',
        StatusMessage: '',
        ...overrides,
    };
    payload.Hash = ozowHash(ozowNotificationHashFields(payload as any), KEY);
    return payload;
}

describe('Ozow webhook relay (SHA-512)', () => {
    it('accepts a correctly signed Complete notification', async () => {
        const payload = signedPayload();
        const updatePayment = vi.fn().mockResolvedValue({ updated: true });
        const result = await handleOzowEvent({
            raw: JSON.stringify(payload),
            hash: payload.Hash as string,
            privateKey: KEY,
            siteCode: 'TSTSTE0001',
            updatePayment,
        });
        expect(result.status).toBe(200);
        expect(updatePayment).toHaveBeenCalledWith(
            expect.objectContaining({ status: 'completed', transactionId: payload.TransactionId }),
        );
    });

    it('rejects a tampered amount', async () => {
        const payload = signedPayload();
        const tampered = JSON.stringify({ ...payload, Amount: 999.99 });
        const result = await handleOzowEvent({
            raw: tampered,
            hash: payload.Hash as string,
            privateKey: KEY,
            siteCode: 'TSTSTE0001',
            updatePayment: vi.fn(),
        });
        expect(result.status).toBe(401);
        expect(result.body.error).toBe('invalid_hash');
    });

    it('maps Error to failed and Cancelled to cancelled', async () => {
        for (const [Status, expected] of [['Error', 'failed'], ['Cancelled', 'cancelled']] as const) {
            const payload = signedPayload({ Status });
            const updatePayment = vi.fn().mockResolvedValue({ updated: true });
            const result = await handleOzowEvent({
                raw: JSON.stringify(payload),
                hash: payload.Hash as string,
                privateKey: KEY,
                siteCode: 'TSTSTE0001',
                updatePayment,
            });
            expect(result.status).toBe(200);
            expect(updatePayment).toHaveBeenCalledWith(expect.objectContaining({ status: expected }));
        }
    });

    it('fails closed with no private key', async () => {
        const payload = signedPayload();
        const result = await handleOzowEvent({
            raw: JSON.stringify(payload),
            hash: payload.Hash as string,
            privateKey: undefined,
            siteCode: 'TSTSTE0001',
            updatePayment: vi.fn(),
        });
        expect(result.status).toBe(503);
    });
});
