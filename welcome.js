/**
 * ShapeKeeper Welcome Screen Entry Point
 * Orchestrates all UI modules for the welcome screen
 */

import { LevelsProgress, getVisibleSpriteCount } from './src/ui/LevelsProgress.js';
import { LiveLobbyManager, getJoinParamsFromUrl } from './src/ui/LiveLobbyManager.js';
import { adoptSessionLicence, revalidateStoredLicense } from './src/ui/UnlockGate.js';
import { initializePayShortcut } from './src/ui/PayShortcut.js';
import { initializeExtraGamesPanel } from './src/ui/ExtraGamesPanel.js';
import {
    handleGameStateUpdate,
    handleRoomUpdate,
    initializeMenuNavigation,
    setMenuNavigationDependencies,
} from './src/ui/MenuNavigation.js';
import { initializeTheme } from './src/ui/ThemeManager.js';
import { WelcomeAnimation } from './src/ui/WelcomeAnimation.js';
import { HomePager } from './src/ui/home/HomePager.js';
import { AmbientSoundscape } from './src/audio/AmbientSoundscape.js';

// Initialize core instances
let welcomeAnimation = null;
let homePager = null;
let soundscape = null;
let liveLobbyManager = new LiveLobbyManager();
let lobbyManager = liveLobbyManager; // alias used by MenuNavigation (online path)
let game = null;

// Set dependencies for menu navigation
setMenuNavigationDependencies({
    lobbyManager,
    welcomeAnimation,
    game,
});

// Initialize when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeApp);
} else {
    initializeApp();
}

/**
 * Payment tail work for the dashboard: show the pay/tip shortcut on the
 * brand plate above LET'S GO!, and settle any licence that followed a
 * payment back into this tab (checkout.html leaves it in sessionStorage).
 * Both are fire-and-forget: a network hiccup must never delay the menu.
 */
function initializePaymentSurface() {
    try {
        initializePayShortcut();
    } catch (error) {
        console.warn('[welcome] pay shortcut failed:', error);
    }
    adoptSessionLicence()
        .then(() => revalidateStoredLicense())
        .then(() => initializePayShortcut())
        .catch((error) => console.warn('[welcome] licence settle failed:', error));
}

function initializeApp() {
    // Initialize theme
    initializeTheme();

    // Initialize ambient soundscape
    soundscape = new AmbientSoundscape();
    window.ambientSoundscape = soundscape;

    // Initialize welcome animation
    welcomeAnimation = new WelcomeAnimation();
    window.welcomeAnimation = welcomeAnimation;

    // Connect animation interactions to hypnotic soundscape
    welcomeAnimation.onInteraction((event) => {
        if (soundscape) {
            soundscape.handleInteraction(event);
        }
    });

    // Initialize home pager for sideways sliding
    const homeMenuLayer = document.getElementById('homeMenuLayer');
    const mainMenuScreen = document.getElementById('mainMenuScreen');
    const returnBtn = document.getElementById('sideScreenReturnBtn');
    const pagerDotsContainer = document.getElementById('homePagerDots');
    const playgroundHint = document.getElementById('homePlaygroundHint');

    const updatePagerUI = (pos) => {
        if (returnBtn) {
            returnBtn.hidden = pos === 0;
        }
        if (playgroundHint) {
            if (pos === 0) {
                playgroundHint.textContent = '◀ Swipe for Sprite Playground ▶';
            } else {
                const count = getVisibleSpriteCount(LevelsProgress.getState());
                playgroundHint.textContent = `✦ PLAYGROUND · ${count} / 300 Sprites · Drag, tap, or hold to gather`;
            }
        }
        if (pagerDotsContainer) {
            pagerDotsContainer.querySelectorAll('.pager-dot').forEach((dot) => {
                const dotPage = Number(dot.dataset.page);
                dot.classList.toggle('active', dotPage === pos);
            });
        }
        if (welcomeAnimation) {
            welcomeAnimation.setSideScreenActive(pos !== 0);
        }
    };

    if (homeMenuLayer && mainMenuScreen) {
        homePager = new HomePager(homeMenuLayer, {
            container: mainMenuScreen,
            isSpriteTouchedFn: (x, y) =>
                Boolean(welcomeAnimation && welcomeAnimation.hitTestSprite(x, y)),
            onPageChange: (pos) => updatePagerUI(pos),
        });
        window.homePager = homePager;

        if (returnBtn) {
            returnBtn.addEventListener('click', () => {
                if (homePager) homePager.goTo(0);
            });
        }

        if (pagerDotsContainer) {
            pagerDotsContainer.addEventListener('click', (e) => {
                const dot = e.target.closest('.pager-dot');
                if (dot && homePager) {
                    homePager.goTo(Number(dot.dataset.page));
                }
            });
        }
    }

    // Reset pager and fade soundscape when switching away from main menu;
    // refresh the dashboard pay/tip shortcut + logo link when returning.
    window.addEventListener('shapekeeper:screenChanged', (e) => {
        if (e.detail?.screenId !== 'mainMenuScreen') {
            if (homePager) homePager.reset();
            updatePagerUI(0);
            if (soundscape) soundscape.fadeOut(1);
        } else {
            initializePayShortcut();
        }
    });

    // Keep the dashboard shortcut and clickable logo synchronized immediately
    // after an in-app licence unlock or revocation without requiring a reload.
    window.addEventListener('shapekeeper:entitlementChanged', () => {
        initializePayShortcut();
    });

    // Update menu navigation dependencies with the animation instance
    setMenuNavigationDependencies({
        lobbyManager,
        welcomeAnimation,
        game,
    });

    // Initialize menu navigation
    initializeMenuNavigation();

    // Extra Games window: sibling games + the shared support hub
    initializeExtraGamesPanel();

    // Show dashboard pay/tip shortcut and settle any licence from checkout
    initializePaymentSurface();

    // Invite-link deep link (?join=CODE): open lobbies are joined straight
    // from the browser, but an old-style invite link still jumps directly
    // into that lobby. The menu event bindings pick up this event and run
    // the join (they own the Convex wiring).
    const joinParams = getJoinParamsFromUrl();
    if (joinParams) {
        window.dispatchEvent(new CustomEvent('shapekeeper:joinFromUrl', { detail: joinParams }));
    }
}

// Export for global access (needed for Convex integration)
window.handleRoomUpdate = handleRoomUpdate;
window.handleGameStateUpdate = handleGameStateUpdate;
