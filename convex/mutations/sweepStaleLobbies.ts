import { internalMutation } from '../_generated/server';
import { cancelTurnTimer } from '../games/turnTimer';
import { log } from '../log';
import { pruneExpiredRateLimits } from '../rateLimit';

const STALE_LOBBY_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const STALE_MATCH_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours for abandoned playing/finished rooms
const MAX_DELETES_PER_RUN = 4000;

async function deleteTableBatch(ctx: any, table: 'players' | 'lines' | 'squares', roomId: any, budget: { remaining: number }) {
  if (budget.remaining <= 0) return false;
  const batchLimit = Math.min(500, budget.remaining);
  const q = ctx.db.query(table).withIndex('by_room', (qb: any) => qb.eq('roomId', roomId));
  const rows = typeof q.take === 'function' ? await q.take(batchLimit) : await q.collect();
  for (const row of rows) {
    await ctx.db.delete(row._id);
    budget.remaining -= 1;
  }
  return rows.length < batchLimit;
}

async function deleteRoomCascade(ctx: any, room: any, budget: { remaining: number }) {
  await cancelTurnTimer(ctx, room);

  if (!(await deleteTableBatch(ctx, 'players', room._id, budget))) return false;
  if (!(await deleteTableBatch(ctx, 'lines', room._id, budget))) return false;
  if (!(await deleteTableBatch(ctx, 'squares', room._id, budget))) return false;

  if (budget.remaining <= 0) return false;
  await ctx.db.delete(room._id);
  budget.remaining -= 1;
  return true;
}

export const sweepStaleLobbies = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const lobbyCutoff = now - STALE_LOBBY_TTL_MS;
    const matchCutoff = now - STALE_MATCH_TTL_MS;

    const statusTtls: Array<{ status: 'lobby' | 'playing' | 'finished'; cutoff: number }> = [
      { status: 'lobby', cutoff: lobbyCutoff },
      { status: 'playing', cutoff: matchCutoff },
      { status: 'finished', cutoff: matchCutoff },
    ];

    let swept = 0;
    const budget = { remaining: MAX_DELETES_PER_RUN };

    for (const { status, cutoff } of statusTtls) {
      if (budget.remaining <= 0) break;
      const roomsQuery = ctx.db
        .query('rooms')
        .withIndex('by_status', (q: any) => q.eq('status', status));
      const rooms =
        typeof roomsQuery.take === 'function'
          ? await roomsQuery.take(100)
          : await roomsQuery.collect();

      for (const room of rooms as any[]) {
        if (budget.remaining <= 0) break;
        if (room.status !== status) continue;
        if ((room.updatedAt ?? 0) > cutoff) continue;

        const completed = await deleteRoomCascade(ctx, room, budget);
        if (completed) {
          swept += 1;
          log('[sweepStaleLobbies] Reaped stale room', {
            roomId: room._id,
            roomCode: room.roomCode,
            status: room.status,
            idleMs: now - (room.updatedAt ?? 0),
          });
        }
      }
    }

    await pruneExpiredRateLimits(ctx);

    return { swept };
  },
});
