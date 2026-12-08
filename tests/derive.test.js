// Deterministic licence-key derivation tests (api/_lib/derive.mjs)
// Run with: npx vitest run tests/derive.test.js
//
// Both rails (Vercel verify + the Convex bridge/webhook) must derive the SAME
// key for a payment reference — that is what makes the licence store
// self-healing across cold starts. convex/derive.ts is the TS twin; these
// pins test the JS side and its contract.

import { describe, it, expect } from 'vitest';
import { deriveLicenceKey } from '../api/_lib/derive.mjs';

const SECRET = 'sk_test_derivationpinsecret0000000000000000';
const KEY_SHAPE = /^SK-[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/;

describe('deterministic licence derivation', () => {
    it('derives a valid-format key', async () => {
        const key = await deriveLicenceKey('ref_abc123', SECRET);
        expect(key).toMatch(KEY_SHAPE);
    });

    it('is deterministic: same reference+secret → same key', async () => {
        const a = await deriveLicenceKey('ref_abc123', SECRET);
        const b = await deriveLicenceKey('ref_abc123', SECRET);
        expect(a).toBe(b);
    });

    it('differs per reference (no shared keys across payments)', async () => {
        const a = await deriveLicenceKey('ref_aaaaaaaaaa', SECRET);
        const b = await deriveLicenceKey('ref_bbbbbbbbbb', SECRET);
        expect(a).not.toBe(b);
    });

    it('differs per secret', async () => {
        const a = await deriveLicenceKey('ref_abc123', SECRET);
        const b = await deriveLicenceKey('ref_abc123', 'sk_test_other999999999999999999999999999');
        expect(a).not.toBe(b);
    });

    it('keeps the no-lookalike alphabet (no 0/O/1/I in the payload)', async () => {
        for (const ref of ['ref_0000000000', 'ref_1111111111', 'ref_OOOOOOOOOO']) {
            const key = await deriveLicenceKey(ref, SECRET);
            const payload = key.replace(/^SK-/, '').replace(/-/g, '');
            expect(payload).toMatch(/^[A-HJ-NP-Z2-9]+$/);
        }
    });
});
