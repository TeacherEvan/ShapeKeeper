/**
 * LiveLobbyManager unit tests — pure JS, no Convex.
 *
 * The LiveLobbyManager is a state holder + URL helper. It receives snapshots
 * from a Convex subscription (mocked here) and exposes a small surface for
 * the lobby UI to read from.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { LiveLobbyManager, getJoinParamsFromUrl } from './LiveLobbyManager.js';

describe('LiveLobbyManager — initial state', () => {
    it('starts in idle with no room/players', () => {
        const m = new LiveLobbyManager();
        expect(m.status).toBe('idle');
        expect(m.roomCode).toBeNull();
        expect(m.players).toEqual([]);
        expect(m.isHost).toBe(false);
    });
});

describe('LiveLobbyManager — applySnapshot', () => {
    let m;
    beforeEach(() => {
        m = new LiveLobbyManager();
    });

    it('applies room fields', () => {
        m.applySnapshot({
            room: {
                _id: 'r1',
                roomCode: 'ABC123',
                hostPlayerId: 's1',
                gridSize: 10,
                turnDurationMs: 30000,
                status: 'lobby',
            },
            players: [],
        });
        expect(m.roomId).toBe('r1');
        expect(m.roomCode).toBe('ABC123');
        expect(m.hostSessionId).toBe('s1');
        expect(m.gridSize).toBe(10);
        expect(m.turnDurationMs).toBe(30000);
        expect(m.status).toBe('lobby');
    });

    it('sorts players by playerIndex and marks the host', () => {
        m.setMySessionId('s1');
        m.applySnapshot({
            room: { _id: 'r1', hostPlayerId: 's2', status: 'lobby' },
            players: [
                {
                    sessionId: 's3',
                    name: 'Charlie',
                    color: '#00FF00',
                    isReady: false,
                    isConnected: true,
                    playerIndex: 2,
                },
                {
                    sessionId: 's1',
                    name: 'Alice',
                    color: '#FF0000',
                    isReady: true,
                    isConnected: true,
                    playerIndex: 0,
                },
                {
                    sessionId: 's2',
                    name: 'Bob',
                    color: '#0000FF',
                    isReady: false,
                    isConnected: true,
                    playerIndex: 1,
                },
            ],
        });
        expect(m.players.map((p) => p.name)).toEqual(['Alice', 'Bob', 'Charlie']);
        expect(m.players.find((p) => p.sessionId === 's2').isHost).toBe(true);
        // me is the host? no — me is s1, host is s2
        expect(m.isHost).toBe(false);
    });

    it('marks me as host when my sessionId matches hostPlayerId', () => {
        m.setMySessionId('s1');
        m.applySnapshot({
            room: { hostPlayerId: 's1' },
            players: [{ sessionId: 's1', name: 'Me', isHost: true, playerIndex: 0 }],
        });
        expect(m.isHost).toBe(true);
    });
});

describe('LiveLobbyManager — subscription lifecycle', () => {
    it('attachSubscription stores the unsubscribe fn', () => {
        const m = new LiveLobbyManager();
        const fn = vi.fn();
        m.attachSubscription(fn);
        m.detachSubscription();
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it('detachSubscription is idempotent', () => {
        const m = new LiveLobbyManager();
        const fn = vi.fn();
        m.attachSubscription(fn);
        m.detachSubscription();
        m.detachSubscription();
        expect(fn).toHaveBeenCalledTimes(1);
    });

    it('detachSubscription swallows a throwing unsubscribe (logged warning)', () => {
        const m = new LiveLobbyManager();
        m.attachSubscription(() => {
            throw new Error('boom');
        });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        expect(() => m.detachSubscription()).not.toThrow();
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });
});

describe('LiveLobbyManager — buildInviteUrl', () => {
    it('returns null when roomCode is missing', () => {
        const m = new LiveLobbyManager();
        expect(m.buildInviteUrl({ base: 'https://example.com' })).toBeNull();
    });

    it('builds a URL with only the code', () => {
        const m = new LiveLobbyManager();
        m.roomCode = 'ABC123';
        const url = m.buildInviteUrl({ base: 'https://example.com' });
        expect(url).toBe('https://example.com/?join=ABC123');
    });

    it('strips a trailing slash from the base', () => {
        const m = new LiveLobbyManager();
        m.roomCode = 'ABC123';
        const url = m.buildInviteUrl({ base: 'https://example.com/' });
        expect(url).toBe('https://example.com/?join=ABC123');
    });

    it('never includes the private-lobby passcode in the invite URL (SEC-07)', () => {
        const m = new LiveLobbyManager();
        m.roomCode = 'ABC123';
        m.passcode = 'EasterPig';
        const url = m.buildInviteUrl({ base: 'https://example.com' });
        expect(url).toContain('join=ABC123');
        expect(url).not.toContain('EasterPig');
        expect(url).not.toContain('passcode=');
    });
});

describe('LiveLobbyManager — canStartGame', () => {
    it('host with 1 player cannot start (need at least 2)', () => {
        const m = new LiveLobbyManager();
        m.isHost = true;
        m.players = [{ isReady: true }];
        expect(m.canStartGame()).toBe(false);
    });

    it('host with 2+ ready players can start', () => {
        const m = new LiveLobbyManager();
        m.isHost = true;
        m.players = [{ isReady: true }, { isReady: true }];
        expect(m.canStartGame()).toBe(true);
    });

    it('host with 2+ players can start when guest is ready even if host is not', () => {
        const m = new LiveLobbyManager();
        m.isHost = true;
        m.players = [
            { isHost: true, isReady: false },
            { isHost: false, isReady: true },
        ];
        expect(m.canStartGame()).toBe(true);
    });

    it('host with 2+ players cannot start if guest is not ready', () => {
        const m = new LiveLobbyManager();
        m.isHost = true;
        m.players = [
            { isHost: true, isReady: true },
            { isHost: false, isReady: false },
        ];
        expect(m.canStartGame()).toBe(false);
    });

    it('non-host can never start', () => {
        const m = new LiveLobbyManager();
        m.isHost = false;
        m.players = [
            { isHost: true, isReady: true },
            { isHost: false, isReady: true },
        ];
        expect(m.canStartGame()).toBe(false);
    });
});

describe('getJoinParamsFromUrl', () => {
    it('returns null when no ?join param', () => {
        expect(getJoinParamsFromUrl('')).toBeNull();
        expect(getJoinParamsFromUrl('?foo=bar')).toBeNull();
    });

    it('returns {roomCode} when ?join is set', () => {
        expect(getJoinParamsFromUrl('?join=ABC123')).toEqual({
            roomCode: 'ABC123',
            passcode: null,
        });
    });

    it('uppercases the room code', () => {
        expect(getJoinParamsFromUrl('?join=abc123')).toEqual({
            roomCode: 'ABC123',
            passcode: null,
        });
    });

    it('accepts the leading-? or not', () => {
        expect(getJoinParamsFromUrl('join=ABC123')).toEqual({
            roomCode: 'ABC123',
            passcode: null,
        });
    });
});

describe('invite link round-trip (buildInviteUrl -> getJoinParamsFromUrl)', () => {
    it('a generated URL is parseable back to the same code', () => {
        const m = new LiveLobbyManager();
        m.roomCode = 'ABC123';
        const url = m.buildInviteUrl({ base: 'https://example.com' });
        const parsed = getJoinParamsFromUrl(new URL(url).search);
        expect(parsed).toEqual({ roomCode: 'ABC123', passcode: null });
    });
});
