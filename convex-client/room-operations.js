(function initializeShapeKeeperConvexRoomOperations(windowObject) {
    'use strict';

    const shared = windowObject.ShapeKeeperConvexShared;
    if (!shared) {
        console.error('[Convex] Shared helpers must load before room operations');
        return;
    }

    // Per-tab hostToken storage. sessionStorage is cleared on tab close, so
    // closing and re-opening the tab makes the host re-authenticate by
    // re-creating the room. This is the correct threat model: the token is
    // never persisted across sessions. For rooms created before the hostToken
    // scheme (legacy rooms), no entry is created and the mutations fall back
    // to the previous sessionId-only check.
    function hostTokenKey(roomId) {
        return roomId ? `shapekeeper_host_token_${roomId}` : null;
    }
    function stashHostToken(roomId, hostToken) {
        if (!roomId || typeof hostToken !== 'string' || hostToken.length === 0) return;
        try {
            windowObject.sessionStorage.setItem(hostTokenKey(roomId), hostToken);
        } catch {
            // sessionStorage can throw in private-browsing modes; not fatal.
        }
    }
    function getHostToken(roomId) {
        if (!roomId) return null;
        try {
            return windowObject.sessionStorage.getItem(hostTokenKey(roomId));
        } catch {
            return null;
        }
    }
    function clearHostToken(roomId) {
        if (!roomId) return;
        try {
            windowObject.sessionStorage.removeItem(hostTokenKey(roomId));
        } catch {
            // ignore
        }
    }
    // Expose helpers for tests / debug. They are namespaced under shared
    // so other modules (game-operations) can reach them without a circular
    // import.
    shared.stashHostToken = stashHostToken;
    shared.getHostToken = getHostToken;
    shared.clearHostToken = clearHostToken;

    async function createRoom(playerName, gridSize, isPrivate = false) {
        const result = await shared.runMutation(
            shared.api.rooms.createRoom,
            {
                sessionId: shared.getSessionId(),
                playerName,
                gridSize,
                isPrivate: Boolean(isPrivate),
            },
            'creating room'
        );

        if (result?.roomId) {
            shared.state.currentRoomId = result.roomId;
            // Server-issued hostToken: stash for the lifetime of this tab.
            if (typeof result.hostToken === 'string' && result.hostToken.length > 0) {
                stashHostToken(result.roomId, result.hostToken);
            }
        }

        return result;
    }

    async function joinRoom(roomCode, playerName, passcode = '') {
        const args = {
            roomCode: roomCode.toUpperCase(),
            sessionId: shared.getSessionId(),
            playerName,
        };
        if (passcode) args.passcode = passcode;
        const result = await shared.runMutation(shared.api.rooms.joinRoom, args, 'joining room');

        if (result?.roomId) {
            shared.state.currentRoomId = result.roomId;
        }

        return result;
    }

    async function leaveRoom() {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }

        const roomId = shared.state.currentRoomId;
        const result = await shared.runMutation(
            shared.api.rooms.leaveRoom,
            {
                roomId,
                sessionId: shared.getSessionId(),
            },
            'leaving room'
        );

        if (!result?.error) {
            shared.cleanupRoomResources();
            clearHostToken(roomId);
        }

        return result;
    }

    async function toggleReady() {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.rooms.toggleReady,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
            },
            'toggling ready'
        );
    }

    async function updatePlayer(updates) {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.rooms.updatePlayer,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
                ...updates,
            },
            'updating player'
        );
    }

    /**
     * One-time bootstrap after an in-lobby host transfer. `leaveRoom`
     * clears the departed host's token hash, so the promoted player has no
     * token yet and cannot pass the token-gated host mutations.
     *
     * Idempotent: a token already cached in this tab (from createRoom or an
     * earlier claim, including a fire-and-forget promotion claim) is
     * authoritative, so we skip the network round trip entirely.
     */
    async function claimHostToken() {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }
        const roomId = shared.state.currentRoomId;
        const existing = getHostToken(roomId);
        if (typeof existing === 'string' && existing.length > 0) {
            return { hostToken: existing };
        }

        const result = await shared.runMutation(
            shared.api.rooms.claimHostToken,
            {
                roomId,
                sessionId: shared.getSessionId(),
            },
            'claiming host token'
        );
        if (result && typeof result.hostToken === 'string' && result.hostToken) {
            stashHostToken(roomId, result.hostToken);
        }
        // runMutation folds thrown errors into `{ error }`. 'Host token
        // already issued' means a token exists server-side but this tab never
        // cached it: that is not a failure here, the host-gated wrappers
        // deliberately let it through and fall back to the legacy path.
        return result;
    }

    async function updateGridSize(gridSize) {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }

        const claim = await claimHostToken();
        if (claim?.error && claim.error !== 'Host token already issued') {
            return claim;
        }

        return shared.runMutation(
            shared.api.rooms.updateGridSize,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
                hostToken: getHostToken(shared.state.currentRoomId) || undefined,
                gridSize,
            },
            'updating grid size'
        );
    }

    async function updateTurnDuration(durationMs) {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }

        const normalizedMs =
            typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0
                ? Math.round(durationMs)
                : 0;
        const turnDurationSeconds = Math.round(normalizedMs / 1000);

        const claim = await claimHostToken();
        if (claim?.error && claim.error !== 'Host token already issued') {
            return claim;
        }

        return shared.runMutation(
            shared.api.rooms.updateTurnDuration,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
                hostToken: getHostToken(shared.state.currentRoomId) || undefined,
                turnDurationSeconds,
                turnDurationMs: normalizedMs,
            },
            'updating turn duration'
        );
    }

    async function startGame(_roomId) {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }

        const claim = await claimHostToken();
        if (claim?.error && claim.error !== 'Host token already issued') {
            return claim;
        }

        return shared.runMutation(
            shared.api.rooms.startGame,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
                hostToken: getHostToken(shared.state.currentRoomId) || undefined,
            },
            'starting game'
        );
    }

    async function getRoomState() {
        if (!shared.state.currentRoomId) {
            return null;
        }

        return shared.runQuery(
            shared.api.rooms.getRoom,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
            },
            'getting room state'
        );
    }

    async function getRoomByCode(roomCode) {
        return shared.runQuery(
            shared.api.rooms.getRoomByCode,
            {
                roomCode: roomCode.toUpperCase(),
                sessionId: shared.getSessionId(),
            },
            'getting room by code'
        );
    }

    windowObject.ShapeKeeperConvexRoomOperations = {
        createRoom,
        getRoomByCode,
        getRoomState,
        joinRoom,
        leaveRoom,
        claimHostToken,
        startGame,
        toggleReady,
        updateGridSize,
        updatePlayer,
        updateTurnDuration,
    };
})(window);
