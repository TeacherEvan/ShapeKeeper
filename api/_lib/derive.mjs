/**
 * Deterministic licence-key derivation (Vercel side).
 *
 * MUST stay semantically identical to convex/derive.ts: HMAC-SHA512(secret,
 * "sk-licence:" + reference) → first 16 bytes folded through the 32-char
 * public alphabet → SK-XXXX-XXXX-XXXX-XXXX.
 */

const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars, no 0/O/1/I

export async function deriveLicenceKey(reference, secret) {
    const kb = new TextEncoder().encode(secret);
    const key = await crypto.subtle.importKey('raw', kb, { name: 'HMAC', hash: 'SHA-512' }, false, [
        'sign',
    ]);
    const sig = await crypto.subtle.sign(
        'HMAC',
        key,
        new TextEncoder().encode('sk-licence:' + reference)
    );
    const bytes = new Uint8Array(sig).slice(0, 16);
    let raw = '';
    for (const b of bytes) raw += KEY_ALPHABET[b % KEY_ALPHABET.length];
    return `SK-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

export { KEY_ALPHABET };
