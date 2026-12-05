import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../../..');
const PORT = Number(process.env.PORT || 9323);
const HOST = '127.0.0.1';

const BLOCKED_TOP_DIRS = new Set([
    'myenv',
    'ShapeKeeper',
    'convex',
    'payments',
    'tools',
    'api',
    'node_modules',
    'playwright-report',
    'test-results',
]);

const BLOCKED_FILES = new Set(['scripts/build-config.js', 'scripts/check-deploy.sh']);

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.json': 'application/json; charset=utf-8',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.txt': 'text/plain; charset=utf-8',
};

export function createStaticServer(rootDir = ROOT) {
    const resolvedRoot = path.resolve(rootDir);

    return http.createServer(async (req, res) => {
        try {
            const url = new URL(req.url || '/', `http://${HOST}`);
            let reqPath = decodeURIComponent(url.pathname);
            if (reqPath === '/') {
                reqPath = '/index.html';
            }

            const relPath = reqPath.replace(/^\/+/, '');
            const segments = relPath.split('/').filter(Boolean);

            if (
                segments.some((seg) => seg.startsWith('.')) ||
                (segments.length > 0 && BLOCKED_TOP_DIRS.has(segments[0])) ||
                BLOCKED_FILES.has(relPath)
            ) {
                res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Forbidden');
                return;
            }

            const fullPath = path.resolve(resolvedRoot, relPath);
            if (fullPath !== resolvedRoot && !fullPath.startsWith(resolvedRoot + path.sep)) {
                res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Forbidden');
                return;
            }

            let stat;
            try {
                stat = await fs.stat(fullPath);
            } catch {
                res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                res.end('Not found');
                return;
            }

            if (stat.isDirectory()) {
                const indexPath = path.join(fullPath, 'index.html');
                try {
                    const data = await fs.readFile(indexPath);
                    res.writeHead(200, {
                        'Content-Type': MIME_TYPES['.html'],
                        'Cache-Control': 'no-store',
                    });
                    res.end(data);
                    return;
                } catch {
                    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
                    res.end('Forbidden');
                    return;
                }
            }

            const ext = path.extname(fullPath).toLowerCase();
            const mime = MIME_TYPES[ext] || 'application/octet-stream';
            const data = await fs.readFile(fullPath);
            res.writeHead(200, {
                'Content-Type': mime,
                'Cache-Control': 'no-store',
            });
            res.end(data);
        } catch {
            res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Internal server error');
        }
    });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
    const server = createStaticServer(ROOT);
    server.listen(PORT, HOST, () => {
        console.log(`Static e2e server listening on http://${HOST}:${PORT}`);
    });
}
