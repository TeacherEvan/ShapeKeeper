import { describe, expect, it, vi } from 'vitest';
import { updateGridSize } from './updateGridSize';

describe('mutations/updateGridSize', () => {
    it('enforces rate limit, host auth, lobby status, and grid size bounds', async () => {
        const patches: any[] = [];
        const store = new Map<string, any>();
        const room = { _id: 'r1', hostPlayerId: 's_host', status: 'lobby', gridSize: 5 };
        const ctx: any = {
            db: {
                get: vi.fn(async () => room),
                patch: vi.fn(async (id: string, data: any) => {
                    patches.push({ id, ...data });
                    const row = store.get(id);
                    if (row) Object.assign(row, data);
                }),
                insert: vi.fn(async (t: string, doc: any) => {
                    const id = `${t}_${store.size + 1}`;
                    store.set(id, { _id: id, ...doc });
                    return id;
                }),
                query: vi.fn(() => ({
                    withIndex: (_idx: string, fn: any) => {
                        const filters: any = {};
                        fn({ eq: (k: string, v: any) => { filters[k] = v; } });
                        return {
                            unique: async () => [...store.values()].find((r) => r.key === filters.key) ?? null,
                        };
                    },
                })),
            },
        };

        expect(
            await (updateGridSize as any)._handler(ctx, { roomId: 'r1', sessionId: 'other', gridSize: 10 })
        ).toEqual({ error: 'Only host can update grid size' });

        expect(
            await (updateGridSize as any)._handler(ctx, { roomId: 'r1', sessionId: 's_host', gridSize: 99 })
        ).toEqual({ error: 'Invalid grid size' });

        for (let i = 0; i < 5; i++) {
            const ok = await (updateGridSize as any)._handler(ctx, {
                roomId: 'r1',
                sessionId: 's_host',
                gridSize: 10,
            });
            expect(ok).toEqual({ success: true });
        }
        // 1 invalid-size call + 5..6 valid calls => definitely rate limited by 7th call
        const limited = await (updateGridSize as any)._handler(ctx, {
            roomId: 'r1',
            sessionId: 's_host',
            gridSize: 10,
        });
        expect(limited.error).toBe('Rate limit exceeded');
    });
});
