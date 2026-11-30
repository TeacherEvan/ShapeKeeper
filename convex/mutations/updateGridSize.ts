import { v } from 'convex/values';
import { mutation } from '../_generated/server';
import { isAuthorisedHostAsync } from '../auth/token';

export const updateGridSize = mutation({
    args: {
        roomId: v.id('rooms'),
        sessionId: v.string(),
        hostToken: v.optional(v.string()),
        gridSize: v.number(),
    },
    handler: async (ctx, args) => {
        const room = await ctx.db.get(args.roomId);
        if (!room) return { error: 'Room not found' };

        // Route through the shared helper so the legacy-room cutover (SEC-03)
        // applies here; keep the existing error strings for new-scheme rooms.
        if (room.hostPlayerId !== args.sessionId) {
            return { error: 'Only host can update grid size' };
        }
        if (room.hostTokenHash && !args.hostToken) {
            return { error: 'Host token required' };
        }
        if (!(await isAuthorisedHostAsync(room, args.sessionId, args.hostToken))) {
            return {
                error: room.hostTokenHash ? 'Invalid host token' : 'Only host can update grid size',
            };
        }

        if (room.status !== 'lobby') return { error: 'Cannot change grid size after game started' };

        const validSizes = [5, 10, 20, 30];
        if (!validSizes.includes(args.gridSize)) return { error: 'Invalid grid size' };

        await ctx.db.patch(args.roomId, { gridSize: args.gridSize, updatedAt: Date.now() });
        return { success: true };
    },
});