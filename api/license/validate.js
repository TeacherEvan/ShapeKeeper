// Vercel Serverless Function: License Validation
// POST /api/license/validate
// Body (form-urlencoded): license_key=SK-XXXX-XXXX-XXXX-XXXX
// Returns: { valid: boolean, reason?: string }

import {
    getLicenceByKey,
    checkRateLimit,
    isRefunded,
    LICENSE_KEY_SHAPE,
} from '../_lib/license-store.js';
import {
    applySecurityHeaders,
    applyCors,
    getClientIp,
    setRateLimitHeaders,
} from '../_lib/http-security.js';

export default async function handler(req, res) {
    applySecurityHeaders(res);
    const cors = applyCors(req, res, 'POST, OPTIONS');
    if (!cors.allowed) {
        return res.status(403).json({ valid: false, reason: 'Origin not allowed' });
    }

    if (req.method === 'OPTIONS') {
        return res.status(204).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ valid: false, reason: 'Method not allowed' });
    }

    const ip = getClientIp(req);
    const rateLimit = checkRateLimit(ip, 30, 60_000, 'license-validate'); // 30 req/min
    setRateLimitHeaders(res, 30, rateLimit);
    if (!rateLimit.allowed) {
        return res
            .status(429)
            .json({ valid: false, reason: 'Too many requests. Try again later.', rateLimit });
    }

    let key = '';
    try {
        let rawKey;
        if (typeof req.body === 'string') {
            const contentType = String(req.headers?.['content-type'] || '').toLowerCase();
            if (contentType.includes('application/json')) {
                const parsed = JSON.parse(req.body);
                rawKey = parsed?.license_key;
            } else {
                rawKey = new URLSearchParams(req.body).get('license_key');
            }
        } else {
            rawKey = req.body?.license_key;
        }
        key = typeof rawKey === 'string' ? rawKey.trim() : '';
    } catch {
        return res.status(400).json({ valid: false, reason: 'Malformed request' });
    }

    if (!LICENSE_KEY_SHAPE.test(key)) {
        return res.status(400).json({ valid: false, reason: 'Enter the key from your receipt' });
    }

    // Per-key and global backstops run after shape validation so junk input
    // cannot exhaust shared validation quota.
    const keyLimit = checkRateLimit(key, 20, 60_000, 'license-validate-key');
    if (!keyLimit.allowed) {
        setRateLimitHeaders(res, 20, keyLimit);
        return res.status(429).json({
            valid: false,
            reason: 'Too many requests. Try again later.',
            rateLimit: keyLimit,
        });
    }
    const globalLimit = checkRateLimit('global', 240, 60_000, 'license-validate-global');
    if (!globalLimit.allowed) {
        setRateLimitHeaders(res, 240, globalLimit);
        return res.status(429).json({
            valid: false,
            reason: 'Too many requests. Try again later.',
            rateLimit: globalLimit,
        });
    }

    const licence = await getLicenceByKey(key);

    if (!licence) {
        return res.status(200).json({
            valid: false,
            reason: 'That key is not active. Check your receipt, or contact support.',
        });
    }

    if (licence.status === 'revoked') {
        return res
            .status(200)
            .json({ valid: false, reason: 'This licence was revoked. Contact support.' });
    }

    if (await isRefunded(licence.reference)) {
        return res
            .status(200)
            .json({ valid: false, reason: 'This payment was refunded. Contact support.' });
    }

    return res.status(200).json({ valid: true, reason: '' });
}
