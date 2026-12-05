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
    const memoryHostTokens = new Map();
    const inFlightClaims = new Map();

    function hostTokenKey(roomId) {
        return roomId ? `shapekeeper_host_token_${roomId}` : null;
    }
    function stashHostToken(roomId, hostToken) {
        if (!roomId || typeof hostToken !== 'string' || hostToken.length === 0) return;
        memoryHostTokens.set(roomId, hostToken);
        try {
            windowObject.sessionStorage.setItem(hostTokenKey(roomId), hostToken);
        } catch {
            // sessionStorage can throw in private-browsing modes; memoryHostTokens keeps it live.
        }
    }
    function getHostToken(roomId) {
        if (!roomId) return null;
        const mem = memoryHostTokens.get(roomId);
        if (typeof mem === 'string' && mem.length > 0) return mem;
        try {
            return windowObject.sessionStorage.getItem(hostTokenKey(roomId));
        } catch {
            return null;
        }
    }
    function clearHostToken(roomId) {
        if (!roomId) return;
        memoryHostTokens.delete(roomId);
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
            const previousRoomId = shared.state.currentRoomId;
            if (previousRoomId && previousRoomId !== result.roomId) {
                shared.cleanupRoomResources();
                clearHostToken(previousRoomId);
            }
            shared.state.currentRoomId = result.roomId;
            // Server-issued hostToken: stash for the lifetime of this tab.
            if (typeof result.hostToken === 'string' && result.hostToken.length > 0) {
                stashHostToken(result.roomId, result.hostToken);
            }
        }

        return result;
    }

    async function joinRoom(roomCode, playerName, passcode = '') {
        if (typeof roomCode !== 'string' || !roomCode.trim()) {
            return { error: 'Invalid room code' };
        }
        const args = {
            roomCode: roomCode.trim().toUpperCase(),
            sessionId: shared.getSessionId(),
            playerName,
        };
        if (passcode) args.passcode = passcode;
        const result = await shared.runMutation(shared.api.rooms.joinRoom, args, 'joining room');

        if (result?.roomId) {
            const previousRoomId = shared.state.currentRoomId;
            if (previousRoomId && previousRoomId !== result.roomId) {
                shared.cleanupRoomResources();
                clearHostToken(previousRoomId);
            }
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

        const isTerminal =
            !result?.error ||
            result.error === 'Room not found' ||
            result.error === 'Player not found';
        if (isTerminal) {
            clearHostToken(roomId);
            if (shared.state.currentRoomId === roomId) {
                shared.cleanupRoomResources();
            }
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

        const safeUpdates = {};
        if (updates && typeof updates === 'object') {
            if (updates.name !== undefined) safeUpdates.name = updates.name;
            if (updates.color !== undefined) safeUpdates.color = updates.color;
        }

        return shared.runMutation(
            shared.api.rooms.updatePlayer,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
                ...safeUpdates,
            },
            'updating player'
        );
    }

    async function claimHostToken(targetRoomId) {
        const roomId = targetRoomId || shared.state.currentRoomId;
        if (!roomId) {
            return { error: 'Not in a room' };
        }
        const existing = getHostToken(roomId);
        if (typeof existing === 'string' && existing.length > 0) {
            return { hostToken: existing };
        }
        if (inFlightClaims.has(roomId)) {
            return inFlightClaims.get(roomId);
        }

        const promise = shared
            .runMutation(
                shared.api.rooms.claimHostToken,
                {
                    roomId,
                    sessionId: shared.getSessionId(),
                },
                'claiming host token'
            )
            .then((result) => {
                if (result && typeof result.hostToken === 'string' && result.hostToken) {
                    stashHostToken(roomId, result.hostToken);
                }
                return result;
            })
            .finally(() => {
                inFlightClaims.delete(roomId);
            });
        inFlightClaims.set(roomId, promise);
        return promise;
    }

    async function updateGridSize(gridSize) {
        const roomId = shared.state.currentRoomId;
        if (!roomId) {
            return { error: 'Not in a room' };
        }

        const claim = await claimHostToken(roomId);
        if (claim?.error && claim.error !== 'Host token already issued') {
            return claim;
        }
        if (shared.state.currentRoomId !== roomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.rooms.updateGridSize,
            {
                roomId,
                sessionId: shared.getSessionId(),
                hostToken: getHostToken(roomId) || undefined,
                gridSize,
            },
            'updating grid size'
        );
    }

    async function updateTurnDuration(durationMs) {
        const roomId = shared.state.currentRoomId;
        if (!roomId) {
            return { error: 'Not in a room' };
        }
        if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs < 0) {
            return { error: 'Invalid turn duration' };
        }

        const normalizedMs = Math.round(durationMs);
        const turnDurationSeconds = Math.round(normalizedMs / 1000);

        const claim = await claimHostToken(roomId);
        if (claim?.error && claim.error !== 'Host token already issued') {
            return claim;
        }
        if (shared.state.currentRoomId !== roomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.rooms.updateTurnDuration,
            {
                roomId,
                sessionId: shared.getSessionId(),
                hostToken: getHostToken(roomId) || undefined,
                turnDurationSeconds,
                turnDurationMs: normalizedMs,
            },
            'updating turn duration'
        );
    }

    async function startGame(_roomId) {
        const roomId = shared.state.currentRoomId;
        if (!roomId) {
            return { error: 'Not in a room' };
        }

        const claim = await claimHostToken(roomId);
        if (claim?.error && claim.error !== 'Host token already issued') {
            return claim;
        }
        if (shared.state.currentRoomId !== roomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.rooms.startGame,
            {
                roomId,
                sessionId: shared.getSessionId(),
                hostToken: getHostToken(roomId) || undefined,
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
        if (typeof roomCode !== 'string' || !roomCode.trim()) return null;
        return shared.runQuery(
            shared.api.rooms.getRoomByCode,
            {
                roomCode: roomCode.trim().toUpperCase(),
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
