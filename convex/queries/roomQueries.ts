import { v } from 'convex/values';
import { query } from '../_generated/server';
import { projectPlayersForClient, projectRoomForClient } from '../auth/token';

function formatRoomResponse(room: any, players: any[], sessionId?: string) {
  const { rematchVotes, turnTimerJobId: _turnTimerJobId, ...roomRest } = room;
  const projectedRoom = projectRoomForClient(roomRest, sessionId);
  const sortedPlayers = players.slice().sort((a: any, b: any) => a.playerIndex - b.playerIndex);
  return {
    ...projectedRoom,
    rematchVoteCount: (rematchVotes ?? []).length,
    players: projectPlayersForClient(sortedPlayers, sessionId, room.hostPlayerId),
  };
}

function isRoomMember(room: any, players: any[], sessionId: string): boolean {
  return room.hostPlayerId === sessionId || players.some((p: any) => p.sessionId === sessionId);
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

    const playersQuery = ctx.db
      .query('players')
      .withIndex('by_room', (q: any) => q.eq('roomId', room._id));
    const players =
      typeof playersQuery.take === 'function'
        ? await playersQuery.take(8)
        : await playersQuery.collect();

    if (!isRoomMember(room, players, args.sessionId)) return null;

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

    const playersQuery = ctx.db
      .query('players')
      .withIndex('by_room', (q: any) => q.eq('roomId', room._id));
    const players =
      typeof playersQuery.take === 'function'
        ? await playersQuery.take(8)
        : await playersQuery.collect();

    if (!isRoomMember(room, players, args.sessionId)) return null;

    return formatRoomResponse(room, players, args.sessionId);
  },
});

// List open lobbies for the lobby browser (JOIN LOBBY screen). Only rooms
// still waiting for players (status === 'lobby', isOpen !== false) are listed;
// in-progress and finished matches are excluded. Indexed by [status, isOpen]. Newest lobbies first.
export const listOpenLobbies = query({
  args: {},
  handler: async (ctx) => {
    const openQuery = ctx.db
      .query('rooms')
      .withIndex('by_status_open', (q: any) => q.eq('status', 'lobby').eq('isOpen', true));
    const orderedOpen = typeof openQuery.order === 'function' ? openQuery.order('desc') : openQuery;
    const explicitOpen =
      typeof orderedOpen.take === 'function'
        ? await orderedOpen.take(50)
        : await orderedOpen.collect();

    let openRooms = explicitOpen.filter((r: any) => r.isOpen !== false);
    if (openRooms.length < 50) {
      const legacyQuery = ctx.db
        .query('rooms')
        .withIndex('by_status_open', (q: any) => q.eq('status', 'lobby').eq('isOpen', undefined));
      const orderedLegacy =
        typeof legacyQuery.order === 'function' ? legacyQuery.order('desc') : legacyQuery;
      const legacyRows =
        typeof orderedLegacy.take === 'function'
          ? await orderedLegacy.take(50)
          : await orderedLegacy.collect();
      const seen = new Set(openRooms.map((r: any) => r._id));
      for (const row of legacyRows) {
        if (!seen.has(row._id) && row.isOpen !== false && row.status === 'lobby') {
          openRooms.push(row);
          seen.add(row._id);
        }
      }
    }
    openRooms.sort((a: any, b: any) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
    openRooms = openRooms.slice(0, 50);

    const summaries = await Promise.all(
      openRooms.map(async (room: any) => {
        // Max 8 players per room (schema), so .take(8) is a safe bound.
        const players = await ctx.db
          .query('players')
          .withIndex('by_room', (q: any) => q.eq('roomId', room._id))
          .take(8);
        if (players.length >= 6) return null;
        const host =
          players.find((p: any) => p.sessionId === room.hostPlayerId) ??
          players.find((p: any) => p.playerIndex === 0);
        const turnDurationSeconds =
          room.turnDurationSeconds ??
          (typeof room.turnDurationMs === 'number' ? Math.round(room.turnDurationMs / 1000) : null);
        return {
          roomId: room._id,
          roomCode: room.roomCode,
          hostName: host?.name ?? 'Host',
          playerCount: players.length,
          maxPlayers: 6,
          gridSize: room.gridSize,
          turnDurationSeconds,
          partyMode: room.partyMode ?? false,
          createdAt: room.createdAt,
        };
      })
    );
    return summaries.filter((entry) => entry !== null);
  },
});
