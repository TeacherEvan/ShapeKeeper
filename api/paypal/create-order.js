// Vercel Serverless Function: PayPal Create Order
// POST /api/paypal/create-order
// Body: { amount?: number, currency?: 'USD'|'ZAR', intent?: 'CAPTURE'|'AUTHORIZE' }
// Returns: { id: string, status: string, approveUrl: string }

import { checkRateLimit } from '../lib/license-store.js';

const PAYPAL_API = process.env.PAYPAL_API_URL || 'https://api-m.paypal.com'; // sandbox: api-m.sandbox.paypal.com
const PAYPAL_CLIENT_ID = process.env.PAYPAL_CLIENT_ID;
const PAYPAL_CLIENT_SECRET = process.env.PAYPAL_CLIENT_SECRET;

async function getAccessToken() {
  const auth = Buffer.from(`${PAYPAL_CLIENT_ID}:${PAYPAL_CLIENT_SECRET}`).toString('base64');
  const res = await fetch(`${PAYPAL_API}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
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
    'http://localhost:5173'
  ];
  const corsOrigin = allowedOrigins.includes(origin) ? origin : allowedOrigins[0];

  res.setHeader('Access-Control-Allow-Origin', corsOrigin);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Vary', 'Origin');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  // Rate limit
  const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || 'unknown';
  const rateLimit = checkRateLimit(ip, 10, 60_000);
  res.setHeader('X-RateLimit-Limit', '10');
  res.setHeader('X-RateLimit-Remaining', rateLimit.remaining.toString());
  if (!rateLimit.allowed) return res.status(429).json({ error: 'Too many requests' });

  if (!PAYPAL_CLIENT_ID || !PAYPAL_CLIENT_SECRET) {
    return res.status(503).json({ error: 'PayPal not configured' });
  }

  const amount = Number(req.body?.amount) || 1.00; // default $1
  const currency = req.body?.currency || 'USD';
  const intent = req.body?.intent || 'CAPTURE';

  try {
    const accessToken = await getAccessToken();

    const orderRes = await fetch(`${PAYPAL_API}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        intent,
        purchase_units: [{
          amount: { currency_code: currency, value: amount.toFixed(2) },
          description: 'ShapeKeeper tip — thank you!',
        }],
        application_context: {
          brand_name: 'ShapeKeeper',
          landing_page: 'NO_PREFERENCE',
          user_action: 'PAY_NOW',
          return_url: `${corsOrigin}/donate.html?paypal=success`,
          cancel_url: `${corsOrigin}/donate.html?paypal=cancel`,
        },
      }),
    });

    if (!orderRes.ok) {
      const err = await orderRes.json();
      throw new Error(`PayPal ${orderRes.status}: ${JSON.stringify(err)}`);
    }

    const order = await orderRes.json();
    const approveLink = order.links?.find(l => l.rel === 'approve')?.href;

    return res.status(200).json({
      id: order.id,
      status: order.status,
      approveUrl: approveLink,
    });
  } catch (err) {
    console.error('[paypal/create-order]', err);
    return res.status(502).json({ error: 'Could not create PayPal order', debug: err.message });
  }
}