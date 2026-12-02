import { describe, expect, it, vi } from 'vitest';
import { checkRateLimit, hashWithSalt, getRateLimitSalt, RATE_LIMIT_ACTIONS } from './rateLimit.js';

interface MockRow {
    _id: string;
    _table: string;
    [key: string]: any;
}

/** Same handler-level harness style as other Convex tests. */
function makeCtx() {
    const rows: MockRow[] = [];
    let seq = 0;
    return {
        db: {
            insert: vi.fn(async (table: string, doc: Record<string, any>) => {
                const _id = `row_${++seq}`;
                rows.push({ _id, _table: table, ...doc });
                return _id;
            }),
            patch: vi.fn(async (id: string, patchObj: Record<string, any>) => {
                const row = rows.find((r) => r._id === id);
                if (row) Object.assign(row, patchObj);
            }),
            query: vi.fn((table: string) => ({
                withIndex: (_name: string, fn: (q: { eq: (f: string, v: any) => any }) => any) => {
                    const preds: Array<[string, any]> = [];
                    const q = { eq: (f: string, v: any) => { preds.push([f, v]); return q; } };
                    fn(q);
                    const matched = () =>
                        rows.filter(
                            (r) => r._table === table && preds.every(([f, v]) => r[f] === v)
                        );
                    return {
                        first: async () => matched()[0] ?? null,
                        unique: async () => matched()[0] ?? null,
                    };
                },
            })),
        },
    };
}

describe('rateLimit — bucket key hashing', () => {
    it('hashWithSalt produces deterministic output for same input', async () => {
        const hash1 = await hashWithSalt('session-123');
        const hash2 = await hashWithSalt('session-123');
        expect(hash1).toBe(hash2);
        expect(hash1).toHaveLength(64); // SHA-256 hex
    });

    it('hashWithSalt produces different output for different inputs', async () => {
        const hash1 = await hashWithSalt('session-123');
        const hash2 = await hashWithSalt('session-456');
        expect(hash1).not.toBe(hash2);
    });

    it('getRateLimitSalt reads from env or returns fallback', () => {
        const originalEnv = (globalThis as any).process?.env?.RATE_LIMIT_SALT;
        (globalThis as any).process = { env: { RATE_LIMIT_SALT: 'test-salt-123' } };
        expect(getRateLimitSalt()).toBe('test-salt-123');
        if (originalEnv !== undefined) {
            (globalThis as any).process.env.RATE_LIMIT_SALT = originalEnv;
        } else {
            delete (globalThis as any).process.env.RATE_LIMIT_SALT;
        }
    });

    it('checkRateLimit uses hashed sessionId in bucket key', async () => {
        const ctx = makeCtx();
        const sessionId = 'test-session-abc';
        
        // First call should create bucket
        const res1 = await checkRateLimit(ctx, 'drawLine', sessionId);
        expect(res1.allowed).toBe(true);
        expect(res1.remaining).toBe(9); // max 10 - 1 used
        
        // Second call with same sessionId should use same bucket
        const res2 = await checkRateLimit(ctx, 'drawLine', sessionId);
        expect(res2.allowed).toBe(true);
        expect(res2.remaining).toBe(8);
        
        // Different sessionId should get different bucket
        const res3 = await checkRateLimit(ctx, 'drawLine', 'different-session');
        expect(res3.allowed).toBe(true);
        expect(res3.remaining).toBe(9); // fresh bucket
    });

    it('rate limit enforces max per window', async () => {
        const ctx = makeCtx();
        const sessionId = 'limit-test-session';
        
        // Use up all 10 slots
        for (let i = 0; i < 10; i++) {
            const res = await checkRateLimit(ctx, 'drawLine', sessionId);
            expect(res.allowed).toBe(true);
        }
        
        // 11th request should be denied
        const denied = await checkRateLimit(ctx, 'drawLine', sessionId);
        expect(denied.allowed).toBe(false);
        expect(denied.remaining).toBe(0);
        expect(denied.resetMs).toBeGreaterThan(0);
    });
});

describe('rateLimit — action configs', () => {
    it('RATE_LIMIT_ACTIONS includes all expected actions', () => {
        expect(RATE_LIMIT_ACTIONS).toContain('drawLine');
        expect(RATE_LIMIT_ACTIONS).toContain('revealMultiplier');
        expect(RATE_LIMIT_ACTIONS).toContain('populateLines');
        expect(RATE_LIMIT_ACTIONS).toContain('requestRematch');
        expect(RATE_LIMIT_ACTIONS).toContain('tapSquare');
        expect(RATE_LIMIT_ACTIONS).toContain('createRoom');
        expect(RATE_LIMIT_ACTIONS).toContain('joinRoom');
        expect(RATE_LIMIT_ACTIONS).toContain('toggleReady');
        expect(RATE_LIMIT_ACTIONS).toContain('updatePlayer');
        expect(RATE_LIMIT_ACTIONS).toContain('updateTurnDuration');
        expect(RATE_LIMIT_ACTIONS).toContain('startGame');
        expect(RATE_LIMIT_ACTIONS).toContain('claimHostToken');
        expect(RATE_LIMIT_ACTIONS).toContain('httpVerifyPayment');
        expect(RATE_LIMIT_ACTIONS).toContain('httpValidateLicense');
        expect(RATE_LIMIT_ACTIONS).toContain('httpVerifyPaymentGlobal');
        expect(RATE_LIMIT_ACTIONS).toContain('httpValidateLicenseGlobal');
    });

    it('unknown action fails open', async () => {
        const ctx = makeCtx();
        const res = await checkRateLimit(ctx, 'unknownAction', 'session');
        expect(res.allowed).toBe(true);
    });
});