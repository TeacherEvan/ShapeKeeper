import { v } from 'convex/values';
import { mutation, internalMutation } from './_generated/server';
import { internal } from './_generated/api';
import { checkRateLimit } from './rateLimit';

/** Product definitions for Shapekeeper monetization */
export const PRODUCTS = {
    'shapekeeper-donation-small': {
        id: 'shapekeeper-donation-small',
        name: 'Shapekeeper Supporter',
        description: "A small donation to support Shapekeeper development",
        amountCents: 500, // R5.00
        currency: 'ZAR',
    },
    'shapekeeper-donation-medium': {
        id: 'shapekeeper-donation-medium',
        name: 'Shapekeeper Champion',
        description: "A medium donation to support Shapekeeper development",
        amountCents: 2000, // R20.00
        currency: 'ZAR',
    },
    'shapekeeper-donation-large': {
        id: 'shapekeeper-donation-large',
        name: 'Shapekeeper Legend',
        description: "A large donation to support Shapekeeper development",
        amountCents: 5000, // R50.00
        currency: 'ZAR',
    },
    'devils-delight-donation-small': {
        id: 'devils-delight-donation-small',
        name: "Devil's Delight Supporter",
        description: "A small donation to support Devil's Delight development",
        amountCents: 500, // R5.00
        currency: 'ZAR',
    },
    'devils-delight-donation-medium': {
        id: 'devils-delight-donation-medium',
        name: "Devil's Delight Champion",
        description: "A medium donation to support Devil's Delight development",
        amountCents: 2000, // R20.00
        currency: 'ZAR',
    },
    'devils-delight-donation-large': {
        id: 'devils-delight-donation-large',
        name: "Devil's Delight Legend",
        description: "A large donation to support Devil's Delight development",
        amountCents: 5000, // R50.00
        currency: 'ZAR',
    },
} as const;

export type ProductId = keyof typeof PRODUCTS;

/** PayPal products (USD settlement, ZAR display) */
export const PAYPAL_PRODUCTS = {
    'shapekeeper-donation-small': {
        id: 'shapekeeper-donation-small',
        name: 'Shapekeeper Supporter',
        description: "A small donation to support Shapekeeper development",
        amountCents: 500, // R5.00 display, USD settlement
        currency: 'USD',
        displayAmountCents: 500,
        displayCurrency: 'ZAR',
    },
    'shapekeeper-donation-medium': {
        id: 'shapekeeper-donation-medium',
        name: 'Shapekeeper Champion',
        description: "A medium donation to support Shapekeeper development",
        amountCents: 2000, // R20.00 display, USD settlement
        currency: 'USD',
        displayAmountCents: 2000,
        displayCurrency: 'ZAR',
    },
    'shapekeeper-donation-large': {
        id: 'shapekeeper-donation-large',
        name: 'Shapekeeper Legend',
        description: "A large donation to support Shapekeeper development",
        amountCents: 5000, // R50.00 display, USD settlement
        currency: 'USD',
        displayAmountCents: 5000,
        displayCurrency: 'ZAR',
    },
    'devils-delight-donation-small': {
        id: 'devils-delight-donation-small',
        name: "Devil's Delight Supporter",
        description: "A small donation to support Devil's Delight development",
        amountCents: 500,
        currency: 'USD',
        displayAmountCents: 500,
        displayCurrency: 'ZAR',
    },
    'devils-delight-donation-medium': {
        id: 'devils-delight-donation-medium',
        name: "Devil's Delight Champion",
        description: "A medium donation to support Devil's Delight development",
        amountCents: 2000,
        currency: 'USD',
        displayAmountCents: 2000,
        displayCurrency: 'ZAR',
    },
    'devils-delight-donation-large': {
        id: 'devils-delight-donation-large',
        name: "Devil's Delight Legend",
        description: "A large donation to support Devil's Delight development",
        amountCents: 5000,
        currency: 'USD',
        displayAmountCents: 5000,
        displayCurrency: 'ZAR',
    },
} as const;

export type PayPalProductId = keyof typeof PAYPAL_PRODUCTS;

/** Initiate an Ozow payment and get the redirect URL. */
export const initiateOzowPayment = mutation({
    args: {
        productId: v.string(),
        customerEmail: v.optional(v.string()),
        customerName: v.optional(v.string()),
        sessionId: v.string(), // Browser session for rate limiting
        returnUrl: v.string(), // Frontend success/cancel URL
    },
    handler: async (ctx, args) => {
        const product = PRODUCTS[args.productId as ProductId];
        if (!product) {
            return { ok: false as const, error: 'invalid_product' };
        }

        // Rate limit: max 5 payment initiations per session per hour
        const rateLimit = await checkRateLimit(ctx, 'initiateOzowPayment', args.sessionId, {
            config: { max: 5, windowMs: 60 * 60 * 1000 },
        });
        if (!rateLimit.allowed) {
            return { ok: false as const, error: 'rate_limited' };
        }

        const payId = `ozow_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        const transactionId = `txn_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

        // Create pending payment record
        const createResult = await ctx.runMutation(internal.ozowPayments.createOzowPayment, {
            transactionId,
            payId,
            amountCents: product.amountCents,
            currency: product.currency,
            game: args.productId.startsWith('devils-delight') ? 'devils-delight' : 'shapekeeper',
            productId: args.productId,
            customerEmail: args.customerEmail,
            customerName: args.customerName,
            testMode: process.env.NODE_ENV !== 'production',
        });

        // Generate Ozow redirect URL
        const siteCode = process.env.OZOW_SITE_CODE;
        const privateKey = process.env.OZOW_PRIVATE_KEY;
        const notifyUrl = `${process.env.CONVEX_SITE_URL}/ozow/webhook`;

        if (!siteCode || !privateKey) {
            return { ok: false as const, error: 'ozow_not_configured' };
        }

        const redirectResult = await ctx.runAction(internal.ozowPayments.generateOzowRedirectUrl, {
            siteCode,
            privateKey,
            payId,
            amountCents: product.amountCents,
            currency: product.currency,
            customerEmail: args.customerEmail,
            customerName: args.customerName,
            returnUrl: args.returnUrl,
            notifyUrl,
            testMode: process.env.NODE_ENV !== 'production',
        });

        return {
            ok: true as const,
            payId,
            redirectUrl: redirectResult.redirectUrl,
            product: {
                id: product.id,
                name: product.name,
                amountCents: product.amountCents,
                currency: product.currency,
            },
        };
    },
});

/** Check Ozow payment status by payId (for frontend polling/success page) */
export const checkOzowPaymentStatus = mutation({
    args: { payId: v.string() },
    handler: async (ctx, args) => {
        const payment = await ctx.runMutation(
            internal.ozowPayments.getOzowPaymentByPayId,
            { payId: args.payId }
        );

        if (!payment) {
            return { ok: false as const, error: 'not_found' };
        }

        return {
            ok: true as const,
            status: payment.status,
            amountCents: payment.amountCents,
            currency: payment.currency,
            paymentMethod: payment.paymentMethod,
            bankName: payment.bankName,
            game: payment.game,
            productId: payment.productId,
            completedAt: payment.completedAt,
        };
    },
});

/** Get list of available products for frontend */
export const getProducts = mutation({
    args: {},
    handler: async () => {
        return Object.entries(PRODUCTS).map(([id, product]) => ({
            productId: id,
            ...product,
        }));
    },
});

/** Get list of available PayPal products for frontend */
export const getPayPalProducts = mutation({
    args: {},
    handler: async () => {
        return Object.entries(PAYPAL_PRODUCTS).map(([id, product]) => ({
            productId: id,
            ...product,
        }));
    },
});

/** Initiate a PayPal payment and get the approve URL. */
export const initiatePayPalPayment = mutation({
    args: {
        productId: v.string(),
        customerEmail: v.optional(v.string()),
        customerName: v.optional(v.string()),
        sessionId: v.string(), // Browser session for rate limiting
        returnUrl: v.string(), // Frontend success/cancel URL
        cancelUrl: v.string(), // Frontend cancel URL
    },
    handler: async (ctx, args) => {
        const product = PAYPAL_PRODUCTS[args.productId as PayPalProductId];
        if (!product) {
            return { ok: false as const, error: 'invalid_product' };
        }

        // Rate limit: max 5 payment initiations per session per hour
        const rateLimit = await checkRateLimit(ctx, 'initiatePayPalPayment', args.sessionId, {
            config: { max: 5, windowMs: 60 * 60 * 1000 },
        });
        if (!rateLimit.allowed) {
            return { ok: false as const, error: 'rate_limited' };
        }

        const orderId = `pp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

        // Create pending payment record
        const createResult = await ctx.runMutation(internal.paypalPayments.createPayPalPayment, {
            orderId,
            amountCents: product.amountCents,
            currency: product.currency,
            displayAmountCents: product.displayAmountCents,
            displayCurrency: product.displayCurrency,
            game: args.productId.startsWith('devils-delight') ? 'devils-delight' : 'shapekeeper',
            productId: args.productId,
            customerEmail: args.customerEmail,
            customerName: args.customerName,
            testMode: process.env.NODE_ENV !== 'production',
        });

        // Generate PayPal order and get approve URL
        const clientId = process.env.PAYPAL_CLIENT_ID;
        const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
        const notifyUrl = `${process.env.CONVEX_SITE_URL}/paypal/webhook`;

        if (!clientId || !clientSecret) {
            return { ok: false as const, error: 'paypal_not_configured' };
        }

        const orderResult = await ctx.runAction(internal.paypalPayments.generatePayPalOrder, {
            clientId,
            clientSecret,
            orderId,
            amountCents: product.amountCents,
            currency: product.currency,
            returnUrl: args.returnUrl,
            cancelUrl: args.cancelUrl,
            testMode: process.env.NODE_ENV !== 'production',
        });

        // Update the payment record with PayPal order ID
        await ctx.runMutation(internal.paypalPayments.setPayPalOrderId, {
            orderId,
            paypalOrderId: orderResult.paypalOrderId,
        });

        return {
            ok: true as const,
            orderId,
            paypalOrderId: orderResult.paypalOrderId,
            approveUrl: orderResult.approveUrl,
            product: {
                id: product.id,
                name: product.name,
                amountCents: product.displayAmountCents,
                currency: product.displayCurrency,
            },
        };
    },
});

/** Check PayPal payment status by orderId (for frontend polling/success page) */
export const checkPayPalPaymentStatus = mutation({
    args: { orderId: v.string() },
    handler: async (ctx, args) => {
        const payment = await ctx.runMutation(
            internal.paypalPayments.getPayPalPaymentByOrderId,
            { orderId: args.orderId }
        );

        if (!payment) {
            return { ok: false as const, error: 'not_found' };
        }

        return {
            ok: true as const,
            status: payment.status,
            amountCents: payment.displayAmountCents ?? payment.amountCents,
            currency: payment.displayCurrency ?? payment.currency,
            paymentMethod: payment.paymentMethod,
            payerEmail: payment.payerEmail,
            payerName: payment.payerName,
            game: payment.game,
            productId: payment.productId,
            completedAt: payment.completedAt,
        };
    },
});