/**
 * Screen transition utilities for ShapeKeeper
 * @module ui/ScreenTransition
 */

import { clearToast } from './Toast.js';

let selectedGridSize = null;
let fullscreenTriggered = false;

/** Shared element registry for FLIP transitions. */
const sharedElements = new Map();

/**
 * Register a shared element for FLIP transition.
 * @param {string} key - Unique key for the shared element
 * @param {HTMLElement} fromEl - Element in the outgoing screen
 * @param {HTMLElement} toEl - Element in the incoming screen
 */
export function registerSharedElement(key, fromEl, toEl) {
    if (fromEl && toEl) {
        sharedElements.set(key, { fromEl, toEl });
    }
}

/**
 * Clear shared element registry.
 */
function clearSharedElements() {
    sharedElements.clear();
}

/**
 * Animate shared elements using FLIP technique.
 * @param {Function} onComplete - Callback when all transitions complete
 */
function animateSharedElements(onComplete) {
    const animations = [];
    const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)')?.matches;

    // Snapshot elements before clearing (needed for cleanup)
    const elementsToCleanup = [];
    for (const [_key, { fromEl, toEl }] of sharedElements) {
        if (!fromEl || !toEl) continue;
        elementsToCleanup.push({ fromEl, toEl });

        const fromRect = fromEl.getBoundingClientRect();
        const toRect = toEl.getBoundingClientRect();

        // Guard against zero-sized target rects (e.g., hidden elements)
        if (toRect.width === 0 || toRect.height === 0) continue;

        const dx = fromRect.left - toRect.left;
        const dy = fromRect.top - toRect.top;
        const scaleX = fromRect.width / toRect.width;
        const scaleY = fromRect.height / toRect.height;

        // Set up the to element for animation
        toEl.style.willChange = 'transform, opacity';
        toEl.style.transformOrigin = 'top left';

        if (reducedMotion) {
            toEl.style.transform = 'none';
            toEl.style.opacity = '1';
            continue;
        }

        // Invert: apply transform to make it appear in the "from" position
        toEl.style.transform = `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`;
        toEl.style.opacity = '0';

        // Force reflow
        void toEl.offsetHeight;

        // Play: animate to identity
        const anim = toEl.animate(
            [
                {
                    transform: `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})`,
                    opacity: 0,
                },
                { transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
            ],
            {
                duration: 350,
                easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)',
                fill: 'forwards',
            }
        );
        animations.push(anim);
    }

    clearSharedElements();

    if (animations.length === 0) {
        onComplete?.();
        return;
    }

    Promise.all(animations.map((a) => a.finished)).then(() => {
        // Clean up inline styles on the snapshot we saved
        for (const { toEl } of elementsToCleanup) {
            if (toEl) {
                toEl.style.willChange = '';
                toEl.style.transformOrigin = '';
                toEl.style.transform = '';
                toEl.style.opacity = '';
            }
        }
        onComplete?.();
    });
}

/**
 * Stagger-reveal children of a container.
 * @param {HTMLElement} container - Container with children to reveal
 * @param {number} [delay=60] - Delay between each child in ms
 */
function staggerReveal(container, delay = 60) {
    const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)')?.matches;

    if (reducedMotion) {
        container.querySelectorAll('[data-stagger]').forEach((el) => {
            el.style.opacity = '1';
            el.style.transform = 'none';
        });
        return;
    }

    const children = container.querySelectorAll('[data-stagger]');
    children.forEach((el, index) => {
        el.style.opacity = '0';
        el.style.transform = 'translateY(16px)';
        el.style.transition = `opacity 300ms cubic-bezier(0.2, 0.6, 0.3, 1), transform 300ms cubic-bezier(0.2, 0.6, 0.3, 1)`;
        el.style.transitionDelay = `${index * delay}ms`;
        // Force reflow
        void el.offsetHeight;
        el.style.opacity = '1';
        el.style.transform = 'translateY(0)';
    });

    // Clean up inline transition styles after animations complete
    // Use the longest possible animation duration + last delay
    const maxDelay = (children.length - 1) * delay;
    const cleanupAfter = maxDelay + 300; // transition duration
    setTimeout(() => {
        children.forEach((el) => {
            el.style.transition = '';
            el.style.transitionDelay = '';
            el.style.transform = '';
            el.style.opacity = '';
        });
    }, cleanupAfter);
}

/**
 * Show a specific screen by ID with FLIP transitions and stagger-reveal.
 * @param {string} screenId - The ID of the screen to show
 * @param {Object} [options] - Transition options
 * @param {Object} [options.sharedElements] - Map of shared element keys to {fromSelector, toSelector}
 * @param {HTMLElement} [options.fromElement] - Specific element triggering transition (for context)
 * @param {HTMLElement} [options.toElement] - Specific element in target screen
 */
export function showScreen(screenId, options = {}) {
    clearToast();
    const newScreen = document.getElementById(screenId);
    if (!newScreen) {
        console.warn(`[ScreenTransition] Unknown screenId "${screenId}"`);
        return;
    }

    const activeEl = document.activeElement;
    const leavingFocused =
        activeEl &&
        activeEl !== newScreen &&
        activeEl.closest('.screen') &&
        activeEl.closest('.screen').id !== screenId;

    if (leavingFocused) {
        activeEl.blur();
    }

    const currentScreen = document.querySelector('.screen.active');
    const isSameScreen = currentScreen?.id === screenId;

    // Prepare shared elements if provided
    if (options.sharedElements && currentScreen && !isSameScreen) {
        for (const [key, { fromSelector, toSelector }] of Object.entries(options.sharedElements)) {
            const fromEl = currentScreen.querySelector(fromSelector);
            const toEl = newScreen.querySelector(toSelector);
            registerSharedElement(key, fromEl, toEl);
        }
    }

    // Fade out current screen, fade in new screen with FLIP
    const transitionDuration = 200;
    const reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)')?.matches;

    if (currentScreen && !isSameScreen && !reducedMotion) {
        currentScreen.style.transition = `opacity ${transitionDuration}ms ease, transform ${transitionDuration}ms ease`;
        currentScreen.style.opacity = '0';
        currentScreen.style.transform = 'translateY(8px)';
        // Clean up outgoing screen inline styles after transition
        setTimeout(() => {
            currentScreen.style.transition = '';
            currentScreen.style.opacity = '';
            currentScreen.style.transform = '';
        }, transitionDuration);
    }

    document.querySelectorAll('.screen').forEach((screen) => {
        const isActive = screen.id === screenId;
        screen.classList.toggle('active', isActive);
        screen.hidden = !isActive;
        screen.setAttribute('aria-hidden', String(!isActive));
        screen.inert = !isActive;
    });

    // Fade in new screen
    if (!reducedMotion) {
        newScreen.style.opacity = '0';
        newScreen.style.transform = 'translateY(8px)';
        // Force reflow
        void newScreen.offsetHeight;
        newScreen.style.transition = `opacity ${transitionDuration}ms ease, transform ${transitionDuration}ms ease`;
        newScreen.style.opacity = '1';
        newScreen.style.transform = 'translateY(0)';
        // Clean up incoming screen inline styles after transition
        setTimeout(() => {
            newScreen.style.transition = '';
            newScreen.style.opacity = '';
            newScreen.style.transform = '';
        }, transitionDuration);
    }

    // Animate shared elements after screens swap
    setTimeout(() => {
        animateSharedElements(() => {
            staggerReveal(newScreen);
        });
    }, 50);

    if (leavingFocused) {
        const candidates = newScreen.querySelectorAll(
            'button:not([hidden]):not([disabled]), a[href]:not([hidden]), input:not([hidden]):not([disabled]), select:not([hidden]):not([disabled]), [tabindex]:not([tabindex="-1"]):not([hidden])'
        );
        const focusTarget =
            Array.from(candidates).find((el) => !el.closest('[hidden]')) || newScreen;
        focusTarget.focus({ preventScroll: true });
    }

    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(
            new CustomEvent('shapekeeper:screenChanged', { detail: { screenId } })
        );
    }
}

/**
 * Show screen with FLIP transitions and stagger-reveal for key transitions.
 * @param {string} screenId - Target screen ID
 * @param {Object} [_options] - Transition options (reserved for future use)
 */
export function showScreenWithTransition(screenId, _options = {}) {
    let sharedElements = {};

    // Define shared elements for key transitions
    if (screenId === 'levelsScreen') {
        // Main Menu → Levels: brand plate, wordmark, CTA rail
        sharedElements = {
            brandPlate: {
                fromSelector: '#mainMenuScreen .brand-plate-frame',
                toSelector: '#levelsScreen #levelsTitle',
            },
            wordmark: {
                fromSelector: '#mainMenuScreen h1',
                toSelector: '#levelsScreen h1',
            },
            ctaRail: {
                fromSelector: '#mainMenuScreen .menu-options',
                toSelector: '#levelsScreen .levels-status-banner',
            },
        };
    } else if (screenId === 'gameScreen') {
        // Main Menu → Game: welcome canvas
        sharedElements = {
            canvas: {
                fromSelector: '#mainMenuScreen #welcomeCanvas',
                toSelector: '#gameScreen #gameBackgroundCanvas',
            },
        };
    }

    showScreen(screenId, { sharedElements });
}

/**
 * Get the currently selected grid size
 * @returns {number|null} Selected grid size
 */
export function getSelectedGridSize() {
    return selectedGridSize;
}

/**
 * Set the selected grid size
 * @param {number} size - Grid size to select
 */
export function setSelectedGridSize(size) {
    selectedGridSize = size;
}

/**
 * Check if fullscreen has been triggered
 * @returns {boolean} Whether fullscreen has been triggered
 */
export function isFullscreenTriggered() {
    return fullscreenTriggered;
}

/**
 * Set fullscreen triggered flag
 * @param {boolean} triggered - Whether fullscreen has been triggered
 */
export function setFullscreenTriggered(triggered) {
    fullscreenTriggered = triggered;
}
