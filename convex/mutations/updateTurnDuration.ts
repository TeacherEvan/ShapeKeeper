import { v } from 'convex/values';
import { mutation } from '../_generated/server';
import { isAuthorisedHostAsync } from '../auth/token';
import { ALLOWED_TURN_DURATIONS_MS } from '../games/turnTimer';
import { checkRateLimit } from '../rateLimit';

// Update the per-turn "Allowed Time" countdown (host only, lobby state only).
// seconds = 0 means "no limit"; otherwise a whole number of seconds.
export const updateTurnDuration = mutation({
    args: {
        roomId: v.id('rooms'),
        sessionId: v.string(),
        hostToken: v.optional(v.string()),
        turnDurationSeconds: v.optional(v.number()),
        turnDurationMs: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const rl = await checkRateLimit(ctx, 'updateTurnDuration', args.sessionId);
        if (!rl.allowed) return { error: 'Rate limit exceeded', resetMs: rl.resetMs };

        const room = await ctx.db.get(args.roomId);
        if (!room) return { error: 'Room not found' };

        // Route through the shared helper so the legacy-room cutover (SEC-03)
        // applies here; keep the existing error strings for new-scheme rooms.
        if (room.hostPlayerId !== args.sessionId) {
            return { error: 'Only host can update turn duration' };
        }
        if (room.hostTokenHash && !args.hostToken) {
            return { error: 'Host token required' };
        }
        if (!(await isAuthorisedHostAsync(room, args.sessionId, args.hostToken))) {
            return {
                error: room.hostTokenHash
                    ? 'Invalid host token'
                    : 'Only host can update turn duration',
            };
        }

        if (room.status !== 'lobby') return { error: 'Cannot change turn duration after game started' };

        let seconds = args.turnDurationSeconds;
        let ms = args.turnDurationMs;

        if (seconds === undefined && ms === undefined) {
            return { error: 'Must provide turnDurationSeconds or turnDurationMs' };
        }

        if (ms === undefined && seconds !== undefined) {
            ms = seconds * 1000;
        }

        if (!(ALLOWED_TURN_DURATIONS_MS as readonly number[]).includes(ms!)) {
            return { error: 'Invalid turn duration' };
        }

        seconds = Math.round(ms! / 1000);

        const patchData: Record<string, any> = {
            turnDurationSeconds: seconds,
            turnDurationMs: ms,
            updatedAt: Date.now(),
        };

        await ctx.db.patch(args.roomId, patchData);
        return { success: true };
    },
});
