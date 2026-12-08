/**
 * Shared HTTP security helpers for Vercel serverless API handlers.
 * Centralizes strict CORS allowlisting, security headers, IP extraction,
 * rate-limit headers, and PayPal/site origin validation.
 */

const BASE_ALLOWED_ORIGINS = [
    'https://shape-keeper.vercel.app',
    'http://localhost:3000',
    'http://localhost:5173',
];

const PAYPAL_ALLOWED_BASES = new Set([
    'https://api-m.paypal.com',
    'https://api-m.sandbox.paypal.com',
]);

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
    const extra = normalizeValidHttpsOrigin(process.env.KIEPIE_SITE_ORIGIN);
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

export function getClientIp(req) {
    const forwarded =
        req.headers?.['x-forwarded-for']
            ?.split(',')
            .map((s) => s.trim())
            .filter(Boolean) || [];
    const realIp =
        typeof req.headers?.['x-real-ip'] === 'string' ? req.headers['x-real-ip'].trim() : '';
    return realIp || forwarded[forwarded.length - 1] || req.socket?.remoteAddress || 'unknown';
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

export function resolvePaypalApiBase() {
    const raw = (process.env.PAYPAL_API_URL || 'https://api-m.paypal.com').trim();
    if (!PAYPAL_ALLOWED_BASES.has(raw)) {
        throw new Error('Unsupported PAYPAL_API_URL');
    }
    return raw;
}

export function resolveSiteOrigin(corsOrigin) {
    if (corsOrigin && getAllowedOrigins().includes(corsOrigin)) {
        return corsOrigin;
    }
    return normalizeValidHttpsOrigin(process.env.KIEPIE_SITE_ORIGIN) || BASE_ALLOWED_ORIGINS[0];
}
