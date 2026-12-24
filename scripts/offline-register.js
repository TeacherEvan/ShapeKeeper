/*
 * ShapeKeeper offline bootstrap (classic script, CSP-safe, no inline code).
 *
 * Registers sw.js after the page has loaded so the first visit never competes
 * with gameplay for bandwidth. Exposes window.ShapeKeeperOffline for the app
 * and for QA probes:
 *   - ready(): Promise<boolean>  — true once a service worker controls the page
 *   - isOfflineReady(): boolean  — shell cache present
 *   - update(): Promise<void>    — check for a new worker now
 */
(function configureShapeKeeperOffline() {
    'use strict';

    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
        window.ShapeKeeperOffline = {
            supported: false,
            ready: function () {
                return Promise.resolve(false);
            },
            isOfflineReady: function () {
                return false;
            },
            update: function () {
                return Promise.resolve();
            },
        };
        return;
    }

    var registration = null;
    var readyResolve;
    var readyPromise = new Promise(function (resolve) {
        readyResolve = resolve;
    });

    function register() {
        navigator.serviceWorker
            .register('/sw.js', { scope: '/' })
            .then(function (reg) {
                registration = reg;
                if (reg.active || navigator.serviceWorker.controller) {
                    readyResolve(true);
                }
                reg.addEventListener('updatefound', function () {
                    var installing = reg.installing;
                    if (!installing) return;
                    installing.addEventListener('statechange', function () {
                        if (installing.state === 'activated') readyResolve(true);
                    });
                });
                if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            })
            .catch(function (error) {
                // A failed registration must never break the game: offline
                // support is an enhancement, not a dependency.
                console.warn('[offline] service worker registration failed:', error);
                readyResolve(false);
            });
    }

    navigator.serviceWorker.addEventListener('controllerchange', function () {
        readyResolve(true);
    });

    if (document.readyState === 'complete') {
        register();
    } else {
        window.addEventListener('load', register, { once: true });
    }

    window.ShapeKeeperOffline = {
        supported: true,
        ready: function () {
            return readyPromise;
        },
        isOfflineReady: function () {
            if (!('caches' in window)) return false;
            // Version-agnostic: the worker's CACHE_VERSION moves between
            // releases, so match the prefix instead of a literal cache name.
            return caches
                .keys()
                .then(function (names) {
                    return names.some(function (n) {
                        return n.indexOf('shapekeeper-shell-') === 0;
                    });
                })
                .catch(function () {
                    return false;
                });
        },
        update: function () {
            return registration && typeof registration.update === 'function'
                ? registration.update()
                : Promise.resolve();
        },
    };
})();
