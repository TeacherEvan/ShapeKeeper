// Vercel Serverless Function: PayPal Capture Order
// POST /api/paypal/capture-order
// Body: { orderID: string }
// Returns: { id: string, status: string, captureId: string, amount: { value, currency_code } }

import { checkRateLimit } from '../_lib/license-store.js';
import {
    applySecurityHeaders,
    applyCors,
    getClientIp,
    setRateLimitHeaders,
    resolvePaypalApiBase,
} from '../_lib/http-security.js';
import { logger } from '../_lib/logger.js';

async function getAccessToken(apiBase) {
    const clientId = process.env.PAYPAL_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const res = await fetch(`${apiBase}/v1/oauth2/token`, {
        method: 'POST',
        headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`PayPal auth ${res.status}`);
    const data = await res.json();
    if (!data?.access_token) throw new Error('PayPal auth missing token');
    return data.access_token;
}

export default async function handler(req, res) {
    applySecurityHeaders(res);
    const cors = applyCors(req, res, 'POST, OPTIONS');
    if (!cors.allowed) {
        return res.status(403).json({ error: 'Origin not allowed' });
    }

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    const ip = getClientIp(req);
    const rateLimit = checkRateLimit(ip, 10, 60_000, 'paypal-capture');
    setRateLimitHeaders(res, 10, rateLimit);
    if (!rateLimit.allowed) return res.status(429).json({ error: 'Too many requests' });

    if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET) {
        return res.status(503).json({ error: 'PayPal not configured' });
    }

    const rawOrderId = req.body?.orderID;
    const orderID = typeof rawOrderId === 'string' ? rawOrderId.trim() : '';
    if (!orderID || !/^[A-Z0-9]{10,32}$/i.test(orderID)) {
        return res.status(400).json({ error: 'Invalid or missing orderID' });
    }

    try {
        const apiBase = resolvePaypalApiBase();
        const accessToken = await getAccessToken(apiBase);

        const captureRes = await fetch(
            `${apiBase}/v2/checkout/orders/${encodeURIComponent(orderID)}/capture`,
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                redirect: 'error',
                signal: AbortSignal.timeout(10_000),
            }
        );

        if (!captureRes.ok) {
            await captureRes.text().catch(() => '');
            throw new Error(`PayPal capture ${captureRes.status}`);
        }

        const capture = await captureRes.json();
        const captureUnit = capture.purchase_units?.[0]?.payments?.captures?.[0];

        return res.status(200).json({
            id: capture.id,
            status: capture.status,
            captureId: captureUnit?.id,
            amount: captureUnit?.amount,
        });
    } catch (err) {
        logger.error('PayPal capture-order error', { error: err?.message });
        return res.status(502).json({ error: 'Could not capture PayPal order' });
    }
}
