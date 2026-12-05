import { v } from 'convex/values';
import { mutation } from '../_generated/server';
import { isAuthorisedHostAsync } from '../auth/token';
import { checkRateLimit } from '../rateLimit';

export const updateGridSize = mutation({
    args: {
        roomId: v.id('rooms'),
        sessionId: v.string(),
        hostToken: v.optional(v.string()),
        gridSize: v.number(),
    },
    handler: async (ctx, args) => {
        const rl = await checkRateLimit(ctx, 'updateGridSize', args.sessionId);
        if (!rl.allowed) return { error: 'Rate limit exceeded', resetMs: rl.resetMs };

        const room = await ctx.db.get(args.roomId);
        if (!room) return { error: 'Room not found' };

        if (!(await isAuthorisedHostAsync(room, args.sessionId, args.hostToken))) {
            return { error: 'Only host can update grid size' };
        }

        if (room.status !== 'lobby') return { error: 'Cannot change grid size after game started' };

        const validSizes = [5, 10, 20, 30];
        if (!validSizes.includes(args.gridSize)) return { error: 'Invalid grid size' };

        await ctx.db.patch(args.roomId, { gridSize: args.gridSize, updatedAt: Date.now() });
        return { success: true };
    },
});