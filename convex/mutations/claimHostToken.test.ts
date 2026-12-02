import { describe, expect, it, vi } from 'vitest';
import { claimHostToken } from './claimHostToken';

interface MockRoom {
    _id: string;
    hostPlayerId: string;
    hostTokenHash?: string;
}

interface MockPlayer {
    _id: string;
    roomId: string;
    sessionId: string;
}

function eqBuilder(filterArgs: any): any {
    return {
        eq: (k: string, v: any) => {
            filterArgs[k] = v;
            return eqBuilder(filterArgs);
        },
    };
}

function makeQueryBuilder(filterArgs: any) {
    return {
        eq: (k: string, v: any) => {
            filterArgs[k] = v;
            return makeQueryBuilder(filterArgs);
        },
    };
}

function makeCtx(
    room: MockRoom | null,
    options: { player?: MockPlayer | null; rateLimitRow?: any } = {}
) {
    const patches: Array<{ id: string; patch: any }> = [];
    const store = new Map<string, any>();
    if (options.rateLimitRow) {
        store.set('rl_1', { _id: 'rl_1', ...options.rateLimitRow });
    }
    const playerQueries: Array<{ index: string; filterArgs: Record<string, unknown> }> = [];
    const ctx: any = {
        db: {
            get: async () => room,
            query: vi.fn((tableName?: string) => {
                if (tableName === 'rateLimits') {
                    return {
                        withIndex: (_idx: string, buildFilter: any) => {
                            const filterArgs: any = {};
                            buildFilter(eqBuilder(filterArgs));
                            const findRow = async () => {
                                for (const row of store.values()) {
                                    if (row.key === filterArgs.key) return row;
                                }
                                return null;
                            };
                            return { first: findRow, unique: findRow };
                        },
                    };
                }
                return {
                    withIndex: (index: string, buildFilter?: any) => {
                        if (tableName === 'players') {
                            const filterArgs: any = {};
                            buildFilter?.(makeQueryBuilder(filterArgs));
                            playerQueries.push({ index, filterArgs });
                        }
                        return {
                            first: async () =>
                                tableName === 'players' ? options.player ?? null : null,
                            unique: async () => null,
                        };
                    },
                };
            }),
            patch: vi.fn(async (id: string, patch: any) => {
                if (room && id === room._id) patches.push({ id, patch });
                const stored = store.get(id);
                if (stored) Object.assign(stored, patch);
                if (room && id === room._id) Object.assign(room, patch);
                return true;
            }),
            insert: vi.fn(async (table: string, doc: any) => {
                const id = `${table}_id_${store.size + 1}`;
                store.set(id, { _id: id, ...doc });
                return id;
            }),
        },
    };
    return { ctx, patches, playerQueries, store };
}

describe('mutations/claimHostToken', () => {
    it('rejects when room not found', async () => {
        const { ctx } = makeCtx(null);
        const res = await (claimHostToken as any)._handler(ctx, {
            roomId: 'r1',
            sessionId: 's2',
        });
        expect(res).toEqual({ error: 'Room not found' });
    });

    it('rejects a caller who is not the promoted host', async () => {
        const { ctx, patches } = makeCtx({ _id: 'r1', hostPlayerId: 's2' });
        const res = await (claimHostToken as any)._handler(ctx, {
            roomId: 'r1',
            sessionId: 'attacker',
        });
        expect(res).toEqual({ error: 'Only the promoted host can claim a token' });
        expect(patches).toHaveLength(0);
    });

    it('is one-shot: refuses to reissue when a hash already exists', async () => {
        const { ctx, patches } = makeCtx({
            _id: 'r1',
            hostPlayerId: 's2',
            hostTokenHash: 'existing-hash',
        });
        const res = await (claimHostToken as any)._handler(ctx, {
            roomId: 'r1',
            sessionId: 's2',
        });
        expect(res).toEqual({ error: 'Host token already issued' });
        expect(patches).toHaveLength(0);
    });

    it('rejects a caller with no player row in the room', async () => {
        const { ctx, patches, playerQueries } = makeCtx({ _id: 'r1', hostPlayerId: 's2' });
        const res = await (claimHostToken as any)._handler(ctx, {
            roomId: 'r1',
            sessionId: 's2',
        });
        expect(res).toEqual({ error: 'Not a player in this room' });
        expect(patches).toHaveLength(0);
        expect(playerQueries).toEqual([
            { index: 'by_room_and_session', filterArgs: { roomId: 'r1', sessionId: 's2' } },
        ]);
    });

    it('rejects when the claimHostToken rate limit is exhausted', async () => {
        // The rate limiter now hashes sessionId with a salt. Use the same hash
        // that the implementation will compute for sessionId 's2'.
        const salt = 'dev-only-fallback-salt-change-in-production';
        const data = new TextEncoder().encode('rl:s2' + salt);
        const digest = await crypto.subtle.digest('SHA-256', data);
        const hashedSessionId = Array.from(new Uint8Array(digest))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('');
        const rateLimitKey = `claimHostToken:${hashedSessionId}`;

        const { ctx, patches } = makeCtx(
            { _id: 'r1', hostPlayerId: 's2' },
            {
                player: { _id: 'p1', roomId: 'r1', sessionId: 's2' },
                rateLimitRow: {
                    key: rateLimitKey,
                    windowStart: Date.now(),
                    count: 4,
                },
            }
        );
        const res = await (claimHostToken as any)._handler(ctx, {
            roomId: 'r1',
            sessionId: 's2',
        });
        expect(res).toEqual({
            error: 'Rate limit exceeded',
            resetMs: expect.any(Number),
        });
        expect(patches).toHaveLength(0);
    });

    it('mints a 256-bit token for the promoted host and stores only its hash', async () => {
        const room: MockRoom = { _id: 'r1', hostPlayerId: 's2' };
        const { ctx, patches } = makeCtx(room, {
            player: { _id: 'p1', roomId: 'r1', sessionId: 's2' },
        });
        const res = await (claimHostToken as any)._handler(ctx, {
            roomId: 'r1',
            sessionId: 's2',
        });

        expect(res.hostToken).toMatch(/^[0-9a-f]{64}$/);
        expect(typeof res.hostToken).toBe('string');
        expect(patches).toHaveLength(1);
        expect(patches[0].id).toBe('r1');
        expect(patches[0].patch.hostTokenHash).toMatch(/^[0-9a-f]{64}$/);
        expect(patches[0].patch.hostTokenHash).not.toBe(res.hostToken);

        const digest = Array.from(
            new Uint8Array(
                await crypto.subtle.digest('SHA-256', new TextEncoder().encode(res.hostToken))
            ),
            (b) => b.toString(16).padStart(2, '0')
        ).join('');
        expect(patches[0].patch.hostTokenHash).toBe(digest);
    });
});
