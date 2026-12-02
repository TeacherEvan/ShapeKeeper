import { v } from 'convex/values';
import { mutation } from '../_generated/server';
import { generateHostToken } from '../auth/token';
import { getHostTokenHash } from '../utils/roomUtils';
import { checkRateLimit } from '../rateLimit';
import { log } from '../log';

/**
 * One-time bootstrap for a host promoted by `leaveRoom`.
 *
 * When the host leaves a lobby, `leaveRoom` clears the old host's token hash
 * and promotes the next player by playerIndex. That promoted player never
 * received a token at join time, so without this mutation the room would be
 * indistinguishable from a pre-deploy "legacy" room: sessionId-only auth
 * before the cutover and a permanent host lock-out after it.
 *
 * Authorization is deliberately sessionId-only because this is the same
 * bootstrap moment as `createRoom` (the promoted player has no token yet).
 * It is one-shot: once `hostTokenHash` is set, this mutation refuses to run
 * again, so it cannot be used to re-issue or steal an existing host token.
 * Defense in depth: the caller must also have a `players` row in the room,
 * so a leaked sessionId alone is not enough to claim the token.
 */
export const claimHostToken = mutation({
    args: {
        roomId: v.id('rooms'),
        sessionId: v.string(),
    },
    handler: async (ctx, args) => {
        const rl = await checkRateLimit(ctx, 'claimHostToken', args.sessionId);
        if (!rl.allowed) return { error: 'Rate limit exceeded', resetMs: rl.resetMs };

        const room = await ctx.db.get(args.roomId);
        if (!room) return { error: 'Room not found' };
        if (room.hostPlayerId !== args.sessionId) {
            return { error: 'Only the promoted host can claim a token' };
        }
        if (room.hostTokenHash) {
            return { error: 'Host token already issued' };
        }

        const player = await ctx.db
            .query('players')
            .withIndex('by_room_and_session', (q: any) =>
                q.eq('roomId', args.roomId).eq('sessionId', args.sessionId)
            )
            .first();
        if (!player) {
            return { error: 'Not a player in this room' };
        }

        const hostToken = generateHostToken();
        const hostTokenHash = await getHostTokenHash(hostToken);
        await ctx.db.patch(args.roomId, { hostTokenHash, updatedAt: Date.now() });

        log('[claimHostToken] Promoted host claimed a fresh token', { roomId: args.roomId });
        return { hostToken };
    },
});
