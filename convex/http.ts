import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { internal } from './_generated/api';
import { isAllowedOrigin, paymentMatchesOrder, timingSafeHexEqual } from './paystackAuth';
import { handleLemonSqueezyEvent } from './utils/relay';
import { handleOzowEvent } from './utils/ozowRelay';
import { handlePayPalEvent } from './utils/paypalRelay';

/**
 * Public HTTP surface for Paystack unlock licences.
 *
 *  POST /license/validate  — game gate: form `license_key=<key>` -> {valid}
 *  POST /paystack/verify   — checkout page: JSON {reference} -> {key}
 *  POST /paystack/webhook  — Paystack: charge.success / charge.refunded
 *
 * The Paystack secret key is read from the Convex deployment env, never from
 * the browser and never from this repo. Set it with:
 *   npx convex env set PAYSTACK_SECRET_KEY sk_live_...
 *   npx convex env set PAYSTACK_AMOUNT_KOBO 1800
 */

// Convex runs actions on Node; read env via globalThis so no @types/node is needed.
const env = (globalThis as any).process?.env ?? {};
const SECRET = () => env.PAYSTACK_SECRET_KEY ?? '';
const EXPECTED_KOBO = (): number | null => {
    const raw = env.PAYSTACK_AMOUNT_KOBO;
    if (raw === undefined || raw === null || String(raw).trim() === '') return 1800;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};
const MAX_VERIFY_BODY_BYTES = 4096;
const MAX_WEBHOOK_BODY_BYTES = 65536;

/**
 * Public endpoints have no authenticated caller, so bucket on a field read
 * from the parsed request body rather than on proxy headers, which any HTTP
 * client can spoof and rotate to escape a bucket. Missing values all land in
 * one fixed fallback bucket instead of minting a fresh key per request.
 */
async function publicRateLimitKey(value: unknown): Promise<string> {
    const raw = typeof value === 'string' && value.trim() ? value.trim() : 'pubkey:anonymous';
    return sha256Hex(raw);
}

/**
 * Consume both the per-key bucket and a caller-independent global bucket.
 * The global bucket is the real backstop: because these endpoints have no
 * authenticated caller, a hostile client can rotate `reference` /
 * `license_key` to escape any identity-derived bucket, but it cannot rotate
 * away from the shared cap on total Paystack fetches / licence lookups.
 */
async function consumePublicRateLimits(
    ctx: any,
    action: 'httpVerifyPayment' | 'httpValidateLicense',
    value: string,
    origin: string,
    body: Record<string, unknown>
): Promise<Response | null> {
    if (typeof ctx.runMutation !== 'function') return null;
    const checks = [
        { action, key: await publicRateLimitKey(value) },
        { action: `${action}Global`, key: 'global' },
    ];
    for (const check of checks) {
        const rl = (await ctx.runMutation(internal.licences.consumeHttpRateLimit, check)) as {
            allowed: boolean;
            resetMs?: number;
        } | null;
        if (rl && !rl.allowed) {
            const retryAfter = String(Math.max(1, Math.ceil((rl.resetMs ?? 60000) / 1000)));
            return new Response(JSON.stringify({ ...body, reason: 'Too many requests' }), {
                status: 429,
                headers: {
                    'Content-Type': 'application/json',
                    'Retry-After': retryAfter,
                    ...cors(origin),
                },
            });
        }
    }
    return null;
}
// Amount alone is not enough: 1800 kobo and 1800 subunits of a cheaper currency
// are very different prices. Both server paths must check the currency too.
const EXPECTED_CURRENCY = () => String(env.PAYSTACK_CURRENCY || 'ZAR').toUpperCase();
const PAYSTACK_API = 'https://api.paystack.co/transaction/verify/';

function allowedOrigin(request: Request): string | null {
    const origin = request.headers.get('origin');
    // Missing/unknown Origin is denied; never fall back to a wildcard.
    return isAllowedOrigin(origin) ? origin : null;
}

function cors(origin: string | null): Record<string, string> {
    return {
        // Denied requests get no ACAO header at all — never a wildcard and
        // never an unrelated allowlisted origin.
        ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, x-paystack-signature',
        Vary: 'Origin',
    };
}

function json(body: unknown, status: number, origin: string | null): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...cors(origin) },
    });
}

async function sha256Hex(text: string): Promise<string> {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const LICENSE_KEY_SHAPE = /^SK-[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/;
function makeKey(): string {
    const random = new Uint32Array(16);
    crypto.getRandomValues(random);
    let raw = '';
    for (const n of random) raw += KEY_ALPHABET[n % KEY_ALPHABET.length];
    const groups = [raw.slice(0, 4), raw.slice(4, 8), raw.slice(8, 12), raw.slice(12, 16)];
    return `SK-${groups.join('-')}`;
}

/** Mint once per Paystack reference; safe to call from both verify and webhook. */
async function mintLicence(
    ctx: any,
    reference: string,
    email: string | undefined,
    amountKobo: number
): Promise<{ key: string; created: boolean; status: 'active' | 'revoked' | 'refunded' }> {
    if (await ctx.runQuery(internal.licences.isRefunded, { reference })) {
        return { key: '', created: false, status: 'refunded' };
    }
    const existing = await ctx.runQuery(internal.licences.getByReference, { reference });
    if (existing) {
        if (existing.status === 'revoked') {
            return { key: '', created: false, status: 'revoked' };
        }
        return { key: '', created: false, status: 'active' };
    }

    const key = makeKey();
    const keyHash = await sha256Hex(key);
    // The mutation is the idempotency authority. Return ITS stored values, not
    // our locally generated key: two concurrent verifies can both pass the
    // read above, but only the first key is persisted by `issue`.
    const r = (await ctx.runMutation(internal.licences.issue, {
        keyHash,
        reference,
        amountKobo,
    })) as { refunded?: boolean; key?: string; created?: boolean; status?: 'active' | 'revoked' };
    if (r.refunded) return { key: '', created: false, status: 'refunded' as const };
    return {
        key: r.key ?? '',
        created: r.created ?? false,
        status: r.status === 'revoked' ? ('revoked' as const) : ('active' as const),
    };
}

/* -------------------------------------------------------------------------- */
/* POST /license/validate — called by UnlockGate.js                            */
/* -------------------------------------------------------------------------- */
export async function validateLicenseHandler(ctx: any, request: Request): Promise<Response> {
    const origin = allowedOrigin(request);
    if (!origin) return json({ valid: false, reason: 'Origin not allowed' }, 403, null);

    // Read and cap the body before consuming a rate-limit token so the bucket
    // key can come from the parsed license_key, not from spoofable headers.
    let key = '';
    try {
        const body = await request.text();
        if (body.length > MAX_VERIFY_BODY_BYTES) {
            return json({ valid: false, reason: 'Request too large' }, 413, origin);
        }
        const contentType = request.headers.get('content-type') ?? '';
        if (contentType.includes('application/json')) {
            const parsed = JSON.parse(body);
            key = typeof parsed.license_key === 'string' ? parsed.license_key.trim() : '';
        } else {
            key = new URLSearchParams(body).get('license_key')?.trim() ?? '';
        }
    } catch {
        return json({ valid: false, reason: 'Malformed request' }, 400, origin);
    }

    // Reject structurally invalid input BEFORE consuming rate-limit quota,
    // so a flood of junk cannot exhaust the shared backstop for real users.
    // makeKey() emits SK-XXXX-XXXX-XXXX-XXXX over KEY_ALPHABET; anything else
    // is junk and must never spend the shared httpValidateLicenseGlobal bucket.
    if (!LICENSE_KEY_SHAPE.test(key)) {
        return json({ valid: false, reason: 'Enter the key from your receipt' }, 400, origin);
    }

    const limited = await consumePublicRateLimits(
        ctx,
        'httpValidateLicense',
        key,
        origin,
        { valid: false }
    );
    if (limited) return limited;

    const result = await ctx.runQuery(internal.licences.getByHash, {
        keyHash: await sha256Hex(key),
    });
    return json(result, 200, origin);
}
const validateLicense = httpAction(validateLicenseHandler);

/* -------------------------------------------------------------------------- */
/* POST /paystack/verify — checkout page after Paystack redirects back          */
/* -------------------------------------------------------------------------- */
export async function verifyPaymentHandler(ctx: any, request: Request): Promise<Response> {
    const origin = allowedOrigin(request);
    if (!origin) return json({ ok: false, reason: 'Origin not allowed' }, 403, null);

    // Parse and size-cap first: the rate-limit bucket is keyed by the parsed
    // reference, never by caller-controlled proxy headers.
    let reference = '';
    try {
        const rawBody = await request.text();
        if (rawBody.length > MAX_VERIFY_BODY_BYTES) {
            return json({ ok: false, reason: 'Request too large' }, 413, origin);
        }
        const body = JSON.parse(rawBody);
        reference = typeof body.reference === 'string' ? body.reference.trim() : '';
    } catch {
        return json({ ok: false, reason: 'Malformed request' }, 400, origin);
    }

    // Validate shape first: junk requests must not spend the shared quota.
    if (!reference || !/^[A-Za-z0-9_-]{6,64}$/.test(reference)) {
        return json({ ok: false, reason: 'Invalid payment reference' }, 400, origin);
    }

    const limited = await consumePublicRateLimits(
        ctx,
        'httpVerifyPayment',
        reference,
        origin,
        { ok: false }
    );
    if (limited) return limited;

    const expectedKobo = EXPECTED_KOBO();
    if (expectedKobo === null) {
        return json({ ok: false, reason: 'Payments misconfigured' }, 503, origin);
    }

    const secret = SECRET();
    if (!secret) {
        return json({ ok: false, reason: 'Payments are not configured yet' }, 503, origin);
    }

    let data: any;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
        const response = await fetch(`${PAYSTACK_API}${encodeURIComponent(reference)}`, {
            headers: { Authorization: `Bearer ${secret}`, Accept: 'application/json' },
            signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Paystack ${response.status}`);
        data = (await response.json()).data;
    } catch {
        return json({ ok: false, reason: 'Could not reach Paystack. Try again.' }, 502, origin);
    } finally {
        clearTimeout(timeout);
    }

    // Never trust the browser: status, amount AND currency come from Paystack's API.
    if (!paymentMatchesOrder(data, expectedKobo, EXPECTED_CURRENCY())) {
        return json({ ok: false, reason: 'Payment did not match the order' }, 402, origin);
    }

    const minted = await mintLicence(
        ctx,
        reference,
        typeof data.customer?.email === 'string' ? data.customer.email : undefined,
        Number(data.amount)
    );
    if (minted.status === 'revoked' || minted.status === 'refunded') {
        const reason =
            minted.status === 'refunded'
                ? 'This payment was refunded. Contact support.'
                : 'This licence was revoked. Contact support.';
        return json({ ok: false, reason }, 402, origin);
    }
    return json({ ok: true, key: minted.key, created: minted.created }, 200, origin);
}
const verifyPayment = httpAction(verifyPaymentHandler);

/* -------------------------------------------------------------------------- */
/* POST /paystack/webhook — authoritative refund + success relay               */
/* -------------------------------------------------------------------------- */
export async function paystackWebhookHandler(ctx: any, request: Request): Promise<Response> {
    const contentLength = Number(request.headers.get('content-length') ?? '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_BODY_BYTES) {
        return new Response('Payload too large', { status: 413 });
    }
    const raw = await request.text();
    if (raw.length > MAX_WEBHOOK_BODY_BYTES) {
        return new Response('Payload too large', { status: 413 });
    }
    const secret = SECRET();
    const signature = request.headers.get('x-paystack-signature') ?? '';

    if (!secret || !signature) {
        return new Response('Missing signature', { status: 401 });
    }
    // HMAC-SHA512 hex is exactly 128 chars. Cap untrusted input before the
    // constant-time loop so its cost cannot be inflated by a huge header.
    if (!/^[0-9a-f]{128}$/i.test(signature)) {
        return new Response('Invalid signature', { status: 401 });
    }

    // Paystack signs the RAW body with HMAC-SHA512.
    const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-512' },
        false,
        ['sign']
    );
    const sigBytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw));
    const expected = Array.from(new Uint8Array(sigBytes))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    if (!timingSafeHexEqual(expected, signature.toLowerCase())) {
        return new Response('Invalid signature', { status: 401 });
    }

    let event: any;
    try {
        event = JSON.parse(raw);
    } catch {
        return new Response('Malformed JSON', { status: 400 });
    }

    const data = event?.data;
    const reference = data?.reference;
    if (typeof reference !== 'string') {
        return new Response('ok', { status: 200 });
    }

    const expectedKobo = EXPECTED_KOBO();
    if (
        event.event === 'charge.success' &&
        expectedKobo !== null &&
        paymentMatchesOrder(data, expectedKobo, EXPECTED_CURRENCY())
    ) {
        await mintLicence(
            ctx,
            reference,
            typeof data.customer?.email === 'string' ? data.customer.email : undefined,
            Number(data.amount)
        );
    } else if (event.event === 'charge.refunded') {
        // Tombstone first: a refund can arrive before the licence exists.
        await ctx.runMutation(internal.licences.markRefunded, { reference });
        await ctx.runMutation(internal.licences.revokeByReference, { reference });
    }

    return new Response('ok', { status: 200 });
}
const paystackWebhook = httpAction(paystackWebhookHandler);

/* -------------------------------------------------------------------------- */
/* POST /csp-report — CSP violation reporting endpoint                       */
/* -------------------------------------------------------------------------- */
export async function cspReportHandler(_ctx: any, request: Request): Promise<Response> {
    if (request.method !== 'POST') {
        return new Response('Method Not Allowed', { status: 405 });
    }
    try {
        const report = await request.json();
        // Log CSP violation to console (visible in Convex dashboard logs)
        // In production, could also write to a dedicated cspReports table for alerting
        console.log('[CSP Violation]', JSON.stringify(report, null, 2));
    } catch (e) {
        console.error('[CSP Report Parse Error]', e);
    }
    return new Response(null, { status: 204 });
}
const cspReport = httpAction(cspReportHandler);

/* -------------------------------------------------------------------------- */
/* Lemon Squeezy fulfilment relay                                             */
/* -------------------------------------------------------------------------- */

/**
 * Resolve the licence key for an order.
 *
 * Primary path: Lemon Squeezy puts `license_key` in the order attributes for
 * products that generate licence keys. Fallback: the API key, when one is
 * configured. If neither yields a key, the purchase is still recorded so the
 * order is visible, but it cannot be linked to an entitlement — and refunds
 * for that order are reported as unlinked rather than silently ignored.
 */
async function resolveLicenseKeyForOrder(orderId: string, payloadKey: string): Promise<string> {
    if (payloadKey) return payloadKey;

    const apiKey = process.env.LEMONSQUEEZY_API_KEY;
    if (!apiKey || !orderId) return '';

    try {
        const response = await fetch(
            `https://api.lemonsqueezy.com/v1/license-keys?filter[order_id]=${encodeURIComponent(orderId)}`,
            {
                headers: {
                    Accept: 'application/vnd.api+json',
                    Authorization: `Bearer ${apiKey}`,
                },
            }
        );
        if (!response.ok) return '';
        const body: any = await response.json();
        const keys = Array.isArray(body?.data) ? body.data : [];
        return String(keys[0]?.attributes?.key ?? '');
    } catch {
        return '';
    }
}

/* -------------------------------------------------------------------------- */
/* HTTP router with all routes                                                 */
/* -------------------------------------------------------------------------- */

const http = httpRouter();

/* Paystack routes */
http.route({ path: '/license/validate', method: 'POST', handler: validateLicense });
http.route({ path: '/license/validate', method: 'OPTIONS', handler: httpAction(async (_ctx, req) =>
    new Response(null, { status: 204, headers: cors(allowedOrigin(req)) })) });
http.route({ path: '/paystack/verify', method: 'POST', handler: verifyPayment });
http.route({ path: '/paystack/verify', method: 'OPTIONS', handler: httpAction(async (_ctx, req) =>
    new Response(null, { status: 204, headers: cors(allowedOrigin(req)) })) });
http.route({ path: '/paystack/webhook', method: 'POST', handler: paystackWebhook });
http.route({ path: '/csp-report', method: 'POST', handler: cspReport });

/* Lemon Squeezy routes */
http.route({
    path: '/lemonsqueezy/webhook',
    method: 'POST',
    handler: httpAction(async ({ runMutation }, request) => {
        const raw = await request.text();
        const result = await handleLemonSqueezyEvent({
            raw,
            signature: request.headers.get('X-Signature'),
            secret: process.env.LEMONSQUEEZY_WEBHOOK_SECRET,
            storeId: process.env.LEMONSQUEEZY_STORE_ID,
            resolveLicenseKey: resolveLicenseKeyForOrder,
            recordPurchase: (args) =>
                runMutation(internal.purchases.recordPurchase, args),
            refundPurchase: (args) => runMutation(internal.purchases.refundPurchase, args),
        });
        return new Response(JSON.stringify(result.body), { status: result.status });
    }),
});

/**
 * A cheap liveness probe for the desk that has to confirm the endpoint is
 * alive before pointing a webhook at it. It reports WHETHER each secret is
 * configured and never the value — nor the store id or product ids, which are
 * no business of an anonymous caller.
 */
http.route({
    path: '/lemonsqueezy/health',
    method: 'GET',
    handler: httpAction(async () => {
        return new Response(
            JSON.stringify({
                ok: true,
                secretConfigured: Boolean(process.env.LEMONSQUEEZY_WEBHOOK_SECRET),
                apiKeyConfigured: Boolean(process.env.LEMONSQUEEZY_API_KEY),
                productsConfigured: Boolean(process.env.LEMONSQUEEZY_PRODUCT_IDS),
            }),
            { status: 200 },
        );
    }),
});

/* Ozow Instant EFT webhook endpoint. */
http.route({
    path: '/ozow/webhook',
    method: 'POST',
    handler: httpAction(async ({ runMutation }, request) => {
        const raw = await request.text();
        const payload = JSON.parse(raw);
        const result = await handleOzowEvent({
            raw,
            hash: payload.Hash ?? null,
            privateKey: process.env.OZOW_PRIVATE_KEY,
            siteCode: process.env.OZOW_SITE_CODE,
            updatePayment: (args) =>
                runMutation(internal.ozowPayments.updateOzowPaymentStatus, args),
        });
        return new Response(JSON.stringify(result.body), { status: result.status });
    }),
});

/* Ozow webhook health probe. */
http.route({
    path: '/ozow/health',
    method: 'GET',
    handler: httpAction(async () => {
        return new Response(
            JSON.stringify({
                ok: true,
                privateKeyConfigured: Boolean(process.env.OZOW_PRIVATE_KEY),
                siteCodeConfigured: Boolean(process.env.OZOW_SITE_CODE),
            }),
            { status: 200 },
        );
    }),
});

/* PayPal Orders v2 webhook endpoint. */
http.route({
    path: '/paypal/webhook',
    method: 'POST',
    handler: httpAction(async ({ runMutation }, request) => {
        const raw = await request.text();
        const headers: Record<string, string> = {};
        request.headers.forEach((value, key) => {
            headers[key] = value;
        });
        const result = await handlePayPalEvent({
            raw,
            headers,
            clientId: process.env.PAYPAL_CLIENT_ID,
            clientSecret: process.env.PAYPAL_CLIENT_SECRET,
            webhookId: process.env.PAYPAL_WEBHOOK_ID,
            testMode: process.env.NODE_ENV !== 'production',
            updatePayment: (args) =>
                runMutation(internal.paypalPayments.updatePayPalPaymentStatus, args),
        });
        return new Response(JSON.stringify(result.body), { status: result.status });
    }),
});

/* PayPal webhook health probe. */
http.route({
    path: '/paypal/health',
    method: 'GET',
    handler: httpAction(async () => {
        return new Response(
            JSON.stringify({
                ok: true,
                clientIdConfigured: Boolean(process.env.PAYPAL_CLIENT_ID),
                clientSecretConfigured: Boolean(process.env.PAYPAL_CLIENT_SECRET),
                webhookIdConfigured: Boolean(process.env.PAYPAL_WEBHOOK_ID),
            }),
            { status: 200 },
        );
    }),
});

export default http;
