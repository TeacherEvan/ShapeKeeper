import { v } from 'convex/values';
import { internalMutation, internalQuery } from './_generated/server';
import { checkRateLimit } from './rateLimit';

/**
 * Paystack unlock licences — internal-only ledger.
 *
 * The game validates a licence key by sending its SHA-256 hash to the public
 * HTTP endpoint in http.ts. That endpoint calls `getByHash` here. Nothing in
 * this module is a public `query`/`mutation`: Convex does not expose internal
 * functions over the public API, so key material and buyer email cannot be
 * pulled from a browser by guessing a function name.
 */

/** Idempotent issuance: one Paystack reference can never mint two licences. */
export const issue = internalMutation({
    args: {
        keyHash: v.string(),
        reference: v.string(),
        amountKobo: v.number(),
    },
    handler: async (ctx, args) => {
        // Atomic: the refund marker is checked in the SAME mutation that inserts
        // the licence. A refund webhook landing between the caller's read and
        // this write cannot be overtaken by an active licence being minted.
        const refunded = await ctx.db
            .query('paystackRefunds')
            .withIndex('by_reference', (q) => q.eq('reference', args.reference))
            .first();
        if (refunded) {
            return { refunded: true as const, key: '', created: false, reference: args.reference };
        }

        const existing = await ctx.db
            .query('paystackLicences')
            .withIndex('by_reference', (q) => q.eq('reference', args.reference))
            .first();

        if (existing) {
            return {
                key: '',
                created: false,
                reference: args.reference,
                status: existing.status,
            };
        }

        const id = await ctx.db.insert('paystackLicences', {
            keyHash: args.keyHash,
            reference: args.reference,
            amountKobo: args.amountKobo,
            status: 'active',
            createdAt: Date.now(),
        });
        return { key: '', created: true, reference: args.reference, id };
    },
});

/** Validation lookup used by POST /license/validate. */
export async function getByHashHandler(ctx: any, args: { keyHash: string }) {
    const row = await ctx.db
        .query('paystackLicences')
        .withIndex('by_key_hash', (q: any) => q.eq('keyHash', args.keyHash))
        .first();
    if (!row || row.status !== 'active') {
        return { valid: false };
    }
    // Defense-in-depth: never validate an active row if a refund tombstone exists.
    if (row.reference) {
        const refunded = await ctx.db
            .query('paystackRefunds')
            .withIndex('by_reference', (q: any) => q.eq('reference', row.reference))
            .first();
        if (refunded) return { valid: false };
    }
    return { valid: true };
}

export const getByHash = internalQuery({
    args: { keyHash: v.string() },
    handler: getByHashHandler,
});

/** Re-display the key when a buyer returns to checkout with their reference. */
export const getByReference = internalQuery({
    args: { reference: v.string() },
    handler: async (ctx, args) => {
        const row = await ctx.db
            .query('paystackLicences')
            .withIndex('by_reference', (q) => q.eq('reference', args.reference))
            .first();
        if (!row) return null;
        // Return only non-PII fields. Plaintext key and email are no longer exposed.
        return { status: row.status, amountKobo: row.amountKobo, createdAt: row.createdAt };
    },
});

/**
 * Refund/dispute path: atomically tombstone in paystackRefunds AND revoke
 * any matching paystackLicences row in one Convex mutation.
 */
export async function revokeByReferenceHandler(ctx: any, args: { reference: string }) {
    const existingRefund = await ctx.db
        .query('paystackRefunds')
        .withIndex('by_reference', (q: any) => q.eq('reference', args.reference))
        .first();
    if (!existingRefund) {
        await ctx.db.insert('paystackRefunds', {
            reference: args.reference,
            createdAt: Date.now(),
        });
    }
    const row = await ctx.db
        .query('paystackLicences')
        .withIndex('by_reference', (q: any) => q.eq('reference', args.reference))
        .first();
    if (!row) return { revoked: false, matched: false };
    if (row.status !== 'revoked') {
        await ctx.db.patch(row._id, { status: 'revoked', revokedAt: Date.now() });
    }
    return { revoked: true, matched: true };
}

export const revokeByReference = internalMutation({
    args: { reference: v.string() },
    handler: revokeByReferenceHandler,
});

/** Record a refund independently of whether a licence row exists yet. */
export const markRefunded = internalMutation({
    args: { reference: v.string() },
    handler: async (ctx, args) => {
        const existing = await ctx.db
            .query('paystackRefunds')
            .withIndex('by_reference', (q) => q.eq('reference', args.reference))
            .first();
        if (existing) return { created: false };
        await ctx.db.insert('paystackRefunds', {
            reference: args.reference,
            createdAt: Date.now(),
        });
        return { created: true };
    },
});

/** True when this Paystack reference has been refunded. */
export const isRefunded = internalQuery({
    args: { reference: v.string() },
    handler: async (ctx, args) => {
        const row = await ctx.db
            .query('paystackRefunds')
            .withIndex('by_reference', (q) => q.eq('reference', args.reference))
            .first();
        return row !== null;
    },
});

/** Sliding-window rate-limit check callable from HTTP actions (e.g. /paystack/verify). */
export const consumeHttpRateLimit = internalMutation({
    args: { action: v.string(), key: v.string() },
    handler: async (ctx, args) => {
        return await checkRateLimit(ctx, args.action, args.key);
    },
});

/**
 * MIGRATION (Step 2): Clear plaintext key and email fields from all paystackLicences rows.
 * Run via Convex dashboard or CLI after upgrading plan: npx convex run licences.migrateKeysPublic
 * Then deploy tighten schema (Step 3) to drop the columns.
 */
export const migrateKeysPublic = internalMutation({
    args: { cursor: v.optional(v.union(v.string(), v.null())) },
    handler: async (ctx, args) => {
        const query = ctx.db.query('paystackLicences');
        let rows;
        let continueCursor: string | null = null;
        let isDone = true;
        if (typeof query.paginate === 'function') {
            const page = await query.paginate({ numItems: 200, cursor: args.cursor ?? null });
            rows = page.page;
            continueCursor = page.continueCursor;
            isDone = page.isDone;
        } else {
            rows = await query.take(200);
            isDone = rows.length < 200;
        }
        let cleared = 0;
        for (const row of rows) {
            if (row.key !== undefined || row.email !== undefined) {
                await ctx.db.patch(row._id, { key: undefined, email: undefined });
                cleared++;
            }
        }
        return { cleared, continueCursor, isDone, hasMore: !isDone };
    },
});
