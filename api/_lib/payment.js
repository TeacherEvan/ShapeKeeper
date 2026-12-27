/**
 * Shared payment validation
 * Used by license-store, paystack/verify, paystack/webhook
 */

export const EXPECTED_KOBO = 1800;
export const EXPECTED_CURRENCY = 'ZAR';

export function isForeignAppReference(ref) {
    return typeof ref === 'string' && /^kp-/i.test(ref.trim());
}

export function isNonUnlockMetadata(data) {
    let meta = data?.metadata;
    if (typeof meta === 'string') {
        const trimmed = meta.trim();
        if (!trimmed) return false;
        try {
            meta = JSON.parse(trimmed);
        } catch {
            return false;
        }
    }
    if (!meta || typeof meta !== 'object') return false;
    if (meta.kind === 'voluntary-tip' || meta.product === 'shapekeeper-tip') return true;
    if (
        typeof meta.app === 'string' &&
        meta.app.trim() !== '' &&
        meta.app.trim().toLowerCase() !== 'shapekeeper'
    ) {
        return true;
    }
    return false;
}

export function paymentMatchesOrder(
    data,
    expectedKobo = EXPECTED_KOBO,
    expectedCurrency = EXPECTED_CURRENCY,
    expectedReference = undefined
) {
    if (!data || data.status !== 'success') return false;
    if (Number(data.amount) !== expectedKobo) return false;
    if (String(data.currency).toUpperCase() !== expectedCurrency) return false;
    if (typeof expectedReference === 'string' && expectedReference.length > 0) {
        if (typeof data.reference !== 'string' || data.reference.trim() !== expectedReference) {
            return false;
        }
    }
    return true;
}
