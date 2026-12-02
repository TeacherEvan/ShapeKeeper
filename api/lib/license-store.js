// Shared license store with Vercel KV + in-memory fallback
// Works in serverless functions - persists across cold starts when KV configured

// Lazy KV initialization - checked on first use
let kv = null;
let kvAvailable = false;
let kvChecked = false;

async function ensureKv() {
  if (kvChecked) return;
  kvChecked = true;
  try {
    const kvModule = await import('@vercel/kv');
    kv = kvModule.kv;
    // Test if KV is configured by checking env vars
    kvAvailable = !!(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
  } catch {
    kvAvailable = false;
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

const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const LICENSE_KEY_SHAPE = /^SK-[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/;

export const EXPECTED_KOBO = 1800;
export const EXPECTED_CURRENCY = 'ZAR';

export function paymentMatchesOrder(data, expectedKobo, expectedCurrency) {
  if (!data || data.status !== 'success') return false;
  if (Number(data.amount) !== expectedKobo) return false;
  if (String(data.currency).toUpperCase() !== expectedCurrency) return false;
  return true;
}

async function sha256Hex(text) {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

function makeKey() {
  const random = new Uint32Array(16);
  crypto.getRandomValues(random);
  let raw = '';
  for (const n of random) raw += KEY_ALPHABET[n % KEY_ALPHABET.length];
  const groups = [raw.slice(0, 4), raw.slice(4, 8), raw.slice(8, 12), raw.slice(12, 16)];
  return `SK-${groups.join('-')}`;
}

function keyHash(key) {
  return sha256Hex(key);
}

async function kvGet(key) {
  await ensureKv();
  if (kvAvailable && kv) {
    try {
      return await kv.get(key);
    } catch {
      // Fall through to memory
    }
  }
  return memoryLicences.get(key) || memoryRefs.get(key) || (memoryRefunded.has(key) ? true : undefined);
}

async function kvSet(key, value) {
  await ensureKv();
  if (kvAvailable && kv) {
    try {
      await kv.set(key, value);
      return;
    } catch {
      // Fall through to memory
    }
  }
  if (key.startsWith(REFUNDED_PREFIX)) {
    memoryRefunded.add(key.replace(REFUNDED_PREFIX, ''));
  } else if (key.startsWith(REF_PREFIX)) {
    memoryRefs.set(key, value);
  } else {
    memoryLicences.set(key, value);
  }
}

export async function mintLicence(reference, email, amountKobo) {
  const isRefunded = await kvGet(`${REFUNDED_PREFIX}${reference}`);
  if (isRefunded) return { key: '', created: false, status: 'refunded' };

  const existingRef = await kvGet(`${REF_PREFIX}${reference}`);
  if (existingRef) {
    const existing = await kvGet(`${KEY_PREFIX}${existingRef}`);
    if (existing?.status === 'revoked') return { key: '', created: false, status: 'revoked' };
    return { key: existing.key, created: false, status: 'active' };
  }

  const key = makeKey();
  const kHash = await keyHash(key);
  const licence = {
    key,
    keyHash: kHash,
    reference,
    email,
    amountKobo,
    status: 'active',
    createdAt: Date.now(),
  };

  await Promise.all([
    kvSet(`${KEY_PREFIX}${kHash}`, licence),
    kvSet(`${REF_PREFIX}${reference}`, kHash),
  ]);

  return { key, created: true, status: 'active' };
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
  return true;
}

export async function markRefunded(reference) {
  await kvSet(`${REFUNDED_PREFIX}${reference}`, true);
}

export async function isRefunded(reference) {
  return !!(await kvGet(`${REFUNDED_PREFIX}${reference}`));
}

// Simple in-memory rate limit (per deployment instance)
const rateLimitMap = new Map();
const RATE_WINDOW_MS = 60_000; // 1 minute
const RATE_MAX = 30; // 30 requests/min per IP

export function checkRateLimit(ip, max = RATE_MAX, windowMs = RATE_WINDOW_MS) {
  const now = Date.now();
  const key = `${RATE_PREFIX}${ip}`;
  const entry = rateLimitMap.get(key) || { count: 0, windowStart: now };

  if (now - entry.windowStart > windowMs) {
    entry.count = 0;
    entry.windowStart = now;
  }

  entry.count++;
  rateLimitMap.set(key, entry);

  return {
    allowed: entry.count <= max,
    remaining: Math.max(0, max - entry.count),
    resetAt: entry.windowStart + windowMs,
  };
}

export { KEY_ALPHABET, LICENSE_KEY_SHAPE, sha256Hex, makeKey, keyHash };