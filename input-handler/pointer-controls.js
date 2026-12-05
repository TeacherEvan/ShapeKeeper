import { areAdjacent } from '../utils.js';

function getClientCoordinates(handler, event) {
    const rect = handler.canvas.getBoundingClientRect();
    const scaleX =
        rect.width > 0 && handler.game?.logicalWidth ? handler.game.logicalWidth / rect.width : 1;
    const scaleY =
        rect.height > 0 && handler.game?.logicalHeight
            ? handler.game.logicalHeight / rect.height
            : 1;
    return {
        x: (event.clientX - rect.left) * scaleX,
        y: (event.clientY - rect.top) * scaleY,
    };
}

function clearPreview(handler) {
    handler.hoveredDot = null;
    handler.selectionRibbon = null;
    handler.syncPreviewState();
}

function releasePointerCapture(handler, pointerId) {
    if (handler.canvas?.releasePointerCapture && handler.canvas.hasPointerCapture?.(pointerId)) {
        try {
            handler.canvas.releasePointerCapture(pointerId);
        } catch {
            // The browser can release capture before pointerup/pointercancel is delivered.
        }
    }
}

function getSelectionDistance(handler, x, y, dot) {
    return Math.hypot(
        x - (handler.game.offsetX + dot.col * handler.game.cellSize),
        y - (handler.game.offsetY + dot.row * handler.game.cellSize)
    );
}

export function getSquareAtPosition(handler, x, y) {
    const col = Math.floor((x - handler.game.offsetX) / handler.game.cellSize);
    const row = Math.floor((y - handler.game.offsetY) / handler.game.cellSize);

    if (
        row >= 0 &&
        row < handler.game.gridRows - 1 &&
        col >= 0 &&
        col < handler.game.gridCols - 1
    ) {
        return `${row},${col}`;
    }

    return null;
}

function isInsideCellInterior(handler, clickedCell, x, y) {
    if (typeof x !== 'number' || typeof y !== 'number' || !handler.game.cellSize) {
        return true;
    }
    const [row, col] = clickedCell.split(',').map(Number);
    const cellLeft = handler.game.offsetX + col * handler.game.cellSize;
    const cellTop = handler.game.offsetY + row * handler.game.cellSize;
    const fracX = (x - cellLeft) / handler.game.cellSize;
    const fracY = (y - cellTop) / handler.game.cellSize;
    return fracX >= 0.25 && fracX <= 0.75 && fracY >= 0.25 && fracY <= 0.75;
}

function handleCellInteraction(handler, clickedCell, x, y) {
    if (!clickedCell || !handler.game.squares?.[clickedCell]) {
        return false;
    }
    if (!handler.game.isMultiplayer) {
        return false;
    }
    const multiplier = handler.game.squareMultipliers?.[clickedCell];
    if (!multiplier || multiplier.type !== 'multiplier') {
        return false;
    }
    if (!isInsideCellInterior(handler, clickedCell, x, y)) {
        return false;
    }
    const squareOwner = handler.game.squares[clickedCell];
    const isOpponentSquare = squareOwner !== handler.game.myPlayerNumber;

    if (isOpponentSquare && !handler.game.revealedMultipliers?.has(clickedCell)) {
        if (typeof handler.game.tapSquare === 'function') {
            void handler.game.tapSquare(clickedCell);
            return true;
        } else if (typeof handler.game.effectSystem?.tapSquare === 'function') {
            void handler.game.effectSystem.tapSquare(clickedCell);
            return true;
        }
    } else if (!isOpponentSquare && !handler.game.revealedMultipliers?.has(clickedCell)) {
        if (typeof handler.game.revealMultiplier === 'function') {
            void handler.game.revealMultiplier(clickedCell);
            return true;
        } else if (typeof handler.game.effectSystem?.revealMultiplier === 'function') {
            void handler.game.effectSystem.revealMultiplier(clickedCell);
            return true;
        }
    }
    return false;
}

function selectDot(handler, dot) {
    if (
        handler.game.tutorialSystem?.isActive?.() &&
        !handler.game.tutorialSystem.canSelectDot(dot)
    ) {
        return false;
    }

    handler.game.selectedDot = dot;
    handler.game.showKeyboardFocusRing = false;
    handler.touchStartDot = dot;
    handler.game.touchStartDot = dot;
    handler.selectionLocked = true;
    handler.game.tutorialSystem?.onDotSelected?.(dot);
    handler.setKeyboardFocusDot(dot, { announce: false });
    return true;
}

function tryDrawFromSelection(handler, dot, { sameDotClears = true } = {}) {
    if (!handler.game.selectedDot || !dot) {
        return false;
    }

    const startDot = handler.game.selectedDot;
    if (startDot.row === dot.row && startDot.col === dot.col) {
        if (!sameDotClears) {
            return true;
        }
        handler.game.selectedDot = null;
        handler.touchStartDot = null;
        handler.game.touchStartDot = null;
        handler.selectionLocked = false;
        clearPreview(handler);
        return true;
    }

    if (areAdjacent(startDot, dot)) {
        const lineKey = handler.game.getLineKey(startDot, dot);
        if (!handler.game.lines.has(lineKey)) {
            handler.game.drawLine(startDot, dot);
            handler.selectionLocked = false;
        } else {
            handler.selectionLocked = true;
        }
        return true;
    }

    handler.game.animationSystem.triggerInvalidLineFlash(
        startDot,
        dot,
        handler.game.offsetX,
        handler.game.offsetY,
        handler.game.cellSize
    );
    handler.game.selectedDot = dot;
    handler.game.showKeyboardFocusRing = false;
    handler.touchStartDot = dot;
    handler.game.touchStartDot = dot;
    handler.selectionLocked = true;
    return true;
}

export function handleClick(handler, event) {
    // Pointerup handles primary pointer interaction. The click event is retained only
    // as a keyboard/legacy activation fallback and is ignored when it follows a pointer.
    const now = Date.now();
    if (now < (handler.suppressNextClickUntil || 0)) {
        handler.suppressNextClickUntil = 0;
        return;
    }
    if (
        now - handler.lastTouchTime < 500 ||
        now - handler.lastInteractionTime < (handler.game.pointerInteractionThrottleMs || 50)
    ) {
        return;
    }

    handler.lastInteractionTime = now;
    handler.suppressNextClickUntil = now + 500;
    handler.game.soundManager.ensureAudioContext();

    const { x, y } = getClientCoordinates(handler, event);
    processClick(handler, x, y);
}

export function handleMouseMove(handler, event) {
    const { x, y } = getClientCoordinates(handler, event);
    const dot = handler.getNearestDot(x, y);
    const oldHoveredDot = handler.hoveredDot;

    if (dot && handler.game.selectedDot && areAdjacent(handler.game.selectedDot, dot)) {
        handler.canvas.style.cursor = 'pointer';
        const lineKey = handler.game.getLineKey(handler.game.selectedDot, dot);
        handler.hoveredDot = handler.game.lines.has(lineKey) ? null : dot;
    } else if (dot) {
        handler.canvas.style.cursor = 'pointer';
        handler.hoveredDot = null;
    } else {
        handler.canvas.style.cursor = 'default';
        handler.hoveredDot = null;
    }

    if (
        oldHoveredDot?.row !== handler.hoveredDot?.row ||
        oldHoveredDot?.col !== handler.hoveredDot?.col
    ) {
        handler.syncPreviewState();
        handler.game.draw();
    }
}

export function updateSelectionRibbon(handler, x, y) {
    const dot = handler.getNearestDot(x, y);
    if (dot && handler.game.selectedDot && areAdjacent(handler.game.selectedDot, dot)) {
        const lineKey = handler.game.getLineKey(handler.game.selectedDot, dot);
        handler.hoveredDot = handler.game.lines.has(lineKey) ? null : dot;
        handler.selectionRibbon = handler.hoveredDot
            ? {
                  from: handler.game.selectedDot,
                  to: handler.hoveredDot,
                  targetX: handler.game.offsetX + handler.hoveredDot.col * handler.game.cellSize,
                  targetY: handler.game.offsetY + handler.hoveredDot.row * handler.game.cellSize,
              }
            : null;
    } else {
        handler.hoveredDot = null;
        handler.selectionRibbon = null;
    }
    handler.syncPreviewState();
    handler.game.draw();
}

export function handlePointerDown(handler, event) {
    if (event.button !== undefined && event.button !== 0) {
        return;
    }

    event.preventDefault();
    const now = Date.now();
    handler.lastTouchTime = event.pointerType === 'touch' ? now : handler.lastTouchTime;
    handler.lastInteractionTime = now;
    handler.game.soundManager.ensureAudioContext();

    const { x, y } = getClientCoordinates(handler, event);
    const startedWithSelection = Boolean(handler.game.selectedDot);
    handler.activePointers.set(event.pointerId, {
        x,
        y,
        startX: x,
        startY: y,
        startTime: now,
        pointerType: event.pointerType || 'mouse',
        startedWithSelection,
    });

    // A pointerdown on a dot immediately establishes the start of a line gesture.
    // This fixes the mobile swipe regression where the old touch code waited for touchend.
    const dot = handler.getNearestDot(x, y);
    if (dot && !handler.game.selectedDot) {
        selectDot(handler, dot);
    }

    // Capture whenever a pointer starts on a board dot. If a dot is already selected,
    // keep that selection until pointerup so a second tap or swipe can complete the line.
    if (dot && handler.canvas.setPointerCapture) {
        try {
            handler.canvas.setPointerCapture(event.pointerId);
        } catch {
            // Pointer capture is an enhancement; selection still works without it.
        }
    }

    handler.game.animationSystem.addTouchVisual?.(x, y);
    handler.game.draw();
}

export function handlePointerMove(handler, event) {
    if (!handler.activePointers.has(event.pointerId)) {
        // Pointer Events also replace mousemove for hover feedback on mouse/pen devices.
        if (event.pointerType !== 'touch') {
            handleMouseMove(handler, event);
        }
        return;
    }

    const now = Date.now();
    const throttleMs =
        event.pointerType === 'touch'
            ? handler.game.touchMoveThrottleMs || 24
            : handler.game.pointerMoveThrottleMs || 16;
    if (now - handler.lastPointerMoveTime < throttleMs) {
        return;
    }
    handler.lastPointerMoveTime = now;

    const { x, y } = getClientCoordinates(handler, event);
    const pointer = handler.activePointers.get(event.pointerId);
    pointer.x = x;
    pointer.y = y;

    updateSelectionRibbon(handler, x, y);
}

export function handlePointerUp(handler, event) {
    if (!handler.activePointers.has(event.pointerId)) {
        return;
    }

    event.preventDefault();
    const now = Date.now();
    if (event.pointerType === 'touch') {
        handler.lastTouchTime = now;
    }

    const { x, y } = getClientCoordinates(handler, event);
    const pointer = handler.activePointers.get(event.pointerId);
    const endDot = handler.getNearestDot(x, y);
    const selectionRadius =
        handler.game.cellSize *
        (handler.game.selectionRadiusMultiplier || (event.pointerType === 'touch' ? 0.68 : 0.5));
    const hitDot = Boolean(
        endDot && getSelectionDistance(handler, x, y, endDot) <= selectionRadius
    );

    if (hitDot) {
        tryDrawFromSelection(handler, endDot, {
            sameDotClears: pointer?.startedWithSelection === true,
        });
    } else {
        const clickedCell = getSquareAtPosition(handler, x, y);
        if (handleCellInteraction(handler, clickedCell, x, y)) {
            handler.activePointers.delete(event.pointerId);
            releasePointerCapture(handler, event.pointerId);
            handler.selectionRibbon = null;
            handler.syncPreviewState();
            handler.suppressNextClickUntil = now + 500;
            handler.game.draw();
            return;
        }
        if (handler.game.selectedDot) {
            // Preserve the selected start dot on an imprecise release rather than
            // interpreting the gesture as a second, unrelated selection.
            handler.selectionLocked = true;
        }
    }

    handler.activePointers.delete(event.pointerId);
    releasePointerCapture(handler, event.pointerId);
    handler.selectionRibbon = null;
    handler.syncPreviewState();
    handler.suppressNextClickUntil = now + 500;

    if (handler.activePointers.size === 0) {
        handler.lastInteractionTime = now;
        handler.game.draw();
    }
}

export function handlePointerCancel(handler, event) {
    const pointer = handler.activePointers.get(event.pointerId);
    if (!pointer) {
        return;
    }

    handler.activePointers.delete(event.pointerId);
    releasePointerCapture(handler, event.pointerId);
    handler.selectionRibbon = null;
    handler.syncPreviewState();

    if (handler.activePointers.size === 0) {
        handler.game.draw();
    }
}

export function processClick(handler, x, y) {
    const dot = handler.getNearestDot(x, y);
    if (dot) {
        if (!handler.game.selectedDot) {
            if (!selectDot(handler, dot)) {
                return;
            }
            handler.game.draw();
            return;
        }

        tryDrawFromSelection(handler, dot);
        handler.setKeyboardFocusDot(dot, { announce: false });
        handler.game.draw();
        return;
    }

    const clickedCell = getSquareAtPosition(handler, x, y);
    if (handleCellInteraction(handler, clickedCell, x, y)) {
        return;
    }

    if (!handler.selectionLocked) {
        handler.game.selectedDot = null;
        handler.game.draw();
    }
}
