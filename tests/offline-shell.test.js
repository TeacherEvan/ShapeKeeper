// Offline shell contract: ShapeKeeper must boot and play local hot-seat with no
// network. These pins keep the service worker, manifest and registration honest.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');
const SW = read('sw.js');
const INDEX = read('index.html');
const MANIFEST = JSON.parse(read('manifest.webmanifest'));

/** Pull the PRECACHE array entries out of sw.js. */
function precacheEntries() {
    const match = SW.match(/const PRECACHE = \[([\s\S]*?)\];/);
    if (!match) return [];
    return Array.from(match[1].matchAll(/'([^']+)'/g)).map((m) => m[1]);
}

describe('service worker shell', () => {
    it('caches the app shell at install and never caches payment routes', () => {
        expect(SW).toContain("addEventListener('install'");
        expect(SW).toContain("addEventListener('activate'");
        expect(SW).toContain("addEventListener('fetch'");
        expect(SW).toContain("addEventListener('message'");
        expect(SW).toContain("url.pathname.startsWith('/api/')");
        expect(SW).toContain("request.method !== 'GET'");
        expect(SW).toContain('cache.match');
    });

    it('precaches every file it lists (no stale entries) and the entry module', () => {
        const entries = precacheEntries();
        expect(entries.length).toBeGreaterThan(80);
        expect(entries).toContain('/index.html');
        expect(entries).toContain('/game.js');
        expect(entries).toContain('/welcome.js');
        expect(entries).toContain('/styles.css');
        expect(entries).toContain('/src/ui/ExtraGamesPanel.js');
        expect(entries).toContain('/scripts/offline-register.js');

        const missing = entries
            .filter((e) => e !== '/')
            .filter((e) => !fs.existsSync(path.resolve(process.cwd(), e.replace(/^\//, ''))));
        expect(missing).toEqual([]);
    });

    it('serves a navigation fallback so a cold offline launch still boots index.html', () => {
        expect(SW).toContain('navigationFallback');
        expect(SW).toContain("request.mode === 'navigate'");
        expect(SW).toContain("cache.match('/index.html')");
    });

    it('opportunistically caches the Convex browser bundle from unpkg', () => {
        expect(SW).toContain('https://unpkg.com/convex@1.42.3/dist/browser.bundle.js');
    });
});

describe('PWA manifest and registration', () => {
    it('declares an installable standalone app with icons that exist', () => {
        expect(MANIFEST.start_url).toBe('/');
        expect(MANIFEST.display).toBe('standalone');
        expect(MANIFEST.theme_color).toBeTruthy();
        expect(MANIFEST.icons.length).toBeGreaterThanOrEqual(3);
        const missing = MANIFEST.icons
            .map((i) => i.src.replace(/^\//, ''))
            .filter((src) => !fs.existsSync(path.resolve(process.cwd(), src)));
        expect(missing).toEqual([]);
    });

    it('index.html links the manifest and registers the worker without inline script', () => {
        expect(INDEX).toContain('<link rel="manifest" href="manifest.webmanifest" />');
        expect(INDEX).toContain('<script src="scripts/offline-register.js" defer></script>');
        const head = INDEX.slice(0, INDEX.indexOf('</head>'));
        const inline = head.match(/<script(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/g) || [];
        expect(inline).toEqual([]);
    });

    it('registration never blocks the game if the worker cannot register', () => {
        const reg = read('scripts/offline-register.js');
        expect(reg).toContain('navigator.serviceWorker');
        expect(reg).toContain(".register('/sw.js'");
        expect(reg).toContain('catch');
        expect(reg).toContain('ShapeKeeperOffline');
    });

    it('P2-2: excludes payment pages and Paystack redirect query strings from SW caching', () => {
        expect(SW).toContain("'/checkout.html'");
        expect(SW).toContain("'/donate.html'");
        expect(SW).toContain("searchParams.has('reference')");
        expect(SW).toContain("searchParams.has('trxref')");
    });

    it('vercel.json keeps the CSP strict and still allows the same-origin worker', () => {
        const vercel = JSON.parse(read('vercel.json'));
        const csp = vercel.headers[0].headers.find(
            (h) => h.key === 'Content-Security-Policy'
        ).value;
        expect(csp).toContain("default-src 'self'");
        expect(csp).toContain('https://js.paystack.co');
        expect(csp).not.toContain('paypal.com');
    });
});
