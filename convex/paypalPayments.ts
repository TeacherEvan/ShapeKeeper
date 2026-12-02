import { v } from 'convex/values';
import { internalMutation, internalAction } from './_generated/server';
import { sha256Hex } from './utils/crypto';

/**
 * PayPal Orders v2 payments.
 *
 * The flow uses PayPal's REST API:
 * 1. Create PayPal order via v2/checkout/orders
 * 2. Redirect buyer to approve URL
 * 3. PayPal sends webhook on payment completion
 * 4. Webhook verifies signature and updates status
 */

const PAYPAL_API_BASE = process.env.PAYPAL_MODE === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';

/** Record a pending PayPal payment when the checkout is initiated. */
export const createPayPalPayment = internalMutation({
    args: {
        orderId: v.string(),
        amountCents: v.number(),
        currency: v.string(),
        displayAmountCents: v.optional(v.number()),
        displayCurrency: v.optional(v.string()),
        game: v.string(),
        productId: v.string(),
        customerEmail: v.optional(v.string()),
        customerName: v.optional(v.string()),
        testMode: v.optional(v.boolean()),
    },
    handler: async (ctx, args) => {
        const now = Date.now();

        // Idempotency: same orderId should not create duplicate pending records
        const existing = await ctx.db
            .query('paypalPayments')
            .withIndex('by_order_id', (q) => q.eq('orderId', args.orderId))
            .first();

        if (existing) {
            // Update if still pending, otherwise leave as-is
            if (existing.status === 'pending') {
                await ctx.db.patch(existing._id, {
                    amountCents: args.amountCents,
                    currency: args.currency,
                    displayAmountCents: args.displayAmountCents ?? existing.displayAmountCents,
                    displayCurrency: args.displayCurrency ?? existing.displayCurrency,
                    game: args.game,
                    productId: args.productId,
                    customerEmail: args.customerEmail ?? existing.customerEmail,
                    customerName: args.customerName ?? existing.customerName,
                    testMode: args.testMode ?? existing.testMode,
                });
            }
            return { id: existing._id, created: false };
        }

        const id = await ctx.db.insert('paypalPayments', {
            orderId: args.orderId,
            paypalOrderId: '', // Will be set after PayPal order creation
            amountCents: args.amountCents,
            currency: args.currency,
            displayAmountCents: args.displayAmountCents,
            displayCurrency: args.displayCurrency,
            status: 'pending',
            game: args.game,
            productId: args.productId,
            customerEmail: args.customerEmail,
            customerName: args.customerName,
            testMode: args.testMode ?? false,
            rawRequestHash: '',
            createdAt: now,
        });
        return { id, created: true };
    },
});

/** Update PayPal order ID after creating the order on PayPal. */
export const setPayPalOrderId = internalMutation({
    args: {
        orderId: v.string(),
        paypalOrderId: v.string(),
    },
    handler: async (ctx, args) => {
        const payment = await ctx.db
            .query('paypalPayments')
            .withIndex('by_order_id', (q) => q.eq('orderId', args.orderId))
            .first();

        if (!payment) {
            return { ok: false, error: 'payment_not_found' };
        }

        await ctx.db.patch(payment._id, {
            paypalOrderId: args.paypalOrderId,
        });

        return { ok: true, id: payment._id };
    },
});

/** Update payment status from webhook. Idempotent via rawRequestHash. */
export const updatePayPalPaymentStatus = internalMutation({
    args: {
        paypalOrderId: v.string(),
        status: v.union(
            v.literal('pending'),
            v.literal('approved'),
            v.literal('completed'),
            v.literal('failed'),
            v.literal('cancelled')
        ),
        paymentMethod: v.optional(v.string()),
        payerEmail: v.optional(v.string()),
        payerName: v.optional(v.string()),
        rawRequestHash: v.string(),
        completedAt: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const now = Date.now();

        // Idempotency: same raw request hash means duplicate webhook
        if (args.rawRequestHash) {
            const existing = await ctx.db
                .query('paypalPayments')
                .withIndex('by_raw_hash', (q) => q.eq('rawRequestHash', args.rawRequestHash))
                .first();

            if (existing) {
                // Already processed this exact webhook payload
                return { id: existing._id, updated: false, duplicate: true };
            }
        }

        const payment = await ctx.db
            .query('paypalPayments')
            .withIndex('by_paypal_order', (q) => q.eq('paypalOrderId', args.paypalOrderId))
            .first();

        if (!payment) {
            // Payment record not found — log but don't fail (webhook may arrive before create)
            return { ok: false, error: 'payment_not_found', paypalOrderId: args.paypalOrderId };
        }

        // Terminal statuses should not be overwritten by later retries
        const terminalStatuses = new Set(['completed', 'failed', 'cancelled']);
        const newStatus = terminalStatuses.has(payment.status) ? payment.status : args.status;

        await ctx.db.patch(payment._id, {
            status: newStatus,
            paymentMethod: args.paymentMethod ?? payment.paymentMethod,
            payerEmail: args.payerEmail ?? payment.payerEmail,
            payerName: args.payerName ?? payment.payerName,
            rawRequestHash: args.rawRequestHash ?? payment.rawRequestHash,
            completedAt: args.completedAt ?? (newStatus === 'completed' ? now : payment.completedAt),
        });

        return { id: payment._id, updated: true, status: newStatus };
    },
});

/** Query: get payment by internal orderId (for frontend success page) */
export const getPayPalPaymentByOrderId = internalMutation({
    args: { orderId: v.string() },
    handler: async (ctx, args) => {
        const payment = await ctx.db
            .query('paypalPayments')
            .withIndex('by_order_id', (q) => q.eq('orderId', args.orderId))
            .first();
        return payment ?? null;
    },
});

/** Query: get payment by PayPal order ID */
export const getPayPalPaymentByPayPalOrderId = internalMutation({
    args: { paypalOrderId: v.string() },
    handler: async (ctx, args) => {
        const payment = await ctx.db
            .query('paypalPayments')
            .withIndex('by_paypal_order', (q) => q.eq('paypalOrderId', args.paypalOrderId))
            .first();
        return payment ?? null;
    },
});

/** Generate PayPal order and return approve URL for frontend redirect. */
export const generatePayPalOrder = internalAction({
    args: {
        clientId: v.string(),
        clientSecret: v.string(),
        orderId: v.string(),
        amountCents: v.number(),
        currency: v.string(),
        returnUrl: v.string(),
        cancelUrl: v.string(),
        testMode: v.optional(v.boolean()),
    },
    handler: async (args) => {
        const {
            clientId,
            clientSecret,
            orderId,
            amountCents,
            currency,
            returnUrl,
            cancelUrl,
            testMode,
        } = args;

        const baseUrl = (testMode ?? true) ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';

        // Step 1: Get access token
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
            const error = await tokenResponse.text();
            throw new Error(`PayPal token request failed: ${tokenResponse.status} ${error}`);
        }

        const tokenData = await tokenResponse.json();
        const accessToken = tokenData.access_token;

        // Step 2: Create PayPal order
        const amount = (amountCents / 100).toFixed(2);
        const orderResponse = await fetch(`${baseUrl}/v2/checkout/orders`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'PayPal-Request-Id': orderId, // Idempotency key
            },
            body: JSON.stringify({
                intent: 'CAPTURE',
                purchase_units: [{
                    reference_id: orderId,
                    custom_id: orderId,
                    description: 'ShapeKeeper donation',
                    amount: {
                        currency_code: currency,
                        value: amount,
                    },
                }],
                application_context: {
                    return_url: returnUrl,
                    cancel_url: cancelUrl,
                    user_action: 'PAY_NOW',
                },
            }),
        });

        if (!orderResponse.ok) {
            const error = await orderResponse.text();
            throw new Error(`PayPal order creation failed: ${orderResponse.status} ${error}`);
        }

        const orderData = await orderResponse.json();
        const paypalOrderId = orderData.id;
        const approveUrl = orderData.links
            ?.find((link: any) => link.rel === 'approve')
            ?.href;

        if (!paypalOrderId || !approveUrl) {
            throw new Error('PayPal order response missing id or approve link');
        }

        return { paypalOrderId, approveUrl, status: orderData.status };
    },
});

/** Capture PayPal order after buyer approval. */
export const capturePayPalOrder = internalAction({
    args: {
        clientId: v.string(),
        clientSecret: v.string(),
        paypalOrderId: v.string(),
        testMode: v.optional(v.boolean()),
    },
    handler: async (args) => {
        const { clientId, clientSecret, paypalOrderId, testMode } = args;

        const baseUrl = (testMode ?? true) ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';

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
            const error = await tokenResponse.text();
            throw new Error(`PayPal token request failed: ${tokenResponse.status} ${error}`);
        }

        const tokenData = await tokenResponse.json();
        const accessToken = tokenData.access_token;

        // Capture the order
        const captureResponse = await fetch(`${baseUrl}/v2/checkout/orders/${paypalOrderId}/capture`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
                'Accept': 'application/json',
            },
            body: JSON.stringify({}),
        });

        if (!captureResponse.ok) {
            const error = await captureResponse.text();
            throw new Error(`PayPal capture failed: ${captureResponse.status} ${error}`);
        }

        const captureData = await captureResponse.json();
        return {
            id: captureData.id,
            status: captureData.status,
            captureId: captureData.purchase_units?.[0]?.payments?.captures?.[0]?.id,
        };
    },
});