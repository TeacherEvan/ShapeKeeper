import { v } from 'convex/values';
import { internalMutation, internalAction } from './_generated/server';
import { sha256Hex } from './utils/crypto';
import { ozowHash } from './utils/sha512';

/**
 * Ozow Instant EFT payments.
 *
 * The flow is bank-to-bank with no licence keys. The Ozow transaction id is the
 * authoritative reference. We store the raw request hash for idempotency.
 */

/** Record a pending Ozow payment when the checkout is initiated. */
export const createOzowPayment = internalMutation({
    args: {
        transactionId: v.string(),
        payId: v.string(),
        amountCents: v.number(),
        currency: v.string(),
        game: v.string(),
        productId: v.string(),
        customerEmail: v.optional(v.string()),
        customerName: v.optional(v.string()),
        testMode: v.optional(v.boolean()),
    },
    handler: async (ctx, args) => {
        const now = Date.now();

        // Idempotency: same payId should not create duplicate pending records
        const existing = await ctx.db
            .query('ozowPayments')
            .withIndex('by_pay_id', (q) => q.eq('payId', args.payId))
            .first();

        if (existing) {
            // Update if still pending, otherwise leave as-is
            if (existing.status === 'pending') {
                await ctx.db.patch(existing._id, {
                    amountCents: args.amountCents,
                    currency: args.currency,
                    game: args.game,
                    productId: args.productId,
                    customerEmail: args.customerEmail ?? existing.customerEmail,
                    customerName: args.customerName ?? existing.customerName,
                    testMode: args.testMode ?? existing.testMode,
                });
            }
            return { id: existing._id, created: false };
        }

        const id = await ctx.db.insert('ozowPayments', {
            transactionId: args.transactionId,
            payId: args.payId,
            amountCents: args.amountCents,
            currency: args.currency,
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

/** Update payment status from webhook. Idempotent via rawRequestHash. */
export const updateOzowPaymentStatus = internalMutation({
    args: {
        transactionId: v.string(),
        status: v.union(
            v.literal('pending'),
            v.literal('completed'),
            v.literal('failed'),
            v.literal('cancelled')
        ),
        paymentMethod: v.optional(v.string()),
        bankName: v.optional(v.string()),
        rawRequestHash: v.string(),
        completedAt: v.optional(v.number()),
    },
    handler: async (ctx, args) => {
        const now = Date.now();

        // Idempotency: same raw request hash means duplicate webhook
        const existing = await ctx.db
            .query('ozowPayments')
            .withIndex('by_raw_hash', (q) => q.eq('rawRequestHash', args.rawRequestHash))
            .first();

        if (existing) {
            // Already processed this exact webhook payload
            return { id: existing._id, updated: false, duplicate: true };
        }

        const payment = await ctx.db
            .query('ozowPayments')
            .withIndex('by_transaction', (q) => q.eq('transactionId', args.transactionId))
            .first();

        if (!payment) {
            // Payment record not found — log but don't fail (webhook may arrive before create)
            return { ok: false, error: 'payment_not_found', transactionId: args.transactionId };
        }

        // Terminal statuses should not be overwritten by later retries
        const terminalStatuses = new Set(['completed', 'failed', 'cancelled']);
        const newStatus = terminalStatuses.has(payment.status) ? payment.status : args.status;

        await ctx.db.patch(payment._id, {
            status: newStatus,
            paymentMethod: args.paymentMethod ?? payment.paymentMethod,
            bankName: args.bankName ?? payment.bankName,
            rawRequestHash: args.rawRequestHash,
            completedAt: args.completedAt ?? (newStatus === 'completed' ? now : payment.completedAt),
        });

        return { id: payment._id, updated: true, status: newStatus };
    },
});

/** Query: get payment by payId (for frontend success page) */
export const getOzowPaymentByPayId = internalMutation({
    args: { payId: v.string() },
    handler: async (ctx, args) => {
        const payment = await ctx.db
            .query('ozowPayments')
            .withIndex('by_pay_id', (q) => q.eq('payId', args.payId))
            .first();
        return payment ?? null;
    },
});

/** Query: get payment by transactionId */
export const getOzowPaymentByTransactionId = internalMutation({
    args: { transactionId: v.string() },
    handler: async (ctx, args) => {
        const payment = await ctx.db
            .query('ozowPayments')
            .withIndex('by_transaction', (q) => q.eq('transactionId', args.transactionId))
            .first();
        return payment ?? null;
    },
});

/** Generate Ozow redirect URL for frontend */
export const generateOzowRedirectUrl = internalAction({
    args: {
        siteCode: v.string(),
        privateKey: v.string(),
        payId: v.string(),
        amountCents: v.number(),
        currency: v.string(),
        customerEmail: v.optional(v.string()),
        customerName: v.optional(v.string()),
        returnUrl: v.string(),
        notifyUrl: v.string(),
        testMode: v.optional(v.boolean()),
        isTest: v.optional(v.boolean()),
    },
    handler: async (args) => {
        // Ozow redirect URL format:
        // https://api.ozow.com/PostPayment?siteCode={siteCode}&countryCode=ZA&currencyCode=ZAR
        // &amount={amount}&transactionReference={payId}&customerEmail={email}
        // &customerName={name}&isTest={true|false}&cancelUrl={returnUrl}&errorUrl={returnUrl}
        // &successUrl={returnUrl}&notifyUrl={notifyUrl}&hash={sha256_hash}

        const {
            siteCode,
            privateKey,
            payId,
            amountCents,
            currency,
            customerEmail,
            customerName,
            returnUrl,
            notifyUrl,
            testMode,
            isTest,
        } = args;

        const amount = (amountCents / 100).toFixed(2);
        const testFlag = (testMode ?? isTest ?? false) ? 'true' : 'false';

        // Ozow post hash: SHA-512 over 17 posted fields + private key, all
        // lowercased. Field order is fixed by the Payments API spec.
        const fields = [
            siteCode,                       // 1  SiteCode
            'ZA',                           // 2  CountryCode
            currency,                       // 3  CurrencyCode
            amount,                         // 4  Amount (2dp)
            payId,                          // 5  TransactionReference
            '',                             // 6  BankReference (always empty)
            '', '', '', '', '',             // 7-11 Optional1..5
            customerName ?? '',             // 12 Customer
            returnUrl,                      // 13 CancelUrl
            returnUrl,                      // 14 ErrorUrl
            returnUrl,                      // 15 SuccessUrl
            notifyUrl,                      // 16 NotifyUrl
            testFlag,                       // 17 IsTest
        ];
        const hash = ozowHash(fields, privateKey);

        const params = new URLSearchParams({
            siteCode,
            countryCode: 'ZA',
            currencyCode: currency,
            amount,
            transactionReference: payId,
            isTest: testFlag,
            cancelUrl: returnUrl,
            errorUrl: returnUrl,
            successUrl: returnUrl,
            notifyUrl,
            hashCheck: hash,
        });

        if (customerName) params.set('customer', customerName);

        const redirectUrl = `https://api.ozow.com/PostPayment?${params.toString()}`;

        return { redirectUrl, hash };
    },
});