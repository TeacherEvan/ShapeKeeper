// Shared license store with Vercel KV + in-memory fallback
// Works in serverless functions - persists across cold starts when KV configured

import { sha256Hex, makeKey, keyHash } from './crypto.js';
import { deriveLicenceKey } from './derive.mjs';
import { paymentMatchesOrder, EXPECTED_KOBO, EXPECTED_CURRENCY } from './payment.js';
import { logger } from './logger.js';

// Lazy KV initialization - checked on first use
let kv = null;
let kvAvailable = false;
let kvChecked = false;
let kvFallbackLogged = false;

async function ensureKv() {
    if (kvChecked) return;
    kvChecked = true;
    try {
        const kvModule = await import('@vercel/kv');
        kv = kvModule.kv;
        // Test if KV is configured by checking env vars
        kvAvailable = !!(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
        if (kvAvailable) {
            logger.info('Vercel KV initialized', { configured: true });
        } else {
            logger.warn(
                'Vercel KV not configured (missing KV_REST_API_URL/TOKEN), using in-memory fallback'
            );
        }
    } catch (err) {
        kvAvailable = false;
        logger.warn('Vercel KV import failed, using in-memory fallback', { error: err.message });
    }
}

// In-memory fallback stores (reset on cold start)
const memoryLicences = new Map();
const memoryRefs = new Map();
const memoryRefunded = new Set();

const KEY_PREFIX = 'sk:licence:';
const REF_PREFIX = 'sk:ref:';
const REFUNDED_PREFIX = 'sk:refunded:';
const RATE_PREFIX = 'sk:rate:';

const LICENSE_KEY_SHAPE = /^SK-[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/;

async function kvGet(key) {
    await ensureKv();
    if (kvAvailable && kv) {
        try {
            return await kv.get(key);
        } catch (err) {
            if (!kvFallbackLogged) {
                logger.warn('KV get failed, falling back to memory', { error: err.message, key });
                kvFallbackLogged = true;
            }
        }
    }
    return (
        memoryLicences.get(key) ||
        memoryRefs.get(key) ||
        (memoryRefunded.has(key) ? true : undefined)
    );
}

async function kvSet(key, value) {
    await ensureKv();
    if (kvAvailable && kv) {
        try {
            await kv.set(key, value);
            return;
        } catch (err) {
            if (!kvFallbackLogged) {
                logger.warn('KV set failed, falling back to memory', { error: err.message, key });
                kvFallbackLogged = true;
            }
        }
    }
    if (key.startsWith(REFUNDED_PREFIX)) {
        memoryRefunded.add(key);
    } else if (key.startsWith(REF_PREFIX)) {
        memoryRefs.set(key, value);
    } else {
        memoryLicences.set(key, value);
    }
}

export function getExpectedKobo() {
    const raw = process.env.PAYSTACK_AMOUNT_KOBO;
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return EXPECTED_KOBO;
    }
    const parsed = Number(raw);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

export function getExpectedCurrency() {
    return String(process.env.PAYSTACK_CURRENCY || EXPECTED_CURRENCY).toUpperCase();
}

function isValidBridgeUrl(rawUrl) {
    try {
        const parsed = new URL(rawUrl);
        if (parsed.username !== '' || parsed.password !== '') return false;
        if (parsed.protocol === 'https:') return true;
        if (
            process.env.VERCEL_ENV !== 'production' &&
            parsed.protocol === 'http:' &&
            (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
        ) {
            return true;
        }
        return false;
    } catch {
        return false;
    }
}

function getNormalizedPaystackSecret() {
    const rawSecret = process.env.PAYSTACK_SECRET_KEY ?? '';
    const trimmedSecret = rawSecret.trim();
    return /^\[?SENSITIVE\]?$/i.test(trimmedSecret) ? '' : trimmedSecret;
}

export async function getReferenceStatus(reference) {
    if (await kvGet(`${REFUNDED_PREFIX}${reference}`)) return 'refunded';
    const existingRef = await kvGet(`${REF_PREFIX}${reference}`);
    if (!existingRef) return null;
    const existing = await kvGet(`${KEY_PREFIX}${existingRef}`);
    return existing?.status ?? null;
}

export async function mintLicence(reference, _email, amountKobo) {
    const isRefunded = await kvGet(`${REFUNDED_PREFIX}${reference}`);
    if (isRefunded) return { key: '', created: false, status: 'refunded' };

    const secret = getNormalizedPaystackSecret();
    const existingRef = await kvGet(`${REF_PREFIX}${reference}`);
    if (existingRef) {
        const existing = await kvGet(`${KEY_PREFIX}${existingRef}`);
        if (existing?.status === 'revoked') return { key: '', created: false, status: 'revoked' };
        if (existing) {
            const key = existing.key || (secret ? await deriveLicenceKey(reference, secret) : '');
            if (key) {
                return { key, created: false, status: 'active' };
            }
        }
    }

    let newKey;
    if (secret) {
        newKey = await deriveLicenceKey(reference, secret);
    } else if (process.env.VERCEL_ENV === 'production') {
        throw new Error(
            'PAYSTACK_SECRET_KEY is required in production for deterministic licence derivation'
        );
    } else {
        newKey = makeKey();
    }
    const kHash = await keyHash(newKey);
    const licence = {
        ...(secret ? {} : { key: newKey }),
        keyHash: kHash,
        reference,
        amountKobo,
        status: 'active',
        createdAt: Date.now(),
    };

    await Promise.all([
        kvSet(`${KEY_PREFIX}${kHash}`, licence),
        kvSet(`${REF_PREFIX}${reference}`, kHash),
    ]);

    logger.info('Licence minted', { reference, keyHash: kHash, created: true });
    return { key: newKey, created: true, status: 'active' };
}

/**
 * Bridge persistence: mirror the minted licence into the Convex durable
 * ledger so a Vercel cold start can never orphan a paying customer. Both
 * rails derive the SAME key from the reference (see derive.mjs), so whichever
 * side writes first, validation on either surface agrees. Fire-and-safe:
 * failures are logged, never thrown — the buyer's response must not depend
 * on Convex availability.
 */
export async function persistBridge(reference, amountKobo, _email) {
    const url = (process.env.CONVEX_BRIDGE_URL || '').trim();
    const token = (process.env.CONVEX_BRIDGE_TOKEN || '').trim();
    if (!url || !token) return { bridged: false, reason: 'bridge not configured' };
    if (token.length < 32) return { bridged: false, reason: 'invalid bridge token' };
    if (!isValidBridgeUrl(url)) return { bridged: false, reason: 'invalid bridge url' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const res = await fetch(`${url.replace(/\/$/, '')}/bridge/record-licence`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-bridge-token': token },
            body: JSON.stringify({ reference, amountKobo }),
            redirect: 'error',
            signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        const licenceStatus = typeof data?.status === 'string' ? data.status : undefined;
        if (
            !res.ok ||
            data?.ok !== true ||
            licenceStatus === 'revoked' ||
            licenceStatus === 'refunded'
        ) {
            return {
                bridged: false,
                status: res.status,
                licenceStatus,
                reason: data?.reason || 'bridge rejected',
            };
        }
        return { bridged: true, minted: !!data.minted, licenceStatus };
    } catch (err) {
        return { bridged: false, error: String(err?.message || err) };
    } finally {
        clearTimeout(timer);
    }
}

export async function persistBridgeRevoke(reference) {
    const url = (process.env.CONVEX_BRIDGE_URL || '').trim();
    const token = (process.env.CONVEX_BRIDGE_TOKEN || '').trim();
    if (!url || !token) return { bridged: false, reason: 'bridge not configured' };
    if (token.length < 32) return { bridged: false, reason: 'invalid bridge token' };
    if (!isValidBridgeUrl(url)) return { bridged: false, reason: 'invalid bridge url' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const res = await fetch(`${url.replace(/\/$/, '')}/bridge/revoke-licence`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-bridge-token': token },
            body: JSON.stringify({ reference }),
            redirect: 'error',
            signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        return { bridged: res.ok && data?.ok === true, status: res.status };
    } catch (err) {
        return { bridged: false, error: String(err?.message || err) };
    } finally {
        clearTimeout(timer);
    }
}

export async function getLicenceByKey(key) {
    if (!LICENSE_KEY_SHAPE.test(key)) return null;
    const kHash = await keyHash(key);
    return kvGet(`${KEY_PREFIX}${kHash}`);
}

export async function revokeLicence(key, reason) {
    const kHash = await keyHash(key);
    const licence = await kvGet(`${KEY_PREFIX}${kHash}`);
    if (!licence) return false;
    licence.status = 'revoked';
    licence.revokedAt = Date.now();
    licence.revokedReason = reason;
    await kvSet(`${KEY_PREFIX}${kHash}`, licence);
    logger.warn('Licence revoked', { reference: licence.reference, keyHash: kHash, reason });
    return true;
}

/**
 * Revoke the licence that belongs to a Paystack payment reference. Webhooks
 * only carry the reference, so resolve reference -> key hash -> record. No-op
 * when nothing was minted for it yet (the refund tombstone already blocks
 * re-minting, and markRefunded is called before this in webhook.js).
 */
export async function revokeByReference(reference) {
    const kHash = await kvGet(`${REF_PREFIX}${reference}`);
    if (!kHash) return false;
    const licence = await kvGet(`${KEY_PREFIX}${kHash}`);
    if (!licence) {
        logger.warn('Revoke by reference: licence record missing', { keyHash: kHash, reference });
        return false;
    }
    licence.status = 'revoked';
    licence.revokedAt = Date.now();
    licence.revokedReason = 'refunded';
    await kvSet(`${KEY_PREFIX}${kHash}`, licence);
    logger.warn('Licence revoked by reference', { reference, keyHash: kHash });
    return true;
}

/**
 * Record a revoked status for a reference even when no local record exists yet,
 * so bridge-confirmed revocations never write an active local cache entry.
 */
export async function markRevoked(reference, reason = 'revoked') {
    const existingRef = await kvGet(`${REF_PREFIX}${reference}`);
    if (existingRef) {
        const existing = await kvGet(`${KEY_PREFIX}${existingRef}`);
        if (existing) {
            existing.status = 'revoked';
            existing.revokedAt = Date.now();
            existing.revokedReason = reason;
            await kvSet(`${KEY_PREFIX}${existingRef}`, existing);
            logger.warn('Licence marked revoked', { reference, keyHash: existingRef, reason });
            return true;
        }
    }
    const secret = getNormalizedPaystackSecret();
    if (!secret) return false;
    const key = await deriveLicenceKey(reference, secret);
    const kHash = await keyHash(key);
    const licence = {
        keyHash: kHash,
        reference,
        status: 'revoked',
        revokedAt: Date.now(),
        revokedReason: reason,
    };
    await Promise.all([
        kvSet(`${KEY_PREFIX}${kHash}`, licence),
        kvSet(`${REF_PREFIX}${reference}`, kHash),
    ]);
    logger.warn('Licence marked revoked', { reference, keyHash: kHash, reason });
    return true;
}

export async function markRefunded(reference) {
    await kvSet(`${REFUNDED_PREFIX}${reference}`, true);
    logger.warn('Reference marked refunded', { reference });
}

export async function isRefunded(reference) {
    return !!(await kvGet(`${REFUNDED_PREFIX}${reference}`));
}

// Simple in-memory rate limit (per deployment instance)
// TODO: Use Vercel KV for distributed limiting (P2)
const rateLimitMap = new Map();
const RATE_WINDOW_MS = 60_000; // 1 minute
const RATE_MAX = 30; // 30 requests/min per IP
const MAX_RATE_LIMIT_ENTRIES = 5000;

export function checkRateLimit(ip, max = RATE_MAX, windowMs = RATE_WINDOW_MS, bucket = 'default') {
    const now = Date.now();
    if (rateLimitMap.size >= MAX_RATE_LIMIT_ENTRIES) {
        for (const [k, v] of rateLimitMap) {
            const entryExpiry =
                typeof v.expiresAt === 'number' ? v.expiresAt : v.windowStart + windowMs;
            if (now > entryExpiry) rateLimitMap.delete(k);
        }
        if (rateLimitMap.size >= MAX_RATE_LIMIT_ENTRIES) {
            const oldest = rateLimitMap.keys().next().value;
            if (oldest !== undefined) rateLimitMap.delete(oldest);
        }
    }
    const key = `${RATE_PREFIX}${bucket}:${ip}`;
    const existing = rateLimitMap.get(key);
    const entry = existing || { count: 0, windowStart: now, expiresAt: now + windowMs };

    if (now - entry.windowStart > windowMs) {
        entry.count = 0;
        entry.windowStart = now;
        entry.expiresAt = now + windowMs;
    }

    entry.count++;
    if (existing) rateLimitMap.delete(key);
    rateLimitMap.set(key, entry);

    return {
        allowed: entry.count <= max,
        remaining: Math.max(0, max - entry.count),
        resetAt: entry.windowStart + windowMs,
    };
}

export {
    LICENSE_KEY_SHAPE,
    sha256Hex,
    makeKey,
    keyHash,
    paymentMatchesOrder,
    EXPECTED_KOBO,
    EXPECTED_CURRENCY,
};
