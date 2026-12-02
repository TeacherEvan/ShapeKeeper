import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { sha512Hex, ozowHash } from './sha512';

describe('sha512', () => {
    it('matches node:crypto for known vectors', () => {
        for (const s of ['', 'abc', 'hello world', 'R20.00', 'a'.repeat(200)]) {
            expect(sha512Hex(s)).toBe(createHash('sha512').update(s, 'utf8').digest('hex'));
        }
    });

    it('ozowHash lowercases the whole concatenation before hashing', () => {
        const fields = ['TSTSTE0001', 'TX-1', 'ORDER-1', '20.00', 'Complete', '', '', '', '', '', '', 'ZAR', 'False', ''];
        const key = 'SECRET-KEY';
        const expected = createHash('sha512')
            .update([...fields, key].join('').toLowerCase(), 'utf8')
            .digest('hex');
        expect(ozowHash(fields, key)).toBe(expected);
    });
});
