/*
 * ShapeKeeper service worker — makes the game playable with no network.
 *
 * Strategy
 *   - App shell (listed in PRECACHE) is cached at install time so the first
 *     offline launch has every module the local game needs.
 *   - Same-origin GETs are cache-first with a network refresh (stale-while-
 *     revalidate); navigation requests are network-first with a cached fallback
 *     so a cold offline load still boots index.html.
 *   - The vendored Convex browser bundle on unpkg is cached opportunistically;
 *     online play therefore still works if the CDN is slow or offline.
 *   - Nothing under /api/ and no non-GET request is ever cached: payment
 *     verification and licence checks must always hit the network.
 *   - Cross-origin traffic other than the Convex bundle is left alone
 *     (Paystack, fonts, Convex websockets).
 *
 * Bump CACHE_VERSION whenever the list below changes — old caches are removed
 * on activate.
 */
'use strict';

const CACHE_VERSION = 'v3';
const SHELL_CACHE = `shapekeeper-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `shapekeeper-runtime-${CACHE_VERSION}`;
const CONVEX_BUNDLE_URL = 'https://unpkg.com/convex@1.42.3/dist/browser.bundle.js';

// Every local asset the game imports for local play. Keep in sync with the
// repo (index.html, module graph, stylesheets, branding).
const PRECACHE = [
    '/',
    '/index.html',
    '/config.js',
    '/manifest.webmanifest',
    '/styles.css',
    '/styles/achievements.css',
    '/styles/base.css',
    '/styles/blueprint.css',
    '/styles/cosmic-identity.css',
    '/styles/donation.css',
    '/styles/extra-games.css',
    '/styles/game.css',
    '/styles/interactions.css',
    '/styles/loading-overlay.css',
    '/styles/lobby.css',
    '/styles/menu-layout.css',
    '/styles/menu-redesign.css',
    '/styles/menu-responsive.css',
    '/styles/menu.css',
    '/styles/overlays.css',
    '/styles/tactile-controls.css',
    '/styles/toast.css',
    '/styles/tutorial.css',
    '/styles/unlock.css',
    '/styles/winner.css',
    '/assets/branding/shape-keeper-mark.svg',
    '/assets/icons/icon-192.png',
    '/assets/icons/icon-512.png',
    '/assets/icons/icon-maskable-512.png',
    '/achievement-system.js',
    '/animation-system.js',
    '/constants.js',
    '/convex-client.js',
    '/convex-client/game-operations.js',
    '/convex-client/room-operations.js',
    '/convex-client/shared.js',
    '/convex-client/subscriptions.js',
    '/dots-and-boxes-game.js',
    '/effect-system.js',
    '/effect-system/gameplay.js',
    '/effect-system/init.js',
    '/effect-system/mines.js',
    '/game-logic.js',
    '/game-state.js',
    '/game.js',
    '/input-handler.js',
    '/input-handler/keyboard-controls.js',
    '/input-handler/pointer-controls.js',
    '/local-save-replay.js',
    '/particle-system.js',
    '/particle-system/core.js',
    '/particle-system/effects.js',
    '/particle-system/lava-particles.js',
    '/particle-system/spawners.js',
    '/renderer.js',
    '/renderer/board.js',
    '/renderer/effects.js',
    '/renderer/lava-timer.js',
    '/renderer/markers.js',
    '/sound-manager.js',
    '/tutorial-system.js',
    '/ui-manager.js',
    '/ui-manager/celebrations.js',
    '/ui-manager/effects.js',
    '/utils.js',
    '/welcome.js',
    '/src/a11y/AccessibleGridTree.js',
    '/src/ai/ChainAnalysis.js',
    '/src/ai/LocalAIController.js',
    '/src/ai/MinimaxEngine.js',
    '/src/audio/AmbientSoundscape.js',
    '/src/lifecycle/DisposableRegistry.js',
    '/src/timing/clock-sync.js',
    '/src/timing/local-turn-timer.js',
    '/src/timing/time-warning.js',
    '/src/timing/turn-clock-controller.js',
    '/src/ui/AccessibilityAnnouncer.js',
    '/src/ui/AchievementPanel.js',
    '/src/ui/DonationPrompt.js',
    '/src/ui/ExtraGamesPanel.js',
    '/src/ui/Fullscreen.js',
    '/src/ui/GameControlsPanel.js',
    '/src/ui/LevelsProgress.js',
    '/src/ui/LevelsScreen.js',
    '/src/ui/LiveLobbyManager.js',
    '/src/ui/MenuNavigation.js',
    '/src/ui/MultiplayerStartup.js',
    '/src/ui/PayShortcut.js',
    '/src/ui/ScreenTransition.js',
    '/src/ui/SpriteFireworks.js',
    '/src/ui/ThemeManager.js',
    '/src/ui/Toast.js',
    '/src/ui/TurnNoticeBubble.js',
    '/src/ui/UnlockGate.js',
    '/src/ui/WelcomeAnimation.js',
    '/src/ui/home/HomePager.js',
    '/src/ui/menu/eventBindings.js',
    '/src/ui/menu/lobbyEvents.js',
    '/src/ui/menu/lobbyView.js',
    '/src/ui/menu/localSetupEvents.js',
    '/src/ui/menu/sessionEvents.js',
    '/src/ui/menu/syncHandlers.js',
    '/src/ui/sprite-palette.js',
    '/src/ui/sprite-sparks.js',
    '/src/ui/sprite-sphere.js',
    '/src/ui/sprite-trail.js',
    '/scripts/offline-register.js',
    '/scripts/donation-hub.js',
    '/scripts/donation-paystack.js',
    '/scripts/donation-wise.js',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        (async () => {
            const cache = await caches.open(SHELL_CACHE);
            // One missing entry must not fail the whole install: cache what we
            // can and let the runtime handler fill the rest on first use.
            await Promise.all(
                PRECACHE.map(async (url) => {
                    try {
                        const response = await fetch(url, { cache: 'reload' });
                        if (response && response.ok) await cache.put(url, response);
                    } catch (_) {
                        // Offline install attempts, or a file removed from the
                        // build — non-fatal.
                    }
                })
            );
            try {
                const bundle = await fetch(CONVEX_BUNDLE_URL, { mode: 'cors' });
                if (bundle && bundle.ok) {
                    const runtime = await caches.open(RUNTIME_CACHE);
                    await runtime.put(CONVEX_BUNDLE_URL, bundle);
                }
            } catch (_) {
                // The bundle is only needed for online play.
            }
        })()
    );
});

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        (async () => {
            const keep = new Set([SHELL_CACHE, RUNTIME_CACHE]);
            const names = await caches.keys();
            await Promise.all(names.filter((n) => !keep.has(n)).map((n) => caches.delete(n)));
            await self.clients.claim();
        })()
    );
});

function isCacheableSameOrigin(url) {
    // Payment, licence, webhook and checkout redirect routes are always live.
    if (
        url.pathname.startsWith('/api/') ||
        url.pathname === '/checkout.html' ||
        url.pathname === '/donate.html'
    ) {
        return false;
    }
    if (url.searchParams.has('reference') || url.searchParams.has('trxref')) {
        return false;
    }
    return true;
}

async function cacheFirst(request) {
    const cache = await caches.open(SHELL_CACHE);
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) {
        // Refresh in the background; failures are irrelevant offline.
        fetch(request)
            .then((response) => {
                if (response && response.ok) cache.put(request, response.clone());
            })
            .catch(() => {});
        return cached;
    }
    const response = await fetch(request);
    if (response && response.ok) {
        cache.put(request, response.clone()).catch(() => {});
    }
    return response;
}

async function navigationFallback(request) {
    const cache = await caches.open(SHELL_CACHE);
    try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) {
            cache.put(request, fresh.clone()).catch(() => {});
        }
        return fresh;
    } catch (error) {
        const cached = await cache.match(request, { ignoreSearch: true });
        if (cached) return cached;
        const shell = await cache.match('/index.html');
        if (shell) return shell;
        throw error;
    }
}

async function staleWhileRevalidate(request, cacheName) {
    const cache = await caches.open(cacheName);
    const cached = await cache.match(request);
    const network = fetch(request)
        .then((response) => {
            if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
            return response;
        })
        .catch(() => null);
    return cached || (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;

    let url;
    try {
        url = new URL(request.url);
    } catch (_) {
        return;
    }

    if (url.origin !== self.location.origin) {
        if (request.url === CONVEX_BUNDLE_URL) {
            event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
        }
        return;
    }

    if (!isCacheableSameOrigin(url)) return;

    if (request.mode === 'navigate') {
        event.respondWith(navigationFallback(request));
        return;
    }

    event.respondWith(cacheFirst(request));
});
