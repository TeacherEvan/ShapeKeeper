import { sha256Hex, timingSafeEqualHex } from '../utils/crypto';
import { ozowHash } from '../utils/sha512';

/**
 * Ozow webhook relay — decision logic kept free of Convex plumbing so it can
 * be tested directly. `convex/http.ts` wires this to a real request and DB.
 *
 * Ozow signs notifications with SHA-512 over 14 lowercased fields in a fixed
 * order (Payments API spec). SHA-256 is NOT accepted.
 */

export interface OzowWebhookPayload {
    SiteCode: string;
    TransactionId: string;
    TransactionReference: string;
    Amount: number;
    CurrencyCode: string;
    Status: string;
    IsTest: string | boolean;
    StatusMessage?: string;
    Optional1?: string;
    Optional2?: string;
    Optional3?: string;
    Optional4?: string;
    Optional5?: string;
    Hash: string;
}

export interface RelayOzowArgs {
    transactionId: string;
    status: 'pending' | 'completed' | 'failed' | 'cancelled';
    rawRequestHash: string;
    completedAt?: number;
}

export interface RelayResult {
    status: number;
    body: Record<string, unknown>;
}

export interface OzowRelayOptions {
    raw: string;
    hash: string | null;
    privateKey: string | undefined;
    siteCode: string | undefined;
    updatePayment: (args: RelayOzowArgs) => Promise<{ updated: boolean; duplicate?: boolean }>;
}

function normalizeStatus(status: string): 'pending' | 'completed' | 'failed' | 'cancelled' {
    const s = String(status ?? '').trim().toLowerCase();
    if (['complete', 'completed', 'success', 'paid'].includes(s)) return 'completed';
    if (['error', 'failed', 'declined'].includes(s)) return 'failed';
    if (['cancelled', 'cancel', 'voided'].includes(s)) return 'cancelled';
    return 'pending';
}

function isTestString(value: string | boolean | undefined): string {
    if (typeof value === 'boolean') return value ? 'True' : 'False';
    return String(value ?? 'False');
}

/** The 13 pre-key fields Ozow signs on a transaction notification. */
export function ozowNotificationHashFields(payload: OzowWebhookPayload): string[] {
    return [
        String(payload.SiteCode ?? ''),
        String(payload.TransactionId ?? ''),
        String(payload.TransactionReference ?? ''),
        Number(payload.Amount).toFixed(2),
        String(payload.Status ?? ''),
        String(payload.Optional1 ?? ''),
        String(payload.Optional2 ?? ''),
        String(payload.Optional3 ?? ''),
        String(payload.Optional4 ?? ''),
        String(payload.Optional5 ?? ''),
        String(payload.CurrencyCode ?? ''),
        isTestString(payload.IsTest),
        String(payload.StatusMessage ?? ''),
    ];
}

export async function handleOzowEvent(options: OzowRelayOptions): Promise<RelayResult> {
    const { raw, hash, privateKey, siteCode, updatePayment } = options;

    if (!privateKey) {
        return { status: 503, body: { ok: false, error: 'private_key_not_configured' } };
    }
    if (!hash) {
        return { status: 401, body: { ok: false, error: 'missing_hash' } };
    }

    let payload: OzowWebhookPayload;
    try {
        payload = JSON.parse(raw);
    } catch {
        return { status: 400, body: { ok: false, error: 'invalid_json' } };
    }

    const expectedHash = ozowHash(ozowNotificationHashFields(payload), privateKey);
    if (!timingSafeEqualHex(expectedHash, String(hash).toLowerCase())) {
        return { status: 401, body: { ok: false, error: 'invalid_hash' } };
    }

    if (siteCode && payload.SiteCode && payload.SiteCode !== siteCode) {
        return { status: 202, body: { ok: true, ignored: 'other_site' } };
    }

    const transactionId = String(payload.TransactionId ?? '');
    if (!transactionId) {
        return { status: 202, body: { ok: true, ignored: 'no_transaction_id' } };
    }

    const status = normalizeStatus(payload.Status);
    const rawRequestHash = sha256Hex(raw);

    const result = await updatePayment({
        transactionId,
        status,
        rawRequestHash,
        completedAt: status === 'completed' ? Date.now() : undefined,
    });

    if (result.duplicate) {
        return { status: 200, body: { ok: true, event: 'webhook', transactionId, duplicate: true } };
    }
    if (!result.updated) {
        return { status: 202, body: { ok: true, event: 'webhook', transactionId, ignored: 'payment_not_found' } };
    }

    return { status: 200, body: { ok: true, event: 'webhook', transactionId, status } };
}
