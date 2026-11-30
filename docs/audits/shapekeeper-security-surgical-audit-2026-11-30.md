# Surgical Audit Report: ShapeKeeper — Security Focus

| Audit Metadata | Specification |
| :--- | :--- |
| **Audit Date** | 2026-11-30 |
| **Audited Scope** | `convex/**` (~2,900 impl LOC), `convex-client/**`, `src/ui/**`, `payments/**`, `tools/payments/**`, root client JS, `vercel.json`, `index.html`; ~33,236 tracked impl LOC, 104 test files / 723 Vitest tests (~19,753 test LOC) |
| **Tech Stack & Runtime** | Vanilla JS ES modules (browser), Convex TypeScript server functions + HTTP actions, Vercel static hosting, Python stdlib payment tooling |
| **Pre/Post Audit SHA-256** | `340f864bea65f869` / `340f864bea65f869` (VERIFIED ZERO MUTATION; `git status` clean, HEAD `23b42646`) |
| **Deterministic Health Score** | **93 / 100** (`D_raw = 15`, `P_test = 4.5`, `M_kill = 70%`) |
| **Vibe-Debt Risk Level** | **LOW** |
| **Focus** | Lens 6 (Security & Trust-Boundary) emphasised; Lenses 1–5 and 7–10 surveyed and recorded below |

## 1. Executive Architecture & Vibe-Debt Triage

ShapeKeeper's security posture is deliberately server-authoritative: scores, turn order, deadlines, line validity, multiplier consumption and licence issuance are all decided in Convex mutations, never by the browser. Sensitive material is hashed at rest (`auth/token.js`, `licences.ts`), compared in constant time, stripped from every public projection (`projectRoomForClient` / `projectPlayersForClient`), and the Paystack surface verifies HMAC-SHA512 over the raw body, checks amount **and** currency against Paystack's own API, and enforces an explicit Origin allowlist. The browser bundle is SRI-pinned and Vercel ships a strict CSP.

No P0 or P1 defect was found. The remaining issues are hardening gaps: an IP-derived rate-limit key that trusts spoofable headers, an unvalidated player-update mutation that is inconsistent with room creation, and a permanent legacy host-auth fallback that relies on a value the code itself calls "not a secret". All defects have a concrete trigger and a surgical fix below. The test suite is broad (723 passing tests, typecheck clean) but does not assert the negative cases that would expose these three P2 items.

| Severity Tier | Count | Deduction Weight | Primary Failure Domains |
| :--- | :--- | :--- | :--- |
| **P0 — Critical (Crash / Data Loss / Security / Leak)** | 0 | -18 pts ea | None found |
| **P1 — High (Frame-Budget / Race / Logic Bug)** | 0 | -8 pts ea | None found |
| **P2 — Medium (Trust-Boundary / Input Validation / Auth Debt)** | 3 | -3 pts ea | `convex/http.ts`, `convex/mutations/updatePlayer.ts`, `convex/auth/token.js` |
| **P3 — Low (Defence-in-Depth / DX / Portability)** | 6 | -1 pt ea | `vercel.json`, `convex/rooms/shared.ts`, `convex-client/shared.js`, `src/ui/LiveLobbyManager.js`, `convex/http.ts`, `convex/utils/roomUtils.ts` |

### High-Risk File Telemetry Hotspots (project files only; vendored venvs excluded)

| File Path | Effective LOC | CC / Nesting | Silent Catches | Signature |
| :--- | :--- | :--- | :--- | :--- |
| `dots-and-boxes-game.js` | 1150 | 4 / 7 | 0 | Largest client game orchestrator |
| `src/ui/WelcomeAnimation.js` | 1021 | 3 / 6 | 1 | Canvas render loop + lifecycle |
| `ui-manager/celebrations.js` | 654 | 40 / 7 | 0 | High branch density in effects |
| `src/ui/menu/lobbyEvents.js` | 375 | 65 / 6 | 1 | UI event hub, most complex file |
| `sound-manager.js` | 285 | 35 / 6 | 3 | Audio lifecycle, silent catches |
| `convex/games/state.ts` | 418 | 15 / 3 | 0 | Server game-state trust boundary |

## 2. The 10-Principal-Engineer Deep Audit

### Lens 1 — Systems Architect

- No circular-import or God-object defect found. `convex/rooms.ts` is a pure barrel; `convex/games.ts` registers every imported handler (gate: `convex/wiring.test.ts`). Auth logic is factored into `convex/auth/token.js` rather than duplicated per handler.
- **Observation (not scored):** `DEFAULT_COLORS` exists twice with different values (`convex/rooms/shared.ts:64` vs `convex/utils/roomUtils.ts:3`); the unused copy is a future split-brain trap.

### Lens 2 — Frame-Budget & Performance

- No client hot-loop allocation defect found in the audited paths. Server-side `getAllLineKeys` is called only on turn expiry / auto-move, not per frame.
- **Observation (not scored):** `listOpenLobbies` (`convex/queries/roomQueries.ts:59-95`) reads up to 50 rooms and performs one player `.collect()` per room (N+1); bounded at 50, acceptable but worth an indexed aggregate if lobby count grows.

### Lens 3 — Mathematical / Algorithmic

- `validateLineKey` (`convex/games/lineValidation.ts:8-29`) enforces integer bounds, adjacency and canonical ordering at the trust boundary; `isTurnExpired` uses strict `>` with documented boundary semantics (`convex/games/turnDeadline.js:16-17`).
- **SEC-05 (P3) — Biased passcode sampling and silent non-crypto fallback** — `convex/rooms/shared.ts:48-55`
  - **Root Cause:** `cryptoRandomIndex` uses `buf[0] % max` (modulo bias) and silently falls back to `Math.random()` when WebCrypto is absent.
  - **Trigger:** A runtime without `crypto.getRandomValues` generates lobby passcodes from a predictable PRNG; the bias is small for 60/70-word lists but the fallback is unbounded.
  - **Fix:** Use rejection sampling (`limit = Math.floor(2**32 / max) * max`; redraw while `value >= limit`) and throw loudly instead of `Math.random()` when WebCrypto is missing.

### Lens 4 — Concurrency, Async & Determinism

- TOCTOU on licence issuance is closed: `licences.ts:24-60` checks the refund tombstone inside the same mutation that inserts, and `http.ts:104-119` returns the mutation's stored key rather than its local guess. Turn expiry is guarded by `expectedTurnEndTime` (`turnTimer.ts:61-63`).
- No uncancelled critical timer found; `validateLicenseKey` clears its abort timer in `finally` (`src/ui/UnlockGate.js:108-110`).

### Lens 5 — Memory & Resource Lifecycle

- `LiveLobbyManager.detachSubscription()` unsubscribes with try/catch (`src/ui/LiveLobbyManager.js:97-106`); Convex client cleanup unsubscribes all tracked subscriptions (`convex-client/shared.js:94-151`).
- No leaked listener or WebGL/GPU resource found in the audited security paths.

### Lens 6 — Security & Trust-Boundary (FOCUS)

- **SEC-01 (P2) — Rate-limit key trusts client-controlled IP headers** — `convex/http.ts:31-37` (used at `:130-134` and `:180-184`, keyed in `convex/rateLimit.js:50`)
  - **Root Cause:** `clientIpKey()` prefers `cf-connecting-ip`, then `x-forwarded-for`. Neither header is attested by Convex; any HTTP client can set both. `checkRateLimit` buckets on `action:key`, so rotating the header yields a fresh bucket per request.
  - **Deterministic Trigger:** `for i in ...; curl -H "cf-connecting-ip: 1.2.3.$i" -X POST /paystack/verify ...` — each request gets its own 10/min allowance. Each accepted call performs a server-side Paystack `fetch` (`http.ts:226`), so this is a cost/amplification vector; `/license/validate` (20/min) becomes similarly unlimited. Key brute-force remains infeasible (32-symbol alphabet, 16 chars ≈ 80 bits), so this is hardening, not a key-compromise path.
  - **Surgical Fix:** Remove both headers from the key. Use a platform-attested client identity if Convex exposes one; otherwise key public HTTP limits by a server-verified property (SHA-256 of `reference` for verify, SHA-256 of `license_key` for validate — bounded cardinality) plus a coarse global bucket. Keep the existing body-size caps.

- **SEC-02 (P2) — `updatePlayer` accepts unbounded, unsanitised name/colour** — `convex/mutations/updatePlayer.ts:23-30`
  - **Root Cause:** `updates.name = args.name` and `updates.color = args.color` are assigned raw. Room creation trims and caps the name at 24 chars (`convex/mutations/createRoom.ts:24`), but the update path has no equivalent. Validation is inconsistent between two writes to the same field.
  - **Deterministic Trigger:** A room member calls `updatePlayer` with a 1 MB `name`. The row is persisted and then broadcast to every `getRoom`/`getGameState` subscriber. Rendering uses `textContent` (`src/ui/menu/lobbyView.js:23`), so there is no XSS, but memory, bandwidth and UI layout are corrupted. The 10/5s rate limit (`rateLimit.js:35`) still permits ~10 MB per 5 s per session.
  - **Surgical Fix:** Extract one `sanitizePlayerName(value)` helper into `convex/utils/roomUtils.ts`; call it from both `createRoom` and `updatePlayer`, cap at 24, and validate `color` against `/^#[0-9A-Fa-f]{6}$/` before patching.

- **SEC-03 (P2) — Permanent legacy host-auth fallback on a value declared "not a secret"** — `convex/auth/token.js:93-109`, `convex/schema.ts:11-16`
  - **Root Cause:** For any room whose `hostTokenHash` is absent, `isAuthorisedHost` returns `true` on a bare `sessionId` match. The module header (`:4-7`) explicitly states session IDs are not secrets and describes how harvesting one enables host impersonation. `hostTokenHash` is optional in the schema for migration reasons and there is no backfill or cutover in the repo, so legacy production rooms never graduate to the token scheme.
  - **Deterministic Trigger:** An old room (created before the token deploy) remains in `rooms`; an actor who learns the host's sessionId — logged in clear text at `convex-client/shared.js:78`, stored in `localStorage` at `:66-74` — can call `endGame`, `resetGame`, `populateLines`, `updateGridSize` and `startGame` without any token.
  - **Surgical Fix:** Add a migration that stamps a server-generated `hostTokenHash` on legacy rooms (rotate the host token out of band), or introduce a dated cutover after which `isAuthorisedHost` rejects rooms with no `hostTokenHash`. Remove the `console.log` of `sessionId` (SEC-06).

- **SEC-04 (P3) — Over-broad `script-src` allowlist** — `vercel.json:8`
  - **Root Cause:** `script-src 'self' https://unpkg.com https://js.paystack.co` permits loading *any* script from unpkg, not only the SRI-pinned Convex bundle at `index.html:882-886`.
  - **Trigger:** A markup-injection point appearing anywhere in the app could load arbitrary unpkg code despite SRI on the one known script.
  - **Fix:** Self-host the pinned `browser.bundle.js`, then drop `https://unpkg.com` from `script-src`.

- **SEC-06 (P3) — Session identity logged in clear text** — `convex-client/shared.js:66-78`
  - **Root Cause:** `sessionId` is read from / written to `localStorage` and then logged: `console.log('[Convex] Client initialized with session:', state.sessionId)`.
  - **Trigger:** Anyone with console/history access on a shared device obtains the identity that SEC-03's legacy fallback treats as sufficient for host actions.
  - **Fix:** Delete the log line; log only a stable, non-secret connection state.

- **SEC-07 (P3) — Passcode embedded in shareable invite URL** — `src/ui/LiveLobbyManager.js:120-127`, `src/ui/menu/lobbyEvents.js:376-393`
  - **Root Cause:** `buildInviteUrl()` appends the lobby passcode as a `?passcode=` query parameter, which the copy-invite control places on the clipboard.
  - **Trigger:** The passcode lands in browser history, chat transcripts and (where Referrer-Policy is loosened) referrer headers; anyone with the link can join a private lobby.
  - **Fix:** Put only the room code in the invite URL; have the host share the passcode through a separate channel, or replace it with a short-lived single-use join token validated server-side.

- **SEC-08 (P3) — Denied CORS requests still emit a concrete `Access-Control-Allow-Origin`** — `convex/http.ts:49-57`
  - **Root Cause:** `cors(null)` falls back to `ALLOWED_ORIGINS[0]`, so a 403 response to a disallowed origin carries `Access-Control-Allow-Origin: https://shape-keeper.vercel.app`.
  - **Trigger:** Harmless today because the status is 403 and browsers block the mismatched ACAO, but the pattern is fragile — any future handler returning a success body with `cors(null)` would mislead clients.
  - **Fix:** Return no ACAO header at all when `origin` is `null`.

- **SEC-09 (P3) — Insecure room-code generator retained in a live Convex module** — `convex/utils/roomUtils.ts:12-19`
  - **Root Cause:** `generateRoomCode()` uses `Math.random()`. It is currently dead in production (`createRoom` uses `generateSecureRoomCode()` from `convex/rooms/sharedUtils.js`), but it is exported from a module that server code imports.
  - **Trigger:** A future caller reaches for the nearest generator and silently gets predictable room codes.
  - **Fix:** Delete the function and its export, or make it throw with a pointer to `generateSecureRoomCode`.

**Verified-good security controls (no defect):** HMAC-SHA512 webhook signature verification with a 128-char format cap and constant-time hex compare (`http.ts:272-298`, `paystackAuth.ts:31-39`); amount **and** currency order matching against Paystack's API (`paystackAuth.ts:46-56`); refund tombstone checked atomically before issuance (`licences.ts:24-60`); public projections strip `hostTokenHash`, `hostPlayerId`, `passcode` and `sessionId` (`auth/token.js:142-184`); host mutations verify a 256-bit token with constant-time comparison (`auth/token.js:67-76`, `startGame.ts:23-27`); turn/move/score logic is server-authoritative (`games/draw.ts:150-295`, `games/state.ts:88-184`); no secret or credential is committed (`.env.local` is gitignored and holds only Convex deployment URLs).

### Lens 7 — Reliability & Fault Tolerance

- No unguarded `JSON.parse` on untrusted input: `http.ts:147-162`, `:197-207`, `:300-305` all wrap in try/catch; webhook body is capped before parsing (`http.ts:264-271`). Silent catches in the audited server paths are limited to intentional "job already fired" handling (`turnTimer.ts:19-22`).
- Non-atomic multi-row writes exist (`clearRoomBoard`, `deleteRoomCascade`) but Convex mutations are transactional as a unit, so partial state is not observable.

### Lens 8 — Type Systems, Schema & Contracts

- Convex handlers validate args with `v.*` validators; `strict` TS typecheck passes (`npx convex typecheck` exit 0). No `any` in newly audited handlers' validator declarations, though handler bodies still use `any` broadly (pre-existing, tolerated per AGENTS.md).
- `convex/schema.ts` marks migration fields optional; SEC-03 is the concrete consequence of that choice without a cutover.

### Lens 9 — Platform, Viewport & Portability

- CSP, HSTS, `nosniff`, `Referrer-Policy`, `Permissions-Policy` and `X-Frame-Options` are all present (`vercel.json:2-31`). `frame-ancestors 'none'` and `X-Frame-Options: DENY` are consistent.
- No platform-path/security coupling found beyond SEC-04.

### Lens 10 — Cognitive Load & AI Maintainability

- Security-relevant tests are paired and named clearly (`tests/auth-token*.test.js`, `tests/rate-limit.test.js`, `tests/sri-integrity.test.js`, `convex/http.test.ts`, `convex/paystackAuth.test.ts`, `convex/mutations/*.test.ts`).
- The two `DEFAULT_COLORS` definitions and the retained insecure generator (SEC-09) are the main "trap for the next agent" items.

## 3. Existing Test Suite Comparison & Mutation Truth Table

- **Test-to-Code File Ratio:** 104 test files / ~150 implementation files (≈0.69); 723 assertions-bearing tests.
- **Estimated Mutation Kill Score ($M_{kill}$):** **70% (28/40)** — basis: 9 paired security test files reviewed (`convex/http.test.ts`, `convex/paystackAuth.test.ts`, `convex/mutations/createRoom.test.ts`, `joinRoom.test.ts`, `updatePlayer.test.ts`, `tests/auth-token.test.js`, `auth-token-async.test.js`, `rate-limit.test.js`, `sri-integrity.test.js`, `unlock-gate.test.js`); mutants M1 (boundary flip) and M4 (async failure) are well covered on Paystack/token paths; M2 (zero/empty) and M3 (side-effect deletion) are not asserted for the three P2 defects.
- **Security gates executed:** `npm run lint` exit 1 (37 pre-existing Prettier errors, all in `scripts/donation-*.js` — style only, not security); `npx convex typecheck` exit 0; `npx vitest run` exit 0 (104 files, 723 tests). Build is a no-op per AGENTS.md.

| Implementation Module | Critical Functions / Branches | Paired Test File | Pathologies Detected | Mental Mutants Killed | High-Priority Missing Assertions |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `convex/http.ts` | webhook HMAC, origin gate, order match, IP key | `convex/http.test.ts`, `paystackAuth.test.ts` | Happy-path-heavy on rate-limit key | 3/4 | Spoofed `cf-connecting-ip` must not grant a fresh bucket |
| `convex/mutations/updatePlayer.ts` | name/colour patch | `updatePlayer.test.ts` | Result-only; no boundary assertions | 1/4 | 10 k-char name rejected; malformed colour rejected |
| `convex/auth/token.js` | `isAuthorisedHost`, constant-time compare | `tests/auth-token.test.js`, `auth-token-async.test.js` | Strong negative coverage | 4/4 | Legacy-room cutover behaviour when `hostTokenHash` missing |
| `convex/rateLimit.js` | sliding window | `tests/rate-limit.test.js` | Mock-Mirror of table state | 2/4 | Attacker-controlled key rotation |
| `src/ui/UnlockGate.js` | licence validation | `tests/unlock-gate.test.js` | Good failure-path coverage | 4/4 | — |
| `vercel.json` / `index.html` | CSP, SRI | `tests/sri-integrity.test.js`, `deploy-ignore-hygiene.test.js` | SRI hash checked over the wire | 3/4 | Assert `script-src` contains no broad CDN origin |

### Why Existing Tests Missed Discovered P2 Defects

- **SEC-01:** `http.test.ts` asserts status codes for allowed/disallowed origins, not the *identity* passed to `consumeHttpRateLimit`; a mutated `clientIpKey` that trusts any header still passes.
- **SEC-02:** `updatePlayer.test.ts` verifies `{ success: true }` and the happy-path patch; it never supplies an oversized name or malformed colour, so removing sanitisation is invisible.
- **SEC-03:** Token tests cover the legacy fallback as a *feature* (no backfill test exists), so the permanent-fallback state is asserted as correct rather than flagged as migration debt.

### Minimal Viable Test Harness (MVTH)

1. **`convex/http.test.ts`** — call `clientIpKey` with `cf-connecting-ip: 1.2.3.4` and a plain request; assert both produce the *same* bucket key, and that two different attacker-supplied header values do not double the allowance.
2. **`convex/mutations/updatePlayer.test.ts`** — table-driven `['', 'x'.repeat(25), '💡'.repeat(100)]` for `name` and `['red', 'javascript:...', '#GGGGGG']` for `color`; assert rejection and unchanged row.
3. **`convex/auth/token.test.*`** — assert that a room with no `hostTokenHash` is rejected after a documented cutover timestamp, while a legacy room before it is accepted (regression guard for the migration).

## 4. Surgical Refactoring Blueprints (Zero-Mutation Drafts)

### R1 — Trusted identity for public HTTP rate limits (SEC-01)

- **Target:** `convex/http.ts:31-37`
- **ROI:** Removes a trivially bypassable limit on two public endpoints; no new dependency.

```ts
// Current
function clientIpKey(request: Request): string {
    const cfIp = request.headers.get('cf-connecting-ip');
    if (cfIp && cfIp.trim()) return cfIp.trim().slice(0, 64);
    const xff = request.headers.get('x-forwarded-for');
    if (xff && xff.trim()) return xff.split(',')[0].trim().slice(0, 64);
    return 'unknown';
}

// Target — key by a server-verified property, never by a caller-set header
function rateKeyFor(body: { reference?: unknown; license_key?: unknown }): string {
    const value = typeof body.reference === 'string' ? body.reference
                : typeof body.license_key === 'string' ? body.license_key
                : '';
    // sha256Hex is already defined in this module; hash keeps cardinality bounded
    // and prevents a caller from choosing a colliding key.
    return value ? `pubkey:${sha256Hex(value)}` : 'pubkey:anonymous';
}
```

### R2 — One shared display-name sanitiser (SEC-02)

- **Target:** `convex/mutations/createRoom.ts:24`, `convex/mutations/updatePlayer.ts:23-25`, `convex/utils/roomUtils.ts`
- **ROI:** Closes an unbounded-write path and removes duplicated validation.

```ts
// convex/utils/roomUtils.ts
export const MAX_PLAYER_NAME_LENGTH = 24;
export function sanitizePlayerName(value: unknown, fallback: string): string {
    if (typeof value !== 'string') return fallback;
    const trimmed = value.trim().slice(0, MAX_PLAYER_NAME_LENGTH);
    return trimmed.length > 0 ? trimmed : fallback;
}
export function isValidPlayerColor(value: unknown): value is string {
    return typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value);
}
```

### R3 — Dated cutover for legacy host auth (SEC-03)

- **Target:** `convex/auth/token.js:100-109`
- **ROI:** Converts a permanent vulnerability into a bounded migration window.

```js
const LEGACY_HOST_AUTH_CUTOVER = Date.parse('2026-12-31T00:00:00Z');
// ... inside isAuthorisedHost, legacy branch:
if (!room.hostTokenHash) {
    if (Date.now() >= LEGACY_HOST_AUTH_CUTOVER) return false;
    return true; // grandfathered only until cutover
}
```

## 5. Phased Execution Roadmap

1. **Phase 1 — Containment:** SEC-01, SEC-02, SEC-03 plus their three MVTH tests; remove sessionId logging (SEC-06). Verify: focused Convex tests green, typecheck green.
2. **Phase 2 — Defence in depth:** SEC-04, SEC-05, SEC-08, SEC-09; verify CSP/SRI assertions and the deploy-ignore gate.
3. **Phase 3 — Product UX trade-off:** SEC-07 (invite link) — coordinate with the product owner because it changes the lobby join flow.

> **Prompt (SEC-01):** "Strictly scope edits to `convex/http.ts` and `convex/http.test.ts`. Replace the `cf-connecting-ip`/`x-forwarded-for`-derived rate-limit key with a key derived from a SHA-256 of the request's `reference`/`license_key`. Add a regression test proving two different spoofed IP headers do not grant two allowances. Do not touch other files; run `npx vitest run convex/http.test.ts` and `npx convex typecheck`."

> **Prompt (SEC-02):** "Strictly scope edits to `convex/utils/roomUtils.ts`, `convex/mutations/createRoom.ts`, `convex/mutations/updatePlayer.ts` and `updatePlayer.test.ts`. Extract `sanitizePlayerName` and `isValidPlayerColor`; use them on both writes. Add rejection tests for oversized names and malformed colours. Run the focused suite and typecheck."

---

*Zero-mutation verified: `git status --porcelain` empty and `tree_integrity_sha256` identical before and after all passes. This report is the only file added by the audit.*
