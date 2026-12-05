import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export default defineSchema({
    // Game rooms/sessions
    rooms: defineTable({
        roomCode: v.string(), // 6-character code for joining
        passcode: v.optional(v.string()), // silly [Adjective][Animal] (e.g. "EasterPig"). Optional for pre-migration rooms.
        isOpen: v.optional(v.boolean()), // true = open lobby (no passcode required on join); false = private room requiring passcode
        hostPlayerId: v.string(), // Session ID of the host
        // SHA-256 of the server-issued hostToken. Created in createRoom and
        // required by every host-gated mutation. Optional only because rooms
        // created before this deploy do not have it; the auth helper
        // isAuthorisedHost falls back to a sessionId-only check for those
        // legacy rooms.
        hostTokenHash: v.optional(v.string()),
        gridSize: v.number(), // 5, 10, 20, or 30
        // Host-configured per-turn countdown for the lava timer (seconds).
        // Optional so pre-migration rooms keep working; the server falls back
        // to TIMING_CONSTANTS.TURN_DURATION_MS when unset. 0 = no limit.
        turnDurationSeconds: v.optional(v.number()),
        partyMode: v.optional(v.boolean()), // DEPRECATED: Party Mode removed; accepted and ignored for backward compatibility.
        status: v.union(v.literal('lobby'), v.literal('playing'), v.literal('finished')),
        currentPlayerIndex: v.number(), // Index into players array for current turn
        createdAt: v.number(),
        updatedAt: v.number(),
        // Turn timing metadata (FR-2 / FR-3): authoritative server clock for the
        // online turn countdown. Clients derive their local countdown from these.
        turnStartTime: v.optional(v.number()), // server epoch (ms) when current turn began
        turnEndTime: v.optional(v.number()), // server epoch (ms) when current turn ends
        turnDurationMs: v.optional(v.number()), // 0/undefined = Off; see convex/games/turnTimer.ts
        turnTimerJobId: v.optional(v.id('_scheduled_functions')), // scheduled expireTurn job ID for cancellation
        rematchVotes: v.optional(v.array(v.string())), // sessionIds that asked for a rematch
        lastTurnClientSentAt: v.optional(v.number()), // client send timestamp of last move
        lastTurnServerReceivedAt: v.optional(v.number()), // server receipt timestamp of last move
        completedSquareCount: v.optional(v.number()), // denormalized completed square count (avoids per-move squares.collect())
        securityVersion: v.optional(v.number()), // legacy field on pre-existing production room documents
    })
        .index('by_code', ['roomCode'])
        .index('by_passcode', ['passcode'])
        .index('by_status', ['status'])
        .index('by_status_open', ['status', 'isOpen']),

    // Players in rooms
    players: defineTable({
        roomId: v.id('rooms'),
        sessionId: v.string(), // Browser session identifier
        name: v.string(),
        color: v.string(), // Hex color code
        score: v.number(),
        isReady: v.boolean(),
        isConnected: v.boolean(),
        playerIndex: v.number(), // Turn order (0-5)
        joinedAt: v.number(),
    })
        .index('by_room', ['roomId'])
        .index('by_session', ['sessionId'])
        .index('by_room_and_session', ['roomId', 'sessionId']),

    // Game state - lines drawn
    lines: defineTable({
        roomId: v.id('rooms'),
        lineKey: v.string(), // Normalized line key like "1,2-1,3"
        playerId: v.id('players'), // Who drew this line
        playerIndex: v.number(), // For quick color lookup
        createdAt: v.number(),
    })
        .index('by_room', ['roomId'])
        .index('by_room_and_key', ['roomId', 'lineKey']),

    // Completed squares
    squares: defineTable({
        roomId: v.id('rooms'),
        squareKey: v.string(), // Key like "1,2" for row,col
        playerId: v.id('players'), // Who completed this square
        playerIndex: v.number(), // For quick color lookup
        multiplier: v.optional(
            v.object({
                type: v.union(v.literal('multiplier'), v.literal('truthOrDare')),
                value: v.optional(v.number()),
            })
        ),
        taps: v.optional(v.number()),
        effectiveMultiplier: v.optional(
            v.object({
                type: v.union(v.literal('multiplier'), v.literal('truthOrDare')),
                value: v.optional(v.number()),
            })
        ),
        // Set by revealMultiplierHandler on first successful reveal. Stops a
        // hostile client from re-calling revealMultiplier to apply the bonus
        // a second time. The browser's revealedMultipliers Set is UI-only;
        // this is the authoritative flag.
        multiplierRevealed: v.optional(v.boolean()),
        createdAt: v.number(),
    })
        .index('by_room', ['roomId'])
        .index('by_room_and_key', ['roomId', 'squareKey']),

    // Per-sessionId sliding-window rate-limit buckets (N9 follow-up).
    // Keyed by `${action}:${sessionId}` so a single client cannot bypass
    // the limit by joining a new room. Window state lives here, not on
    // the room document, because rate limits are per-actor, not per-room.
    // The convex-helpers `@convex-dev/rate-limiter` package is the
    // production-grade replacement when this branch adopts it.
    rateLimits: defineTable({
        key: v.string(), // e.g. "drawLine:session_abc"
        windowStart: v.number(), // server epoch (ms) when the current window began
        count: v.number(), // requests consumed in the current window
    })
        .index('by_key', ['key'])
        .index('by_window_start', ['windowStart']),
    // Purchased entitlements (Lemon Squeezy). The licence key itself is never
    // stored — only its SHA-256 hash, computed by the webhook relay, plus the
    // instance id LS issues per activation. checkEntitlement returns no PII, so
    // the public query cannot become a key-disclosure oracle.
    entitlements: defineTable({
        licenseKeyHash: v.string(),
        instanceId: v.string(),
        productId: v.string(),
        storeId: v.string(),
        orderId: v.optional(v.string()),
        status: v.union(v.literal('active'), v.literal('revoked')),
        seats: v.number(),
        createdAt: v.number(),
        lastValidatedAt: v.optional(v.number()),
        revokedAt: v.optional(v.number()),
    })
        .index('by_license_hash', ['licenseKeyHash'])
        .index('by_instance', ['instanceId'])
        .index('by_status', ['status']),
    // Paystack-issued unlock licences (South Africa, low-price volume lane).
    // Kept separate from the Lemon Squeezy entitlements so either store can be
    // retired without migrating the other. The key is stored internally ONLY so
    // a buyer can re-open the checkout with the same reference and see it again;
    // no public query ever reads this table.
    // MIGRATION STEP 1 (loosen): key and email made optional for migration.
    // MIGRATION STEP 2: Run licences.migrateKeysPublic to clear key/email fields.
    // MIGRATION STEP 3 (tighten): Deploy schema without key/email columns.
    paystackLicences: defineTable({
        keyHash: v.string(), // SHA-256 of the licence key — the validation lookup
        key: v.optional(v.string()), // plaintext, internal-only (never exposed by a public query) — optional for migration
        reference: v.string(), // Paystack transaction reference (idempotency key)
        email: v.optional(v.string()), // optional for migration
        amountKobo: v.number(),
        status: v.union(v.literal('active'), v.literal('revoked')),
        createdAt: v.number(),
        revokedAt: v.optional(v.number()),
    })
        .index('by_key_hash', ['keyHash'])
        .index('by_reference', ['reference']),
    // Refund tombstones. A refund webhook can arrive before any licence exists;
    // the marker stops a later out-of-order charge.success from minting an
    // active licence for money that was already returned.
    paystackRefunds: defineTable({
        reference: v.string(),
        createdAt: v.number(),
    }).index('by_reference', ['reference']),
});
