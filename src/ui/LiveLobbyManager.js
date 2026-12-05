/**
 * LiveLobbyManager — replacement for the placeholder LobbyManager when the
 * game is in online (Convex) mode. Subscribes to the live room state, holds
 * the short room code, and exposes a tiny URL
 * builder for the invite link.
 *
 * IMPORTANT: this module is a thin state holder + URL helper. The Convex
 * round-trips (create/join/subscribe) live in `convex-client.js` /
 * `convex-client/subscriptions.js`. The lobby UI reads from this manager's
 * snapshot via `lobbyView.js`.
 *
 * @module ui/LiveLobbyManager
 */

export class LiveLobbyManager {
    constructor() {
        this.reset();
    }

    reset() {
        this.roomId = null;
        this.roomCode = null;
        this.passcode = null;
        this.hostSessionId = null;
        this.mySessionId = null;
        this.players = []; // [{sessionId, name, color, isReady, isConnected, playerIndex}]
        this.isHost = false;
        this.gridSize = 5;
        this.turnDurationSeconds = 15; // Allowed Time: lava-timer countdown per turn (0 = no limit)
        this.turnDurationMs = 15000;
        this.partyMode = false;
        this.status = 'idle'; // 'idle' | 'lobby' | 'playing' | 'finished'
        this._unsubscribe = null;
    }

    /**
     * Apply a snapshot received from a Convex subscription callback.
     * @param {object} snapshot  shape: { room, players }
     */
    applySnapshot({ room, players } = {}) {
        if (room) {
            this.roomId = room._id || this.roomId;
            this.roomCode = room.roomCode || this.roomCode;
            this.hostSessionId = room.hostPlayerId || this.hostSessionId;
            this.gridSize = room.gridSize ?? this.gridSize;
            this.turnDurationSeconds =
                room.turnDurationSeconds ??
                (room.turnDurationMs
                    ? Math.round(room.turnDurationMs / 1000)
                    : this.turnDurationSeconds);
            this.turnDurationMs = room.turnDurationMs ?? this.turnDurationSeconds * 1000;
            this.partyMode = room.partyMode ?? this.partyMode;
            this.status = room.status || this.status;
        }
        if (Array.isArray(players)) {
            this.players = players
                .slice()
                .sort((a, b) => (a.playerIndex ?? 0) - (b.playerIndex ?? 0))
                .map((p) => ({
                    sessionId: p.sessionId,
                    name: p.name,
                    color: p.color,
                    isReady: p.isReady,
                    isConnected: p.isConnected,
                    playerIndex: p.playerIndex,
                    isYou: Boolean(
                        p.isYou || (this.mySessionId && p.sessionId === this.mySessionId)
                    ),
                    isHost: Boolean(
                        p.isHost || (this.hostSessionId && p.sessionId === this.hostSessionId)
                    ),
                }));
            const me = this.players.find(
                (p) => p.isYou || (this.mySessionId && p.sessionId === this.mySessionId)
            );
            this.isHost = typeof room?.isHost === 'boolean' ? room.isHost : Boolean(me?.isHost);
        }
    }

    setMySessionId(sessionId) {
        this.mySessionId = sessionId;
    }

    setIdentity({ roomId, roomCode, hostSessionId, passcode }) {
        if (roomId) this.roomId = roomId;
        if (roomCode) this.roomCode = roomCode;
        if (hostSessionId) this.hostSessionId = hostSessionId;
        if (passcode !== undefined) this.passcode = passcode;
    }

    attachSubscription(unsubscribe) {
        if (typeof unsubscribe === 'function') {
            this._unsubscribe = unsubscribe;
        }
    }

    detachSubscription() {
        if (this._unsubscribe) {
            try {
                this._unsubscribe();
            } catch (err) {
                console.warn('[LiveLobbyManager] unsubscribe threw', err);
            }
            this._unsubscribe = null;
        }
    }

    leaveRoom() {
        this.detachSubscription();
        this.reset();
    }

    /**
     * Build the invite URL for the current lobby. Safe to call before the room
     * is fully set up — returns null when roomCode is missing.
     *
     * The private-lobby passcode is deliberately NOT included in invite links:
     * it is a capability token and must not leak into clipboard/history/referrers.
     * The join flow prompts for it separately when a room requires one.
     *
     * @param {object} [opts]
     * @param {string} [opts.base] Override the base URL (defaults to window.location.origin).
     * @returns {string|null}
     */
    buildInviteUrl({ base } = {}) {
        if (!this.roomCode) return null;
        const origin = base || (typeof window !== 'undefined' ? window.location.origin : '');
        if (!origin) return null;
        const params = new URLSearchParams({ join: this.roomCode });
        return `${origin.replace(/\/$/, '')}/?${params.toString()}`;
    }

    getPlayerCount() {
        return this.players.length;
    }

    canStartGame() {
        // The host can start when there are >= 2 players and all non-host players are ready.
        if (!this.isHost) return false;
        if (this.players.length < 2) return false;
        return this.players.every((p) => p.isReady || p.isHost);
    }

    // --- Fallback (no-backend) shims ---------------------------------------
    // The legacy LobbyManager exposes a few local-only mutators (createRoom,
    // setGridSize, updateMyName, updateMyColor) that the event bindings call
    // when window.ShapeKeeperConvex is missing. In online mode those branches
    // are skipped, but the methods must still exist so a non-Convex boot
    // doesn't blow up. They update the local state only.

    createRoom(playerName) {
        this.roomCode = this.roomCode || ''; // offline: no real code; the legacy placeholder
        this.isHost = true;
        this.mySessionId = this.mySessionId || 'local-host';
        this.players = [
            {
                sessionId: this.mySessionId,
                name: playerName || 'Host',
                color: '#FF0000',
                isReady: false,
                isConnected: true,
                playerIndex: 0,
                isHost: true,
            },
        ];
    }

    setGridSize(size) {
        if (Number.isFinite(size)) this.gridSize = size;
    }

    updateMyName(name) {
        const me = this.players.find(
            (p) => p.isYou || (this.mySessionId && p.sessionId === this.mySessionId)
        );
        if (me && typeof name === 'string') me.name = name;
    }

    toggleReady() {
        const me = this.players.find(
            (p) => p.isYou || (this.mySessionId && p.sessionId === this.mySessionId)
        );
        if (me) me.isReady = !me.isReady;
        return Boolean(me?.isReady);
    }

    updateMyColor(color) {
        const me = this.players.find(
            (p) => p.isYou || (this.mySessionId && p.sessionId === this.mySessionId)
        );
        if (me && typeof color === 'string') me.color = color;
    }
}

/**
 * Read `?join=ROOMCODE` from the current URL. Returns
 * `{ roomCode }` if set, or null if neither is set. Used by `welcome.js`
 * to pre-fill the join screen from an invite link.
 *
 * @param {string} [search] Optional override (defaults to window.location.search).
 * @returns {{roomCode: string}|null}
 */
export function getJoinParamsFromUrl(search) {
    if (typeof search !== 'string') {
        if (typeof window === 'undefined' || !window.location) return null;
        search = window.location.search;
    }
    if (!search) return null;
    const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
    const roomCode = params.get('join');
    const passcode = params.get('passcode');
    if (!roomCode) return null;
    return { roomCode: roomCode.toUpperCase(), passcode };
}
