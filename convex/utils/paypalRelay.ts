import { sha256Hex } from '../utils/crypto';

/**
 * PayPal webhook relay — decision logic kept free of Convex plumbing so it can
 * be tested directly. `convex/http.ts` wires this to a real request and DB.
 *
 * PayPal webhooks are verified by calling PayPal's verification endpoint
 * with the webhook headers and event body. This is the only authoritative
 * verification method — local HMAC verification is NOT used.
 */

export interface PayPalWebhookPayload {
    id: string;
    event_type: string;
    event_version: string;
    create_time: string;
    resource_type: string;
    event_id: string;
    summary: string;
    resource: {
        id: string;
        status: string;
        payment_method?: string;
        payer?: {
            email_address?: string;
            name?: {
                given_name?: string;
                surname?: string;
            };
        };
        purchase_units?: Array<{
            reference_id?: string;
            payments?: {
                captures?: Array<{
                    id: string;
                    status: string;
                }>;
            };
        }>;
    };
    links?: Array<{ href: string; rel: string; method: string }>;
}

export interface RelayPayPalArgs {
    paypalOrderId: string;
    status: 'pending' | 'approved' | 'completed' | 'failed' | 'cancelled';
    rawRequestHash: string;
    paymentMethod?: string;
    payerEmail?: string;
    payerName?: string;
    completedAt?: number;
}

export interface RelayResult {
    status: number;
    body: Record<string, unknown>;
}

export interface PayPalRelayOptions {
    raw: string;
    headers: Record<string, string>;
    clientId: string | undefined;
    clientSecret: string | undefined;
    webhookId: string | undefined;
    testMode: boolean;
    updatePayment: (args: RelayPayPalArgs) => Promise<{ updated: boolean; duplicate?: boolean }>;
}

function normalizeStatus(eventType: string, resourceStatus: string): 'pending' | 'approved' | 'completed' | 'failed' | 'cancelled' {
    const et = String(eventType ?? '').toUpperCase();
    const rs = String(resourceStatus ?? '').toUpperCase();

    // PAYMENT.CAPTURE.COMPLETED with COMPLETED status = money moved
    if (et === 'PAYMENT.CAPTURE.COMPLETED' && rs === 'COMPLETED') {
        return 'completed';
    }
    // PAYMENT.CAPTURE.COMPLETED with PENDING/REFUNDED etc = not completed
    if (et === 'PAYMENT.CAPTURE.COMPLETED') {
        return 'failed';
    }
    // CHECKOUT.ORDER.APPROVED = buyer approved but not yet captured
    if (et === 'CHECKOUT.ORDER.APPROVED') {
        return 'approved';
    }
    // Cancellation / denial
    if (['CHECKOUT.ORDER.CANCELLED', 'PAYMENT.CAPTURE.DENIED', 'PAYMENT.CAPTURE.REFUNDED'].includes(et)) {
        return 'cancelled';
    }
    // Pending states
    if (['PAYMENT.CAPTURE.PENDING', 'CHECKOUT.ORDER.CREATED'].includes(et)) {
        return 'pending';
    }
    return 'pending';
}

async function verifyPayPalWebhook(
    clientId: string,
    clientSecret: string,
    webhookId: string,
    headers: Record<string, string>,
    event: PayPalWebhookPayload,
    testMode: boolean
): Promise<boolean> {
    const baseUrl = testMode ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';

    // Get access token
    const basicAuth = btoa(`${clientId}:${clientSecret}`);
    const tokenResponse = await fetch(`${baseUrl}/v1/oauth2/token`, {
        method: 'POST',
        headers: {
            'Authorization': `Basic ${basicAuth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
    });

    if (!tokenResponse.ok) {
        return false;
    }

    const tokenData = await tokenResponse.json();
    const accessToken = tokenData.access_token;

    // Prepare headers for verification (case-insensitive matching)
    const loweredHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(headers)) {
        loweredHeaders[key.toLowerCase()] = value;
    }

    const requiredHeaders = [
        'paypal-auth-algo',
        'paypal-cert-url',
        'paypal-transmission-id',
        'paypal-transmission-sig',
        'paypal-transmission-time',
    ];

    if (requiredHeaders.some((h) => !loweredHeaders[h])) {
        return false;
    }

    // Call PayPal's verify-webhook-signature endpoint
    const verifyResponse = await fetch(`${baseUrl}/v1/notifications/verify-webhook-signature`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Accept': 'application/json',
        },
        body: JSON.stringify({
            auth_algo: loweredHeaders['paypal-auth-algo'],
            cert_url: loweredHeaders['paypal-cert-url'],
            transmission_id: loweredHeaders['paypal-transmission-id'],
            transmission_sig: loweredHeaders['paypal-transmission-sig'],
            transmission_time: loweredHeaders['paypal-transmission-time'],
            webhook_id: webhookId,
            webhook_event: event,
        }),
    });

    if (!verifyResponse.ok) {
        return false;
    }

    const verifyData = await verifyResponse.json();
    return String(verifyData.verification_status ?? '').toUpperCase() === 'SUCCESS';
}

export async function handlePayPalEvent(options: PayPalRelayOptions): Promise<RelayResult> {
    const { raw, headers, clientId, clientSecret, webhookId, testMode, updatePayment } = options;

    if (!clientId || !clientSecret || !webhookId) {
        return { status: 503, body: { ok: false, error: 'paypal_not_configured' } };
    }

    let payload: PayPalWebhookPayload;
    try {
        payload = JSON.parse(raw);
    } catch {
        return { status: 400, body: { ok: false, error: 'invalid_json' } };
    }

    // Verify webhook signature with PayPal
    const verified = await verifyPayPalWebhook(clientId, clientSecret, webhookId, headers, payload, testMode);
    if (!verified) {
        return { status: 401, body: { ok: false, error: 'invalid_signature' } };
    }

    const resource = payload.resource ?? {};
    const paypalOrderId = String(resource.id ?? '');
    if (!paypalOrderId) {
        return { status: 202, body: { ok: true, ignored: 'no_order_id' } };
    }

    const status = normalizeStatus(payload.event_type, String(resource.status ?? ''));
    const rawRequestHash = sha256Hex(raw);

    const result = await updatePayment({
        paypalOrderId,
        status,
        rawRequestHash,
        paymentMethod: resource.payment_method ? String(resource.payment_method) : undefined,
        payerEmail: resource.payer?.email_address ? String(resource.payer.email_address) : undefined,
        payerName: resource.payer?.name?.given_name
            ? `${resource.payer.name.given_name} ${resource.payer.name.surname ?? ''}`.trim()
            : undefined,
        completedAt: status === 'completed' ? Date.now() : undefined,
    });

    if (result.duplicate) {
        return { status: 200, body: { ok: true, event: 'webhook', paypalOrderId, duplicate: true } };
    }
    if (!result.updated) {
        return { status: 202, body: { ok: true, event: 'webhook', paypalOrderId, ignored: 'payment_not_found' } };
    }

    return { status: 200, body: { ok: true, event: 'webhook', paypalOrderId, status } };
}