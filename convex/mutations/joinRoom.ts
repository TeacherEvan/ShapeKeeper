import { v } from 'convex/values';
import { mutation } from '../_generated/server';
import { DEFAULT_COLORS } from '../utils/roomUtils';
import { checkRateLimit } from '../rateLimit';

export const joinRoom = mutation({
  args: {
    roomCode: v.string(),
    sessionId: v.string(),
    playerName: v.string(),
    passcode: v.optional(v.string()),
    lobbyName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const rl = await checkRateLimit(ctx, 'joinRoom', args.sessionId);
    if (!rl.allowed) return { error: 'Rate limit exceeded', resetMs: rl.resetMs };

    const normalizedCode = args.roomCode.toUpperCase();
    const sanitizedName = String(args.playerName ?? '').trim().slice(0, 24) || 'Player';
    let room: any = null;

    if (normalizedCode === 'LOBBY') {
      const openRooms = await ctx.db
        .query('rooms')
        .withIndex('by_status_open', (q: any) => q.eq('status', 'lobby').eq('isOpen', true))
        .order('desc')
        .take(50);
      const joinable = openRooms.filter((r: any) => r.isOpen !== false);
      joinable.sort((a: any, b: any) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      for (const candidate of joinable) {
        const candidatePlayers = await ctx.db
          .query('players')
          .withIndex('by_room', (q: any) => q.eq('roomId', candidate._id))
          .take(8);
        if (
          candidatePlayers.length < 6 ||
          candidatePlayers.some((p: any) => p.sessionId === args.sessionId)
        ) {
          room = candidate;
          break;
        }
      }
    } else {
      room = await ctx.db
        .query('rooms')
        .withIndex('by_code', (q: any) => q.eq('roomCode', normalizedCode))
        .first();
    }

    if (!room) return { error: 'Room not found' };
    if (room.status !== 'lobby') return { error: 'Game already in progress' };

    // Open lobbies (isOpen: true or LOBBY code) do not require a passcode;
    // private / legacy rooms with a passcode still enforce it.
    const requiresPasscode =
      Boolean(room.passcode) && room.isOpen !== true && normalizedCode !== 'LOBBY';
    if (requiresPasscode) {
      if (!args.passcode) {
        return { error: 'This lobby requires a passcode. Ask the host to share it.' };
      }
      if (args.passcode !== room.passcode) {
        return { error: 'Incorrect passcode. Check the link or ask the host.' };
      }
    }

    const existingPlayer = await ctx.db
      .query('players')
      .withIndex('by_room_and_session', (q: any) => q.eq('roomId', room._id).eq('sessionId', args.sessionId))
      .first();

    if (existingPlayer) {
      await ctx.db.patch(existingPlayer._id, { isConnected: true, name: sanitizedName });
      return { roomId: room._id, playerId: existingPlayer._id, rejoined: true };
    }

    const players = await ctx.db.query('players').withIndex('by_room', (q: any) => q.eq('roomId', room._id)).collect();

    if (players.length >= 6) return { error: 'Room is full (max 6 players)' };

    const usedColors = new Set(players.map((p: any) => p.color));
    const availableColor = DEFAULT_COLORS.find((c) => !usedColors.has(c)) || DEFAULT_COLORS[0];

    const playerId = await ctx.db.insert('players', {
      roomId: room._id,
      sessionId: args.sessionId,
      name: sanitizedName,
      color: availableColor,
      score: 0,
      isReady: false,
      isConnected: true,
      playerIndex: players.length,
      joinedAt: Date.now(),
    });

    await ctx.db.patch(room._id, { updatedAt: Date.now() });
    return { roomId: room._id, playerId };
  },
});
