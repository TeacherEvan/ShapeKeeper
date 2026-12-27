// Vercel Serverless Function: Paystack Payment Verification
// POST /api/paystack/verify
// Body: { reference: string }
// Returns: { ok: boolean, key?: string, created?: boolean, reason?: string, rateLimit?: object }

import {
    getReferenceStatus,
    mintLicence,
    markRefunded,
    markRevoked,
    revokeByReference,
    paymentMatchesOrder,
    checkRateLimit,
    persistBridge,
    getExpectedKobo,
    getExpectedCurrency,
} from '../_lib/license-store.js';
import { isForeignAppReference, isNonUnlockMetadata } from '../_lib/payment.js';
import {
    applySecurityHeaders,
    applyCors,
    getClientIp,
    setRateLimitHeaders,
} from '../_lib/http-security.js';
import { logger } from '../_lib/logger.js';

const PAYSTACK_API = 'https://api.paystack.co/transaction/verify/';
const ALLOWED_TIP_KOBO = new Set([1000, 2000, 5000, 10000, 20000]); // R10, R20, R50, R100, R200
const TIP_REF_RE = /^SKTIP-[A-Za-z0-9_-]{8,48}$/;

function hasUsablePaystackSecret(value) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    return Boolean(trimmed) && !/^\[?SENSITIVE\]?$/i.test(trimmed);
}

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

    const isTip = req.body?.kind === 'tip';
    const rawReference = req.body?.reference;
    const reference = typeof rawReference === 'string' ? rawReference.trim() : '';

    let tipAmountKobo = null;
    let expectedKobo = null;
    if (isTip) {
        if (!reference || !TIP_REF_RE.test(reference)) {
            return res.status(400).json({ ok: false, reason: 'Invalid tip payment reference' });
        }
        if (req.body?.amountKobo !== undefined && req.body?.amountKobo !== null) {
            tipAmountKobo = Number(req.body.amountKobo);
            if (!Number.isInteger(tipAmountKobo) || !ALLOWED_TIP_KOBO.has(tipAmountKobo)) {
                return res.status(400).json({ ok: false, reason: 'Invalid tip amount' });
            }
        }
    } else {
        expectedKobo = getExpectedKobo();
        if (expectedKobo === null) {
            return res.status(503).json({ ok: false, reason: 'Payments misconfigured' });
        }
        if (!reference || !/^[A-Za-z0-9_-]{6,64}$/.test(reference)) {
            return res.status(400).json({ ok: false, reason: 'Invalid payment reference' });
        }
        if (/^SKTIP-/i.test(reference)) {
            return res
                .status(400)
                .json({ ok: false, reason: 'Tip references cannot unlock levels' });
        }
        if (isForeignAppReference(reference)) {
            return res
                .status(400)
                .json({ ok: false, reason: 'Cross-app references cannot unlock ShapeKeeper' });
        }
    }

    const rawSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!hasUsablePaystackSecret(rawSecret)) {
        return res
            .status(503)
            .json({ ok: false, reason: 'Payments not configured - secret missing' });
    }
    const secret = rawSecret.trim();

    const bridgeUrlConfigured = Boolean(process.env.CONVEX_BRIDGE_URL?.trim());
    const bridgeTokenValid = (process.env.CONVEX_BRIDGE_TOKEN?.trim() || '').length >= 32;
    if (
        !isTip &&
        process.env.VERCEL_ENV === 'production' &&
        (!bridgeUrlConfigured || !bridgeTokenValid)
    ) {
        return res
            .status(503)
            .json({ ok: false, reason: 'Payments misconfigured - durable ledger unavailable' });
    }

    // Per-reference and global backstops run after shape/config checks so
    // malformed traffic cannot exhaust the shared Paystack budget.
    const refLimit = checkRateLimit(reference, 10, 60_000, 'paystack-verify-ref');
    if (!refLimit.allowed) {
        setRateLimitHeaders(res, 10, refLimit);
        return res.status(429).json({
            ok: false,
            reason: 'Too many requests. Try again later.',
            rateLimit: refLimit,
        });
    }
    const globalLimit = checkRateLimit('global', 120, 60_000, 'paystack-verify-global');
    if (!globalLimit.allowed) {
        setRateLimitHeaders(res, 120, globalLimit);
        return res.status(429).json({
            ok: false,
            reason: 'Too many requests. Try again later.',
            rateLimit: globalLimit,
        });
    }

    try {
        const response = await fetch(`${PAYSTACK_API}${encodeURIComponent(reference)}`, {
            headers: {
                Authorization: `Bearer ${secret}`,
                Accept: 'application/json',
                'User-Agent': 'Mozilla/5.0 (compatible; ShapeKeeper/1.0)',
            },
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

        if (isTip) {
            const matchedAmount =
                tipAmountKobo !== null
                    ? tipAmountKobo
                    : ALLOWED_TIP_KOBO.has(Number(data?.amount))
                      ? Number(data.amount)
                      : -1;
            if (
                matchedAmount < 0 ||
                !paymentMatchesOrder(data, matchedAmount, getExpectedCurrency(), reference)
            ) {
                return res
                    .status(402)
                    .json({ ok: false, reason: 'Tip payment did not match the selected amount.' });
            }
            return res.status(200).json({
                ok: true,
                tip: true,
                amountKobo: Number(data.amount),
                currency: getExpectedCurrency(),
                unlocked: false,
            });
        }

        if (
            isNonUnlockMetadata(data) ||
            !paymentMatchesOrder(data, expectedKobo, getExpectedCurrency(), reference)
        ) {
            return res.status(402).json({ ok: false, reason: 'Payment did not match the order' });
        }

        const amount = Number(data.amount);
        const localStatus = await getReferenceStatus(reference);
        if (localStatus === 'revoked' || localStatus === 'refunded') {
            const reason =
                localStatus === 'refunded'
                    ? 'This payment was refunded. Contact support.'
                    : 'This licence was revoked. Contact support.';
            return res.status(402).json({ ok: false, reason });
        }

        // Mirror into the Convex durable ledger BEFORE writing an active local
        // cache entry or answering the buyer, so a failed/revoked bridge verdict
        // never leaves an active record in KV/memory. Definitive 402/revoked/
        // refunded verdicts are never retried.
        const isInactiveVerdict = (b) =>
            b?.status === 402 || b?.licenceStatus === 'refunded' || b?.licenceStatus === 'revoked';
        const handleInactiveBridge = async (b) => {
            if (b?.licenceStatus === 'refunded' || /refund/i.test(b?.reason || '')) {
                await markRefunded(reference);
                await revokeByReference(reference);
                return res
                    .status(402)
                    .json({ ok: false, reason: 'This payment was refunded. Contact support.' });
            }
            await markRevoked(reference, 'revoked');
            return res
                .status(402)
                .json({ ok: false, reason: 'This licence was revoked. Contact support.' });
        };

        let bridge = await persistBridge(reference, amount);
        if (isInactiveVerdict(bridge)) {
            return await handleInactiveBridge(bridge);
        }
        if (!bridge?.bridged && bridgeUrlConfigured) {
            bridge = await persistBridge(reference, amount);
            if (isInactiveVerdict(bridge)) {
                return await handleInactiveBridge(bridge);
            }
        }
        if (!bridge?.bridged) {
            if (bridgeUrlConfigured) {
                logger.error('Bridge persist failed after retry', { reference, bridge });
                return res.status(502).json({
                    ok: false,
                    reference,
                    reason:
                        'Could not finalize licence sync. Your payment succeeded — retry or contact support with reference: ' +
                        reference,
                });
            }
            logger.warn('Bridge persist skipped/failed (no Convex bridge configured)', {
                reference,
                bridge,
            });
        }

        const minted = await mintLicence(reference, undefined, amount);
        if (minted.status === 'revoked' || minted.status === 'refunded') {
            const reason =
                minted.status === 'refunded'
                    ? 'This payment was refunded. Contact support.'
                    : 'This licence was revoked. Contact support.';
            return res.status(402).json({ ok: false, reason });
        }

        return res.status(200).json({ ok: true, key: minted.key, created: minted.created });
    } catch (err) {
        logger.error('Paystack verify error', { reference, error: err?.message });
        return res.status(502).json({ ok: false, reason: 'Could not reach Paystack. Try again.' });
    }
}
