// Vercel Serverless Function: Paystack Payment Verification
// POST /api/paystack/verify
// Body: { reference: string }
// Returns: { ok: boolean, key?: string, created?: boolean, reason?: string, rateLimit?: object }

import {
    mintLicence,
    paymentMatchesOrder,
    checkRateLimit,
    persistBridge,
    getExpectedKobo,
    getExpectedCurrency,
} from '../lib/license-store.js';
import {
    applySecurityHeaders,
    applyCors,
    getClientIp,
    setRateLimitHeaders,
} from '../lib/http-security.js';
import { logger } from '../lib/logger.js';

const PAYSTACK_API = 'https://api.paystack.co/transaction/verify/';

export default async function handler(req, res) {
    applySecurityHeaders(res);
    const cors = applyCors(req, res, 'POST, OPTIONS');
    if (!cors.allowed) {
        return res.status(403).json({ ok: false, reason: 'Origin not allowed' });
    }

    if (req.method === 'OPTIONS') {
        return res.status(204).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ ok: false, reason: 'Method not allowed' });
    }

    const ip = getClientIp(req);
    const rateLimit = checkRateLimit(ip, 20, 60_000, 'paystack-verify'); // 20 req/min
    setRateLimitHeaders(res, 20, rateLimit);
    if (!rateLimit.allowed) {
        return res
            .status(429)
            .json({ ok: false, reason: 'Too many requests. Try again later.', rateLimit });
    }

    const expectedKobo = getExpectedKobo();
    if (expectedKobo === null) {
        return res.status(503).json({ ok: false, reason: 'Payments misconfigured' });
    }

    const secret = process.env.PAYSTACK_SECRET_KEY;
    if (!secret) {
        return res
            .status(503)
            .json({ ok: false, reason: 'Payments not configured - secret missing' });
    }

    const rawReference = req.body?.reference;
    const reference = typeof rawReference === 'string' ? rawReference.trim() : '';
    if (!reference || !/^[A-Za-z0-9_-]{6,64}$/.test(reference)) {
        return res.status(400).json({ ok: false, reason: 'Invalid payment reference' });
    }

    try {
        const response = await fetch(`${PAYSTACK_API}${encodeURIComponent(reference)}`, {
            headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(10_000),
        });
        if (response.status === 400 || response.status === 404) {
            return res
                .status(402)
                .json({ ok: false, reason: 'Payment reference not found or incomplete.' });
        }
        if (!response.ok) throw new Error(`Paystack ${response.status}`);
        const payload = await response.json();
        const data = payload?.data;

        if (!paymentMatchesOrder(data, expectedKobo, getExpectedCurrency())) {
            return res.status(402).json({ ok: false, reason: 'Payment did not match the order' });
        }

        const amount = Number(data.amount);
        const minted = await mintLicence(reference, undefined, amount);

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
        const bridge = await persistBridge(reference, amount);
        if (!bridge.bridged) {
            logger.warn('Bridge persist failed (licence kept locally)', { reference, bridge });
        }

        return res.status(200).json({ ok: true, key: minted.key, created: minted.created });
    } catch (err) {
        logger.error('Paystack verify error', { reference, error: err?.message });
        return res.status(502).json({ ok: false, reason: 'Could not reach Paystack. Try again.' });
    }
}
