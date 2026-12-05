(function initializeShapeKeeperConvexShared(windowObject) {
    'use strict';

    const CONVEX_URL = windowObject.CONVEX_URL || '';
    const ConvexClient = windowObject.convex ? windowObject.convex.ConvexClient : null;
    const api = windowObject.convex ? windowObject.convex.anyApi : null;
    const CONVEX_CONNECTION_ERROR = 'Convex backend not available. Please check your connection.';

    const state = {
        convexClient: null,
        sessionId: null,
        currentRoomId: null,
        currentSubscription: null,
        gameStateSubscription: null,
        openLobbiesSubscription: null,
        connectionStateUnsub: null,
        networkOnlineListener: null,
        networkOfflineListener: null,
        connectionState: 'disconnected',
        connectionStateListeners: [],
        activeSubscriptions: new Set(),
        lastGameState: null,
        lastRoomState: null,
        updateDebounceTimer: null,
    };

    const UPDATE_DEBOUNCE_MS = 50;

    function setConnectionState(newState) {
        if (state.connectionState !== newState) {
            const oldState = state.connectionState;
            state.connectionState = newState;
            console.log(`[Convex] Connection state: ${oldState} → ${newState}`);
            state.connectionStateListeners.forEach((listener) => {
                try {
                    listener(newState, oldState);
                } catch (err) {
                    console.error('[Convex] Connection state listener error:', err);
                }
            });
        }
    }

    function onConnectionStateChange(callback) {
        state.connectionStateListeners.push(callback);
        callback(state.connectionState, state.connectionState);
        return () => {
            state.connectionStateListeners = state.connectionStateListeners.filter(
                (listener) => listener !== callback
            );
        };
    }

    function getConnectionState() {
        return state.connectionState;
    }

    function initConvex() {
        if (state.convexClient) {
            console.log('[Convex] Reusing existing client connection (pooling)');
            return state.convexClient;
        }

        if (!ConvexClient) {
            console.error(
                '[Convex] Browser bundle not loaded. Make sure convex browser bundle is included before this script.'
            );
            setConnectionState('disconnected');
            return null;
        }

        setConnectionState('connecting');

        let client = null;
        try {
            client = new ConvexClient(CONVEX_URL, { unsavedChangesWarning: false });

            if (!state.sessionId) {
                try {
                    state.sessionId = windowObject.localStorage?.getItem('shapekeeper_session_id');
                } catch {
                    state.sessionId = null;
                }
            }
            if (!state.sessionId) {
                const randomBytes = new Uint8Array(8);
                windowObject.crypto.getRandomValues(randomBytes);
                const randomSuffix = Array.from(randomBytes, (byte) =>
                    byte.toString(16).padStart(2, '0')
                ).join('');
                state.sessionId = 'session_' + Date.now() + '_' + randomSuffix;
                try {
                    windowObject.localStorage?.setItem('shapekeeper_session_id', state.sessionId);
                } catch {
                    // Storage-blocked browsers keep sessionId in memory for this tab
                }
            }

            state.convexClient = client;

            if (typeof client.subscribeToConnectionState === 'function') {
                state.connectionStateUnsub = client.subscribeToConnectionState((cs) => {
                    if (cs?.isWebSocketConnected) {
                        setConnectionState('connected');
                    } else if (cs?.hasEverConnected) {
                        setConnectionState(
                            cs.connectionRetries >= 3 ? 'disconnected' : 'reconnecting'
                        );
                    }
                });
            } else {
                setConnectionState('connected');
            }

            if (typeof windowObject.addEventListener === 'function') {
                state.networkOfflineListener = () => setConnectionState('reconnecting');
                state.networkOnlineListener = () => {
                    if (
                        state.convexClient &&
                        typeof state.convexClient.subscribeToConnectionState !== 'function'
                    ) {
                        setConnectionState('connected');
                    }
                };
                windowObject.addEventListener('offline', state.networkOfflineListener);
                windowObject.addEventListener('online', state.networkOnlineListener);
            }

            console.log('[Convex] Client initialized');
            return state.convexClient;
        } catch (error) {
            console.error('[Convex] Failed to initialize client:', error);
            if (client && typeof client.close === 'function') {
                try {
                    client.close();
                } catch {
                    // ignore
                }
            }
            state.convexClient = null;
            setConnectionState('disconnected');
            return null;
        }
    }

    function getSessionId() {
        if (!state.sessionId) {
            initConvex();
        }
        return state.sessionId;
    }

    function safeUnsubscribe(fn) {
        if (typeof fn !== 'function') return;
        try {
            fn();
        } catch (err) {
            console.error('[Convex] Error unsubscribing:', err);
        }
    }

    function cleanupRoomResources() {
        if (state.currentSubscription) {
            safeUnsubscribe(state.currentSubscription);
            state.activeSubscriptions.delete(state.currentSubscription);
            state.currentSubscription = null;
        }

        if (state.gameStateSubscription) {
            safeUnsubscribe(state.gameStateSubscription);
            state.activeSubscriptions.delete(state.gameStateSubscription);
            state.gameStateSubscription = null;
        }

        if (state.updateDebounceTimer) {
            clearTimeout(state.updateDebounceTimer);
            state.updateDebounceTimer = null;
        }

        state.lastGameState = null;
        state.lastRoomState = null;
        state.currentRoomId = null;
    }

    function closeConnection() {
        if (!state.convexClient) {
            console.log('[Convex] No active connection to close');
            return;
        }

        console.log('[Convex] Closing connection and cleaning up resources');
        cleanupRoomResources();

        if (state.openLobbiesSubscription) {
            safeUnsubscribe(state.openLobbiesSubscription);
            state.activeSubscriptions.delete(state.openLobbiesSubscription);
            state.openLobbiesSubscription = null;
        }

        if (state.connectionStateUnsub) {
            safeUnsubscribe(state.connectionStateUnsub);
            state.connectionStateUnsub = null;
        }
        if (typeof windowObject.removeEventListener === 'function') {
            if (state.networkOfflineListener) {
                windowObject.removeEventListener('offline', state.networkOfflineListener);
                state.networkOfflineListener = null;
            }
            if (state.networkOnlineListener) {
                windowObject.removeEventListener('online', state.networkOnlineListener);
                state.networkOnlineListener = null;
            }
        }

        state.activeSubscriptions.forEach((unsubscribe) => {
            safeUnsubscribe(unsubscribe);
        });
        state.activeSubscriptions.clear();

        try {
            if (state.convexClient.close && typeof state.convexClient.close === 'function') {
                state.convexClient.close();
            }
        } catch (error) {
            console.error('[Convex] Error closing client:', error);
        }

        state.convexClient = null;
        setConnectionState('disconnected');
        console.log('[Convex] Connection closed and resources cleaned up');
    }

    function resetConnection() {
        console.log('[Convex] Resetting connection');
        const preservedRoomId = state.currentRoomId;
        closeConnection();
        state.currentRoomId = preservedRoomId;
        setConnectionState('reconnecting');
        return initConvex();
    }

    async function runMutation(apiRef, args, actionName) {
        const client = initConvex();
        if (!client) {
            return { error: CONVEX_CONNECTION_ERROR };
        }

        try {
            return await client.mutation(apiRef, args);
        } catch (error) {
            console.error(`[Convex] Error ${actionName}:`, error);
            return { error: (error && error.message) || String(error || 'Unknown mutation error') };
        }
    }

    async function runQuery(apiRef, args, actionName) {
        const client = initConvex();
        if (!client) {
            console.error('[Convex] Cannot query: client not initialized');
            return null;
        }

        try {
            return await client.query(apiRef, args);
        } catch (error) {
            console.error(`[Convex] Error ${actionName}:`, error);
            return null;
        }
    }

    function getCurrentRoomId() {
        return state.currentRoomId;
    }

    function setCurrentRoomId(roomId) {
        state.currentRoomId = roomId;
    }

    windowObject.ShapeKeeperConvexShared = {
        CONVEX_CONNECTION_ERROR,
        UPDATE_DEBOUNCE_MS,
        api,
        cleanupRoomResources,
        closeConnection,
        getConnectionState,
        getCurrentRoomId,
        getSessionId,
        initConvex,
        onConnectionStateChange,
        resetConnection,
        runMutation,
        runQuery,
        setConnectionState,
        setCurrentRoomId,
        state,
    };
})(window);
