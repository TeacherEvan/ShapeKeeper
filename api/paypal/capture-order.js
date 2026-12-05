// Vercel Serverless Function: PayPal Capture Order
// POST /api/paypal/capture-order
// Body: { orderID: string }
// Returns: { id: string, status: string, captureId: string, amount: { value, currency_code } }

import { checkRateLimit } from '../lib/license-store.js';

const PAYPAL_API = process.env.PAYPAL_API_URL || 'https://api-m.paypal.com';

async function getAccessToken() {
    const clientId = process.env.PAYPAL_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const res = await fetch(`${PAYPAL_API}/v1/oauth2/token`, {
        method: 'POST',
        headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
        signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`PayPal auth ${res.status}`);
    const data = await res.json();
    return data.access_token;
}

export default async function handler(req, res) {
    // CORS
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

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

    // Rate limit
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
    const rateLimit = checkRateLimit(ip, 10, 60_000);
    res.setHeader('X-RateLimit-Limit', '10');
    res.setHeader('X-RateLimit-Remaining', rateLimit.remaining.toString());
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
        const accessToken = await getAccessToken();

        const captureRes = await fetch(
            `${PAYPAL_API}/v2/checkout/orders/${encodeURIComponent(orderID)}/capture`,
            {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                signal: AbortSignal.timeout(10_000),
            }
        );

        if (!captureRes.ok) {
            const err = await captureRes.json();
            throw new Error(`PayPal capture ${captureRes.status}: ${JSON.stringify(err)}`);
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
        console.error('[paypal/capture-order]', err);
        return res.status(502).json({ error: 'Could not capture PayPal order' });
    }
}
