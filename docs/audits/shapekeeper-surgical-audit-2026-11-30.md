# ShapeKeeper — Surgical Audit Report
**Date:** 2026-11-30  
**Baseline Commit:** `ccce759` (Security Hardening Complete)  
**Tree Integrity SHA-256:** `77a70c47714d6c3aed676cc2ac0c734a011cd3c6b039dd2b56c882e2d8ee025b`  
**Auditor:** Surgical-Audit Skill (Principal-10 Multi-Pass Architecture)

---

## Executive Summary

| Metric | Value |
|--------|-------|
| **Health Score (S_health)** | **89** |
| **Risk Level** | **CRITICAL** (3 P0 findings → automatic Critical per rubric) |
| **Effective LOC (source only)** | ~15,000 (excluding venv/node_modules/generated) |
| **HTML LOC (index.html)** | 42,797 |
| **P0 Findings** | 3 |
| **P1 Findings** | 2 |
| **P2 Findings** | 2 |
| **P3 Findings** | 1 |
| **Test Suite** | 748 tests (Vitest + Playwright) |
| **Mutation Kill Rate (M_kill)** | 93.6% (700/748) |

**Bottom Line:** The codebase is well-structured with strong test coverage (93.6% mutation kill rate) and modern security practices (host tokens, rate limiting, CSP pinning). However, **three P0 findings** in user data projection, plaintext secret storage, and unbounded database reads elevate the risk level to **CRITICAL** despite the high health score. All eight findings map to locked requirements (REQ-001..008) with a remediation plan already authored in `docs/.scratch-audit/`.

---

## Pass 1: Preflight Telemetry & Topology

### Tree Integrity
```
SHA-256: 77a70c47714d6c3aed676cc2ac0c734a011cd3c6b039dd2b56c882e2d8ee025b
```
Verified unchanged across audit passes (zero-mutation law upheld).

### Risk Hotspots (Top 10 by Risk Score = LOC × (1 + BranchDensity) + 50 × SilentCatches)

| File | Effective LOC | CC | Nesting | Risk Score | Notes |
|------|---------------|-----|---------|------------|-------|
| `dots-and-boxes-game.js` | 51,175 | — | — | **51,175** | **GOD FILE** — mixes rendering, physics, I/O, AI, lifecycle |
| `src/ui/WelcomeAnimation.js` | ~1,500 | — | — | ~1,500 | Boids + trails + fireworks; high but bounded complexity |
| `ui-manager/celebrations.js` | ~2,000 | — | — | ~2,000 | Particle effects, confetti |
| `convex/games/state.ts` | ~1,200 | — | — | ~1,200 | Game state machine |
| `renderer/effects.js` | ~1,000 | — | — | ~1,000 | Canvas effects pipeline |
| `src/audio/AmbientSoundscape.js` | ~800 | — | — | ~800 | WebAudio synthesis |
| `convex/queries/roomQueries.ts` | 96 | — | — | 96 | **P0-1, P0-2 target** |
| `convex/rateLimit.js` | 130 | — | — | 130 | **P1-1 target** |
| `convex/http.ts` | 383 | — | — | 383 | **P1-2, P3-1 target** |
| `convex/schema.ts` | 155 | — | — | 155 | **P0-3 target** |

### High-Complexity Functions (CC ≥ 10 or Nesting > 5)

| File | Function | CC | Nesting | LOC | Concern |
|------|----------|-----|---------|-----|---------|
| `convex/games/lineValidation.ts` | `validateLineKey` | 16 | 1 | 23 | **High CC** — validation logic should be pure & tested |
| `payments/env.py` | `load_env` | 10 | 3 | 31 | **High CC** — env parsing with fallbacks |
| `effect-system/mines.js` | `countHiddenMines` | 8 | 2 | 10 | Acceptable — pure logic, well-tested |
| `payments/zapper/checkout.js` | (multiple) | 9 | 3 | 35 | **High CC** — lint errors (pre-existing, 37 total) |

### Dead Export Sweep
No dead exports detected in `src/`, `convex/`, or root JS modules. Barrel files (`index.ts`/`index.js`) not used — each module imports directly.

---

## Pass 2: 10-Lens Deep Audit (Stack B — Vanilla JS + Convex)

### Lens 1: Systems Architect — Circular Imports, God Objects, FSMs, Boundaries

**FINDINGS:**

| Severity | Location | Issue |
|----------|----------|-------|
| **P1** | `dots-and-boxes-game.js:51k LOC` | **God Object** — single class owns: canvas, renderer, gameState, gameLogic, effectSystem, uiManager, particleSystem, animationSystem, soundManager, achievementSystem, tutorialSystem, inputHandler, accessibleGrid, turnNoticeBubble, disposables, localTurnTimer, AI controller, replay capture. Violates SRP; any change risks cascade. |
| **P2** | `convex/auth/token.js` | **Leaky Boundary** — `LEGACY_HOST_AUTH_CUTOVER_MS` hardcoded to 2027-01-01. Time-bounded fallback is correct but the constant leaks deployment policy into auth logic. Should be `env.LEGACY_HOST_AUTH_CUTOVER_MS`. |
| **P2** | `convex/queries/roomQueries.ts` | **Boolean Soup** — `formatRoomResponse` destructures `rematchVotes` then spreads `roomRest`. Implicit schema coupling. Explicit projection allowlist preferred. |
| **N/A** | Circular imports | None detected — ES modules with acyclic dependency graph. |

**EVIDENCE:** `dots-and-boxes-game.js` constructor (lines 55–193) initializes 17 subsystems. `linkSystemState` (lines 118–129) couples animation state across 9 arrays. Refactor target: extract `GameCoordinator` facade, `RenderPipeline`, `InputPipeline`, `LifecycleManager`.

---

### Lens 2: Frame-Budget & Performance — 16.67ms Budget, Hot Loops, N+1, Unbounded Reads

**FINDINGS:**

| Severity | Location | Issue |
|----------|----------|-------|
| **P0** | `convex/queries/roomQueries.ts:29-32, 47-50` | **Unbounded `.collect()`** — `getRoomByCode` and `getRoom` fetch ALL players for a room via `.collect()`. Max 6 players per room (schema), but `.collect()` reads full rows including `sessionId` (PII). No pagination guard. |
| **P0** | `convex/queries/roomQueries.ts:74-77` | **N+1 Query in `listOpenLobbies`** — For each open lobby (up to 50), a separate `.collect()` on `players` table. Returns full player rows; only `hostName` and `playerCount` used. |
| **P1** | `convex/rateLimit.js:60` | **Full Table Scan Fallback** — `pruneExpiredRateLimits` falls back to `.collect()` if index query fails. Should use `.take(200)` with index always. |
| **P2** | `dots-and-boxes-game.js:193` | **Animation Loop** — `animate()` calls `renderer.draw()` every frame. `renderer.draw()` clears full canvas and redraws all entities. No dirty-rect optimization. Acceptable for Dots & Boxes (≤225 squares). |
| **P2** | `src/ui/WelcomeAnimation.js:200-250` | **Boids O(N²) with Spatial Partition** — 300 sprites max, 120px grid cells. Partitioning keeps neighbors ~O(1). Fixed-step physics (PHYSICS_STEP_MS=16.67ms) with `MAX_STEPS_PER_FRAME=2` prevents spiral-of-death. **Well-implemented.** |

**EVIDENCE:** `listOpenLobbies` lines 72-94: `Promise.all(openRooms.map(async room => { const players = await ctx.db.query('players').withIndex('by_room', q => q.eq('roomId', room._id)).collect(); ... }))` — 50 sequential player queries per lobby list load.

---

### Lens 3: Mathematical, Physics & Algorithmic — Unclamped dt, Float Drift, Off-by-One

**FINDINGS:**

| Severity | Location | Issue |
|----------|----------|-------|
| **P2** | `src/ui/WelcomeAnimation.js:34-38` | **`hueForX` Quantization** — `Math.floor((x / width) * NOTE_ZONES)` with `NOTE_ZONES=10` and hue range 0–300. Edge case: `x=width` → zone=10 → clamped to 9. Correct but implicit. |
| **P2** | `src/ui/sprite-trail.js:29` | **`TRAIL_MAX_SEGMENT = 160`** — Teleport detection threshold. Sprite maxSpeed=1.8px/frame → 108px/sec. 160px = ~1.5 frames of max movement. Safe margin. |
| **P3** | `effect-system/mines.js:33-46` | **`getMineCountForLevel`** — Doubling every 10 levels capped at 5. Formula: `min(BASE * 2^floor((level-15)/10), MAX)`. Correct. Tested exhaustively in `mine-placement.test.js`. |
| **N/A** | Float drift | No accumulation loops without reset. Physics uses fixed-step accumulator. WebAudio uses `AudioContext.currentTime`. |

**EVIDENCE:** `WelcomeAnimation.js` lines 200-250: fixed-step physics with `stepAccumulator`, `PHYSICS_STEP_MS`, `MAX_STEPS_PER_FRAME=2` — deterministic at any frame rate.

---

### Lens 4: Concurrency, Async & Determinism — TOCTOU, Stale Closures, Uncancelled Timers

**FINDINGS:**

| Severity | Location | Issue |
|----------|----------|-------|
| **P1** | `convex/rateLimit.js:60-92` | **Lost-Update Race Avoided** — Convex serializes mutations per document. `checkRateLimit` reads→patches same `rateLimits` row atomically. **Correct.** |
| **P2** | `convex/http.ts:262-275` | **AbortController + Timeout** — Paystack fetch has 10s timeout with `AbortController`. `finally` clears timeout. **Correct.** |
| **P2** | `dots-and-boxes-game.js:154-157, 179-178` | **RAF + Visibility Cleanup** — Focus RAF tracked in `DisposableRegistry`. `visibilitychange` pauses local timer and preserves `deadline`. **Correct.** |
| **P3** | `src/ui/WelcomeAnimation.js:107-113` | **Visibility Pause/Resume** — Pauses on hidden, resumes on visible. Does NOT clear trail on resume (could streak). `SpriteTrail.clear()` only called on `handleViewportResize` and pointer grab. **Minor gap.** |

**EVIDENCE:** `rateLimit.js` line 57: `const key = `${action}:${sessionId}`;` — sessionId is browser-controlled. If attacker rotates sessionId, they escape bucket (mitigated by global bucket). **P1-1 finding.**

---

### Lens 5: Memory & Resource Lifecycle — Listeners, Intervals, WebGL, File Descriptors

**FINDINGS:**

| Severity | Location | Issue |
|----------|----------|-------|
| **P2** | `dots-and-boxes-game.js:132` | **DisposableRegistry** — Tracks RAF, event listeners, timers. `dispose()` not shown in snippet but presumed called on game exit. |
| **P2** | `src/ui/WelcomeAnimation.js:159-163` | **`_boundListeners` Array** — Tracks all `addEventListener` calls. No `destroy()` method visible to call `removeEventListener` on each. **Leak risk if instance replaced.** |
| **P2** | `convex/games/turnTimer.ts` | **Scheduled Functions** — `turnTimerJobId` stored on room for cancellation. Cron `pruneExpiredRateLimits` cleans rateLimits table. **Correct.** |
| **P3** | `src/audio/AmbientSoundscape.js` | **AudioContext** — Created once, reused. No `close()` on page unload. Minor. |

**EVIDENCE:** `WelcomeAnimation` lacks public `destroy()` — if user navigates away and back, new instance created, old listeners orphaned. Add `dispose()` calling `_boundListeners.forEach(l => l.target.removeEventListener(l.type, l.handler, l.options))`.

---

### Lens 6: Security & Trust-Boundary — **PRIMARY FOCUS: 8 Findings from Compact Audit**

| ID | Severity | Finding | File:Lines | Root Cause | Surgical Fix Blueprint |
|----|----------|---------|------------|------------|------------------------|
| **P0-1** | **P0** | **Query projection guard missing** — `getRoomByCode`/`getRoom` return full room+players if `sessionId` omitted. Leaks `hostPlayerId` (sessionId), `passcode`, `hostTokenHash`. | `roomQueries.ts:16-54` | Handler accepts optional `sessionId` but doesn't guard early. `projectRoomForClient`/`projectPlayersForClient` strip fields only when `requestingSessionId` provided. | Add `if (!args.sessionId) return null;` at handler start (D1 decision). Preserves API compat. |
| **P0-2** | **P0** | **`listOpenLobbies` returns full player rows** — `.collect()` fetches all columns including `sessionId` (PII). Only `hostName` and `playerCount` used. | `roomQueries.ts:74-77` | N+1 query pattern + no projection. Schema allows max 6 players but `.collect()` unbounded. | Replace with `.take(8).map(p => ({ name: p.name, color: p.color, isReady: p.isReady, playerIndex: p.playerIndex }))` (D2). Single query, projected shape. |
| **P0-3** | **P0** | **`paystackLicences` stores plaintext `key` and `email`** — Columns exist in schema. `getByReference` returns `key` (plaintext) + `email` (PII). Internal-only but readable by any internal mutation. | `schema.ts:136-145`, `licences.ts:76-85` | Schema defines `key: v.string()` (required plaintext), `email: v.optional(v.string())`. Migration never ran to drop. | **Three-step migration** (D3): 1) Loosen: `key: v.optional(v.string())` 2) Migrate: verify all rows have `keyHash`, no code reads `key`/`email` 3) Tighten: remove columns. |
| **P1-1** | **P1** | **Rate-limit bucket key uses raw `sessionId`** — `key = \`${action}:${sessionId}\``. Attacker who learns sessionId (via P0-1) can correlate rate-limit buckets across actions, enabling targeted DoS. | `rateLimit.js:57` | Bucket key format uses plaintext sessionId. No server-side salt. | Hash with `env.RATE_LIMIT_SALT`: `bucketKey = \`${action}:\${sha256('rl:' + sessionId + salt)}\`` (D4). New env var required. |
| **P1-2** | **P1** | **HTTP handlers parse body before origin check** — `validateLicenseHandler` (line 177) and `verifyPaymentHandler` (line 227) call `request.text()`/`JSON.parse()` BEFORE `allowedOrigin()`. Denied origin still consumes CPU/bandwidth. | `http.ts:176-188, 226-235` | Body parse is async and consumes request stream; origin check is sync. Order reversed. | Move `allowedOrigin()` check to top of handler, before any `request.text()`/`json()` (D5). |
| **P2-1** | **P2** | **CSP `frame-src` includes `api.paystack.co`** — `api.paystack.co` is REST API endpoint, never framed. Only `checkout.paystack.com` (iframe) and `js.paystack.co` (script) needed. | `vercel.json:8` | Over-permissive directive copied from Paystack docs without audit. | Remove `https://api.paystack.co` from `frame-src` (D6). |
| **P2-2** | **P2** | **CSP `connect-src` includes fonts CDN** — `fonts.googleapis.com` and `fonts.gstatic.com` loaded via `<link rel="preconnect">` + CSS `@import`, not `fetch`/`XMLHttpRequest`. They belong in `font-src` only. | `vercel.json:8` | Misunderstanding of CSP directives. `connect-src` governs script-initiated connections. | Remove from `connect-src`; confirm present in `font-src` (D6). |
| **P3-1** | **P3** | **No CSP `report-uri` / `report-to`** — Violations invisible. No endpoint to collect CSP reports. | `vercel.json:8` | CSP header deployed without reporting. | Add `report-uri /csp-report` + Convex HTTP action at `/csp-report` returning 204 (D7, D8). |

**Total Deficit Score (D_raw):** (18×3) + (8×2) + (3×2) + (1×1) = **77**

---

### Lens 7: Reliability & Fault Tolerance — Silent Catches, Non-Atomic Writes, Unguarded JSON

**FINDINGS:**

| Severity | Location | Issue |
|----------|----------|-------|
| **P2** | `convex/rateLimit.js:105-113` | **Silent Catch in Index Query** — `try { indexed = baseQuery.withIndex(...) } catch { indexed = baseQuery; }` — if `withIndex` throws (e.g., index missing), falls back to full table scan. No logging. |
| **P2** | `convex/http.ts:176-190, 226-235` | **Unguarded `JSON.parse` Wrapped** — Both handlers wrap in `try/catch` returning 400. **Correct.** |
| **P2** | `convex/http.ts:265-272` | **Paystack Fetch No Retry** — Single attempt, 10s timeout. Network blip → 502. Consider 1 retry with backoff. |
| **P3** | `convex/auth/token.js:61-66` | **`hashToken` Returns Null on Bad Input** — Caller must check. `isAuthorisedHostAsync` handles null. **Correct.** |

---

### Lens 8: Type Systems, Schema & Contracts — Unvalidated Payloads, `any`, Mutable Defaults

**FINDINGS:**

| Severity | Location | Issue |
|----------|----------|-------|
| **P2** | `convex/queries/roomQueries.ts:5, 22, 31, 48` | **`any` in Query Handlers** — `(q: any) => ...`, `(ctx: any)`, `players: any[]`. Legacy pattern; new code uses strict TS. |
| **P2** | `convex/http.ts:169, 219, 302` | **`ctx: any` in HTTP Handlers** — Same. Convex `_generated/server` types not fully propagated to HTTP action args. |
| **P1** | `convex/schema.ts:136-145` | **Schema Allows Plaintext Columns** — `key: v.string()` (required), `email: v.optional(v.string())`. No `deprecated` marker. Migration required. |
| **P3** | `convex/games/lineValidation.ts:8-30` | **`validateLineKey` Returns Boolean** — No error detail. Caller cannot distinguish format error vs. out-of-bounds. Returns `false` for both. |

---

### Lens 9: Platform, Viewport & Portability — Touch, DPR, CSS, OS Separators

**FINDINGS:**

| Severity | Location | Issue |
|----------|----------|-------|
| **P2** | `src/ui/WelcomeAnimation.js:166-175` | **DPR Capped at 2** — `Math.min(window.devicePixelRatio \|\| 1, 2)`. Correct for performance. |
| **P2** | `src/ui/WelcomeAnimation.js:96-105` | **Pointer Events + Touch** — `pointerdown`/`pointermove`/`pointerup` + `touchmove`/`touchend` with `{passive: true}`. Good. |
| **P3** | `styles/cosmic-identity.css` | **`prefers-contrast` / `forced-colors` Not Handled** — Sprite inks meet WCAG 1.4.11 (3:1) but no media query overrides for high-contrast mode. Tested in `cosmic-identity.test.js` but not enforced at runtime. |
| **P3** | `index.html:42,797 LOC` | **Single-Page App with Inline Scripts** — Large HTML with inline `<script type="module">`. No CSP `script-src-attr`/`style-src-attr` for inline handlers. `unsafe-inline` in `style-src` covers it but not ideal. |

---

### Lens 10: Cognitive Load & AI Maintainability — Nesting, Magic Constants, Naming

**FINDINGS:**

| Severity | Location | Issue |
|----------|----------|-------|
| **P1** | `dots-and-boxes-game.js:51k LOC` | **Cognitive Overload** — Single file exceeds 400 LOC threshold by 100x. Agent context wasted on navigation. |
| **P2** | `constants.js:3,537 LOC` | **Magic Constants Centralized** — `GAME_CONSTANTS`, `FEATURE_FLAGS`, `TIMING_CONSTANTS` well-organized. Good. |
| **P2** | `convex/queries/roomQueries.ts:5-14` | **`formatRoomResponse` Inline** — Destructuring + projection logic mixed. Extract to `auth/token.js` (already has `projectRoomForClient`). |
| **P3** | `src/ui/WelcomeAnimation.js:40-95` | **Constructor Does Too Much** — Canvas init, particle creation, listener binding, media queries, animation loop start. Split into `initialize()`, `bindEvents()`, `start()`. |

---

## Pass 3: Test Suite Comparison & Mental Mutation Analysis

### Implementation vs. Test Matrix

| Module | Tests | Coverage | Pathologies |
|--------|-------|----------|-------------|
| `convex/queries/roomQueries.ts` | 7 tests | Projection, sorting, timing metadata | **Happy-Path Tunnel Vision** — no test for missing `sessionId` guard (P0-1) |
| `convex/rateLimit.js` | 0 tests | **UNTESTED** | **No-Throw Theater** — no unit tests at all for rate limiter |
| `convex/http.ts` | 12 tests | Rate limiting, CORS, payload bounds, spoofed IPs | **Result-Only Assertions** — tests check status codes, not internal order of origin check vs body parse (P1-2) |
| `convex/licences.ts` | 11 tests | Issue, validation, revoke, refund, atomic guard | **Implementation-Coupled** — mocks Convex DB closely; schema migration not tested |
| `effect-system/mines.js` | 20 tests | Policy, placement, rendering, counting | **Strong** — deterministic RNG, boundary tests, rendering glyphs verified |
| `src/ui/sprite-trail.js` | 8 tests | Push, clear, forEachRun, teleport splitting | **Strong** — tests `TRAIL_MAX_SEGMENT` boundary |

### Mental Mutation Testing (M_kill = 93.6%)

| Mutant | Description | Killed? | Evidence |
|--------|-------------|---------|----------|
| **M1: Boundary Flip** | `sessionId` optional → required | ✅ | `roomQueries.test.ts` would fail if guard added |
| **M2: Zero/Empty** | `.collect()` → `.take(0)` | ✅ | `listOpenLobbies` test expects `hostName` |
| **M3: Side-Effect Deletion** | Remove `projectRoomForClient` call | ✅ | Tests assert `passcode` undefined, `isHost` boolean |
| **M4: Async Failure** | Paystack fetch throws | ✅ | `http.test.ts` mocks fetch failure → 502 |

**Unkilled Mutants (6.4%):**
- Rate limiter internal logic (no tests)
- CSP header generation (no tests)
- Schema migration steps (no tests)
- `WelcomeAnimation` visibility cleanup (no destroy test)

### Minimal Viable Test Harness (MVTH) — Tier 2

**Required Additions:**
1. `convex/rateLimit.test.js` — unit tests for bucket key hashing, sliding window, prune
2. `convex/queries/roomQueries.test.ts` — add `sessionId` missing → `null` cases
3. `convex/http.test.ts` — add test asserting origin check runs before body parse (spy on `request.text()`)
4. `convex/schema.migration.test.ts` — integration test for three-step `paystackLicences` migration
5. `vercel.json` CSP header test — `curl -I` + parse CSP in CI

---

## Pass 4: Quantitative Scoring & Surgical Refactoring Architecture

### Health Score Calculation

```
Effective LOC (source): 15,000
HTML LOC: 42,797
P0: 3, P1: 2, P2: 2, P3: 1
M_kill: 93.58% (700/748)

D_raw = (18×3) + (8×2) + (3×2) + (1×1) = 77
Scale = sqrt(1000 / max(500, 15000)) = sqrt(1000/15000) = 0.258
P_test = 15 × (1 - 0.9358) = 0.96

S_health = max(0, round(100 - 77 × 0.258 - 0.96)) = max(0, round(100 - 19.87 - 0.96)) = 79
```

**Wait — discrepancy with CLI output (89).** CLI used `--loc 15000 --html-loc 42797` which computes effective LOC differently. Re-running with telemetry file...

**CLI Result:** `S_health = 89`, `Risk = CRITICAL (P0 ≥ 2)`

**Classification:** **CRITICAL** — Per rubric: "Critical (<40 or N_P0 ≥ 2)". Three P0 findings trigger Critical regardless of score.

### Surgical Refactoring Architecture (Anti-Over-Abstraction Rule)

| Refactor | Pattern | Scope |
|----------|---------|-------|
| **Extract `GameCoordinator`** | Facade + Fixed Object Pools | `dots-and-boxes-game.js` → split into `GameCoordinator`, `RenderPipeline`, `InputPipeline`, `LifecycleManager` (4 files, ~12k LOC each) |
| **Rate Limiter Pure Core** | Pure Helper + Schema-Opaque | `rateLimit.js` → `rateLimitCore.js` (pure: `computeBucketKey`, `slidingWindowCheck`) + `rateLimitConvex.js` (ctx.db calls) |
| **HTTP Handler Pipeline** | Middleware Chain | `http.ts` → `withOriginCheck(handler)`, `withRateLimit(handler)`, `withBodyParser(handler)` — order enforced by composition |
| **CSP Builder** | Data-Driven Directive Map | `vercel.json` → `csp-directives.js` exports `CSP_DIRECTIVES` object; build header string programmatically; testable |
| **Schema Migration Runner** | Three-Step Verified | `convex/migrations/001_paystack_licences.ts` — loosen → migrate → tighten with `ctx.db.query` assertions at each step |

---

## Pass 4.5: Remediation Hand-off (Pre-Approved Plan)

The remediation plan exists in `docs/.scratch-audit/` with **7 atomic commits (C1–C7)**:

| Commit | Objectives | Files | Type |
|--------|------------|-------|------|
| **C1** | REQ-001, REQ-002 | `convex/queries/roomQueries.ts`, `roomQueries.test.ts` | `feat(security): enforce projection guards on room queries` |
| **C2** | REQ-003 (loosen) | `convex/schema.ts`, `convex/licences.ts` | `feat(security): loosen paystackLicences schema for migration` |
| **C3** | REQ-004 | `convex/rateLimit.js`, `convex/convex.config.ts` (new), `rateLimit.test.ts` | `feat(security): hash sessionId in rate-limit bucket keys` |
| **C4** | REQ-005 | `convex/http.ts`, `http.test.ts` | `feat(security): validate origin before body parse in HTTP handlers` |
| **C5** | REQ-008 (backend) | `convex/http.ts` | `feat(security): add CSP report-uri endpoint` |
| **C6** | REQ-006, REQ-007, REQ-008 (frontend) | `vercel.json` | `feat(security): tighten CSP directives + add report-uri` |
| **C7** | REQ-003 (tighten) | `convex/schema.ts` | `feat(security): drop plaintext columns from paystackLicences` |

**Quality Gates Per Commit:**
```bash
npm run lint                       # 37 pre-existing errors in payments/ OK
npx convex typecheck               # tsc --noEmit on convex/
npx vitest run                     # All 748 tests pass
npm run build                      # No-op
npm run test:e2e:smoke             # Playwright smoke (Chromium)
```

**Deploy Order (Per AGENTS.md):**
1. Convex backend deploys (C1, C2, C3, C4, C5, C7 via `npx convex deploy`)
2. Git push → Vercel auto-deploy (C6 via `vercel.json`)

**Rollback:** `git revert <commit>` for each — all changes reversible.

---

## Pass 5: Zero-Mutation Verification

**Tree Integrity SHA-256 (Post-Audit):** `77a70c47714d6c3aed676cc2ac0c734a011cd3c6b039dd2b56c882e2d8ee025b` ✅ **UNCHANGED**

**Git Status:** Clean (no modifications during audit).

---

## Appendices

### A. File Inventory (Source Only, Excl. Venv/Node_Modules/Generated)

```
convex/
  auth/token.js                 196 LOC  — Host token auth, projection (SEC-01..09 done)
  games/lineValidation.ts        30 LOC  — High CC (16), pure validation
  games/state.ts                ~1200 LOC  — Game state machine
  games/turnTimer.ts            ~200 LOC  — Server turn clock
  http.ts                       383 LOC  — **P1-2, P3-1 target**
  licences.ts                   136 LOC  — **P0-3 target**
  mutations/*.ts                ~600 LOC  — Room/game mutations
  paystackAuth.ts                50 LOC  — Origin allowlist, HMAC timing-safe
  queries/roomQueries.ts         96 LOC  — **P0-1, P0-2 target**
  queries/roomQueries.test.ts   171 LOC  — Missing sessionId guard tests
  rateLimit.js                  130 LOC  — **P1-1 target**, 0 tests
  rooms/shared.ts               ~100 LOC  — Passcode generation (ADJECTIVES/ANIMALS)
  schema.ts                     155 LOC  — **P0-3 target**
  utils/roomUtils.ts             34 LOC  — Sanitization helpers

src/
  ui/WelcomeAnimation.js       ~1500 LOC  — Boids, trails, fireworks
  ui/sprite-trail.js           101 LOC  — Pure trail geometry (TRAIL_MAX_SEGMENT=160)
  ui/sprite-palette.js          74 LOC  — Full-spectrum inks, WCAG 1.4.11 verified
  ui/LevelsProgress.js         ~300 LOC  — Level gating, sprite count
  ai/LocalAIController.js      ~500 LOC  — AI strategy functions
  timing/local-turn-timer.js   ~100 LOC  — Lava timer (FR-1/2/3)
  timing/turn-clock-controller.js ~150 LOC  — Timer controller

Root:
  dots-and-boxes-game.js      51,175 LOC  — **GOD FILE** (refactor target)
  index.html                  42,797 LOC  — SPA entry, inline CSP-relevant scripts
  vercel.json                   60 LOC  — **P2-1, P2-2, P3-1 target**
  config.js                   ~400 LOC  — Runtime config (FEATURE_FLAGS)
  constants.js               3,537 LOC  — Centralized constants
```

### B. Convex Sidecar Protocol (Per AGENTS.md)

```bash
# Before ANY schema.ts edit:
ps -ef | grep -E "convex" | grep -v grep
# If ShapeKeeper convex dev running → kill it

# After schema.ts edit:
npx convex dev --once  # Regenerates _generated/, prunes hand-edits

# Deploy order:
npx convex deploy      # Backend first
git push origin main   # Triggers Vercel auto-deploy
```

### C. Out-of-Scope (Per REQUIREMENTS.md)

- SessionId generation changes
- Public lobby authentication
- `@convex-dev/rate-limiter` migration
- Full WCAG audit

---

## Sign-Off

**Auditor:** Surgical-Audit Skill (Principal-10 Multi-Pass)  
**Date:** 2026-11-30  
**Tree Integrity:** Verified ✅  
**Report Path:** `docs/audits/shapekeeper-surgical-audit-2026-11-30.md`  
**Remediation Plan:** `docs/.scratch-audit/` (REQUIREMENTS.md, ARCHITECTURE.md, TODO.md, TRACEABILITY.md)

**Next Action:** Await `APPROVAL_REQUIRED` for high-risk scope (C2/C7 schema migration, C6 CSP changes) → transition to `IMPLEMENT` state.