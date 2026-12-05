export const LOCAL_SAVE_STORAGE_KEY = 'shapekeeper.local.save.v1';
const LOCAL_SAVE_VERSION = 1;

import { GAME_CONSTANTS, TIMING_CONSTANTS, TURN_TIMER_OPTIONS_MS } from './constants.js';

const LINE_KEY_PATTERN = /^\d+,\d+-\d+,\d+$/;
const CELL_KEY_PATTERN = /^\d+,\d+$/;
const AI_DIFFICULTIES = new Set(['easy', 'medium', 'hard']);
const LOCAL_MODES = new Set(['human', 'ai']);

function isPlainObject(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    return !keys.some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype');
}

function isPlayerNumber(value) {
    return Number.isInteger(value) && value >= 1 && value <= 99;
}

function isLineOwnerId(value) {
    return value === GAME_CONSTANTS.POPULATE_PLAYER_ID || isPlayerNumber(value);
}

function isCellKey(value) {
    return typeof value === 'string' && CELL_KEY_PATTERN.test(value);
}

function isLineKey(value) {
    return typeof value === 'string' && LINE_KEY_PATTERN.test(value);
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function validatePlayerEffects(effects) {
    if (!isPlainObject(effects)) {
        return false;
    }

    return ['1', '2'].every((playerKey) => {
        const player = effects[playerKey];
        return (
            isPlainObject(player) &&
            Number.isInteger(player.frozenTurns) &&
            Number.isInteger(player.shieldCount) &&
            Number.isInteger(player.doublePointsCount) &&
            Number.isInteger(player.ghostLines) &&
            Number.isInteger(player.bonusTurns) &&
            typeof player.doubleLine === 'boolean'
        );
    });
}

function isValidCanonicalLineKey(value, gridRows = 60, gridCols = 60) {
    if (!isLineKey(value)) return false;
    const [a, b] = value.split('-');
    const [r1, c1] = a.split(',').map(Number);
    const [r2, c2] = b.split(',').map(Number);
    if (
        r1 < 0 ||
        c1 < 0 ||
        r2 < 0 ||
        c2 < 0 ||
        r1 >= gridRows ||
        r2 >= gridRows ||
        c1 >= gridCols ||
        c2 >= gridCols
    ) {
        return false;
    }
    const manhattan = Math.abs(r1 - r2) + Math.abs(c1 - c2);
    if (manhattan !== 1) return false;
    return r1 < r2 || (r1 === r2 && c1 < c2);
}

export function isValidSnapshot(snapshot, gridRows = 60, gridCols = 60) {
    if (!isPlainObject(snapshot)) {
        return false;
    }

    if (
        !Array.isArray(snapshot.lines) ||
        !snapshot.lines.every((k) => isValidCanonicalLineKey(k, gridRows, gridCols)) ||
        !Array.isArray(snapshot.ghostLines) ||
        !snapshot.ghostLines.every((k) => isValidCanonicalLineKey(k, gridRows, gridCols))
    ) {
        return false;
    }

    if (
        !Array.isArray(snapshot.lineOwners) ||
        !snapshot.lineOwners.every(
            (entry) =>
                Array.isArray(entry) &&
                entry.length === 2 &&
                isValidCanonicalLineKey(entry[0], gridRows, gridCols) &&
                isLineOwnerId(entry[1])
        )
    ) {
        return false;
    }

    if (
        snapshot.revealedMultipliers !== undefined &&
        (!Array.isArray(snapshot.revealedMultipliers) ||
            !snapshot.revealedMultipliers.every(isCellKey))
    ) {
        return false;
    }

    if (
        !isPlainObject(snapshot.squares) ||
        !Object.entries(snapshot.squares).every(
            ([cellKey, owner]) => isCellKey(cellKey) && isPlayerNumber(owner)
        )
    ) {
        return false;
    }

    if (
        !isPlainObject(snapshot.scores) ||
        !Number.isFinite(snapshot.scores[1]) ||
        !Number.isFinite(snapshot.scores[2]) ||
        !Number.isInteger(snapshot.currentPlayer) ||
        ![1, 2].includes(snapshot.currentPlayer)
    ) {
        return false;
    }

    if (
        !Array.isArray(snapshot.claimedCells) ||
        !snapshot.claimedCells.every(isCellKey) ||
        !validatePlayerEffects(snapshot.playerEffects) ||
        !Array.isArray(snapshot.protectedSquares) ||
        !snapshot.protectedSquares.every(isCellKey) ||
        !Number.isInteger(snapshot.comboCount) ||
        !Number.isInteger(snapshot.lastComboPlayer)
    ) {
        return false;
    }

    return true;
}

function validateMoveHistoryEntry(entry) {
    return (
        isPlainObject(entry) &&
        isValidSnapshot(entry.before) &&
        isValidSnapshot(entry.after) &&
        isLineKey(entry.lineKey) &&
        [1, 2].includes(entry.player)
    );
}

function normalizeGridSize(gridSize) {
    if (Number.isInteger(gridSize) && gridSize >= 3 && gridSize <= 60) {
        return gridSize;
    }

    if (
        isPlainObject(gridSize) &&
        Number.isInteger(gridSize.rows) &&
        Number.isInteger(gridSize.cols) &&
        gridSize.rows >= 3 &&
        gridSize.rows <= 60 &&
        gridSize.cols >= 3 &&
        gridSize.cols <= 60
    ) {
        return {
            rows: gridSize.rows,
            cols: gridSize.cols,
        };
    }

    return null;
}

function normalizeConfig(config) {
    if (!isPlainObject(config)) {
        return null;
    }

    const normalizedGridSize = normalizeGridSize(config.gridSize);
    if (!normalizedGridSize) {
        return null;
    }

    const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
    if (
        typeof config.player1Color !== 'string' ||
        !HEX_COLOR_REGEX.test(config.player1Color) ||
        typeof config.player2Color !== 'string' ||
        !HEX_COLOR_REGEX.test(config.player2Color) ||
        !LOCAL_MODES.has(config.localMode) ||
        !AI_DIFFICULTIES.has(config.aiDifficulty)
    ) {
        return null;
    }

    // Allowed Time is optional (older saves predate it); invalid values
    // sanitise to 0 = no limit rather than failing the whole payload.
    const turnDurationSeconds =
        Number.isInteger(config.turnDurationSeconds) &&
        config.turnDurationSeconds >= 0 &&
        config.turnDurationSeconds <= 600
            ? config.turnDurationSeconds
            : 0;

    const currentLevel =
        Number.isInteger(config.currentLevel) &&
        config.currentLevel >= 1 &&
        config.currentLevel <= 100
            ? config.currentLevel
            : 1;

    return {
        gridSize: normalizedGridSize,
        player1Color: config.player1Color,
        player2Color: config.player2Color,
        localMode: config.localMode,
        aiDifficulty: config.aiDifficulty,
        isLevelsMode: Boolean(config.isLevelsMode),
        currentLevel,
        turnDurationSeconds,
        turnDurationMs: TURN_TIMER_OPTIONS_MS.includes(config.turnDurationMs)
            ? config.turnDurationMs
            : turnDurationSeconds * 1000,
    };
}

export function createLocalSavePayload(game) {
    return {
        mode: 'local',
        savedAt: new Date().toISOString(),
        version: LOCAL_SAVE_VERSION,
        config: {
            aiDifficulty: game.aiDifficulty,
            gridSize: game.gridSize,
            localMode: game.localMode,
            isLevelsMode: Boolean(game.isLevelsMode),
            currentLevel: game.currentLevel || 1,
            player1Color: game.player1Color,
            player2Color: game.player2Color,
            turnDurationSeconds: game.turnDurationSeconds ?? 0,
            turnDurationMs: game.turnDurationMs ?? 0,
        },
        replayIndex: game.replayIndex,
        state: game.captureMoveSnapshot(),
        initialSnapshot: clone(game.initialLocalSnapshot),
        moveHistory: clone(game.moveHistory),
        redoHistory: clone(game.redoHistory),
    };
}

export function validateLocalSavePayload(payload) {
    if (!isPlainObject(payload)) {
        return { ok: false, type: 'invalid', message: 'Saved game payload is not an object.' };
    }

    if (payload.version !== LOCAL_SAVE_VERSION) {
        return {
            ok: false,
            type: 'incompatible',
            message: `Saved game version ${payload.version ?? 'unknown'} is not supported.`,
        };
    }

    if (payload.mode !== 'local') {
        return { ok: false, type: 'invalid', message: 'Saved payload is not a local game state.' };
    }

    const config = normalizeConfig(payload.config);
    if (!config) {
        return { ok: false, type: 'invalid', message: 'Saved game configuration is invalid.' };
    }

    const gridRows = typeof config.gridSize === 'number' ? config.gridSize : config.gridSize.rows;
    const gridCols = typeof config.gridSize === 'number' ? config.gridSize : config.gridSize.cols;

    if (
        !isValidSnapshot(payload.state, gridRows, gridCols) ||
        !isValidSnapshot(payload.initialSnapshot, gridRows, gridCols)
    ) {
        return { ok: false, type: 'invalid', message: 'Saved game state snapshot is invalid.' };
    }

    if (
        !Array.isArray(payload.moveHistory) ||
        !payload.moveHistory.every(validateMoveHistoryEntry) ||
        !Array.isArray(payload.redoHistory) ||
        !payload.redoHistory.every(validateMoveHistoryEntry)
    ) {
        return { ok: false, type: 'invalid', message: 'Saved move history is invalid.' };
    }

    const replayIndex = Number.isInteger(payload.replayIndex)
        ? Math.max(0, Math.min(payload.replayIndex, payload.moveHistory.length))
        : payload.moveHistory.length;

    return {
        ok: true,
        payload: {
            version: LOCAL_SAVE_VERSION,
            mode: 'local',
            savedAt:
                typeof payload.savedAt === 'string' ? payload.savedAt : new Date().toISOString(),
            config,
            replayIndex,
            state: clone(payload.state),
            initialSnapshot: clone(payload.initialSnapshot),
            moveHistory: clone(payload.moveHistory),
            redoHistory: clone(payload.redoHistory),
        },
    };
}

// ---------------------------------------------------------------------------
// Online turn-by-turn snapshots (FR-4)
//
// Per-room snapshots of in-progress online matches, stored under a separate
// localStorage prefix so they never collide with the local-save format. Used by
// the "Join Friends" reconnect UI. Each snapshot is TTL-scoped (purged >48h or
// when the match reaches `finished`).
// ---------------------------------------------------------------------------

function snapshotKey(roomId) {
    return TIMING_CONSTANTS.SNAPSHOT_PREFIX + roomId;
}

/**
 * Persist a turn-by-turn snapshot of an in-progress online match.
 * @param {string} roomId
 * @param {object} data - { roomCode, gridSize, lines, scores, currentPlayer,
 *                           updatedAt, status }
 * @param {object} [storage] - injectable localStorage (for tests)
 * @returns {boolean} success
 */
export function saveOnlineSnapshot(roomId, data, storage = localStorage) {
    if (!roomId || !isPlainObject(data)) return false;
    try {
        const record = {
            roomId,
            roomCode: data.roomCode,
            gridSize: data.gridSize,
            lines: data.lines || [],
            scores: data.scores || {},
            currentPlayer: data.currentPlayer,
            playerCount: data.playerCount,
            status: data.status || 'playing',
            savedAt: Date.now(),
        };
        storage.setItem(snapshotKey(roomId), JSON.stringify(record));
        return true;
    } catch {
        return false;
    }
}

/**
 * Read a single online snapshot (or null).
 * Expired (>TTL) or finished snapshots are treated as absent.
 * @param {string} roomId
 * @param {object} [storage]
 * @param {number} [now] - injectable clock (ms)
 */
export function getOnlineSnapshot(roomId, storage = localStorage, now = Date.now()) {
    if (!roomId) return null;
    try {
        const raw = storage.getItem(snapshotKey(roomId));
        if (!raw) return null;
        const record = JSON.parse(raw);
        if (!record || record.status === 'finished') {
            storage.removeItem(snapshotKey(roomId));
            return null;
        }
        const savedAt = Number(record.savedAt);
        if (!Number.isFinite(savedAt) || now - savedAt > TIMING_CONSTANTS.SNAPSHOT_TTL_MS) {
            storage.removeItem(snapshotKey(roomId));
            return null;
        }
        return record;
    } catch {
        return null;
    }
}

/**
 * List all non-expired, in-progress online snapshots (for the reconnect UI).
 * @param {object} [storage]
 * @param {number} [now]
 * @returns {Array<object>}
 */
export function listOnlineSnapshots(storage = localStorage, now = Date.now()) {
    const result = [];
    try {
        const prefix = TIMING_CONSTANTS.SNAPSHOT_PREFIX;
        const keys = [];
        for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            if (k && k.startsWith(prefix)) keys.push(k);
        }
        for (const k of keys) {
            const roomId = k.slice(prefix.length);
            const rec = getOnlineSnapshot(roomId, storage, now);
            if (rec) result.push(rec);
        }
    } catch {
        /* ignore storage errors */
    }
    return result;
}

/**
 * Delete a single online snapshot (Delete/Dismiss action).
 * @param {string} roomId
 * @param {object} [storage]
 * @returns {boolean}
 */
export function deleteOnlineSnapshot(roomId, storage = localStorage) {
    if (!roomId) return false;
    try {
        storage.removeItem(snapshotKey(roomId));
        return true;
    } catch {
        return false;
    }
}

/** Purge all expired online snapshots. @returns {number} count removed. */
export function purgeExpiredOnlineSnapshots(storage = localStorage, now = Date.now()) {
    const prefix = TIMING_CONSTANTS.SNAPSHOT_PREFIX;
    const keys = [];
    try {
        for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            if (k && k.startsWith(prefix)) keys.push(k);
        }
    } catch {
        return 0;
    }
    let removed = 0;
    for (const k of keys) {
        const roomId = k.slice(prefix.length);
        const rec = getOnlineSnapshot(roomId, storage, now);
        if (!rec && !storage.getItem(k)) removed++;
    }
    return removed;
}
