/**
 * Shared HTTP security helpers for Vercel serverless API handlers.
 * Centralizes strict CORS allowlisting, security headers, IP extraction,
 * rate-limit headers, and site origin validation.
 */

const BASE_ALLOWED_ORIGINS = [
    'https://shape-keeper.vercel.app',
    'http://localhost:3000',
    'http://localhost:5173',
];

function normalizeValidHttpsOrigin(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') return null;
        if (parsed.username !== '' || parsed.password !== '') return null;
        if (parsed.pathname !== '/' && parsed.pathname !== '') return null;
        if (parsed.search || parsed.hash) return null;
        return parsed.origin;
    } catch {
        return null;
    }
}

export function getAllowedOrigins() {
    const extra = normalizeValidHttpsOrigin(process.env.SHAPEKEEPER_SITE_ORIGIN);
    if (extra && !BASE_ALLOWED_ORIGINS.includes(extra)) {
        return [...BASE_ALLOWED_ORIGINS, extra];
    }
    return [...BASE_ALLOWED_ORIGINS];
}

export function applySecurityHeaders(res) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
}

export function applyCors(req, res, methods = 'POST, OPTIONS') {
    const allowedOrigins = getAllowedOrigins();
    const origin = req.headers?.origin;

    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', methods);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (typeof origin === 'string' && origin.length > 0) {
        if (allowedOrigins.includes(origin)) {
            res.setHeader('Access-Control-Allow-Origin', origin);
            return { allowed: true, origin };
        }
        return { allowed: false, origin: null };
    }

    return { allowed: true, origin: null };
}

function lastHop(headerValue) {
    if (typeof headerValue !== 'string') return '';
    const hops = headerValue
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    return hops.length ? hops[hops.length - 1] : '';
}

export function getClientIp(req) {
    const realIp =
        typeof req.headers?.['x-real-ip'] === 'string' ? req.headers['x-real-ip'].trim() : '';
    if (realIp) return realIp;
    const vercelIp = lastHop(req.headers?.['x-vercel-forwarded-for']);
    if (vercelIp) return vercelIp;
    const forwardedIp = lastHop(req.headers?.['x-forwarded-for']);
    if (forwardedIp) return forwardedIp;
    return req.socket?.remoteAddress || 'unknown';
}

export function setRateLimitHeaders(res, limit, rateLimit) {
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(rateLimit.remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(rateLimit.resetAt / 1000)));
    if (!rateLimit.allowed) {
        const retrySeconds = Math.max(1, Math.ceil((rateLimit.resetAt - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retrySeconds));
    }
}
