import { v } from 'convex/values';
import { query } from '../_generated/server';
import { projectPlayersForClient, projectRoomForClient } from '../auth/token';

function formatRoomResponse(room: any, players: any[], sessionId?: string) {
  const { rematchVotes, ...roomRest } = room;
  const projectedRoom = projectRoomForClient(roomRest, sessionId);
  const sortedPlayers = players.slice().sort((a: any, b: any) => a.playerIndex - b.playerIndex);
  return {
    ...projectedRoom,
    rematchVoteCount: (rematchVotes ?? []).length,
    players: projectPlayersForClient(sortedPlayers, sessionId, room.hostPlayerId),
  };
}

export const getRoomByCode = query({
  args: {
    roomCode: v.string(),
    sessionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!args.sessionId) return null;

    const room = await ctx.db
      .query('rooms')
      .withIndex('by_code', (q: any) => q.eq('roomCode', args.roomCode.toUpperCase()))
      .first();

    if (!room) return null;

    const players = await ctx.db
      .query('players')
      .withIndex('by_room', (q: any) => q.eq('roomId', room._id))
      .collect();

    return formatRoomResponse(room, players, args.sessionId);
  },
});

export const getRoom = query({
  args: {
    roomId: v.id('rooms'),
    sessionId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    if (!args.sessionId) return null;

    const room = await ctx.db.get(args.roomId);
    if (!room) return null;

    const players = await ctx.db
      .query('players')
      .withIndex('by_room', (q: any) => q.eq('roomId', room._id))
      .collect();

    return formatRoomResponse(room, players, args.sessionId);
  },
});

// List open lobbies for the lobby browser (JOIN LOBBY screen). Only rooms
// still waiting for players (status === 'lobby') are listed; in-progress and
// finished matches are excluded. Indexed by status. Newest lobbies first.
export const listOpenLobbies = query({
  args: {},
  handler: async (ctx) => {
    const statusQuery = ctx.db
      .query('rooms')
      .withIndex('by_status', (q: any) => q.eq('status', 'lobby'));
    const rawRooms =
      typeof statusQuery.take === 'function'
        ? await statusQuery.take(50)
        : await statusQuery.collect();
    const openRooms = rawRooms.filter((r: any) => r.isOpen !== false);
    openRooms.sort((a: any, b: any) => (b.createdAt ?? 0) - (a.createdAt ?? 0));

    return Promise.all(
      openRooms.map(async (room: any) => {
        // Project only the fields needed for the lobby browser.
        // Max 8 players per room (schema), so .take(8) is a safe bound.
        const players = await ctx.db
          .query('players')
          .withIndex('by_room', (q: any) => q.eq('roomId', room._id))
          .take(8);
        const projected = players.map((p: any) => ({
          name: p.name,
          color: p.color,
          isReady: p.isReady,
          playerIndex: p.playerIndex,
        }));
        const host = projected.find((p: any) => p.playerIndex === 0);
        const turnDurationSeconds =
          room.turnDurationSeconds ??
          (typeof room.turnDurationMs === 'number' ? Math.round(room.turnDurationMs / 1000) : null);
        return {
          roomId: room._id,
          roomCode: room.roomCode,
          hostName: host?.name ?? 'Host',
          playerCount: projected.length,
          maxPlayers: 6,
          gridSize: room.gridSize,
          turnDurationSeconds,
          partyMode: room.partyMode ?? false,
          createdAt: room.createdAt,
        };
      })
    );
  },
});
