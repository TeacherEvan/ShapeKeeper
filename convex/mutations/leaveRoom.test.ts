import { describe, expect, it, vi } from 'vitest';
import { leaveRoom } from './leaveRoom';

interface MockPlayer {
    _id: string;
    sessionId?: string;
}

interface MockRoom {
    _id: string;
    status: string;
    hostPlayerId?: string;
}

interface MakeDbOptions {
    player?: MockPlayer | null;
    room?: MockRoom | null;
    remaining?: MockPlayer[];
}

function makeDb(options: MakeDbOptions = {}) {
    const { player = null, room = null, remaining = [] } = options;
    const calls: any = { deletes: [], patches: [] };
    return {
        query: vi.fn((tableName: string) => {
            if (tableName === 'players')
                return {
                    withIndex: () => ({
                        first: async () => player,
                        collect: async () => remaining,
                    }),
                } as any;
            return { withIndex: () => ({ first: async () => room, collect: async () => [] }) } as any;
        }),
        get: vi.fn(async (id: any) => (room && id === room._id ? room : null)),
        delete: vi.fn(async (id: any) => {
            calls.deletes.push(id);
            return true;
        }),
        patch: vi.fn(async (id: any, p: any) => {
            calls.patches.push({ id, p });
            return true;
        }),
        __calls: calls,
    } as any;
}

describe('mutations/leaveRoom', () => {
    it('marks player disconnected if game in progress', async () => {
        const player: MockPlayer = { _id: 'p1' };
        const room: MockRoom = { _id: 'r1', status: 'playing' };
        const db = makeDb({ player, room });
        const ctx: any = { db };

        const res = await (leaveRoom as any)._handler(ctx, { roomId: 'r1', sessionId: 's1' });
        expect(res).toEqual({ success: true, disconnected: true });
        expect(db.patch).toHaveBeenCalledWith('p1', { isConnected: false });
    });

    it('removes player and deletes room when no remaining players', async () => {
        const player: MockPlayer = { _id: 'p1' };
        const room: MockRoom = { _id: 'r1', status: 'lobby', hostPlayerId: 's1' };
        const db = makeDb({ player, room, remaining: [] });
        const ctx: any = { db };

        const res = await (leaveRoom as any)._handler(ctx, { roomId: 'r1', sessionId: 's1' });
        expect(res).toEqual({ success: true, roomDeleted: true });
        expect(db.delete).toHaveBeenCalledWith('p1');
        expect(db.delete).toHaveBeenCalledWith('r1');
    });

    it('transfers host and reindexes remaining players', async () => {
        const player: MockPlayer = { _id: 'p1' };
        const room: MockRoom = { _id: 'r1', status: 'lobby', hostPlayerId: 's1' };
        const remaining: MockPlayer[] = [
            { _id: 'p2', sessionId: 's2' },
            { _id: 'p3', sessionId: 's3' },
        ];
        const db = makeDb({ player, room, remaining });
        const ctx: any = { db };

        const res = await (leaveRoom as any)._handler(ctx, { roomId: 'r1', sessionId: 's1' });
        expect(res).toEqual({ success: true });
        // The promoted host has no token yet; leaveRoom must clear the old
        // hash so claimHostToken can bootstrap a fresh one (SEC-03 P1).
        expect(db.patch).toHaveBeenCalledWith(
            'r1',
            expect.objectContaining({ hostPlayerId: 's2', hostTokenHash: undefined })
        );
        expect(db.patch).toHaveBeenCalledWith('p2', { playerIndex: 0 });
        expect(db.patch).toHaveBeenCalledWith('p3', { playerIndex: 1 });
    });

    it('cascade-deletes lines and squares when the last player leaves', async () => {
        const player: MockPlayer = { _id: 'p1' };
        const room: MockRoom = { _id: 'r1', status: 'finished', hostPlayerId: 's1' };
        const db: any = {
            query: vi.fn((tableName: string) => {
                if (tableName === 'players') {
                    return { withIndex: () => ({ first: async () => player, collect: async () => [] }) };
                }
                if (tableName === 'lines') {
                    return { withIndex: () => ({ collect: async () => [{ _id: 'l1' }] }) };
                }
                if (tableName === 'squares') {
                    return { withIndex: () => ({ collect: async () => [{ _id: 'sq1' }] }) };
                }
                return { withIndex: () => ({ collect: async () => [] }) };
            }),
            get: vi.fn(async () => room),
            delete: vi.fn(async () => true),
            patch: vi.fn(async () => true),
        };

        const res = await (leaveRoom as any)._handler({ db }, { roomId: 'r1', sessionId: 's1' });
        expect(res).toEqual({ success: true, roomDeleted: true });
        expect(db.delete).toHaveBeenCalledWith('l1');
        expect(db.delete).toHaveBeenCalledWith('sq1');
        expect(db.delete).toHaveBeenCalledWith('r1');
    });
});
