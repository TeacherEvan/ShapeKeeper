// Vercel Serverless Function: License Validation
// POST /api/license/validate
// Body (form-urlencoded): license_key=SK-XXXX-XXXX-XXXX-XXXX
// Returns: { valid: boolean, reason?: string }

import {
    getLicenceByKey,
    checkRateLimit,
    isRefunded,
    LICENSE_KEY_SHAPE,
} from '../lib/license-store.js';

export default async function handler(req, res) {
    // CORS headers
    const origin = req.headers.origin;
    const allowedOrigins = [
        'https://shape-keeper.vercel.app',
        'http://localhost:3000',
        'http://localhost:5173',
    ];
    const corsOrigin = allowedOrigins.includes(origin) ? origin : allowedOrigins[0];

    res.setHeader('Access-Control-Allow-Origin', corsOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Vary', 'Origin');

    if (req.method === 'OPTIONS') {
        return res.status(204).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ valid: false, reason: 'Method not allowed' });
    }

    // Rate limiting
    const forwarded =
        req.headers['x-forwarded-for']
            ?.split(',')
            .map((s) => s.trim())
            .filter(Boolean) || [];
    const ip =
        req.headers['x-real-ip']?.trim() ||
        forwarded[forwarded.length - 1] ||
        req.socket?.remoteAddress ||
        'unknown';
    const rateLimit = checkRateLimit(ip, 30, 60_000); // 30 req/min
    res.setHeader('X-RateLimit-Limit', '30');
    res.setHeader('X-RateLimit-Remaining', rateLimit.remaining.toString());
    res.setHeader('X-RateLimit-Reset', Math.ceil(rateLimit.resetAt / 1000).toString());
    if (!rateLimit.allowed) {
        return res
            .status(429)
            .json({ valid: false, reason: 'Too many requests. Try again later.', rateLimit });
    }

    let key = '';
    try {
        const contentType = req.headers['content-type'] || '';
        if (contentType.includes('application/json')) {
            key = req.body?.license_key?.trim() || '';
        } else {
            // Vercel parses form-urlencoded as object
            key = req.body?.license_key?.trim() || '';
        }
    } catch {
        return res.status(400).json({ valid: false, reason: 'Malformed request' });
    }

    if (!LICENSE_KEY_SHAPE.test(key)) {
        return res.status(400).json({ valid: false, reason: 'Enter the key from your receipt' });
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
