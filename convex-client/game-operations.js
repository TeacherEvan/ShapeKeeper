(function initializeShapeKeeperConvexGameOperations(windowObject) {
    'use strict';

    const shared = windowObject.ShapeKeeperConvexShared;
    if (!shared) {
        console.error('[Convex] Shared helpers must load before game operations');
        return;
    }

    function getHostTokenForRoom(roomId) {
        if (!shared.getHostToken || !roomId) return undefined;
        return shared.getHostToken(roomId) || undefined;
    }

    async function prepareHostToken(roomId) {
        const claimResult = await windowObject.ShapeKeeperConvex?.claimHostToken?.(roomId);
        const claimError =
            claimResult &&
            typeof claimResult.error === 'string' &&
            claimResult.error !== 'Host token already issued'
                ? claimResult
                : null;
        if (claimError) return { claimError };

        const claimedToken =
            claimResult && typeof claimResult.hostToken === 'string' && claimResult.hostToken
                ? claimResult.hostToken
                : undefined;
        return { hostToken: claimedToken || getHostTokenForRoom(roomId) };
    }

    async function drawLine(lineKey, opts = {}) {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.games.drawLine,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
                lineKey,
                clientSentAt: opts?.clientSentAt,
            },
            'drawing line'
        );
    }

    async function revealMultiplier(squareKey) {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.games.revealMultiplier,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
                squareKey,
            },
            'revealing multiplier'
        );
    }

    /**
     * Opponent-tap mechanic: tap a completed opponent's square to reduce
     * its effective multiplier to 0.5x. Multiplayer-only — the server
     * rejects self-taps, truthOrDare squares, and revealed squares. See
     * `docs/feature-opponent-tap.md` for the design.
     */
    async function tapSquare(squareKey) {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.games.tapSquare,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
                squareKey,
            },
            'tapping opponent square'
        );
    }

    async function getGameState() {
        if (!shared.state.currentRoomId) {
            return null;
        }

        return shared.runQuery(
            shared.api.games.getGameState,
            { roomId: shared.state.currentRoomId, sessionId: shared.getSessionId() },
            'getting game state'
        );
    }

    async function endGame() {
        const roomId = shared.state.currentRoomId;
        if (!roomId) {
            return { error: 'Not in a room' };
        }

        const prepared = await prepareHostToken(roomId);
        if (prepared.claimError) return prepared.claimError;
        if (shared.state.currentRoomId !== roomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.games.endGame,
            {
                roomId,
                sessionId: shared.getSessionId(),
                hostToken: prepared.hostToken,
            },
            'ending game'
        );
    }

    async function resetGame() {
        const roomId = shared.state.currentRoomId;
        if (!roomId) {
            return { error: 'Not in a room' };
        }

        const prepared = await prepareHostToken(roomId);
        if (prepared.claimError) return prepared.claimError;
        if (shared.state.currentRoomId !== roomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.games.resetGame,
            {
                roomId,
                sessionId: shared.getSessionId(),
                hostToken: prepared.hostToken,
            },
            'resetting game'
        );
    }

    async function populateLines(lineKeys) {
        const roomId = shared.state.currentRoomId;
        if (!roomId) {
            return { error: 'Not in a room' };
        }

        const prepared = await prepareHostToken(roomId);
        if (prepared.claimError) return prepared.claimError;
        if (shared.state.currentRoomId !== roomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.games.populateLines,
            {
                roomId,
                sessionId: shared.getSessionId(),
                hostToken: prepared.hostToken,
                lineKeys,
            },
            'populating lines'
        );
    }

    async function requestRematch() {
        if (!shared.state.currentRoomId) {
            return { error: 'Not in a room' };
        }

        return shared.runMutation(
            shared.api.games.requestRematch,
            {
                roomId: shared.state.currentRoomId,
                sessionId: shared.getSessionId(),
            },
            'requesting rematch'
        );
    }

    windowObject.ShapeKeeperConvexGameOperations = {
        drawLine,
        endGame,
        getGameState,
        populateLines,
        requestRematch,
        resetGame,
        revealMultiplier,
        tapSquare,
    };
})(window);
