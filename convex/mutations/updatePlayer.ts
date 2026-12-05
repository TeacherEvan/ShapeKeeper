import { v } from 'convex/values';
import { mutation } from '../_generated/server';
import { checkRateLimit } from '../rateLimit';
import { isValidPlayerColor, sanitizePlayerName } from '../utils/roomUtils';

export const updatePlayer = mutation({
    args: {
        roomId: v.id('rooms'),
        sessionId: v.string(),
        name: v.optional(v.string()),
        color: v.optional(v.string()),
    },
    handler: async (ctx, args) => {
        const rl = await checkRateLimit(ctx, 'updatePlayer', args.sessionId);
        if (!rl.allowed) return { error: 'Rate limit exceeded', resetMs: rl.resetMs };

        // Reject malformed colors before touching the player row. A color that
        // is not a strict 6-digit hex value must never be persisted/broadcast.
        if (args.color !== undefined && !isValidPlayerColor(args.color)) {
            return { error: 'Invalid color' };
        }

        const room = await ctx.db.get(args.roomId);
        if (!room) return { error: 'Room not found' };
        if (room.status !== 'lobby') {
            return { error: 'Cannot update player settings after game started' };
        }

        const player = await ctx.db
            .query('players')
            .withIndex('by_room_and_session', (q: any) => q.eq('roomId', args.roomId).eq('sessionId', args.sessionId))
            .first();

        if (!player) return { error: 'Player not found in room' };

        const updates: Record<string, unknown> = {};
        if (args.name !== undefined) updates.name = sanitizePlayerName(args.name, 'Player');
        if (args.color !== undefined) updates.color = args.color;

        if (Object.keys(updates).length > 0) {
            await ctx.db.patch(player._id, updates);
            await ctx.db.patch(args.roomId, { updatedAt: Date.now() });
        }

        return { success: true };
    },
});
