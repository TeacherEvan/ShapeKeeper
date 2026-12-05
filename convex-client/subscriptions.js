(function initializeShapeKeeperConvexSubscriptions(windowObject) {
    'use strict';

    const shared = windowObject.ShapeKeeperConvexShared;
    if (!shared) {
        console.error('[Convex] Shared helpers must load before subscription helpers');
        return;
    }

    function stateHasChanged(newState, lastState) {
        if (!lastState) return true;
        if (!newState) return lastState !== null;

        const newRoom = newState.room || {};
        const lastRoom = lastState.room || {};

        if (newRoom.currentPlayerIndex !== lastRoom.currentPlayerIndex) return true;
        if (newRoom.status !== lastRoom.status) return true;
        if (newRoom.updatedAt !== lastRoom.updatedAt) return true;
        if (newRoom.turnEndTime !== lastRoom.turnEndTime) return true;
        if (newRoom.rematchVoteCount !== lastRoom.rematchVoteCount) return true;
        if (Boolean(newRoom.isHost) !== Boolean(lastRoom.isHost)) return true;

        const newLines = newState.lines || [];
        const lastLines = lastState.lines || [];
        if (newLines.length !== lastLines.length) return true;

        const newSquares = newState.squares || [];
        const lastSquares = lastState.squares || [];
        if (newSquares.length !== lastSquares.length) return true;

        const newPlayers = newState.players || [];
        const lastPlayers = lastState.players || [];
        if (newPlayers.length !== lastPlayers.length) return true;

        for (let index = 0; index < newSquares.length; index++) {
            if (
                (newSquares[index]?.taps || 0) !== (lastSquares[index]?.taps || 0) ||
                Boolean(newSquares[index]?.multiplierRevealed) !==
                    Boolean(lastSquares[index]?.multiplierRevealed)
            ) {
                return true;
            }
        }

        for (let index = 0; index < newPlayers.length; index++) {
            if (
                newPlayers[index]?.score !== lastPlayers[index]?.score ||
                Boolean(newPlayers[index]?.isConnected) !== Boolean(lastPlayers[index]?.isConnected)
            ) {
                return true;
            }
        }

        return false;
    }

    function subscribeToRoom(callback) {
        if (!shared.state.currentRoomId) {
            console.error('[Convex] Cannot subscribe: not in a room');
            return () => {};
        }

        const client = shared.initConvex();
        if (!client) {
            console.error('[Convex] Cannot subscribe: client not initialized');
            return () => {};
        }

        if (shared.state.currentSubscription) {
            shared.state.currentSubscription();
            shared.state.activeSubscriptions.delete(shared.state.currentSubscription);
        }

        shared.state.lastRoomState = null;

        const debouncedCallback = (newState) => {
            if (!newState) {
                shared.state.lastRoomState = null;
                callback(newState);
                return;
            }

            const newPlayersSig = JSON.stringify(
                (newState.players || []).map((p) => [
                    p._id,
                    p.name,
                    p.color,
                    p.isReady,
                    p.isHost,
                    p.isConnected,
                ])
            );
            const hasChanged =
                !shared.state.lastRoomState ||
                newState.status !== shared.state.lastRoomState.status ||
                newState.updatedAt !== shared.state.lastRoomState.updatedAt ||
                newState.gridSize !== shared.state.lastRoomState.gridSize ||
                newState.turnDurationMs !== shared.state.lastRoomState.turnDurationMs ||
                newState.isHost !== shared.state.lastRoomState.isHost ||
                newPlayersSig !== shared.state.lastRoomState.playersSig;

            if (hasChanged) {
                shared.state.lastRoomState = {
                    status: newState.status,
                    updatedAt: newState.updatedAt,
                    gridSize: newState.gridSize,
                    turnDurationMs: newState.turnDurationMs,
                    isHost: newState.isHost,
                    playersSig: newPlayersSig,
                };
                callback(newState);
            }
        };

        const rawUnsub = client.onUpdate(
            shared.api.rooms.getRoom,
            { roomId: shared.state.currentRoomId, sessionId: shared.getSessionId() },
            debouncedCallback,
            (err) => console.error('[Convex] Room subscription error:', err)
        );

        let unsubscribed = false;
        const wrappedUnsub = () => {
            if (unsubscribed) return;
            unsubscribed = true;
            if (typeof rawUnsub === 'function') rawUnsub();
            shared.state.activeSubscriptions.delete(wrappedUnsub);
            if (shared.state.currentSubscription === wrappedUnsub) {
                shared.state.currentSubscription = null;
            }
        };

        shared.state.currentSubscription = wrappedUnsub;
        shared.state.activeSubscriptions.add(wrappedUnsub);
        console.log('[Convex] Subscribed to room updates (turn-based optimized)');
        return wrappedUnsub;
    }

    let gameStateSubGeneration = 0;

    function subscribeToGameState(callback) {
        if (!shared.state.currentRoomId) {
            console.error('[Convex] Cannot subscribe: not in a room');
            return () => {};
        }

        const client = shared.initConvex();
        if (!client) {
            console.error('[Convex] Cannot subscribe: client not initialized');
            return () => {};
        }

        if (shared.state.gameStateSubscription) {
            shared.state.gameStateSubscription();
            shared.state.activeSubscriptions.delete(shared.state.gameStateSubscription);
        }
        if (shared.state.updateDebounceTimer) {
            clearTimeout(shared.state.updateDebounceTimer);
            shared.state.updateDebounceTimer = null;
        }

        shared.state.lastGameState = null;
        const myGeneration = ++gameStateSubGeneration;

        const optimizedCallback = (newState) => {
            if (myGeneration !== gameStateSubGeneration) return;
            if (!stateHasChanged(newState, shared.state.lastGameState)) {
                console.log('[Convex] Skipping duplicate game state update');
                return;
            }

            if (shared.state.updateDebounceTimer) {
                clearTimeout(shared.state.updateDebounceTimer);
                shared.state.updateDebounceTimer = null;
            }

            shared.state.updateDebounceTimer = setTimeout(() => {
                shared.state.updateDebounceTimer = null;
                if (myGeneration !== gameStateSubGeneration) return;
                if (newState) {
                    shared.state.lastGameState = {
                        room: newState.room
                            ? {
                                  currentPlayerIndex: newState.room.currentPlayerIndex,
                                  status: newState.room.status,
                                  updatedAt: newState.room.updatedAt,
                                  turnEndTime: newState.room.turnEndTime,
                                  rematchVoteCount: newState.room.rematchVoteCount,
                                  isHost: Boolean(newState.room.isHost),
                              }
                            : null,
                        lines: { length: (newState.lines || []).length },
                        squares: (newState.squares || []).map((sq) => ({
                            taps: sq?.taps || 0,
                            multiplierRevealed: Boolean(sq?.multiplierRevealed),
                        })),
                        players: (newState.players || []).map((player) => ({
                            score: player?.score || 0,
                            isConnected: Boolean(player?.isConnected),
                        })),
                    };
                } else {
                    shared.state.lastGameState = null;
                }

                callback(newState);
                console.log('[Convex] Game state update processed (turn-based)');
            }, shared.UPDATE_DEBOUNCE_MS);
        };

        const rawUnsub = client.onUpdate(
            shared.api.games.getGameState,
            { roomId: shared.state.currentRoomId, sessionId: shared.getSessionId() },
            optimizedCallback,
            (err) => console.error('[Convex] Game state subscription error:', err)
        );

        let unsubscribed = false;
        const wrappedUnsub = () => {
            if (unsubscribed) return;
            unsubscribed = true;
            gameStateSubGeneration += 1;
            if (shared.state.updateDebounceTimer) {
                clearTimeout(shared.state.updateDebounceTimer);
                shared.state.updateDebounceTimer = null;
            }
            if (typeof rawUnsub === 'function') rawUnsub();
            shared.state.activeSubscriptions.delete(wrappedUnsub);
            if (shared.state.gameStateSubscription === wrappedUnsub) {
                shared.state.gameStateSubscription = null;
            }
        };

        shared.state.gameStateSubscription = wrappedUnsub;
        shared.state.activeSubscriptions.add(wrappedUnsub);
        console.log('[Convex] Subscribed to game state updates (turn-based optimized)');
        return wrappedUnsub;
    }

    /**
     * Subscribe to the list of open lobbies (JOIN LOBBY browser screen).
     * Delivers the full list on every change; lobbies appear/disappear in
     * realtime as hosts create rooms and players join/leave.
     */
    function subscribeToOpenLobbies(callback) {
        const client = shared.initConvex();
        if (!client) {
            console.error('[Convex] Cannot subscribe: client not initialized');
            return () => {};
        }

        if (shared.state.openLobbiesSubscription) {
            shared.state.openLobbiesSubscription();
            shared.state.activeSubscriptions.delete(shared.state.openLobbiesSubscription);
        }

        const rawUnsub = client.onUpdate(
            shared.api.rooms.listOpenLobbies,
            {},
            (lobbies) => callback(lobbies || []),
            (err) => console.error('[Convex] Open lobbies subscription error:', err)
        );

        let unsubscribed = false;
        const wrappedUnsub = () => {
            if (unsubscribed) return;
            unsubscribed = true;
            if (typeof rawUnsub === 'function') rawUnsub();
            shared.state.activeSubscriptions.delete(wrappedUnsub);
            if (shared.state.openLobbiesSubscription === wrappedUnsub) {
                shared.state.openLobbiesSubscription = null;
            }
        };

        shared.state.openLobbiesSubscription = wrappedUnsub;
        shared.state.activeSubscriptions.add(wrappedUnsub);
        console.log('[Convex] Subscribed to open lobbies');
        return wrappedUnsub;
    }

    windowObject.ShapeKeeperConvexSubscriptions = {
        subscribeToGameState,
        subscribeToOpenLobbies,
        subscribeToRoom,
    };
})(window);
