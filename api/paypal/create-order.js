// Vercel Serverless Function: PayPal Create Order
// POST /api/paypal/create-order
// Body: { amount_usd: '1.00'|'3.00'|'5.00'|'10.00', reference_id?: string }
// (amount/currency/intent accepted as fallback aliases)
// Returns: { id, status, approve_url, approveUrl? } — the browser
// (scripts/donation-paypal.js) drives off `approve_url`.
//
// TIPS ONLY: donations never unlock anything; the amount is a whitelisted
// tip size, not an order total from the client. Uncaptured PayPal orders
// auto-void after ~3 days, so the return URL carries PayPal's ?token=
// (order id) and donate.html captures it via /api/paypal/capture-order.

import { checkRateLimit } from '../lib/license-store.js';

const PAYPAL_API = process.env.PAYPAL_API_URL || 'https://api-m.paypal.com'; // sandbox: api-m.sandbox.paypal.com

// Tip sizes the donate page offers, hard-pinned server-side. A blocked
// client value can never mint an arbitrary-amount order.
const ALLOWED_TIP_AMOUNTS = new Set(['1.00', '3.00', '5.00', '10.00']);
const DEFAULT_TIP = '3.00';

function normalizeTipAmount(raw) {
    // Accept "3", "3.0", "3.00" -> canonical two-decimal string.
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return DEFAULT_TIP;
    const fixed = value.toFixed(2);
    return ALLOWED_TIP_AMOUNTS.has(fixed) ? fixed : DEFAULT_TIP;
}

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

    const amount = normalizeTipAmount(req.body?.amount_usd ?? req.body?.amount);
    const referenceId = String(req.body?.reference_id ?? '').slice(0, 100) || undefined;

    try {
        const accessToken = await getAccessToken();

        // return_url gets PayPal's {token} substitution — that token is the order
        // id donate.html captures server-side on return. Without it an approved
        // tip would stay uncaptured and PayPal auto-voids it after ~3 days.
        const origin = corsOrigin || 'https://shape-keeper.vercel.app';

        const orderRes = await fetch(`${PAYPAL_API}/v2/checkout/orders`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            signal: AbortSignal.timeout(10_000),
            body: JSON.stringify({
                intent: 'CAPTURE',
                purchase_units: [
                    {
                        amount: { currency_code: 'USD', value: amount },
                        description:
                            'ShapeKeeper tip — thank you! Nothing is unlocked by donating.',
                        ...(referenceId ? { custom_id: referenceId } : {}),
                    },
                ],
                application_context: {
                    brand_name: 'ShapeKeeper',
                    landing_page: 'NO_PREFERENCE',
                    user_action: 'PAY_NOW',
                    return_url: `${origin}/donate.html?paypal=success`,
                    cancel_url: `${origin}/donate.html?paypal=cancel`,
                },
            }),
        });

        if (!orderRes.ok) {
            const err = await orderRes.json();
            throw new Error(`PayPal ${orderRes.status}: ${JSON.stringify(err)}`);
        }

        const order = await orderRes.json();
        const approveLink = order.links?.find((l) => l.rel === 'approve')?.href;

        return res.status(200).json({
            id: order.id,
            status: order.status,
            // The browser contract (scripts/donation-paypal.js) reads approve_url.
            approve_url: approveLink,
        });
    } catch (err) {
        console.error('[paypal/create-order]', err);
        return res.status(502).json({ error: 'Could not create PayPal order' });
    }
}
