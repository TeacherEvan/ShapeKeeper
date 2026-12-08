/**
 * Deterministic licence-key derivation.
 *
 * Both rails (Vercel serverless verify and the Convex bridge/webhook) derive
 * the SAME licence key for a payment reference: HMAC-SHA512(secret,
 * "sk-licence:" + reference) folded into the public key alphabet. This makes
 * the licence store self-healing — either side can re-derive the key after a
 * cold start, so a lost cache row never orphans a paying customer.
 *
 * Keep byte-for-byte identical semantics with api/_lib/derive.mjs.
 */

const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars, no 0/O/1/I

function te(s: string): Uint8Array<ArrayBuffer> {
    const encoded = new TextEncoder().encode(s);
    const buf = new ArrayBuffer(encoded.byteLength);
    const out = new Uint8Array(buf);
    out.set(encoded);
    return out;
}

export async function deriveLicenceKey(reference: string, secret: string): Promise<string> {
    const key = await crypto.subtle.importKey(
        'raw',
        te(secret),
        { name: 'HMAC', hash: 'SHA-512' },
        false,
        ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, te('sk-licence:' + reference));
    const bytes = new Uint8Array(sig).slice(0, 16);
    let raw = '';
    for (const b of bytes) raw += KEY_ALPHABET[b % KEY_ALPHABET.length];
    return `SK-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12, 16)}`;
}

export { KEY_ALPHABET };
