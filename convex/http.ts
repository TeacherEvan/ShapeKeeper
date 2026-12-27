import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { internal } from './_generated/api';
import {
    isAllowedOrigin,
    isForeignAppReference,
    isNonUnlockMetadata,
    paymentMatchesOrder,
    timingSafeHexEqual,
} from './paystackAuth';
import { deriveLicenceKey } from './derive';

const TIP_REF_PREFIX = /^SKTIP-/i;

/**
 * Public HTTP surface for Paystack unlock licences.
 *
 *  POST /license/validate  — game gate: form `license_key=<key>` -> {valid}
 *  POST /paystack/verify   — checkout page: JSON {reference} -> {key}
 *  POST /paystack/webhook  — Paystack: charge.success / charge.refunded
 *
 * The Paystack secret key is read from the Convex deployment env, never from
 * the browser and never from this repo. Set it with:
 *   npx convex env set PAYSTACK_SECRET_KEY sk_live_xxx
 *   npx convex env set PAYSTACK_AMOUNT_KOBO 1800
 */

// Convex runs actions on Node; read env via globalThis so no @types/node is needed.
function getEnv() {
    return (globalThis as any).process?.env ?? {};
}
const SECRET = () => {
    const raw = typeof getEnv().PAYSTACK_SECRET_KEY === 'string' ? getEnv().PAYSTACK_SECRET_KEY.trim() : '';
    return raw && !/^\[?SENSITIVE\]?$/i.test(raw) ? raw : '';
};
const EXPECTED_KOBO = (): number | null => {
    const raw = getEnv().PAYSTACK_AMOUNT_KOBO;
    if (raw === undefined || raw === null || String(raw).trim() === '') return 1800;
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
};
const MAX_VERIFY_BODY_BYTES = 4096;
const MAX_WEBHOOK_BODY_BYTES = 65536;
const MAX_CSP_REPORT_BYTES = 16384;
const REF_SHAPE = /^[A-Za-z0-9_-]{6,64}$/;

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
                    'Cache-Control': 'no-store',
                    'X-Content-Type-Options': 'nosniff',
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
const EXPECTED_CURRENCY = () => String(getEnv().PAYSTACK_CURRENCY || 'ZAR').toUpperCase();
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
        headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            Pragma: 'no-cache',
            'X-Content-Type-Options': 'nosniff',
            ...cors(origin),
        },
    });
}

async function sha256Hex(text: string): Promise<string> {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

const LICENSE_KEY_SHAPE = /^SK-[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/;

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
    const secret = SECRET();
    if (!secret) {
        throw new Error('PAYSTACK_SECRET_KEY required for deterministic licence derivation');
    }
    const key = await deriveLicenceKey(reference, secret);
    const existing = await ctx.runQuery(internal.licences.getByReference, { reference });
    if (existing) {
        if (existing.status === 'revoked') {
            return { key: '', created: false, status: 'revoked' };
        }
        return { key, created: false, status: 'active' };
    }

    const keyHash = await sha256Hex(key);
    const r = (await ctx.runMutation(internal.licences.issue, {
        keyHash,
        reference,
        amountKobo,
    })) as { refunded?: boolean; key?: string; created?: boolean; status?: 'active' | 'revoked' };
    if (r.refunded) return { key: '', created: false, status: 'refunded' as const };
    if (r.status === 'revoked') return { key: '', created: false, status: 'revoked' as const };
    return {
        key,
        created: r.created ?? false,
        status: 'active' as const,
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
        const contentType = (request.headers.get('content-type') ?? '').toLowerCase();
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

    const limited = await consumePublicRateLimits(ctx, 'httpValidateLicense', key, origin, {
        valid: false,
    });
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
    if (TIP_REF_PREFIX.test(reference)) {
        return json({ ok: false, reason: 'Tip references cannot unlock levels' }, 400, origin);
    }
    if (isForeignAppReference(reference)) {
        return json(
            { ok: false, reason: 'Cross-app references cannot unlock ShapeKeeper' },
            400,
            origin
        );
    }

    const limited = await consumePublicRateLimits(ctx, 'httpVerifyPayment', reference, origin, {
        ok: false,
    });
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
            headers: {
                Authorization: `Bearer ${secret}`,
                Accept: 'application/json',
                'User-Agent': 'Mozilla/5.0 (compatible; ShapeKeeper/1.0)',
            },
            redirect: 'error',
            signal: controller.signal,
        });
        if (response.status === 400 || response.status === 404) {
            return json(
                { ok: false, reason: 'Payment reference not found or incomplete.' },
                402,
                origin
            );
        }
        if (!response.ok) throw new Error(`Paystack ${response.status}`);
        data = (await response.json()).data;
    } catch {
        return json({ ok: false, reason: 'Could not reach Paystack. Try again.' }, 502, origin);
    } finally {
        clearTimeout(timeout);
    }

    // Never trust the browser: status, amount, currency AND reference come from Paystack's API.
    if (
        isNonUnlockMetadata(data) ||
        !paymentMatchesOrder(data, expectedKobo, EXPECTED_CURRENCY(), reference)
    ) {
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
    const nestedRef =
        data?.transaction && typeof data.transaction === 'object'
            ? data.transaction.reference
            : '';
    const rawRef =
        event?.event === 'refund.processed' || event?.event === 'refund.success'
            ? data?.transaction_reference || nestedRef || data?.reference
            : typeof event?.event === 'string' && event.event.startsWith('charge.dispute.')
              ? nestedRef || data?.transaction_reference || data?.reference
              : data?.reference || nestedRef;
    const reference = typeof rawRef === 'string' ? rawRef.trim() : '';
    if (!REF_SHAPE.test(reference) || isForeignAppReference(reference)) {
        return new Response('ok', {
            status: 200,
            headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
        });
    }

    const expectedKobo = EXPECTED_KOBO();
    if (
        event.event === 'charge.success' &&
        !TIP_REF_PREFIX.test(reference) &&
        !isNonUnlockMetadata(data) &&
        expectedKobo !== null &&
        paymentMatchesOrder(data, expectedKobo, EXPECTED_CURRENCY(), reference)
    ) {
        await mintLicence(
            ctx,
            reference,
            typeof data.customer?.email === 'string' ? data.customer.email : undefined,
            Number(data.amount)
        );
    } else if (
        (event.event === 'charge.refunded' ||
            event.event === 'refund.processed' ||
            event.event === 'refund.success' ||
            event.event === 'charge.dispute.create' ||
            (event.event === 'charge.dispute.resolve' &&
                String(data?.resolution ?? '')
                    .trim()
                    .toLowerCase() !== 'declined')) &&
        !TIP_REF_PREFIX.test(reference)
    ) {
        // Atomic tombstone + licence revocation inside one Convex mutation.
        await ctx.runMutation(internal.licences.revokeByReference, { reference });
    }

    return new Response('ok', {
        status: 200,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
    });
}
const paystackWebhook = httpAction(paystackWebhookHandler);

/* -------------------------------------------------------------------------- */
/* POST /csp-report — CSP violation reporting endpoint                       */
/* -------------------------------------------------------------------------- */
export async function cspReportHandler(ctx: any, request: Request): Promise<Response> {
    if (request.method !== 'POST') {
        return new Response('Method Not Allowed', { status: 405 });
    }
    const contentLength = Number(request.headers.get('content-length') ?? '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_CSP_REPORT_BYTES) {
        return new Response(null, { status: 204 });
    }
    if (ctx && typeof ctx.runMutation === 'function') {
        const rl = (await ctx.runMutation(internal.licences.consumeHttpRateLimit, {
            action: 'httpCspReportGlobal',
            key: 'global',
        })) as { allowed: boolean } | null;
        if (rl && !rl.allowed) {
            return new Response(null, { status: 429 });
        }
    }
    try {
        const raw = await request.text();
        if (raw.length > MAX_CSP_REPORT_BYTES) {
            return new Response(null, { status: 204 });
        }
        const parsed = JSON.parse(raw);
        const body =
            parsed?.['csp-report'] && typeof parsed['csp-report'] === 'object'
                ? parsed['csp-report']
                : parsed;
        const safeSummary = {
            documentUri:
                typeof body?.['document-uri'] === 'string'
                    ? body['document-uri'].slice(0, 200)
                    : undefined,
            violatedDirective:
                typeof body?.['violated-directive'] === 'string'
                    ? body['violated-directive'].slice(0, 120)
                    : undefined,
            effectiveDirective:
                typeof body?.['effective-directive'] === 'string'
                    ? body['effective-directive'].slice(0, 120)
                    : undefined,
            blockedUri:
                typeof body?.['blocked-uri'] === 'string'
                    ? body['blocked-uri'].slice(0, 200)
                    : undefined,
            disposition:
                typeof body?.disposition === 'string' ? body.disposition.slice(0, 32) : undefined,
        };
        console.log('[CSP Violation]', JSON.stringify(safeSummary));
    } catch (e) {
        console.error('[CSP Report Parse Error]', e);
    }
    return new Response(null, { status: 204 });
}
const cspReport = httpAction(cspReportHandler);

/* -------------------------------------------------------------------------- */
/* Bridge: Vercel verify → Convex durable ledger                               */
/*                                                                              */
/* api/paystack/verify.js confirms payments with Paystack (Vercel egress to    */
/* api.paystack.co works; Convex prod egress does not) and mirrors the mint    */
/* here so licences survive server cold starts. Token-guarded, server-to-      */
/* server only, and minting goes through internal.licences.issue which is      */
/* idempotent per reference — the webhook can race it without double-keying.  */
/* -------------------------------------------------------------------------- */

const BRIDGE_TOKEN_HEADER = 'x-bridge-token';

async function bridgeTokenValid(request: Request): Promise<boolean> {
    const rawExpected = getEnv().BRIDGE_TOKEN;
    const expected = typeof rawExpected === 'string' ? rawExpected.trim() : '';
    const rawProvided = request.headers.get(BRIDGE_TOKEN_HEADER);
    const provided = typeof rawProvided === 'string' ? rawProvided.trim() : '';
    if (expected.length < 32 || !provided || provided.length > 256) return false;
    const [providedHash, expectedHash] = await Promise.all([
        sha256Hex(provided),
        sha256Hex(expected),
    ]);
    return timingSafeHexEqual(providedHash, expectedHash);
}

export async function bridgeRecordLicenceHandler(ctx: any, request: Request): Promise<Response> {
    const rawOrigin = request.headers.get('origin');
    const origin = rawOrigin ? allowedOrigin(request) : null;
    if (rawOrigin && !origin) return json({ ok: false, reason: 'Origin not allowed' }, 403, null);
    if (request.method !== 'POST')
        return json({ ok: false, reason: 'Method not allowed' }, 405, origin);
    if (!(await bridgeTokenValid(request)))
        return json({ ok: false, reason: 'Invalid bridge token' }, 401, origin);

    try {
        let reference = '';
        let rawAmountKobo: unknown;
        try {
            const raw = await request.text();
            if (raw.length > MAX_VERIFY_BODY_BYTES) {
                return json({ ok: false, reason: 'Request too large' }, 413, origin);
            }
            const body = JSON.parse(raw);
            reference = typeof body.reference === 'string' ? body.reference.trim() : '';
            rawAmountKobo = body.amountKobo;
        } catch {
            return json({ ok: false, reason: 'Malformed request' }, 400, origin);
        }
        if (!/^[A-Za-z0-9_-]{6,64}$/.test(reference)) {
            return json({ ok: false, reason: 'Invalid payment reference' }, 400, origin);
        }
        if (TIP_REF_PREFIX.test(reference)) {
            return json({ ok: false, reason: 'Tip references cannot unlock levels' }, 400, origin);
        }
        if (/^kp-/i.test(reference)) {
            return json(
                { ok: false, reason: 'Cross-app references cannot unlock ShapeKeeper' },
                400,
                origin
            );
        }

        const expectedKobo = EXPECTED_KOBO();
        if (expectedKobo === null) {
            return json({ ok: false, reason: 'Payments misconfigured' }, 503, origin);
        }
        if (
            typeof rawAmountKobo !== 'number' ||
            !Number.isInteger(rawAmountKobo) ||
            rawAmountKobo !== expectedKobo
        ) {
            return json({ ok: false, reason: 'Payment amount mismatch' }, 400, origin);
        }

        const secret = SECRET();
        if (!secret) return json({ ok: false, reason: 'Not configured' }, 503, origin);

        const key = await deriveLicenceKey(reference, secret);
        const keyHash = await sha256Hex(key);
        const r = (await ctx.runMutation(internal.licences.issue, {
            keyHash,
            reference,
            amountKobo: rawAmountKobo,
        })) as { refunded?: boolean; created?: boolean; status?: string } | null;

        if (r?.refunded) {
            return json(
                { ok: false, status: 'refunded', reason: 'Reference was refunded' },
                402,
                origin
            );
        }
        if (r?.status === 'revoked') {
            return json(
                { ok: false, status: 'revoked', reason: 'Licence was revoked' },
                402,
                origin
            );
        }
        return json({ ok: true, minted: !!r?.created, status: r?.status ?? 'active' }, 200, origin);
    } catch (e: any) {
        console.error('[bridge/record-licence] uncaught', String(e?.stack || e));
        return json({ ok: false, reason: 'Internal error' }, 500, origin);
    }
}
const bridgeRecordLicence = httpAction(bridgeRecordLicenceHandler);

export async function bridgeRevokeLicenceHandler(ctx: any, request: Request): Promise<Response> {
    const rawOrigin = request.headers.get('origin');
    const origin = rawOrigin ? allowedOrigin(request) : null;
    if (rawOrigin && !origin) return json({ ok: false, reason: 'Origin not allowed' }, 403, null);
    if (request.method !== 'POST')
        return json({ ok: false, reason: 'Method not allowed' }, 405, origin);
    if (!(await bridgeTokenValid(request)))
        return json({ ok: false, reason: 'Invalid bridge token' }, 401, origin);

    try {
        let reference = '';
        try {
            const raw = await request.text();
            if (raw.length > MAX_VERIFY_BODY_BYTES)
                return json({ ok: false, reason: 'Request too large' }, 413, origin);
            const body = JSON.parse(raw);
            reference = typeof body.reference === 'string' ? body.reference.trim() : '';
        } catch {
            return json({ ok: false, reason: 'Malformed request' }, 400, origin);
        }
        if (!/^[A-Za-z0-9_-]{6,64}$/.test(reference)) {
            return json({ ok: false, reason: 'Invalid payment reference' }, 400, origin);
        }
        if (TIP_REF_PREFIX.test(reference)) {
            return json({ ok: false, reason: 'Tip references cannot unlock levels' }, 400, origin);
        }
        if (/^kp-/i.test(reference)) {
            return json(
                { ok: false, reason: 'Cross-app references cannot unlock ShapeKeeper' },
                400,
                origin
            );
        }

        // Atomic tombstone + licence revocation inside one Convex mutation.
        await ctx.runMutation(internal.licences.revokeByReference, { reference });
        return json({ ok: true, revoked: true }, 200, origin);
    } catch (e: any) {
        console.error('[bridge/revoke-licence] uncaught', String(e?.stack || e));
        return json({ ok: false, reason: 'Internal error' }, 500, origin);
    }
}
const bridgeRevokeLicence = httpAction(bridgeRevokeLicenceHandler);

const http = httpRouter();
http.route({ path: '/license/validate', method: 'POST', handler: validateLicense });
http.route({
    path: '/license/validate',
    method: 'OPTIONS',
    handler: httpAction(
        async (_ctx, req) => new Response(null, { status: 204, headers: cors(allowedOrigin(req)) })
    ),
});
http.route({ path: '/paystack/verify', method: 'POST', handler: verifyPayment });
http.route({
    path: '/paystack/verify',
    method: 'OPTIONS',
    handler: httpAction(
        async (_ctx, req) => new Response(null, { status: 204, headers: cors(allowedOrigin(req)) })
    ),
});
http.route({ path: '/paystack/webhook', method: 'POST', handler: paystackWebhook });
http.route({ path: '/bridge/record-licence', method: 'POST', handler: bridgeRecordLicence });
http.route({ path: '/bridge/revoke-licence', method: 'POST', handler: bridgeRevokeLicence });
http.route({ path: '/csp-report', method: 'POST', handler: cspReport });

export default http;
