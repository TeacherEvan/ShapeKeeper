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

import { checkRateLimit } from '../_lib/license-store.js';
import {
    applySecurityHeaders,
    applyCors,
    getClientIp,
    setRateLimitHeaders,
    resolvePaypalApiBase,
    resolveSiteOrigin,
} from '../_lib/http-security.js';
import { logger } from '../_lib/logger.js';

// Tip sizes the donate page offers, hard-pinned server-side. A blocked
// client value can never mint an arbitrary-amount order.
const ALLOWED_TIP_AMOUNTS = new Set(['1.00', '3.00', '5.00', '10.00']);
const DEFAULT_TIP = '3.00';
const REF_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

function isSafePaypalApproveUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl) return false;
    try {
        const parsed = new URL(rawUrl);
        return (
            parsed.protocol === 'https:' &&
            parsed.username === '' &&
            parsed.password === '' &&
            /(^|\.)paypal\.com$/i.test(parsed.hostname)
        );
    } catch {
        return false;
    }
}

function normalizeTipAmount(raw) {
    // Accept "3", "3.0", "3.00" -> canonical two-decimal string.
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) return DEFAULT_TIP;
    const fixed = value.toFixed(2);
    return ALLOWED_TIP_AMOUNTS.has(fixed) ? fixed : DEFAULT_TIP;
}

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
    const rateLimit = checkRateLimit(ip, 10, 60_000, 'paypal-create');
    setRateLimitHeaders(res, 10, rateLimit);
    if (!rateLimit.allowed) return res.status(429).json({ error: 'Too many requests' });

    if (!process.env.PAYPAL_CLIENT_ID || !process.env.PAYPAL_CLIENT_SECRET) {
        return res.status(503).json({ error: 'PayPal not configured' });
    }

    const amount = normalizeTipAmount(req.body?.amount_usd ?? req.body?.amount);
    const rawRef = typeof req.body?.reference_id === 'string' ? req.body.reference_id.trim() : '';
    const referenceId = REF_ID_RE.test(rawRef) ? rawRef : undefined;

    try {
        const apiBase = resolvePaypalApiBase();
        const accessToken = await getAccessToken(apiBase);

        // return_url gets PayPal's ?token= order id — donate.html captures it
        // server-side on return. Without capture an approved tip auto-voids after ~3 days.
        const siteOrigin = resolveSiteOrigin(cors.origin);

        const orderRes = await fetch(`${apiBase}/v2/checkout/orders`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                Accept: 'application/json',
            },
            redirect: 'error',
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
                    return_url: `${siteOrigin}/donate.html?paypal=success`,
                    cancel_url: `${siteOrigin}/donate.html?paypal=cancel`,
                },
            }),
        });

        if (!orderRes.ok) {
            await orderRes.text().catch(() => '');
            throw new Error(`PayPal ${orderRes.status}`);
        }

        const order = await orderRes.json();
        const approveLink = order.links?.find((l) => l.rel === 'approve')?.href;
        if (!isSafePaypalApproveUrl(approveLink)) {
            throw new Error('Invalid PayPal approve URL');
        }

        return res.status(200).json({
            id: order.id,
            status: order.status,
            // The browser contract (scripts/donation-paypal.js) reads approve_url.
            approve_url: approveLink,
        });
    } catch (err) {
        logger.error('PayPal create-order error', { error: err?.message });
        return res.status(502).json({ error: 'Could not create PayPal order' });
    }
}
