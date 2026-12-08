/**
 * Shared payment validation
 * Used by license-store, paystack/verify, paystack/webhook
 */

export const EXPECTED_KOBO = 1800;
export const EXPECTED_CURRENCY = 'ZAR';

export function paymentMatchesOrder(
    data,
    expectedKobo = EXPECTED_KOBO,
    expectedCurrency = EXPECTED_CURRENCY
) {
    if (!data || data.status !== 'success') return false;
    if (Number(data.amount) !== expectedKobo) return false;
    if (String(data.currency).toUpperCase() !== expectedCurrency) return false;
    return true;
}
