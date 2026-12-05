import { describe, it, expect, vi } from 'vitest';
import { drawTouchVisuals } from '../renderer/effects.js';
import { renderPlayerEffects } from '../ui-manager/effects.js';
import { validateLocalSavePayload, createLocalSavePayload } from '../local-save-replay.js';
import { TutorialSystem } from '../tutorial-system.js';
import { findOptimalMinimaxMove } from '../src/ai/MinimaxEngine.js';
import { maybeAnnounceTimeLow } from '../src/timing/time-warning.js';

describe('Wave 4 engine regression gates', () => {
    it('drawTouchVisuals clamps negative age on backward Date.now() step without throwing', () => {
        const arcs = [];
        const game = {
            touchVisuals: [{ x: 10, y: 10, startTime: Date.now() + 5000, duration: 400 }],
            ctx: {
                strokeStyle: '',
                fillStyle: '',
                lineWidth: 1,
                beginPath: vi.fn(),
                arc: vi.fn((_x, _y, r) => arcs.push(r)),
                stroke: vi.fn(),
                fill: vi.fn(),
            },
        };
        expect(() => drawTouchVisuals(game)).not.toThrow();
        expect(arcs.every((r) => r >= 0)).toBe(true);
    });

    it('renderPlayerEffects handles players 3..6 without TypeError', () => {
        const el = document.createElement('div');
        const game = { playerEffects: { 1: {}, 2: {} } };
        expect(() => renderPlayerEffects(game, 3, el)).not.toThrow();
        expect(el.querySelector('.player-effects')?.dataset.signature).toBe('[]');
    });

    it('local-save-replay preserves Levels mines and rejects out-of-bounds lines / invalid revealedMultipliers', () => {
        const snap = {
            lines: ['0,0-0,1'],
            ghostLines: [],
            lineOwners: [['0,0-0,1', 1]],
            squares: {},
            scores: { 1: 0, 2: 0 },
            currentPlayer: 1,
            claimedCells: [],
            playerEffects: {
                1: {
                    frozenTurns: 0,
                    shieldCount: 0,
                    doublePointsCount: 0,
                    ghostLines: 0,
                    bonusTurns: 0,
                    doubleLine: false,
                },
                2: {
                    frozenTurns: 0,
                    shieldCount: 0,
                    doublePointsCount: 0,
                    ghostLines: 0,
                    bonusTurns: 0,
                    doubleLine: false,
                },
            },
            protectedSquares: [],
            revealedMultipliers: [],
            squareMultipliers: { '0,0': { type: 'multiplier', value: 0.2, isMine: true } },
            mineCount: 1,
            comboCount: 0,
            lastComboPlayer: 0,
        };
        const fakeGame = {
            aiDifficulty: 'hard',
            gridSize: 3,
            localMode: 'ai',
            isLevelsMode: true,
            currentLevel: 15,
            player1Color: '#FF0000',
            player2Color: '#0000FF',
            turnDurationSeconds: 15,
            turnDurationMs: 15000,
            replayIndex: 0,
            captureMoveSnapshot: () => snap,
            initialLocalSnapshot: snap,
            moveHistory: [],
            redoHistory: [],
        };
        const payload = createLocalSavePayload(fakeGame);
        const valid = validateLocalSavePayload(payload);
        expect(valid.ok).toBe(true);
        expect(valid.payload.config.isLevelsMode).toBe(true);
        expect(valid.payload.config.currentLevel).toBe(15);

        const badBounds = structuredClone(payload);
        badBounds.state.lines = ['99,99-99,100'];
        expect(validateLocalSavePayload(badBounds).ok).toBe(false);

        const badMult = structuredClone(payload);
        badMult.state.revealedMultipliers = 42;
        expect(validateLocalSavePayload(badMult).ok).toBe(false);
    });

    it('TutorialSystem implements destroy() and cleans up', () => {
        const ts = new TutorialSystem({
            lines: new Set(),
            lineOwners: new Map(),
            squares: {},
            scores: { 1: 0, 2: 0 },
            animationSystem: { addPulsatingLine: vi.fn() },
            uiManager: {
                updateUI: vi.fn(),
                updatePopulateButtonVisibility: vi.fn(),
                updateUndoRedoControls: vi.fn(),
                updateReplayControls: vi.fn(),
            },
            getLineKey: vi.fn(),
        });
        expect(typeof ts.destroy).toBe('function');
        expect(() => ts.destroy()).not.toThrow();
        expect(ts.destroyed).toBe(true);
    });

    it('MinimaxEngine returns finite heuristic when timeBudgetMs is 0', () => {
        const mockGameLogic = {
            game: {
                gridRows: 3,
                gridCols: 3,
                lines: new Set(),
                squares: {},
                claimedCells: new Set(),
                aiPlayerNumber: 2,
            },
            getAllPossibleLines: () => ['0,0-0,1', '0,1-0,2', '1,0-1,1'],
        };
        const move = findOptimalMinimaxMove(mockGameLogic, new Set(), 3, 3, 2, { timeBudgetMs: 0 });
        expect(move).toBeTruthy();
    });

    it('maybeAnnounceTimeLow ignores null owner and expired remainingMs <= 0', () => {
        expect(() => maybeAnnounceTimeLow(null, 1, 5000, 15000)).not.toThrow();
        expect(() => maybeAnnounceTimeLow({}, 1, 0, 15000)).not.toThrow();
    });
});
