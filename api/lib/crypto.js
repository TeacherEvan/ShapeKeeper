/**
 * Shared crypto utilities
 * Used by license-store, paystack/verify, paystack/webhook
 */

const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export async function sha256Hex(text) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

export function makeKey() {
    const random = new Uint32Array(16);
    crypto.getRandomValues(random);
    let raw = '';
    for (const n of random) raw += KEY_ALPHABET[n % KEY_ALPHABET.length];
    const groups = [raw.slice(0, 4), raw.slice(4, 8), raw.slice(8, 12), raw.slice(12, 16)];
    return `SK-${groups.join('-')}`;
}

export async function keyHash(key) {
    return sha256Hex(key);
}

export { KEY_ALPHABET };
