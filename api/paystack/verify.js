// Vercel Serverless Function: Paystack Payment Verification
// POST /api/paystack/verify
// Body: { reference: string }
// Returns: { ok: boolean, key?: string, created?: boolean, reason?: string, rateLimit?: object }

import {
    mintLicence,
    paymentMatchesOrder,
    checkRateLimit,
    persistBridge,
    EXPECTED_KOBO,
    EXPECTED_CURRENCY,
} from '../lib/license-store.js';
import { logger } from '../lib/logger.js';

const PAYSTACK_API = 'https://api.paystack.co/transaction/verify/';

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
        return res.status(405).json({ ok: false, reason: 'Method not allowed' });
    }

    // Rate limiting (prefer Vercel x-real-ip, fall back to rightmost forwarded hop)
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
    const rateLimit = checkRateLimit(ip, 20, 60_000); // 20 req/min
    res.setHeader('X-RateLimit-Limit', '20');
    res.setHeader('X-RateLimit-Remaining', rateLimit.remaining.toString());
    res.setHeader('X-RateLimit-Reset', Math.ceil(rateLimit.resetAt / 1000).toString());
    if (!rateLimit.allowed) {
        return res
            .status(429)
            .json({ ok: false, reason: 'Too many requests. Try again later.', rateLimit });
    }

    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
        return res
            .status(503)
            .json({ ok: false, reason: 'Payments not configured - secret missing' });
    }

    const reference = req.body?.reference?.trim();
    if (!reference || !/^[A-Za-z0-9_-]{6,64}$/.test(reference)) {
        return res.status(400).json({ ok: false, reason: 'Invalid payment reference' });
    }

    try {
        const response = await fetch(`${PAYSTACK_API}${encodeURIComponent(reference)}`, {
            headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
            signal: AbortSignal.timeout(10_000),
        });
        if (response.status === 400 || response.status === 404) {
            return res
                .status(402)
                .json({ ok: false, reason: 'Payment reference not found or incomplete.' });
        }
        if (!response.ok) throw new Error(`Paystack ${response.status}`);
        const data = (await response.json()).data;

        if (!paymentMatchesOrder(data, EXPECTED_KOBO, EXPECTED_CURRENCY)) {
            return res.status(402).json({ ok: false, reason: 'Payment did not match the order' });
        }

        const email = data.customer?.email;
        const amount = Number(data.amount);
        const minted = await mintLicence(reference, email, amount);

        if (minted.status === 'revoked' || minted.status === 'refunded') {
            const reason =
                minted.status === 'refunded'
                    ? 'This payment was refunded. Contact support.'
                    : 'This licence was revoked. Contact support.';
            return res.status(402).json({ ok: false, reason });
        }

        // Mirror into the Convex durable ledger BEFORE answering the buyer, so
        // the licence exists server-side even if this instance evaporates a
        // millisecond later. A bridge failure is logged, never surfaced to the
        // buyer (the locally minted key remains valid).
        const bridge = await persistBridge(reference, amount, email || undefined);
        if (!bridge.bridged) {
            logger.warn('Bridge persist failed (licence kept locally)', { reference, bridge });
        }

        return res.status(200).json({ ok: true, key: minted.key, created: minted.created });
    } catch (err) {
        console.error('[paystack/verify] Error:', err.message, err.stack);
        return res.status(502).json({ ok: false, reason: 'Could not reach Paystack. Try again.' });
    }
}
