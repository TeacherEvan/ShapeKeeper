import { v } from 'convex/values';
import { mutation } from '../_generated/server';
import { armTurnTimer } from '../games/turnTimer';
import { isAuthorisedHostAsync } from '../auth/token';
import { checkRateLimit } from '../rateLimit';

// Start the game (host only). Arms the first turn's countdown via armTurnTimer.
export const startGame = mutation({
    args: {
        roomId: v.id('rooms'),
        sessionId: v.string(),
        hostToken: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const rl = await checkRateLimit(ctx, 'startGame', args.sessionId);
        if (!rl.allowed) return { error: 'Rate limit exceeded', resetMs: rl.resetMs };

        const room = await ctx.db.get(args.roomId);
        if (!room) return { error: 'Room not found' };
        // Route through the single shared helper so the legacy-room cutover
        // (SEC-03) applies here too. Preserve the specific error strings for
        // new-scheme rooms while giving legacy rooms a generic denial.
        if (room.hostPlayerId !== args.sessionId) {
            return { error: 'Only the host can start the game' };
        }
        if (room.hostTokenHash && !args.hostToken) {
            return { error: 'Host token required' };
        }
        if (!(await isAuthorisedHostAsync(room, args.sessionId, args.hostToken))) {
            return {
                error: room.hostTokenHash
                    ? 'Invalid host token'
                    : 'Only the host can start the game',
            };
        }

        if (room.status !== 'lobby') return { error: 'Game already started' };

        const players = await ctx.db.query('players').withIndex('by_room', (q: any) => q.eq('roomId', args.roomId)).collect();

        if (players.length < 2) return { error: 'Need at least 2 players to start' };

        const allReady = players.every((p: any) => p.isReady || p.sessionId === room.hostPlayerId);
        if (!allReady) return { error: 'All players must be ready' };

        const startedAt = Date.now();
        await armTurnTimer(ctx, args.roomId, room, startedAt, {
            status: 'playing',
            currentPlayerIndex: 0,
            completedSquareCount: 0,
            updatedAt: startedAt,
        });

        return { success: true };
    },
});
