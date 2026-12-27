// Vercel Serverless Function: Paystack Webhook
// POST /api/paystack/webhook
// Handles: charge.success, charge.refunded
//
// Signature rule (Paystack): x-paystack-signature = HMAC-SHA512(raw request
// body, secret key) as 128 lowercase hex chars. It is NOT a plain digest of
// the parsed body — re-serialising JSON changes bytes, which made this
// handler reject every legitimate Paystack event. So this function disables
// Vercel's body parser, reads the raw stream, verifies HMAC over those exact
// bytes with a timing-safe compare, and only then parses the JSON.

import {
    markRefunded,
    revokeByReference,
    isRefunded,
    persistBridgeRevoke,
} from '../_lib/license-store.js';
import { applySecurityHeaders } from '../_lib/http-security.js';
import {
    logger,
    alertSignatureFailure,
    alertRefundedCharge,
    alertUnhandledEvent,
    alertWebhookError,
} from '../_lib/logger.js';

// Vercel Node serverless: disable automatic body parsing so we can hash the
// exact bytes Paystack signed. With bodyParser true, req.body is a re-arsed
// object whose JSON.stringify() output is NOT guaranteed to match raw bytes.
export const config = { api: { bodyParser: false } };

const MAX_WEBHOOK_BODY_BYTES = 256 * 1024;

const HEX_128 = /^[0-9a-f]{128}$/i;
const REF_SHAPE = /^[A-Za-z0-9_-]{6,64}$/;
const TIP_REF_PREFIX = /^SKTIP-/i;
const FOREIGN_REF_PREFIX = /^kp-/i;

function extractWebhookReference(eventType, data) {
    if (!data || typeof data !== 'object') return '';
    const nested =
        data.transaction && typeof data.transaction === 'object' ? data.transaction.reference : '';
    if (eventType === 'refund.processed' || eventType === 'refund.success') {
        return data.transaction_reference || nested || data.reference || '';
    }
    if (typeof eventType === 'string' && eventType.startsWith('charge.dispute.')) {
        return nested || data.transaction_reference || data.reference || '';
    }
    return data.reference || nested || '';
}

function hasUsablePaystackSecret(value) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    return Boolean(trimmed) && !/^\[?SENSITIVE\]?$/i.test(trimmed);
}

/** Constant-time compare once both sides are known-good 128-char hex. */
function timingSafeHexEqual(a, b) {
    let diff = a.length ^ b.length;
    const maxLen = Math.max(a.length, b.length);
    for (let i = 0; i < maxLen; i++) {
        diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
    }
    return diff === 0;
}

async function readRawBody(req) {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
        total += chunk.length;
        if (total > MAX_WEBHOOK_BODY_BYTES) return null;
        chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
}

async function hmacSha512Hex(secret, message) {
    const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-512' },
        false,
        ['sign']
    );
    const sigBytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
    return Array.from(new Uint8Array(sigBytes))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

export default async function handler(req, res) {
    if (typeof res.setHeader === 'function') applySecurityHeaders(res);
    const requestId = req.headers['x-vercel-invocation-id'] || req.headers['x-request-id'];

    if (req.method !== 'POST') {
        logger.warn('Method not allowed', { method: req.method, requestId });
        return res.status(405).json({ error: 'Method not allowed' });
    }

    const rawSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!hasUsablePaystackSecret(rawSecret)) {
        logger.error('Webhook not configured: PAYSTACK_SECRET_KEY missing', { requestId });
        return res.status(503).json({ error: 'Webhook not configured' });
    }
    const secret = rawSecret.trim();

    // Raw body BEFORE any signature work: both the HMAC and the JSON must
    // come from the bytes Paystack actually sent.
    let raw = null;
    try {
        raw = await readRawBody(req);
    } catch (err) {
        logger.error('Could not read webhook body', { requestId, err: err?.message });
        return res.status(400).json({ error: 'Could not read body' });
    }
    if (raw === null) {
        return res.status(413).json({ error: 'Payload too large' });
    }

    // Verify signature: Paystack signs HMAC-SHA512 over the raw body.
    const signature = req.headers['x-paystack-signature'];
    if (!signature || typeof signature !== 'string' || !HEX_128.test(signature)) {
        // Cap untrusted input before the constant-time loop: a huge header
        // must not inflate compare cost, and a non-hex signature can never
        // match the 128-hex output anyway.
        alertSignatureFailure({
            requestId,
            hasSignature: !!signature,
            signatureLength: signature ? signature.length : 0,
        });
        return res.status(401).json({ error: 'Invalid signature' });
    }

    const expectedSignature = await hmacSha512Hex(secret, raw);
    if (!timingSafeHexEqual(signature.toLowerCase(), expectedSignature)) {
        alertSignatureFailure({ requestId, hasSignature: true, signatureMatch: false });
        return res.status(401).json({ error: 'Invalid signature' });
    }

    let event = null;
    try {
        event = JSON.parse(raw);
    } catch {
        return res.status(400).json({ error: 'Malformed JSON' });
    }

    const eventType = event?.event;
    const data = event?.data;

    if (!eventType || !data) {
        logger.warn('Invalid payload', { requestId, hasEvent: !!eventType, hasData: !!data });
        return res.status(400).json({ error: 'Invalid payload' });
    }

    logger.info('Paystack webhook received', {
        requestId,
        event: eventType,
        reference: data.reference,
    });

    try {
        const rawRef = extractWebhookReference(eventType, data);
        const reference =
            typeof rawRef === 'string' && REF_SHAPE.test(rawRef.trim()) ? rawRef.trim() : '';

        if (reference && FOREIGN_REF_PREFIX.test(reference)) {
            logger.info('Cross-app reference ignored', { requestId, event: eventType, reference });
            return res.status(200).json({ received: true });
        }

        switch (eventType) {
            case 'charge.success': {
                const refunded = reference ? await isRefunded(reference) : false;
                logger.info('charge.success processed', {
                    requestId,
                    reference: reference || undefined,
                    previouslyRefunded: !!refunded,
                });
                break;
            }

            case 'charge.refunded':
            case 'refund.processed':
            case 'refund.success':
            case 'charge.dispute.create':
            case 'charge.dispute.resolve': {
                if (
                    eventType === 'charge.dispute.resolve' &&
                    String(data?.resolution || '')
                        .trim()
                        .toLowerCase() === 'declined'
                ) {
                    logger.info('Dispute resolved in merchant favour (no revocation)', {
                        requestId,
                        event: eventType,
                        reference: reference || undefined,
                    });
                    break;
                }
                // Voluntary tips never mint licences, so tip refunds must not write
                // licence tombstones or trigger bridge revokes.
                if (reference && TIP_REF_PREFIX.test(reference)) {
                    logger.info('Voluntary tip refund acknowledged (no licence to revoke)', {
                        requestId,
                        event: eventType,
                        reference,
                    });
                    break;
                }
                // Tombstone FIRST (an out-of-order late charge.success must
                // not mint active licences for refunded money), then revoke
                // the licence record itself so /license/validate rejects it.
                if (reference) {
                    await markRefunded(reference);
                    await revokeByReference(reference);
                    const bridgeUrlConfigured = Boolean(process.env.CONVEX_BRIDGE_URL?.trim());
                    const bridgeTokenValid =
                        (process.env.CONVEX_BRIDGE_TOKEN?.trim() || '').length >= 32;
                    if (
                        process.env.VERCEL_ENV === 'production' &&
                        (!bridgeUrlConfigured || !bridgeTokenValid)
                    ) {
                        logger.error(
                            'Durable revoke bridge not configured in production — returning 503 for Paystack retry',
                            { requestId, reference }
                        );
                        return res.status(503).json({
                            received: false,
                            error: 'Durable revoke bridge not configured',
                        });
                    }
                    const bridge = await persistBridgeRevoke(reference);
                    if (bridgeUrlConfigured && !bridge?.bridged) {
                        logger.error('Bridge revoke failed — returning 502 for Paystack retry', {
                            requestId,
                            reference,
                            bridge,
                        });
                        return res
                            .status(502)
                            .json({ received: false, error: 'Durable revoke bridge unavailable' });
                    }
                    if (!bridge?.bridged) {
                        logger.warn('Bridge revoke skipped (no Convex bridge configured)', {
                            reference,
                            bridge,
                        });
                    }
                    alertRefundedCharge(reference, { requestId, event: eventType });
                }
                break;
            }

            case 'refund.pending':
            case 'refund.processing':
                // Intermediate refund lifecycle events — log for reconciliation.
                logger.info('Refund lifecycle event', {
                    requestId,
                    event: eventType,
                    reference: reference || undefined,
                });
                break;

            case 'transfer.success':
            case 'transfer.failed':
            case 'transfer.reversed':
                // Payout events - log for reconciliation
                logger.info('Transfer event', { requestId, event: eventType });
                break;

            default:
                alertUnhandledEvent(eventType, { requestId });
        }

        // Always return 200 to acknowledge receipt (Paystack requirement)
        return res.status(200).json({ received: true });
    } catch (err) {
        alertWebhookError(err, { requestId, event: eventType });
        return res.status(500).json({ received: false, error: 'Internal processing error' });
    }
}
