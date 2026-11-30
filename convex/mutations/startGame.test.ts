import { describe, expect, it, vi } from 'vitest';
import { startGame } from './startGame';

interface MockRoom {
    _id: string;
    hostPlayerId: string;
    status: string;
}

interface MockPlayer {
    isReady?: boolean;
    sessionId?: string;
}

interface MakeDbOptions {
    room?: MockRoom | null;
    players?: MockPlayer[];
}

function makeDb(options: MakeDbOptions = {}) {
    const { room = null, players = [] } = options;
    const rateStore = new Map<string, any>();
    return {
        get: async (_id: string) => room,
        query: vi.fn((tableName: string) => {
            if (tableName === 'rateLimits') {
                return {
                    withIndex: (_idx: string, buildFilter: any) => {
                        const filterArgs: any = {};
                        buildFilter({
                            eq: (k: string, v: any) => {
                                filterArgs[k] = v;
                            },
                        });
                        return {
                            first: async () => {
                                for (const row of rateStore.values()) {
                                    if (row.key === filterArgs.key) return row;
                                }
                                return null;
                            },
                        };
                    },
                };
            }
            return {
                withIndex: () => ({ collect: async () => players }),
            };
        }),
        insert: vi.fn(async (_table: string, doc: any) => {
            const id = `rl_${rateStore.size + 1}`;
            rateStore.set(id, { _id: id, ...doc });
            return id;
        }),
        patch: vi.fn(async (id: string, patch: any) => {
            const row = rateStore.get(id);
            if (row) Object.assign(row, patch);
            return true;
        }),
    } as any;
}

describe('mutations/startGame', () => {
    it('returns error when room not found', async () => {
        const db = makeDb({ room: null });
        const ctx: any = { db };
        const res = await (startGame as any)._handler(ctx, { roomId: 'r1', sessionId: 's1' });
        expect(res).toEqual({ error: 'Room not found' });
    });

    it('returns error when not host', async () => {
        const room = { _id: 'r1', hostPlayerId: 'host', status: 'lobby' };
        const db = makeDb({ room, players: [{}, {}] });
        const ctx: any = { db };
        const res = await (startGame as any)._handler(ctx, { roomId: 'r1', sessionId: 's1' });
        expect(res).toEqual({ error: 'Only the host can start the game' });
    });

    it('starts game when all ready and at least 2 players', async () => {
        const room = { _id: 'r1', hostPlayerId: 'host', status: 'lobby', turnDurationMs: 15000 };
        const players = [
            { isReady: true, sessionId: 'p1' },
            { isReady: true, sessionId: 'p2' },
        ];
        const db = makeDb({ room, players });
        const scheduler = { runAt: vi.fn() };
        const ctx: any = { db, scheduler };

        const res = await (startGame as any)._handler(ctx, {
            roomId: 'r1',
            sessionId: 'host',
        });
        expect(res).toEqual({ success: true });
        expect(db.patch).toHaveBeenCalledWith(
            'r1',
            expect.objectContaining({
                status: 'playing',
                turnEndTime: expect.any(Number),
            })
        );
        expect(scheduler.runAt).toHaveBeenCalled();
    });

    it('requires valid hostToken when hostTokenHash is set', async () => {
        const room = {
            _id: 'r1',
            hostPlayerId: 'host',
            hostTokenHash: 'mock-hash-xyz',
            status: 'lobby',
            turnDurationMs: 15000,
        };
        const players = [{ isReady: true, sessionId: 'p1' }, { isReady: true, sessionId: 'p2' }];
        const db = makeDb({ room, players });
        const ctx: any = { db };

        const noToken = await (startGame as any)._handler(ctx, {
            roomId: 'r1',
            sessionId: 'host',
        });
        expect(noToken).toEqual({ error: 'Host token required' });

        const badToken = await (startGame as any)._handler(ctx, {
            roomId: 'r1',
            sessionId: 'host',
            hostToken: 'wrong-token',
        });
        expect(badToken).toEqual({ error: 'Invalid host token' });
    });

    it('rejects a legacy room after the cutover even with a matching sessionId (SEC-03)', async () => {
        vi.useFakeTimers();
        try {
            vi.setSystemTime(new Date('2027-02-01T00:00:00Z'));
            const room = { _id: 'r1', hostPlayerId: 'host', status: 'lobby', turnDurationMs: 15000 };
            const db = makeDb({ room, players: [{ isReady: true }, { isReady: true }] });
            const res = await (startGame as any)._handler(
                { db, scheduler: { runAt: vi.fn() } },
                { roomId: 'r1', sessionId: 'host' }
            );
            expect(res).toEqual({ error: 'Only the host can start the game' });
            expect(db.patch).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });
});
