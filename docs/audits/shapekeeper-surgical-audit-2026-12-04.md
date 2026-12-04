# Surgical Audit Report: ShapeKeeper

| Audit Metadata | Specification |
| :--- | :--- |
| **Audit Date** | 2026-12-04 |
| **Audited Scope** | Whole tracked repository at `HEAD` (`a3e0da6290168674e1648ddb54e409e75cab9204`) — `161` impl files (`20,502` effective LOC), `153` test files (`18,522` effective LOC), `5` generated/config files (`140` LOC), `319` scanned code files (`39,164` effective code LOC) + `1,298` HTML LOC (`index.html` 915, `donate.html` 339, `checkout.html` 44) = **`40,462` total effective LOC** (clean `git archive HEAD` snapshot excluding untracked local venvs `myenv/`, `ShapeKeeper/`, and `.vercel/output/`) |
| **Tech Stack & Runtime** | Vanilla JS (ES modules, HTML5 Canvas 2D, Web Audio API), Convex TypeScript backend (`convex/`), Vercel Node ESM serverless functions (`api/`), Python stdlib/SQLite auxiliary payment adapters (`payments/`, `tools/payments/`), Vitest (`110` files / `826` passing tests), Python `unittest` (`89` passing tests, 1 skipped), Playwright E2E, ESLint + Prettier (`1,309` errors currently failing), `npx convex typecheck` (`2` TS errors currently failing) |
| **Pre/Post Audit SHA-256** | `15cb75a1a6a3591e / 15cb75a1a6a3591e (VERIFIED ZERO MUTATION — clean HEAD archive; workspace git status clean)` |
| **Deterministic Health Score** | **`54 / 100`** (`D_raw = 247`, `scale_factor = 0.157209`, `P_test = 7.5`, `M_kill = 50.0%` [30/60]) |
| **Vibe-Debt Risk Level** | **`CRITICAL`** (`N_P0 = 7 >= 2`) |

## 1. Executive Architecture & Vibe-Debt Triage

ShapeKeeper's core Dots & Boxes local and Convex multiplayer mechanics are well-hardened from prior passes (per-room `hostTokenHash` authentication, salted per-session rate limits, `SpriteTrail` teleport-splitting with `0` long streaks verified live, and server-side turn deadline enforcement), **but the 12 unpushed payment, checkout, and bridge commits ahead of `origin/main` (`799a890..a3e0da6`) introduced a completely non-functional end-to-end monetization and donation stack** alongside a critical online rematch state regression. Every link in the Paystack R18 unlock rail fails simultaneously: `api/paystack/verify.js:L79-L81` crashes with `ReferenceError: persistBridge is not defined` (and `logger` undefined), `convex/http.ts:L412,L462` rejects all server-to-server bridge calls with `403 Origin not allowed`, `convex/http.ts:L147-L162` mints random keys and returns `key: ""` instead of deterministic keys, `api/lib/license-store.js:L58,L74-L75` drops in-memory refund tombstones via key-prefix mismatch, `convex/derive.ts:L20-L21` breaks `npx convex typecheck`, and `LevelsProgress.setEntitled(false)` is permanently overridden by its own grandfathering heuristic. Separately, `convex/games/rematch.ts:L33-L38` omits `completedSquareCount: 0` (ending every online rematch on Move 1), PayPal tips fail capture due to literal `token={token}` + unvalidated `orderID` path interpolation, and `WelcomeAnimation` runs a full 60 Hz `alpha = 0` boids draw loop behind active gameplay (`1,893` wasted segments in 2.5 s). Existing CI gates are red (`npm run lint`: 1,309 errors including 2 live `no-undef` bugs; `npx convex typecheck`: 2 TS errors), while `npx vitest run` reports 826/826 green only because `tests/api-endpoints.test.js:L189-L213` retains 4 `expect(true).toBe(true)` placeholders, `tests/webhook-signature.test.js:L171` ignores a swallowed bridge exception in HTTP 200, and `tests/payment-surface.test.js:L109` string-greps to pin the broken `token={token}` bug.

| Severity Tier | Count | Deduction Weight | Primary Failure Domains |
| :--- | :--- | :--- | :--- |
| **P0 — Critical (Crash / Data Loss / Security / Leak)** | `7` | `-18 pts ea` | `api/paystack/verify.js` (`ReferenceError`), `api/lib/license-store.js` (refund tombstone bypass), `convex/http.ts` (bridge 403 + empty/random mint), `convex/licences.ts` (public `migrateKeysPublic`), `convex/games/rematch.ts` (Move-1 game over), `api/paypal/capture-order.js` + `create-order.js` (path injection + `{token}` void) |
| **P1 — High (Frame-Budget / Race / Logic Bug)** | `10` | `-8 pts ea` | `convex/derive.ts` (TS build fail), `src/ui/LevelsProgress.js` + `UnlockGate.js` (revocation bypass & transient revoke), `api/lib/license-store.js` (null deref + crypto downgrade), `dots-and-boxes-game.js` (dual local timers), `input-handler/pointer-controls.js` (unwired `revealMultiplier`), `src/ui/WelcomeAnimation.js` (hidden 60 Hz render), `src/ai/MinimaxEngine.js` (`±Infinity` deadline poison), `turn-clock-controller.js` + `lava-timer.js` (gauge mismatch), `api/` (spoofable IP rate limit / leak / no timeouts), `sweepStaleLobbies.ts` + `joinRoom.ts` (unbounded cascade / N+1) |
| **P2 — Medium (God File / Split-Brain State / Debt)** | `12` | `-3 pts ea` | `renderer/board.js` + `ui-manager.js`, `particle-system/core.js` + `effects.js`, `ui-manager/celebrations.js` (unwired stop), `AmbientSoundscape.js` + `sound-manager.js`, `syncHandlers.js`, `UnlockGate.js` + `checkout.html`, `build-config.js`, `squares.ts` + `WelcomeAnimation.js`, `donate.html` (WCAG 2.5.8), 4-rail payment sprawl + `.vercelignore`, God files, `lobbyEvents.js` + `rateLimit.js` |
| **P3 — Low (Magic Constants / DX / Portability)** | `5` | `-1 pt ea` | `media/` 8 MB MP4 + `.pyc` + `store.py` ResourceWarning, hardcoded personal email + CORS drift, gameplay haptic gap + `AGENTS.md` drift, duplicate constants & URL fallback, dead exports |

### High-Risk File Telemetry Hotspots

| File Path | Effective LOC | Est. Risk Score / Branch Density | Silent Catches | Primary Vibe-Debt Signature |
| :--- | :--- | :--- | :--- | :--- |
| `dots-and-boxes-game.js` | `1150` | `1153.0` / `0.00` (HL=7) | `0` | God object + split-brain dual local turn timers + untracked penalty timer |
| `src/ui/WelcomeAnimation.js` | `1021` | `1073.0` / `0.00` (HL=7) | `1` | God animation loop + 60 Hz alpha=0 gameplay draw waste + spatial hash cell mismatch |
| `ui-manager/celebrations.js` | `654` | `693.0` / `0.06` (HL=8) | `0` | Unwired `stopCelebrationAnimations()` lifecycle + non-`dt`-normalized fade |
| `src/audio/AmbientSoundscape.js` | `419` | `673.0` / `0.01` | `5` | Premature shared panner disconnect + untracked release timers + 5 silent catches |
| `src/ui/menu/lobbyEvents.js` | `375` | `489.0` / `0.17` | `1` | Double-click join race + hand-built invite URL fallback + long binder (`337` LOC) |
| `sound-manager.js` | `285` | `469.0` / `0.12` | `3` | Unprotected `playTickSound`/`playGameOverSound` bypassing `runAudio()` + 3 silent catches |
| `renderer/effects.js` | `423` | `446.0` / `0.05` | `0` | Per-frame `document.documentElement` DOM reads + unpooled `shadowBlur` loops |
| `renderer/board.js` | `413` | `433.0` / `0.05` | `0` | Per-frame 4-pass line strokes + gradient/clip churn + split-brain `getPlayerColor()` |
| `convex/games/state.ts` | `418` | `432.0` / `0.03` | `0` | Authored `revealMultiplierHandler` uncalled by browser + verbose logging |
| `convex/http.ts` | `380` | `400.0` / `0.05` | `0` | Bridge `allowedOrigin` 403 rejection + random/empty `mintLicence` + Paystack webhook surface |

## 2. The 10-Principal-Engineer Deep Audit

### Lens 1: Systems Architect

- **[P0-3] Server-to-Server Convex Bridge Unconditionally Rejected with HTTP 403 `Origin not allowed`** — `convex/http.ts:L86-L90,L411-L415,L461-L465` ↔ `api/lib/license-store.js:L133-L138,L158-L163`
  - **Root Cause Mechanism:** Both `bridgeRecordLicenceHandler` (`convex/http.ts:L412-L413`) and `bridgeRevokeLicenceHandler` (`convex/http.ts:L462-L463`) call `allowedOrigin(request)` and immediately return HTTP `403` when `Origin` is absent or not in `ALLOWED_ORIGINS`. However, their sole callers are server-to-server `fetch()` calls from Vercel Node functions (`api/lib/license-store.js:L133-L138,L158-L163`), which do not send a browser `Origin` header (and even if forged, should never rely on spoofable `Origin` for server auth).
  - **Deterministic Trigger & Failure Mode:** Every `persistBridge(reference, amountKobo, email)` and `persistBridgeRevoke(reference)` call from Vercel returns `{ bridged: false, status: 403, reason: 'Origin not allowed' }`. Consequently, licences minted on Vercel never reach the durable Convex ledger, so `UnlockGate.js` validating against `LICENSE_VALIDATE_URL` (`https://precise-ladybug-504.convex.site/license/validate`) rejects paying buyers as invalid, and refunds on Vercel never revoke Convex rows.
  - **Surgical Fix Specification:** Remove `allowedOrigin(request)` and `Access-Control-Allow-Origin` gating from `/bridge/record-licence` and `/bridge/revoke-licence` (respond with `{ 'Content-Type': 'application/json' }` only); authenticate bridge endpoints strictly via `bridgeTokenValid(request)` (`x-bridge-token` + `timingSafeHexEqual`) and enforce `POST`-only.

- **[P0-6] Online Rematch Fails to Reset `completedSquareCount`, Immediately Ending Every Rematch on Move 1** — `convex/games/rematch.ts:L31-L39` ↔ `convex/games/draw.ts:L58-L70`
  - **Root Cause Mechanism:** `applyLineForPlayer` (`convex/games/draw.ts:L59-L70`) uses the denormalized `room.completedSquareCount` counter to determine game completion (`isGameOver = completedSquareCount >= totalSquares`) whenever `typeof room.completedSquareCount === 'number'`, avoiding per-move `squares.collect()`. While `resetGameHandler` (`convex/games/state.ts:L380`) and `startGame` (`convex/mutations/startGame.ts:L50`) explicitly reset `completedSquareCount: 0`, `requestRematchHandler` (`convex/games/rematch.ts:L33-L38`) patches `status: 'playing'`, `currentPlayerIndex: 0`, `rematchVotes: []`, and `updatedAt` **without** resetting `completedSquareCount: 0`.
  - **Deterministic Trigger & Failure Mode:** After a finished online match (where `room.completedSquareCount === totalSquares`), both players click Rematch. `clearRoomBoard` deletes all `lines` and `squares`, and `armTurnTimer` sets `status: 'playing'`, leaving `room.completedSquareCount === totalSquares`. On the very first `drawLine` call in the rematch, `applyLineForPlayer` computes `completedSquareCount = totalSquares + 0 >= totalSquares` and immediately patches `status: 'finished'`, ending the rematch in a 0–0 tie after one line.
  - **Surgical Fix Specification:** Add `completedSquareCount: 0` to the `armTurnTimer` `extraPatch` object in `convex/games/rematch.ts:L33-L38`.

- **[P1-4] Split-Brain Dual Local Turn Timers Strand `turn-urgent` Vignette Across AI Turns** — `dots-and-boxes-game.js:L61-L96,L1101-L1109,L1215-L1302`
  - **Root Cause Mechanism:** `DotsAndBoxesGame` maintains two completely separate local timer engines side-by-side: `this.localTurnTimer` (`createLocalTurnTimer()` using `performance.now()` with `pause()`/`resume()`) and `this._localTurnClock` (`Date.now()` deadline object mutated directly inside `tickLocalTurnClock()`). In `animate()` (`dots-and-boxes-game.js:L1104-L1109`), whenever `shouldRunLocalTurnClock()` is true (all human hot-seat timed games and Levels mode P1 turns), `tickLocalTurnClock(now)` wins and `this.localTurnTimer` is bypassed, yet `restartLocalTurnTimer()` and `visibilitychange` mutate both systems. Furthermore, `tickLocalTurnClock()` sets `.turn-urgent` on `#gameScreen` during the final 3 seconds (`L1253-L1258`) and only removes it if `tickLocalTurnClock` runs again with `currentPlayer !== 1` — if the player draws a line cleanly during the last 3 seconds and the game switches to AI or ends, or if `turnDurationSeconds === 0` is set mid-game, `#gameScreen.turn-urgent` can remain stuck until timeout or destroy.
  - **Deterministic Trigger & Failure Mode:** In Levels mode, make a move with `< 3.0s` left on the turn clock (triggering `turn-urgent` class and tick sounds) or finish the game in the final 3 seconds; if `showWinner` runs without `handleLevelTimeout`, `.turn-urgent` remains on `#gameScreen` into the next screen/level until destroyed, and `localTurnTimer` tests do not exercise the live `_localTurnClock` path actually executed in `animate()`.
  - **Surgical Fix Specification:** Consolidate local countdown state onto `createLocalTurnTimer` (with injectable clock and `turnUrgent` cleanup in `restartLocalTurnTimer()`, `checkGameOver()`, and `destroy()`), removing the redundant `_localTurnClock` state machine.

- **[P1-5] Multiplayer Owner Multiplier Reveal (`revealMultiplier`) Authored-But-Unwired in Frontend Input** — `input-handler/pointer-controls.js:L62-L89` ↔ `effect-system/gameplay.js:L20-L60`, `convex/games/state.ts:L88-L184`
  - **Root Cause Mechanism:** The backend (`convex/games.ts:L53-L60`, `convex/games/state.ts:L88-L184`), Convex browser client (`convex-client/game-operations.js:L60-L76`), and frontend facade (`dots-and-boxes-game.js:L254-L256`, `effect-system/gameplay.js:L20-L60`) fully implement owner square multiplier reveal (`2x`, `3x`, etc.). However, `handleCellInteraction` in `input-handler/pointer-controls.js:L62-L89` checks `const isOpponentSquare = squareOwner !== handler.game.myPlayerNumber;` and **only** calls `tapSquare(clickedCell)` when `!isOpponentSquare` is false — there is zero branch calling `revealMultiplier(clickedCell)` anywhere in `input-handler/`, `src/`, or `ui-manager/`.
  - **Deterministic Trigger & Failure Mode:** In online multiplayer, when a player completes a square that spawns a `2x` multiplier (`convex/games/squares.ts:L78`), clicking or tapping their own completed square does nothing; the bonus `(bonus - 1)` is permanently unreachable via the UI, while opponents can still tap it down to `0.5x` via `tapSquare`.
  - **Surgical Fix Specification:** In `handleCellInteraction` (`input-handler/pointer-controls.js:L76-L88`), when `!isOpponentSquare && !handler.game.revealedMultipliers?.has(clickedCell)`, invoke `handler.game.revealMultiplier(clickedCell)` (and wire keyboard activation in `AccessibleGridTree` or document/expose a discoverable cell action).

- **[P1-8] Online Lava Timer Thermal Progress Gauge Divides by 7s Fallback Instead of Room `turnDurationMs`** — `src/timing/turn-clock-controller.js:L46-L50` ↔ `renderer/lava-timer.js:L161`
  - **Root Cause Mechanism:** `drawLavaTimer` (`renderer/lava-timer.js:L161`) computes the countdown pill's thermal bar progress as `const totalMs = Math.max(1000, game.turnDurationMs || 7000);`. While local and Levels games set `game.turnDurationMs`, `createTurnClockController` (`src/timing/turn-clock-controller.js:L48`) stores `room.turnDurationMs` only in its closure variable `lastDurationMs` (`getDurationMs()`) and **never** writes `game.turnDurationMs` onto the `game` instance (which initializes `turnDurationMs = 0` in `DotsAndBoxesGame` constructor when no local option is passed).
  - **Deterministic Trigger & Failure Mode:** In any online match using the default 15s (or 10s/30s/60s) timer, `game.turnDurationMs` stays `0`, so `drawLavaTimer` falls back to `7000`. The thermal bar stays clamped at 100% (`progress = 1`) for the first 8 seconds of a 15s turn (or 53 seconds of a 60s turn) before abruptly draining.
  - **Surgical Fix Specification:** Sync `game.turnDurationMs = lastDurationMs` inside `onAuthoritativeRoom(room)` (and reset `game.turnDurationMs = 0` inside `clear()`) in `src/timing/turn-clock-controller.js:L48-L50,L123-L132`.

- **[P2-10] Four-Rail Payment Sprawl, Public Canary `/api/test`, Broken Vercel CSP `report-uri` & Static Source Exposure via `.vercelignore`** — `api/test.js:L1-L5`, `convex/entitlements.ts:L18-L124`, `convex/http.ts:L376-L389`, `vercel.json:L8`, `.vercelignore:L1-L20`, `payments/`, `tools/payments/`
  - **Root Cause Mechanism:** Five architectural/deployment inconsistencies coexist: (1) Four overlapping payment stacks live in-repo (Vercel Paystack `api/paystack/*`, Convex Paystack `convex/http.ts` + `licences.ts`, dormant Lemon Squeezy `convex/entitlements.ts` with dead exports, and two Python prototypes `payments/zapper` + `tools/payments/`). (2) `api/test.js:L1-L5` ships an unauthenticated wildcard-CORS endpoint (`Access-Control-Allow-Origin: *`) in production. (3) `vercel.json:L8` sets `report-uri /csp-report`, which hits static Vercel 404 because `/csp-report` only exists on `*.convex.site` (`convex/http.ts:L498`). (4) `.vercelignore` excludes `tests/` and `docs/`, **not** `payments/`, `tools/`, `convex/`, `scripts/build-config.js`, `AGENTS.md`, or `.eslintrc.json`, exposing backend source and repo internals as static Vercel files.
  - **Deterministic Trigger & Failure Mode:** Browser CSP violations trigger 404 noise on `shape-keeper.vercel.app/csp-report`, `/api/test` remains publicly callable, and `GET /convex/schema.ts` or `/payments/router.py` is statically downloadable from Vercel.
  - **Surgical Fix Specification:** Remove `api/test.js`, update `report-uri` in `vercel.json:L8` to `https://precise-ladybug-504.convex.site/csp-report` (or add a Vercel `/api/csp-report` handler), add `payments/`, `tools/`, `convex/`, `AGENTS.md`, `CONTRIBUTING.md`, `*.md`, `vitest.*`, `eslint.*` to `.vercelignore`, and archive unused Lemon Squeezy / Python prototypes after confirming retirement.

- **[P2-11] God-File Concentration (7 Impl Files > 400 LOC) & Authored-But-Unwired Subsystems** — `dots-and-boxes-game.js:L1-L1394,L1332-L1355`, `local-save-replay.js:L291-L395`, `convex/rooms.ts`
  - **Root Cause Mechanism:** Seven implementation modules exceed the 400-effective-LOC threshold (`dots-and-boxes-game.js` 1150, `WelcomeAnimation.js` 1021, `celebrations.js` 654, `renderer/effects.js` 423, `AmbientSoundscape.js` 419, `convex/games/state.ts` 418, `renderer/board.js` 413), mixing orchestration, DOM queries, audio, and physics. Simultaneously, `local-save-replay.js:L291-L395` (`saveOnlineSnapshot`, `getOnlineSnapshot`, `listOnlineSnapshots`, `deleteOnlineSnapshot`, `purgeExpiredOnlineSnapshots` — 110 LOC) has zero production callers (tests-only), `handleLevelTimeout()` (`dots-and-boxes-game.js:L1332-L1355`) has zero production callers (because timeout triggers `performTimeoutAutoMove` per updated spec), and `convex/rooms.ts` is flagged as a dead barrel internally unused by `src/` or `convex/` (kept only if external clients invoke `api.rooms.*` — verify client bindings in `convex-client/`).
  - **Deterministic Trigger & Failure Mode:** Agents editing `dots-and-boxes-game.js` or `WelcomeAnimation.js` load >1,000 LOC into context and repeatedly re-introduce split-brain helpers (e.g., dual turn timers, duplicate `getPlayerColor`), while 110 LOC of snapshot persistence rots unexecuted.
  - **Surgical Fix Specification:** Extract `local-save-replay.js` online snapshot helpers if unused or wire into reconnect flow; remove dead `handleLevelTimeout` (if retired by auto-move) and extract turn-timer + AI-turn orchestration out of `dots-and-boxes-game.js`.

---

### Lens 2: Frame-Budget & Performance

- **[P1-6] `WelcomeAnimation` Runs Full 60Hz Boids + Alpha=0 Draw Pipeline Behind Active Gameplay** — `src/ui/WelcomeAnimation.js:L132-L136,L970-L1033`
  - **Root Cause Mechanism:** In `shapekeeper:screenChanged` (`WelcomeAnimation.js:L132-L136`), transitioning to `gameScreen` sets `this.isScreenPaused = false` and **resumes** the 60 Hz RAF loop (`startAnimationLoop()`), even though `transitionToGameScreen()` (`L360`) sets `this.isDimmed = true` and `renderParticles()` (`L970`) sets `const particleAlpha = this.isDimmed ? 0 : 0.85`. On every frame during active gameplay, `WelcomeAnimation` still executes `updateSpatialPartitionGrid()`, `updateParticlePositions()`, `drawCelestialStage()`, `drawConnections()`, `drawTrails()`, and `drawParticleShape()` with `particleAlpha === 0` (`globalAlpha = 0`), plus `window` `pointermove` listeners (`L103-L105`) remain active across screens.
  - **Deterministic Trigger & Failure Mode:** Pass 2.5 live probe on `1280x800` Local 5×5 gameplay measured **`1,893` stroked segments** emitted onto `#gameBackgroundCanvas` during a 2.5 s gameplay window — burning mobile CPU/GPU rasterization on invisible sprites while competing with `#gameCanvas` (`16.67 ms` budget) and `#minimax` (`45 ms` sync search).
  - **Surgical Fix Specification:** Inside `renderParticles()` (`L970`), return immediately after `clearRect` + `drawCelestialStage` (or skip `updateParticlePositions()`, `drawConnections()`, `drawTrails()`, and sprite draws altogether when `this.isDimmed === true`), and gate `startAnimationLoop()` on `gameScreen` to either `paused` (static celestial stage drawn once on resize/theme change) or throttled starlight-only frames when `isDimmed` is true.

- **[P1-10] `sweepStaleLobbies` Unbounded Cascade Delete Exceeds Convex 16k Write Limit + `joinRoom('LOBBY')` N+1 Scan** — `convex/mutations/sweepStaleLobbies.ts:L9-L76`, `convex/mutations/joinRoom.ts:L22-L41`
  - **Root Cause Mechanism:** `sweepStaleLobbies` (`sweepStaleLobbies.ts:L54-L74`) runs `.collect()` over **all** `rooms` in `lobby`, `playing`, and `finished` statuses without `.take(limit)`, and for each stale room calls `deleteRoomCascade` (`L9-L37`) which `.collect()`s and deletes every `player`, `line`, and `square` in one mutation. On a 30×30 grid, a single finished room can hold up to `1,740` lines + `841` squares + `6` players = `2,588` documents; sweeping just 7 stale 30×30 rooms in one 15-minute cron tick exceeds Convex's per-mutation read/write transaction limit (`16,000` writes / `32,000` docs read), causing the entire cron mutation to roll back and never reap any stale rooms. Separately, `joinRoom` (`joinRoom.ts:L23-L41`) `.collect()`s all `'lobby'` rooms and performs an N+1 `players.collect()` per room in a loop.
  - **Deterministic Trigger & Failure Mode:** Under normal traffic accumulation or a burst of `createRoom` calls, `sweepStaleLobbies` hits Convex's transaction limit and permanently stalls lobby/rateLimit cleanup, while `joinRoom('LOBBY')` latency degrades linearly with open lobby count.
  - **Surgical Fix Specification:** Bound `sweepStaleLobbies` with `.take(25)` per status (or cap total deleted docs per invocation at e.g. `4,000` across rooms and reschedule continuation via `ctx.scheduler.runAfter(0, ...)` when capped), and cap `joinRoom('LOBBY')` candidate scan with `.take(20)` + `isOpen` composite index `by_status_open`.

- **[P2-1] Per-Frame 4-Pass Board Strokes, Gradient/Clip Churn & Unthrottled `updateMineCounter` Scan** — `renderer/board.js:L139-L219,L304-L372`, `renderer/effects.js:L183`, `ui-manager.js:L59-L153`, `dots-and-boxes-game.js:L267-L292,L1072`
  - **Root Cause Mechanism:** On every 60 Hz `animate()` frame while `turnRemainingMs != null` (always true in timed/Levels mode, `dots-and-boxes-game.js:L1097`), `renderer.draw()` repaints every static line using 4 separate `beginPath/stroke` passes (`board.js:L174-L212`) and repaints every claimed square using `createLinearGradient` + `save/clip/fill/restore` + 2 `roundRect` strokes (`board.js:L316-L366`), rather than caching static lines/squares to an offscreen layer. Worse, `drawAmbientParticles` (`renderer/effects.js:L183`) calls `document.documentElement.getAttribute('data-theme')` 40 times per frame (`120` DOM attribute reads/frame across board/effects/lava), and `dots-and-boxes-game.js:L1072` calls `uiManager.updateUI()` -> `updateMineCounter()` (`L272`) every frame, allocating `Object.values(this.squareMultipliers)` and re-querying `document.getElementById('mineCounter')` + `document.getElementById('connectionStatusChip')` at 60 Hz.
  - **Deterministic Trigger & Failure Mode:** On a 10×15 (Level 100) or 30×30 timed board (~1,740 lines + 841 squares), every frame executes ~7,000+ Canvas stroke calls and ~1,700 gradient/clip operations even when zero lines changed, dropping mobile frame rates below 30 FPS.
  - **Surgical Fix Specification:** Cache static drawn lines and claimed squares onto an offscreen canvas invalidated only when `lines.size`, `squares` count, `squareTaps`, `revealedMultipliers`, theme, or viewport changes; cache `isDarkTheme` per frame; remove `updateMineCounter()` from the 60 Hz `animate()` loop and call it only on board init, mine reveal, and `restoreMoveSnapshot`.

- **[P2-2] Authored-But-Bypassed Particle Pool with Recycled `smoke`/`spark` State Contamination** — `particle-system/core.js:L33-L71,L149-L151` ↔ `particle-system/effects.js:L25-L374`
  - **Root Cause Mechanism:** `createParticlePool` and `spawnParticlesFromPool` (`particle-system/core.js:L33-L71`) are authored to eliminate GC churn, and `updateParticles` (`L149-L151`) calls `system.pool.release(particle)`, **but** all 15 burst spawners in `particle-system/effects.js:L25-L374` (and `celebrations.js:L14-L18`) bypass the pool and push fresh `{ x, y, ..., trail: [] }` literals directly into `system.particles`. Even if wired, `spawnParticlesFromPool` (`L57-L68`) allocates a new `trail = []` and fails to clear `p.smoke` and `p.spark` flags from prior pool owners, while `updateParticles` (`L127-L130`) uses `.shift()` on trails instead of a ring cursor.
  - **Deterministic Trigger & Failure Mode:** Combo chains and landmines allocate hundreds of short-lived particle + trail objects per second, triggering minor GC pauses on mobile; if `spawnParticlesFromPool` were called after a `smoke` particle was released, the next burst particle would inherit `smoke: true` and render as grey smoke.
  - **Surgical Fix Specification:** Reset `p.smoke = false; p.spark = false; p.trail.length = 0;` in `spawnParticlesFromPool`, route `particle-system/effects.js` spawners through `system.pool.acquire()`, and cap `system.particles.length`.

- **[P2-5] Initial Online Sync / Reconnect Triggers Audio & Particle Storm** — `src/ui/menu/syncHandlers.js:L276-L367`
  - **Root Cause Mechanism:** `handleAuthoritativeGameState` (`syncHandlers.js:L276-L367`) iterates `gameState.lines` and `gameState.squares` and, for every line/square not yet in `game.lines`/`game.squares`, triggers `addLineDrawing`, `addPulsatingLine`, `playLineSound()`, `triggerSquareAnimation()` (which spawns particles + sparkle emojis), and `playSquareSound()`. There is no `isInitialSync` / bulk-hydrate guard when joining mid-game, reconnecting, or receiving the first snapshot of an already-populated board.
  - **Deterministic Trigger & Failure Mode:** Reconnecting to an in-progress 20×20 or 30×30 online game with 200+ drawn lines and 100+ squares fires `200+` simultaneous WebAudio oscillators (`playLineSound`), `100+` chord bursts (`playSquareSound`), and `100+` particle bursts in a single tick, causing severe audio clipping and multi-second frame freeze.
  - **Surgical Fix Specification:** Track `const isHydrating = isFirstAuthoritativeState || game.lines.size === 0` (or batch when `newLines.length > 3`); during bulk hydration, populate `game.lines`, `game.lineOwners`, `game.squares`, `game.squareMultipliers`, and `game.squareTaps` silently without spawning per-line animations or audio oscillators.

- **[P2-8] Per-Move `checkForCompletedSquares` Full-Room Line Scan + `WelcomeAnimation` Spatial-Hash Mismatch (`140 > 120`) & Idle `getBoundingClientRect` + Split-Brain `getPlayerColor`** — `convex/games/squares.ts:L41-L44`, `src/ui/WelcomeAnimation.js:L54,L57,L332-L352,L819-L824`, `renderer/board.js:L12-L28`
  - **Root Cause Mechanism:** (1) `checkForCompletedSquares` (`convex/games/squares.ts:L41-L44`) `.collect()`s every line in the room on every move even though at most 6 neighbor edge keys need checking via `by_room_and_key`. (2) `WelcomeAnimation` sets `partitionCellSize = 120` (`L54`) and `connectionDistance = 140` (`L57`), while `getNeighboringParticles` (`L332-L352`) only searches the 3×3 neighborhood (`±120 px`), silently dropping diagonal/edge constellation links between `120 px` and `140 px`; additionally `handlePointerMove` (`L819-L824`) calls `this.canvas.getBoundingClientRect()` on every pointer move (forcing layout read if uncached). (3) `getPlayerColor` is defined differently in `utils.js` and `renderer/board.js:L12-L28` (`resolveBoardColor` light-mode remap exists only in `renderer/board.js`).
  - **Deterministic Trigger & Failure Mode:** Sprites separated by `125–138 px` flicker their constellation link as they cross cell boundaries; online 30×30 moves read up to `1,740` line docs per move unnecessarily.
  - **Surgical Fix Specification:** Set `partitionCellSize = 140` (matching `connectionDistance`) in `WelcomeAnimation.js:L54`; query the ≤6 adjacent line keys by `by_room_and_key` in `convex/games/squares.ts` (or pass `drawnKeys` when already loaded); unify `getPlayerColor` into one shared helper.

- **[P3-1] Tracked 8.0 MB Video Asset, Committed Python `.pyc` Bytecode Blobs & Unclosed SQLite ResourceWarnings** — `media/shapekeeper-gameplay-shorts.mp4`, `tools/payments/__pycache__/test_yoco_adapter.cpython-314.pyc`, `tools/payments/__pycache__/yoco_adapter.cpython-314.pyc`, `payments/zapper/store.py:L66`
  - **Root Cause Mechanism:** `media/shapekeeper-gameplay-shorts.mp4` (`8.0 MB`) and `media/shapekeeper-thumbnail.jpg` (`244 KB`), plus `docs/screenshots/*.png` (`~6.2 MB`), are committed directly in git (and `media/` is excluded in `.vercelignore`, though still slows clones); `tools/payments/__pycache__/*.pyc` bytecode files are tracked in git; `payments/zapper/store.py:L66` triggers `ResourceWarning: unclosed database` during `unittest`.
  - **Deterministic Trigger & Failure Mode:** Running `python3 -B -m unittest discover -s payments -p "test_*.py"` emits SQLite `ResourceWarning`s in `payments/zapper/store.py:L66`, and `git clone` carries ~14.5 MB of binary media/compiled bytecode.
  - **Surgical Fix Specification:** Remove committed `tools/payments/__pycache__/*.pyc` via `git rm`, close SQLite connections cleanly in `OrderStore.__exit__` / test `tearDown`, and move `media/*.mp4` to release assets or Git LFS if repo size matters.

---

### Lens 3: Mathematical, Physics & Algorithmic

- **[P1-7] Minimax Deadline Expiry Returns `±Infinity` Poisoning Parent Alpha-Beta Comparison + 45ms Main-Thread Frame Stall** — `src/ai/MinimaxEngine.js:L79-L80,L140-L143,L191,L193-L196,L243,L309`
  - **Root Cause Mechanism:** In `minimax()` (`src/ai/MinimaxEngine.js:L140-L143` and `L193-L196`), `maxEval` is initialized to `-Infinity` (and `minEval` to `+Infinity`) **before** the child loop. Inside the loop, if `budget.nodes >= budget.maxNodes || Date.now() >= budget.deadline` triggers on the **first** child before any recursive evaluation completes, the loop `break`s immediately and returns `{ score: -Infinity, move: bestMove }` (or `{ score: +Infinity }` for minimizing). The parent node then treats that aborted subtree as an infinitely bad (or infinitely good) evaluation rather than returning `evaluatePosition()`, corrupting move selection whenever the 45 ms budget expires mid-ply. In addition, `evaluatePosition` (`L79-L80`) penalizes `cell.degree === 2` unconditionally (`score -= 5`) regardless of turn parity, and synchronous 45 ms search blocks `requestAnimationFrame` (`> 2.7×` the `16.67 ms` frame budget).
  - **Deterministic Trigger & Failure Mode:** On 8×8 to 10×15 boards (Levels 51–100) or slower mobile CPUs where `budget.nodes` hits 4,000 or `Date.now() >= budget.deadline` partway through depth 2, the first unexplored sibling branch returns `±Infinity`, causing Hard AI to discard safe lines or make arbitrary fallback moves while stalling the render loop for 45 ms.
  - **Surgical Fix Specification:** Check `if (budget.nodes >= budget.maxNodes || Date.now() >= budget.deadline)` *before* breaking, and if `maxEval === -Infinity` (or `minEval === Infinity`), return `evaluatePosition(...)` instead of `±Infinity` (better: iterative deepening keeping the last completed depth's best move).

*(Cross-references verified in other lenses: `[P0-6]` rematch square counter math; `[P1-8]` timer progress normalization; `[P2-3]` non-`dt`-normalized fireworks `destination-out` alpha `0.15` in `ui-manager/celebrations.js:L414`; `[P2-8]` spatial hash cell radius `140 > 120` in `WelcomeAnimation.js:L54,L57`.)*

---

### Lens 4: Concurrency, Async & Determinism

- **[P2-12] Lobby Join Double-Click Race + Unbounded `hostTokenClaimAttempted` Set + Fallback Rate-Limit Salt** — `src/ui/menu/lobbyEvents.js:L234-L291`, `src/ui/menu/syncHandlers.js:L19`, `convex/rateLimit.js:L29-L33`
  - **Root Cause Mechanism:** While `createGameBtn` (`lobbyEvents.js:L137-L143`) guards against double-clicks with `creatingRoom`, `joinLobbyByCode` (`L234-L291`) has no in-flight lock or button disable, allowing rapid double-taps on an open lobby entry (or `?join=` deep link) to fire concurrent `joinRoom` mutations and duplicate `subscribeToRoomUpdates()` subscriptions. In `syncHandlers.js:L19`, `hostTokenClaimAttempted` is a module-level `Set` that grows indefinitely across rooms in a long session (never cleared on room leave). In `convex/rateLimit.js:L29-L33`, missing `RATE_LIMIT_SALT` silently falls back to a public hardcoded string `'dev-only-fallback-salt-change-in-production'`.
  - **Deterministic Trigger & Failure Mode:** Double-clicking a lobby card fires duplicate `joinRoom` + `subscribeToRoomUpdates` calls; leaving/rejoining rooms leaks `roomId` strings in `hostTokenClaimAttempted`; deploying Convex without `RATE_LIMIT_SALT` degrades rate-limit bucket hashes to a known static salt.
  - **Surgical Fix Specification:** Add an in-flight `joiningRoom` guard in `joinLobbyByCode`, clear `hostTokenClaimAttempted` on room leave/reset, and log a startup warning (or enforce in deployment checklist) when `RATE_LIMIT_SALT` is unset in non-local environments.

*(Cross-references verified in other lenses: `[P0-4]` webhook vs verify random-vs-deterministic key race; `[P1-4]` dual local turn-timer race; `[P2-5]` reconnect animation/audio replay storm.)*

---

### Lens 5: Memory & Resource Lifecycle

- **[P2-3] Unwired `stopCelebrationAnimations()` Leaking Confetti/Fireworks Loops & Canvases + Non-`dt`-Normalized Fade + Untracked Penalty Timer** — `ui-manager/celebrations.js:L194-L213,L414`, `dots-and-boxes-game.js:L347-L348,L1375-L1393`, `src/ui/menu/syncHandlers.js:L252-L274`
  - **Root Cause Mechanism:** `stopCelebrationAnimations()` (`ui-manager/celebrations.js:L194-L213`) and `UIManager.stopCelebrations()` (`ui-manager.js:L336-L338`) exist specifically to cancel `activeConfettiAnim`, `activeFireworksAnim`, `activeFireworksInterval`, and remove `#confettiCanvas`/`#fireworksCanvas`. However, `grep` across the entire repo confirms **zero production callers** outside `hideGameOverSplash()` (`celebrations.js:L509`) — neither `DotsAndBoxesGame.destroy()`, nor `winnerMainMenu`, nor `playAgain`, nor online rematch (`syncHandlers.js:L252-L274`) calls `stopCelebrations()`. Furthermore, `launchFireworks` (`L414`) uses fixed `rgba(0, 0, 0, 0.15)` `destination-out` trail clearing per frame (2× faster decay on 120 Hz displays), and `triggerPenaltyOverlay` (`dots-and-boxes-game.js:L347-L348`) creates `setTimeout` timers on `el._resetTimer` without registering them in `this.disposables`.
  - **Deterministic Trigger & Failure Mode:** Clicking "Main Menu" or "Next Level" immediately after winning leaves up to 8 firework rockets + 320 sparks + 150 confetti pieces rendering across full-screen fixed canvases on top of the next screen for up to 5 seconds; on 120 Hz screens firework trails fade twice as fast as 60 Hz.
  - **Surgical Fix Specification:** Call `stopCelebrationAnimations()` in `DotsAndBoxesGame.destroy()`, winner screen navigation handlers (`playAgain`, `winnerMainMenu`, `winnerLevelsBtn`), and `syncHandlers.js:L252` rematch reset; register `el._resetTimer` in `this.disposables` (and clear on `destroy()`); scale `destination-out` alpha with `1 - Math.pow(0.85, dtScale)`.

- **[P2-4] Premature Shared Panner Disconnect Cutting Off Fling Chime Tail + Untracked Audio `setTimeout` Leaks + Unprotected `SoundManager` Methods** — `src/audio/AmbientSoundscape.js:L303-L319,L365-L416`, `sound-manager.js:L329-L383`
  - **Root Cause Mechanism:** In `AmbientSoundscape.playInteractionChime()` (`L365-L416`), when `hasFlingArp` is true (`duration + 0.5` can be `2.7s`, while `arpOsc` rings `0.08 + 1.8 = 1.88s`), `release` skips disconnecting the shared `output` stereo panner (`if (!hasFlingArp ...)`), relying solely on `releaseArp` to disconnect `output`. However, if `duration` is `1.4s` or if `hasFlingArp` is true on a quick `fling` whose `arpOsc` stops *before* `osc` (e.g., `duration = 2.2 + 0.8 = 3.0s`), `releaseArp` fires at `2.4s` (or `1.88s`) and disconnects the shared `output` panner while the primary `osc` chime is still ringing (`3.0s`), abruptly muting the note tail! In addition, neither `setTimeout(release, ...)` (`L380`) nor `setTimeout(releaseArp, 2400)` (`L412`) is tracked for cleanup in `destroy()`, `fmOsc.stop()` errors are silently caught (`L317`), and `SoundManager.playTickSound()` / `playGameOverSound()` (`sound-manager.js:L329-L383`) bypass `runAudio()` and check `!this.ctx` without checking `this.ctx.state === 'closed'`.
  - **Deterministic Trigger & Failure Mode:** Fast sprite flings abruptly clip off before the primary bell decays; destroying `AmbientSoundscape` mid-chime leaves orphaned `setTimeout` closures firing on a torn-down instance; calling `playTickSound` on a closed `AudioContext` enters `catch` silently.
  - **Surgical Fix Specification:** Reference-count `output` panner disconnect (disconnect only when both `released && (!hasFlingArp || arpReleased)`), track active chime timeouts in a `Set` cleared inside `destroy()`, and route `playTickSound` / `playGameOverSound` through `this.runAudio()`.

*(Cross-reference verified in Lens 6: `[P1-9]` unbounded `rateLimitMap` heap leak in `api/lib/license-store.js:L224-L246`.)*

---

### Lens 6: Security & Trust-Boundary

- **[P0-2] Broken In-Memory Refund Tombstone Key Prefix Mismatch Allows Refunded Payments to Mint & Validate Active Licences** — `api/lib/license-store.js:L58,L74-L75`
  - **Root Cause Mechanism:** When Vercel KV is unavailable or unconfigured (the in-memory fallback path), `kvSet('sk:refunded:' + reference, true)` strips the prefix and stores the bare `reference` in `memoryRefunded` (`api/lib/license-store.js:L74-L75`: `memoryRefunded.add(key.replace(REFUNDED_PREFIX, ''))`). However, `kvGet('sk:refunded:' + reference)` checks `memoryRefunded.has(key)` **without** stripping `REFUNDED_PREFIX` (`L58`: `memoryRefunded.has(key) ? true : undefined`).
  - **Deterministic Trigger & Failure Mode:** Whenever KV is not configured (`KV_REST_API_URL`/`KV_REST_API_TOKEN` absent, or KV throws and falls back), `markRefunded(ref)` adds `'ref_123'` to `memoryRefunded`, while `isRefunded('ref_123')` and `mintLicence('ref_123', ...)` look up `'sk:refunded:ref_123'` and always receive `undefined` (`false`). A refunded customer can call `/api/paystack/verify` or `/api/license/validate` and retain an active licence.
  - **Surgical Fix Specification:** Strip `REFUNDED_PREFIX` consistently on both `kvGet` and `kvSet` (e.g., `if (key.startsWith(REFUNDED_PREFIX)) return memoryRefunded.has(key.slice(REFUNDED_PREFIX.length)) ? true : undefined;` — and handle `REF_PREFIX` / `KEY_PREFIX` cleanly in separate maps rather than falling through `||`).

- **[P0-4] Convex `mintLicence()` Returns Empty `""` Key & Uses Random `makeKey()` Breaking Cross-Rail Determinism** — `convex/http.ts:L130-L163,L281-L294,L357-L362` ↔ `convex/licences.ts:L39-L55`
  - **Root Cause Mechanism:** Commit `a3e0da6` introduced deterministic HMAC-SHA512 key derivation (`deriveLicenceKey` in `api/lib/derive.mjs` and `convex/derive.ts`) and wired it into `bridgeRecordLicenceHandler` (`convex/http.ts:L444`), **but** left `mintLicence()` (`convex/http.ts:L130-L163`, called by both `POST /paystack/verify` and `POST /paystack/webhook`) using random `makeKey()` (`L147`) and returning `r.key ?? ''` from `internal.licences.issue` (`L159`). Because `internal.licences.issue` (`convex/licences.ts:L40-L56`) intentionally strips plaintext keys and always returns `key: ''`, `verifyPaymentHandler` (`convex/http.ts:L294`) responds `{ ok: true, key: '', created: true }` on a fresh purchase! Meanwhile, `charge.success` webhook mints a random `keyHash` that differs from Vercel's `deriveLicenceKey(reference, secret)`, causing cross-rail key validation mismatch.
  - **Deterministic Trigger & Failure Mode:** Any checkout pointing `PAYSTACK_VERIFY_URL` at Convex `/paystack/verify` receives an empty `key: ""` even after paying R18, and any licence minted by `paystackWebhookHandler` via `charge.success` produces a hash that cannot validate against the key Vercel derives for the same reference.
  - **Surgical Fix Specification:** Replace `makeKey()` in `convex/http.ts:L147` with `await deriveLicenceKey(reference, SECRET())` (consistent with `bridgeRecordLicenceHandler`), return that derived `key` from `mintLicence()` when `created === true` or `existing?.status === 'active'` (using `SECRET()`), and remove unused `makeKey()` from `convex/http.ts`.

- **[P0-5] Unauthenticated Public Convex Mutation `migrateKeysPublic` with Unbounded `.collect()`** — `convex/licences.ts:L140-L153`
  - **Root Cause Mechanism:** Unlike every other function in `convex/licences.ts` (which are `internalMutation`/`internalQuery`), `migrateKeysPublic` (`L140-L153`) is exported as a public `mutation({ args: {}, ... })` with zero authentication, zero token check, and an unbounded `ctx.db.query('paystackLicences').collect()`.
  - **Deterministic Trigger & Failure Mode:** Any anonymous browser client connected to `https://precise-ladybug-504.convex.cloud` can call `licences:migrateKeysPublic` in a loop, forcing Convex to scan and patch the entire `paystackLicences` table (denial-of-service / Convex free-tier read-write exhaustion).
  - **Surgical Fix Specification:** Change `migrateKeysPublic` from `mutation` to `internalMutation` (callable only via `npx convex run` admin CLI or internal action) and paginate with `.take(200)` rather than unbounded `.collect()`.

- **[P0-7] PayPal `capture-order` Path Traversal / Authenticated SSRF-in-Path + Broken `{token}` Return URL Voiding All Tips** — `api/paypal/capture-order.js:L56-L69`, `api/paypal/create-order.js:L105` ↔ `scripts/donation-paypal.js:L103-L108`
  - **Root Cause Mechanism:** Two defects break PayPal tips: (1) `api/paypal/capture-order.js:L56-L62` reads `const orderID = req.body?.orderID?.trim()` without any regex/format validation and interpolates it raw into `${PAYPAL_API}/v2/checkout/orders/${orderID}/capture` (missing both the `/^[A-Z0-9]{10,30}$/i` guard used in `donation-paypal.js:L104` and `encodeURIComponent`), allowing an unauthenticated caller to inject `../` path segments into an authenticated PayPal `Authorization: Bearer <accessToken>` POST request (`PAYPAL_CLIENT_ID/SECRET` server authority). (2) `api/paypal/create-order.js:L105` sets `return_url: "${origin}/donate.html?paypal=success&token={token}"`, expecting `{token}` template substitution; PayPal Checkout v2 appends `?token=<ORDER_ID>&PayerID=...` automatically and treats `{token}` as literal characters — producing `?paypal=success&token={token}&token=<ORDER_ID>`, where `new URLSearchParams(window.location.search).get('token')` (`scripts/donation-paypal.js:L103`) returns the **first** value `'{token}'`!
  - **Deterministic Trigger & Failure Mode:** Every completed PayPal donation redirects to `/donate.html?paypal=success&token={token}&token=5O190127TN364715T`. `params.get('token')` returns `"{token}"`, fails `/^[A-Z0-9]{10,30}$/i`, displays `"Returned from PayPal but no order token was found"`, never calls `/api/paypal/capture-order`, and leaves every approved PayPal tip uncaptured until it auto-voids after ~3 days.
  - **Surgical Fix Specification:** Remove `&token={token}` from `return_url` in `api/paypal/create-order.js:L105` (use `${origin}/donate.html?paypal=success`), validate `orderID` against `/^[A-Z0-9]{10,30}$/i` in `api/paypal/capture-order.js:L57` and interpolate `encodeURIComponent(orderID)`, and check `capture.status === 'COMPLETED'` + currency/amount invariants before returning `200`.

- **[P1-2] Licence Revocation Permanently Defeated by `LevelsProgress` Grandfathering Heuristic + HTTP 429/5xx Revoking Paid Users** — `src/ui/LevelsProgress.js:L110-L114,L227-L235` ↔ `src/ui/UnlockGate.js:L94-L99,L241-L252`
  - **Root Cause Mechanism:** Two interacting logic errors break licence lifecycle management when `PAYWALL_ENABLED === true`: (1) `LevelsProgress.setEntitled(true)` (`LevelsProgress.js:L231`) sets `state.unlockedLevel = Math.max(state.unlockedLevel, FREE_LEVELS + 1)` (`20`). When `revalidateStoredLicense()` later detects a refunded/revoked key and calls `LevelsProgress.setEntitled(false)` (`UnlockGate.js:L250`), `LevelsProgress.getState()` (`LevelsProgress.js:L110-L114`) sees `unlockedLevel > FREE_LEVELS` (20 > 19) and unconditionally flips `entitled` back to `true`! (2) Conversely, in `UnlockGate.js:L94-L98,L249-L251`, only errors starting with `'Could not reach'` preserve entitlement; an HTTP `429` rate-limit or `502/503` service outage returns `'The licence service answered 429. Try again.'`, causing `revalidateStoredLicense()` to call `setEntitled(false)` on a legitimate paying user (and if they are still on level <= 19, permanently revoking them for a transient 503).
  - **Deterministic Trigger & Failure Mode:** A refunded buyer whose key was revoked on Paystack still passes `LevelsProgress.isEntitled()` on reload because `unlockedLevel === 20` triggers grandfathering; conversely, a paying user on level 5 hitting a transient `503` or `429` from `/license/validate` gets `entitled: false` written to `localStorage`.
  - **Surgical Fix Specification:** Distinguish `legacyGrandfathered` (only for saves without a `shapekeeper_license.v1` record or explicit `entitled === false` stamp) from active paid entitlements, clamp `unlockedLevel` to `FREE_LEVELS` on explicit `setEntitled(false)` when no legacy grant exists, and return `{ valid: false, transient: true }` for HTTP `429`/`5xx` in `validateLicenseKey()` so `revalidateStoredLicense()` never revokes on transient server errors.

- **[P1-9] Spoofable `X-Forwarded-For` Rate-Limit Bypass, Unbounded `rateLimitMap` Leak, Missing Upstream Fetch Timeouts, Error Leaks & Unretried Webhook Failures** — `api/paystack/verify.js:L34-L41,L54,L87`, `api/license/validate.js:L32-L39`, `api/paypal/create-order.js:L34,L66,L87,L127`, `api/paypal/capture-order.js:L14,L46,L62,L87`, `api/lib/license-store.js:L224-L246`, `api/paystack/webhook.js:L133-L147,L169-L174`
  - **Root Cause Mechanism:** Unlike `convex/http.ts` (which hardened these exact vectors in `ccce759`), the Vercel `api/` handlers still: (1) key `checkRateLimit(ip)` on the client-spoofable leftmost `x-forwarded-for` header (`verify.js:L34`, `validate.js:L32`, `create-order.js:L66`, `capture-order.js:L46`); (2) insert every unique rotated IP into `rateLimitMap` (`license-store.js:L224-L246`) with zero eviction/TTL cap (unbounded heap growth); (3) omit `AbortController` timeouts on upstream `fetch()` calls (`verify.js:L54`, `create-order.js:L34,L87`, `capture-order.js:L14,L62`); (4) return raw `debug: err.message` to clients (`verify.js:L87`, `create-order.js:L127`, `capture-order.js:L87`); and (5) `api/paystack/webhook.js:L170-L174` catches errors during `charge.refunded` and returns HTTP `200 { received: true, error: err.message }`, preventing Paystack from retrying a failed refund revocation while leaking `err.message`.
  - **Deterministic Trigger & Failure Mode:** Attackers rotating `X-Forwarded-For` bypass rate limits while bloating `rateLimitMap` memory on warm Vercel instances; a transient KV outage during `charge.refunded` returns 200 to Paystack and permanently drops the refund revocation.
  - **Surgical Fix Specification:** Use `req.headers['x-real-ip']` / Vercel IP + global/reference bucket, cap/prune `rateLimitMap` (e.g. max 5,000 entries + expired window sweep), add 10 s `AbortController` timeouts to all Paystack/PayPal fetches, strip `debug: err.message` from 502 responses, and return `500` (not `200`) on transient storage errors in `api/paystack/webhook.js` so Paystack retries.

- **[P3-2] Hardcoded Personal Email in Client JS & Divergent Payment CORS Allowlists** — `scripts/donation-paypal.js:L135`, `api/paystack/verify.js:L13-L18` vs `convex/paystackAuth.ts:L9-L14`
  - **Root Cause Mechanism:** `scripts/donation-paypal.js:L135` hardcodes `lea4botha@gmail.com` in a user-facing error message instead of reading a config constant, and Vercel `api/` CORS allowlists include `localhost:3000`/`5173` while omitting `localhost:8000` (used by `npm start` and Playwright), whereas `convex/paystackAuth.ts:L12` includes `localhost:8000`.
  - **Deterministic Trigger & Failure Mode:** Local Paystack verification testing on port `8000` (`npm start`) receives `Access-Control-Allow-Origin: https://shape-keeper.vercel.app` and fails browser CORS preflight.
  - **Surgical Fix Specification:** Centralize support contact config in `config.template.js` and align `ALLOWED_ORIGINS` (including `http://localhost:8000` only in non-prod or shared helper).

---

### Lens 7: Reliability & Fault Tolerance

- **[P0-1] Guaranteed `ReferenceError` Crash on Every Paystack Verification (`persistBridge` & `logger` Unimported) + Internal Error Disclosure** — `api/paystack/verify.js:L6,L79-L88`
  - **Root Cause Mechanism:** Commit `a3e0da6` added calls to `await persistBridge(...)` (`api/paystack/verify.js:L79`) and `logger.warn(...)` (`L81`) inside the `try` block, **without** importing `persistBridge` from `../lib/license-store.js` (`L6`) or `logger` from `../lib/logger.js`. ESLint catches both immediately as `no-undef` errors (`verify.js:79:26` and `81:7`).
  - **Deterministic Trigger & Failure Mode:** 100% of valid Paystack payment verification requests (`POST /api/paystack/verify` when `PAYSTACK_VERIFY_URL === '/api/paystack/verify'`) mint into ephemeral local/KV memory, immediately throw `ReferenceError: persistBridge is not defined` at line 79 inside the `try/catch`, fail to return `{ ok: true, key }`, and return HTTP `502` (`"Could not reach Paystack. Try again."`, `debug: "persistBridge is not defined"`), stranding every paying buyer without their licence key.
  - **Surgical Fix Specification:** Add `persistBridge` to the import from `../lib/license-store.js` at `api/paystack/verify.js:L6`, import `{ logger } from '../lib/logger.js'`, remove `debug: err.message` from line 87, and add a real handler integration test invoking `verify.js` end-to-end.

- **[P1-3] Null-Dereference Crash on Evicted Licence Record (`existing.key`) + Silent Crypto Downgrade to Random `makeKey()`** — `api/lib/license-store.js:L87-L97`
  - **Root Cause Mechanism:** In `mintLicence()` (`api/lib/license-store.js:L87-L97`): (1) When `existingRef` is present in KV/memory (`L87`), `const existing = await kvGet(KEY_PREFIX + existingRef)` (`L89`) is read without null-checking `if (!existing)`; if the licence key record expired/evicted or was corrupted while `sk:ref:` survived, `return { key: existing.key, ... }` (`L91`) throws `TypeError: Cannot read properties of undefined (reading 'key')`. (2) Lines 94–97 catch any error from `deriveLicenceKey(reference, secret)` and silently fall back to random `makeKey()`, breaking deterministic cross-rail parity with Convex.
  - **Deterministic Trigger & Failure Mode:** Calling `mintLicence` on a reference whose `sk:ref:` entry exists without its backing `sk:licence:` entry throws an unhandled `TypeError` (502 in `verify.js`); any `deriveLicenceKey` failure silently forks Vercel keys from Convex keys.
  - **Surgical Fix Specification:** Guard `if (!existing)` by re-deriving and re-persisting the deterministic record when `!isRefunded`, and fail closed (throw/log error) instead of falling back to random `makeKey()` when `PAYSTACK_SECRET_KEY` is missing or `deriveLicenceKey` fails.

---

### Lens 8: Type Systems, Schema & Contracts

- **[P1-1] `convex/derive.ts` Fails Strict TypeScript Compilation (`npx convex typecheck` TS2769/TS2345), Blocking Deployments** — `convex/derive.ts:L15-L21`
  - **Root Cause Mechanism:** In `convex/derive.ts:L15-L17`, `te(s: string): Uint8Array` infers `Uint8Array<ArrayBufferLike>` under TypeScript 5.9's strict WebCrypto DOM/lib types. `crypto.subtle.importKey('raw', te(secret), ...)` (`L20`) and `crypto.subtle.sign('HMAC', key, ...)` (`L21`) require `BufferSource` (`ArrayBufferView<ArrayBuffer>`), causing `npx convex typecheck` to fail with `TS2769` and `TS2345`.
  - **Deterministic Trigger & Failure Mode:** Running `npx convex typecheck` (required by `AGENTS.md` quality gates and `npm run verify` / `npx convex deploy`) immediately aborts with exit code 1 (`Found 2 errors in the same file, starting at: convex/derive.ts:20`).
  - **Surgical Fix Specification:** Change `te(s: string): Uint8Array<ArrayBuffer>` (using `new TextEncoder().encode(s) as Uint8Array<ArrayBuffer>`, or copying into `new Uint8Array(new ArrayBuffer(encoded.byteLength))`) so `npx convex typecheck` passes cleanly.

- **[P2-7] `scripts/build-config.js` Unsafe Regex Replacement, Empty-Env `0`/`NaN` Coercion & 1,309 ESLint Failures** — `scripts/build-config.js:L40,L56-L102`
  - **Root Cause Mechanism:** (1) `scripts/build-config.js:L40` runs `Number(getEnv('PAYSTACK_AMOUNT_KOBO', '1800'))` — if `PAYSTACK_AMOUNT_KOBO=""` (empty string in Vercel dashboard), `getEnv` returns `""` and `Number("")` coerces to `0`, injecting `window.PAYSTACK_AMOUNT_KOBO = 0`! (2) Lines 56–102 perform unescaped single-quoted string interpolation (`'${...}'`) via regex replacement (breaking if a URL/value contains `'`, and containing 20 `no-useless-escape` ESLint errors). (3) Across the codebase, `npm run lint` currently fails with **1,309 errors** (`1,287` Prettier drift + `20` `no-useless-escape` + `2` P0 `no-undef` errors in `api/paystack/verify.js`).
  - **Deterministic Trigger & Failure Mode:** Setting `PAYSTACK_AMOUNT_KOBO=""` in CI/Vercel produces `PAYSTACK_AMOUNT_KOBO = 0` in `config.js`; CI lint gate fails on every PR until formatted and fixed.
  - **Surgical Fix Specification:** Validate `PAYSTACK_AMOUNT_KOBO` as a positive finite integer defaulting to `1800` on blank/invalid values, serialize interpolated values via `JSON.stringify()`, remove unnecessary `\"` escapes inside regex character classes, and run `npm run lint:fix` in a dedicated formatting commit.

---

### Lens 9: Platform, Viewport & Portability

- **[P2-6] Checkout Tab Isolation (`target="_blank" rel="noopener noreferrer"`) Breaks `sessionStorage` Licence Handoff + Missing Back Link + Weak `Math.random()` Ref + `<dialog>.showModal()` Double-Open Throw + Processor Policy Conflict** — `src/ui/UnlockGate.js:L158-L159,L232`, `checkout.html:L30-L42`, `scripts/checkout.js:L68,L112-L113`, `src/ui/PayShortcut.js:L23-L45`
  - **Root Cause Mechanism:** (1) `UnlockGate.js:L158-L159` opens checkout with `buy.target = '_blank'; buy.rel = 'noopener noreferrer';`. Because `sessionStorage` is strictly per-tab, `checkout.html` writing `sessionStorage.setItem('paystack_licence_key', data.key)` (`scripts/checkout.js:L112`) is invisible to the original game tab, AND `checkout.html` has **no** `"Return to ShapeKeeper"` link (unlike `donate.html:L273`). (2) `scripts/checkout.js:L68` builds Paystack references with `Math.random().toString(36)` instead of `crypto.getRandomValues` (unlike `convex/paystackAuth.ts:L66`). (3) `UnlockGate.js:L232` calls `dialog.showModal()` without checking `!dialog.open` (throws `InvalidStateError` if triggered while already open). (4) Note also a policy/copy mismatch: `DonationPrompt.js:L62` disables tips when `PAYWALL_ENABLED === true`, yet `PayShortcut.js:L26-L45` displays **both** Unlock and Tip links simultaneously on the main menu when paywall is enabled.
  - **Deterministic Trigger & Failure Mode:** Paying buyers opening checkout from `UnlockGate` end on `checkout.html` with no return navigation and an orphaned `sessionStorage` key that `adoptSessionLicence()` in the original tab never sees.
  - **Surgical Fix Specification:** Navigate same-tab (or add a `"Return to ShapeKeeper"` link + `localStorage` handoff via `adoptSessionLicence` or hash fragment if cross-tab), generate `ref` via `crypto.getRandomValues`, guard `if (!dialog.open) dialog.showModal()`, and align `PayShortcut` visibility with the `DonationPrompt` rule.

- **[P2-9] WCAG 2.5.8 Touch Target Failures on `donate.html` (`168×18`, `112×17`, `108×18`) & Missing `forced-colors`/`prefers-contrast` Rules on Payment Pages** — `donate.html:L49-L59,L149-L158,L245-L249,L273,L314-L320,L332`, `checkout.html:L7-L21`
  - **Root Cause Mechanism:** Pass 2.5 `--wcag` probe on `donate.html` (`390x844`) measured three interactive links below the WCAG 2.5.8 `24×24 CSS px` minimum target height: `.back` (`168×18`), `.wise-link` (`112×17`), and `.secondary` (`108×18`). Additionally, neither `donate.html` nor `checkout.html` declares `@media (forced-colors: active)` or `@media (prefers-contrast: more)` focus/border styles (and `index.html` stylesheets have only 1 rule each).
  - **Deterministic Trigger & Failure Mode:** Mobile users tapping `"← Back to ShapeKeeper"`, `"Open Wise tip link"`, or `"Keep playing →"` on `donate.html` hit 17–18 px tall tap targets, failing WCAG 2.5.8; Windows High Contrast users lose subtle translucent `.card` borders (`rgba(255,209,102,.3)` / `rgba(246,243,235,0.14)`).
  - **Surgical Fix Specification:** Give `.back`, `.wise-link`, and `.secondary` in `donate.html` `display: inline-flex; align-items: center; min-height: 44px; padding: 8px 4px;`, and add `@media (forced-colors: active)` (`border: 2px solid ButtonText; forced-color-adjust: auto;`) and `prefers-contrast: more` rules to `donate.html` and `checkout.html`.

---

### Lens 10: Cognitive Load & AI Maintainability

- **[P3-3] Gameplay Haptic Gap & `AGENTS.md` Spec Drift** — `src/ui/sprite-sparks.js:L108`, `AGENTS.md` vs `package.json:L9` & live payment stack
  - **Root Cause Mechanism:** `triggerHaptic()` (`src/ui/sprite-sparks.js:L106-L114`) is only invoked by `AmbientSoundscape` on the home playground; core board gameplay (`dots-and-boxes-game.js` line draw, square capture, mine hit) has zero haptic feedback. Meanwhile, `AGENTS.md` states `Build = echo "No build step required"` (`package.json:L9` now runs `node scripts/build-config.js`) and `LICENSE_VALIDATE_URL` in `config.template.js:L66` points directly to `precise-ladybug-504.convex.site/license/validate` while `UnlockGate.js:L25` defaults to `/api/license/validate`.
  - **Surgical Fix Specification:** Wire optional subtle `triggerHaptic` pulses on square capture / mine hit (gated on `navigator.vibrate`), and update `AGENTS.md` build-script note to match `package.json`.

- **[P3-4] Hand-Built Invite URL Fallback & Duplicate Shared Constants** — `src/ui/menu/lobbyEvents.js:L376-L378`, `api/lib/crypto.js`, `api/lib/derive.mjs`, `convex/derive.ts`, `convex/rooms/shared.ts`, `convex/utils/roomUtils.ts`
  - **Root Cause Mechanism:** `lobbyEvents.js:L378` retains a hand-built fallback `${window.location.origin}/?join=${lobbyManager.roomCode}` contradicting `AGENTS.md`'s rule to build exclusively via `LiveLobbyManager.buildInviteUrl()`. `KEY_ALPHABET` and `DEFAULT_COLORS` are duplicated across multiple files (`dead_export_sweep` flagged 28 duplicate export names across `api/`, `convex/`, and `utils.js`/`renderer/board.js`).
  - **Surgical Fix Specification:** Import `LiveLobbyManager.buildInviteUrl` directly as fallback and consolidate `DEFAULT_COLORS` in `convex/rooms/shared.ts` / `roomUtils.ts`.

- **[P3-5] Minor Dead Exports & Redundant `.toLowerCase()`** — `api/paystack/webhook.js:L22,L97`, `src/ui/AccessibilityAnnouncer.js:L34`, `src/ui/TurnNoticeBubble.js:L36`, `convex/utils/roomUtils.ts:L12`
  - **Root Cause Mechanism:** `dead_export_sweep.py` identified 24 zero-reference value exports across production/test code (including `clearPendingAnnouncements`, `PLAYER_PENALTY_QUIPS`, `MAX_PLAYER_NAME_LENGTH`, `MINE_LEVEL_STEP`, `DONATION_PROMPT_EVERY_N_LEVELS`, `DRAG_DEAD_ZONE_PX`, `RUBBER_BAND_FACTOR`, `SPHERE_STAMP_CORE_R`), and `api/paystack/webhook.js:L22` enforces lowercase `^[0-9a-f]{128}$` before `.toLowerCase()` at `L97` (whereas Paystack case-insensitive check `/^[0-9a-f]{128}$/i` in `convex/http.ts:L318` accepts uppercase hex too).
  - **Surgical Fix Specification:** Align `HEX_128` in `api/paystack/webhook.js:L22` to `/^[0-9a-f]{128}$/i` and unexport internal constants that have zero external consumers.

---

### Pass 2.5: Live Geometry, Colour & WCAG 2.2 Probe Summary

Probed against clean `HEAD` (`git archive HEAD`) served via `python3 -B -m http.server 8199` under quiet host load (`uptime`: `0.14, 0.50, 0.79`, `4` cores):

| Probe Target & Viewport | Page / Console / Req Errors | Canvas Stroke Geometry (`threshold = 300 px`) | Hue Band Distribution (`computeHueHistogram`) | WCAG 2.2 Target Size & Focus Probe |
| :--- | :--- | :--- | :--- | :--- |
| **1. Home** (`1440×900`) | `0 / 0 / 0` | `welcomeCanvas`: `2,142` segs, **`0` long**, longest `8 px` | `269,579` vivid px (`azure 98.9%` — starlight/nebula backdrop + 1 sprite; `orange 0.7%`, `cyan/blue/pink 0.1%`) | `smallTargets: []`, `focusObscured: false` |
| **2. Home Mobile** (`390×844`) | `0 / 0 / 0` | `welcomeCanvas`: `1,864` segs, **`0` long**, longest `8 px` | `51,836` vivid px (`azure 97.6%`, `orange 1.7%`, `cyan/blue 0.3%`, `amber 0.1%`) | `smallTargets: []`, `focusObscured: false` |
| **3. Local 5×5 Game** (`1280×800`) | `0 / 0 / 0` | `gameCanvas`: `5,250` segs (`150` @ `502 px` = intentional bezel top lip, `0` vertical); **`gameBackgroundCanvas`: `1,893` wasted segs** while `alpha = 0` (`[P1-6]`) | `20,876` vivid px (`blue 65.1%`, `azure 19.5%`, `orange 9.7%`, `violet 4.4%`, `magenta 1.3%`) | `25` × `4×4` `.visually-hidden` `AccessibleGridTree` sr-only buttons (keyboard/SR tree); `focusObscured: false` |
| **4. Checkout** (`390×844`) | `0 / 0 / 0` | N/A (HTML/CSS form) | N/A | `smallTargets: []`, `focusObscured: false` |
| **5. Donate** (`390×844`) | `0 / 0 / 0` | N/A (HTML/CSS page) | N/A | **3 WCAG 2.5.8 failures (`<24px`)**: `a.back` (`168×18`), `a.wise-link` (`112×17`), `a.secondary` (`108×18`) (`[P2-9]`) |

### 11th Lens: Engagement & Game-Feel Coverage Table

| Practice | State | Evidence |
| :--- | :--- | :--- |
| **Multiplayer owner multiplier reveal** | **authored, not wired** | `convex/games/state.ts:L88-L184` (`revealMultiplierHandler`) & `effect-system/gameplay.js:L20-L60` exist; `input-handler/pointer-controls.js:L62-L89` never calls `revealMultiplier` (`[P1-5]`) |
| **Online match snapshots** | **authored, not wired** | `local-save-replay.js:L291-L395` (`saveOnlineSnapshot`, `getOnlineSnapshot`, etc., 110 LOC) referenced only in `tests/online-snapshots.test.js` (`[P2-11]`) |
| **Particle object pool** | **authored, bypassed** | `particle-system/core.js:L33-L71` (`createParticlePool`) bypassed by all 15 burst spawners in `particle-system/effects.js:L25-L374` (`[P2-2]`) |
| **Celebration teardown** | **authored, not wired** | `ui-manager.js:L336` (`stopCelebrations`) & `celebrations.js:L194` have 0 production callers outside `hideGameOverSplash()` (`[P2-3]`) |
| **Core gameplay haptics** | **absent in gameplay; wired on home** | `src/ui/sprite-sparks.js:L108` (`triggerHaptic`) wired only in `AmbientSoundscape.js:L472-L480`; 0 calls in `dots-and-boxes-game.js` (`[P3-3]`) |
| **Tactile press states (`:active`)** | **wired** | `21` `:active` CSS rules across `styles/` and HTML |
| **Difficulty ramp & mines (2→4→5)** | **wired** | `LevelsProgress.js` (3×3→10×15 grid + 7s..30s timer) + `effect-system/mines.js` (2→4→5 mines from level 15) + `#mineCounter` chip |
| **Reduced motion (`prefers-reduced-motion`)** | **wired** | `16` CSS/JS checks across `styles/`, `WelcomeAnimation.js`, `celebrations.js`, `renderer/effects.js` |
| **High contrast / Forced colors** | **minimal / gaps** | `1` `prefers-contrast` and `1` `forced-colors` rule in `styles/`; **0** rules in `checkout.html` & `donate.html` (`[P2-9]`) |

## 3. Existing Test Suite Comparison & Mutation Truth Table

- **Test-to-Code File Ratio:** `158 / 154` (`1.03`) across tracked JS/TS/Py (`110` Vitest files / `826` passing tests; `89` Python `unittest` tests passing, `1` skipped).
- **Estimated Mutation Kill Score ($M_{\text{kill}}$):** **`50.0%`** (`30 / 60` mutants killed across 15 critical modules; `2,723` assertions, `129 / 158` test files with negative/boundary signals, `66 / 158` mock-using test files, `14` unreferenced impl modules).

| Implementation Module | Critical Functions / Branches | Paired Test File | Pathologies Detected | Mental Mutants Killed (`M1-M4`) | High-Priority Missing Assertions |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `api/paystack/verify.js` | `handler()` (`persistBridge`, `logger`, HTTP 200/402/502) | `tests/api-endpoints.test.js` | **No-Throw Theater / Placeholder** (`expect(true).toBe(true)` ×4) | `0 / 4 (0%)` | Real handler invocation asserting `200`, `key`, and bridge call |
| `api/lib/license-store.js` | `mintLicence()`, `kvGet()`, `kvSet()`, `checkRateLimit()` | `tests/api-endpoints.test.js` | **Mock-Mirror**, **Happy-Path Tunnel Vision** (KV forced on; fallback untested) | `2 / 4 (50%)` | In-memory fallback refund tombstone parity, evicted `existing === undefined` recovery |
| `api/paystack/webhook.js` | `handler()`, `timingSafeHexEqual()`, `charge.refunded` | `tests/webhook-signature.test.js` | **Mock-Mirror** + **Swallowed-Exception Blindness** (`res.body.error` unchecked) | `2 / 4 (50%)` | Unmocked `persistBridgeRevoke` parity + asserting `res.body.error === undefined` + `500` on storage fail |
| `api/paypal/create-order.js` + `capture-order.js` | `handler()`, `normalizeTipAmount()`, `orderID` path | `tests/payment-surface.test.js` + `tests/api-endpoints.test.js` | **Placeholder** + **Implementation-Coupled String Grep** (pinned `token={token}` bug!) | `0 / 4 (0%)` | `orderID` regex rejection (`../`), real URL parsing on `return_url`, `capture-order` HTTP handler test |
| `convex/http.ts` | `mintLicence()`, `verifyPaymentHandler()`, `bridgeRecordLicenceHandler()` | `convex/http.test.ts` | **Happy-Path / Partial Scope** (bridge handlers + `mintLicence` key unasserted) | `2 / 4 (50%)` | Bridge calls without `Origin` header, `verifyPayment` returning non-empty deterministic key |
| `convex/licences.ts` | `issue()`, `getByHash()`, `revokeByReference()`, `migrateKeysPublic()` | `convex/licences.test.ts` | **Mock-Mirror** + **Unpaired Export** (`migrateKeysPublic` untested) | `3 / 4 (75%)` | Assert `migrateKeysPublic` is not public (`internalMutation`) |
| `convex/games/rematch.ts` | `requestRematchHandler()` (`completedSquareCount: 0`) | `convex/games/rematch.test.ts` | **Happy-Path Tunnel Vision** (`room.completedSquareCount` omitted in fixture) | `2 / 4 (50%)` | Rematch followed by `drawLineHandler` verifying `completedSquareCount === 0` and game does not end on Move 1 |
| `convex/games/draw.ts` | `drawLineHandler()`, `applyLineForPlayer()` | `convex/games.test.ts`, `convex/games/turnTimer.test.ts` | **Mock-Mirror** | `3 / 4 (75%)` | Concurrent `applyLineForPlayer` boundary when `completedSquareCount` is missing/reset |
| `convex/games/state.ts` | `revealMultiplierHandler()`, `tapSquareHandler()`, `resetGameHandler()` | `convex/games.test.ts` | **Integration Gap** (handler tested, UI input unwired) | `3 / 4 (75%)` | End-to-end UI click -> `revealMultiplier` contract test |
| `src/ui/LevelsProgress.js` | `getState()`, `setEntitled()`, `recordLevelWin()`, `isLevelUnlocked()` | `tests/levels-progress.test.js` | **Happy-Path Tunnel Vision** (`setEntitled(false)` never tested) | `2 / 4 (50%)` | Revoking entitlement after `setEntitled(true)` returns `isEntitled() === false` |
| `src/ui/UnlockGate.js` | `validateLicenseKey()`, `revalidateStoredLicense()`, `adoptSessionLicence()` | `tests/unlock-gate.test.js` | **Mock-Mirror** (dialog + `adoptSessionLicence` + `429/503` untested) | `2 / 4 (50%)` | HTTP `429`/`503` does NOT revoke stored entitlement; `adoptSessionLicence` adopts & clears |
| `src/ai/MinimaxEngine.js` | `minimax()`, `findOptimalMinimaxMove()`, `evaluatePosition()` | `tests/minimax-odd-ply.test.js`, `tests/ai-chain-engine.test.js` | **Time-Window / Budget Myopia** (deadline expiry never triggered) | `2 / 4 (50%)` | `timeBudgetMs: 0` / `maxNodes: 1` returns finite heuristic score, never `±Infinity` |
| `dots-and-boxes-game.js` | `animate()`, `tickLocalTurnClock()`, `drawLine()`, `destroy()` | `dots-and-boxes-game.test.js`, `tests/memory-leak-regression.test.js` | **Canvas-Stub**, **Split-Brain Untested Path** (`_localTurnClock` vs `localTurnTimer`) | `2 / 4 (50%)` | Timed local clock expiry cleans `.turn-urgent`; `destroy()` cancels penalty overlay timer |
| `src/ui/WelcomeAnimation.js` + `sprite-trail.js` | `renderParticles()`, `forEachRun()`, `wrapParticleIntoViewport()` | `tests/sprite-trail.test.js`, `tests/welcome-animation-trail-lines.test.js` | **Implementation Gap** (`isDimmed` alpha=0 GPU waste unasserted) | `3 / 4 (75%)` | Assert `gameBackgroundCanvas` performs `0` particle/connection strokes when `isDimmed === true` |
| `src/ui/menu/syncHandlers.js` + `turn-clock-controller.js` | `handleAuthoritativeGameState()`, `onAuthoritativeRoom()` | `tests/client-sync-integration.test.js` | **Happy-Path / Partial Scope** (`game.turnDurationMs` & bulk sync storm untested) | `2 / 4 (50%)` | `onAuthoritativeRoom` updates `game.turnDurationMs`; bulk initial sync suppresses audio/particle storm |

### Why Existing Tests Missed Discovered P0/P1 Defects

- **[P0-1] (`api/paystack/verify.js` `ReferenceError`):** `tests/api-endpoints.test.js:L189-L213` contains four placeholder tests (`expect(true).toBe(true); // placeholder`) and never imports `api/paystack/verify.js`. `npm run lint` caught it (`no-undef`), but Vitest never imported the module.
- **[P0-2] (`api/lib/license-store.js` memory refund bypass):** `tests/api-endpoints.test.js:L7-L8` sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` before importing `license-store.js` and mocks `@vercel/kv`, so `kvGet`/`kvSet` never execute the in-memory `memoryRefunded` fallback branch.
- **[P0-3] (`convex/http.ts` bridge 403 rejection):** `convex/http.test.ts` tests `/license/validate`, `/paystack/verify`, `/paystack/webhook`, and `/csp-report`, with zero tests covering `bridgeRecordLicenceHandler` or `bridgeRevokeLicenceHandler`.
- **[P0-4] (`convex/http.ts` empty/random key mint):** `convex/http.test.ts` only verifies `verifyPaymentHandler` returns `503`/`429`/`403` and never tests a successful `200` verification asserting `body.key` matches `deriveLicenceKey(reference, secret)`, while `convex/licences.test.ts:L53` explicitly asserted `expect(res.key).toBe('')`.
- **[P0-5] (`convex/licences.ts` public `migrateKeysPublic`):** `convex/licences.test.ts` never inspects whether `migrateKeysPublic` is a public `mutation` vs `internalMutation`, and `convex/wiring.test.ts` only checks `convex/games.ts`.
- **[P0-6] (`convex/games/rematch.ts` Move-1 game over):** `convex/games/rematch.test.ts:L114-L119` constructs a `room` fixture omitting `completedSquareCount: 16` and never feeds the post-rematch `room` into `drawLineHandler`.
- **[P0-7] (`api/paypal/*` `token={token}` + `orderID` path traversal):** `tests/payment-surface.test.js:L109` literally pinned the broken string `expect(createOrder).toContain('token={token}')` instead of parsing the redirect URL, and `api/paypal/capture-order.js` has zero handler unit tests.
- **[P1-1] (`convex/derive.ts` TS errors):** Vitest strips TypeScript types via esbuild without invoking `tsc --noEmit`, leaving `npx convex typecheck` broken.
- **[P1-2] (`LevelsProgress` + `UnlockGate` revocation bypass):** `tests/levels-progress.test.js` tests `setEntitled(true)` and never tests `setEntitled(false)` on a post-level-19 save, while `tests/unlock-gate.test.js` never tests `revalidateStoredLicense()` on HTTP `429`/`503`.
- **Bonus Masked Bug (`tests/webhook-signature.test.js:L171`):** `tests/webhook-signature.test.js:L15-L21` mocks `license-store.js` without `persistBridgeRevoke`. During `charge.refunded`, `await persistBridgeRevoke(...)` (`api/paystack/webhook.js:L140`) throws `TypeError: persistBridgeRevoke is not a function`, is caught at `L170`, and returns `200 { received: true, error: '...' }` — the test passes because it only asserts `res.statusCode === 200`, never `res.body.error === undefined`!

### Minimal Viable Test Harness (MVTH) Specifications

1. **Tier 1 — Pure Core & Math Invariants (Zero Mocks):**
   - `MinimaxEngine` deadline-expiry test: pass `options = { maxNodes: 1, timeBudgetMs: 0 }` on a 3×3 / 5×5 mid-game board and assert `findOptimalMinimaxMove` returns a valid free line and `minimax` never returns `±Infinity`.
   - `LevelsProgress` revocation table test: `[ { unlockedLevel: 20, entitled: false, hasLicence: true } ]` verifying `setEntitled(false)` actually locks levels `> 19` when `PAYWALL_ENABLED === true` rather than re-grandfathering.
2. **Tier 2 — State Machine & Lifecycle Integration Tests:**
   - `convex/games/rematch.test.ts` multi-step test: finish a 3×3 game (`completedSquareCount: 4`), call `requestRematchHandler` for both players, then call `drawLineHandler` with 1 line and assert `gameOver !== true` and `room.status === 'playing'`.
   - `WelcomeAnimation` + `celebrations.js` lifecycle test: transition `WelcomeAnimation` to `gameScreen` (`isDimmed = true`) and assert `ctx.stroke` / `ctx.arc` count on sprites/trails is `0`; call `game.destroy()` after `showWinner()` and assert `#confettiCanvas`/`#fireworksCanvas` are removed.
3. **Tier 3 — Payment & Bridge Contract Boundaries:**
   - Real handler tests replacing placeholders in `tests/api-endpoints.test.js`: test `api/paystack/verify.js` (`200` + non-empty deterministic key + `persistBridge` called, `502` hides `err.message`), `api/lib/license-store.js` *without* `KV_REST_API_URL` (asserting `markRefunded(ref)` blocks `mintLicence(ref)` and `isRefunded(ref)` returns `true`), `api/paypal/capture-order.js` rejecting `orderID: "../../v1/oauth2/token"` with `400`, and `convex/http.test.ts` testing `/bridge/record-licence` + `/bridge/revoke-licence` *without* an `Origin` header (`200` with valid `x-bridge-token`, `401` without).

## 4. Surgical Refactoring Blueprints (Zero-Mutation Drafts)

### Refactor [R1]: Repair Paystack Verification, Convex Bridge Auth & Deterministic Minting

- **Target Scope:** `api/paystack/verify.js:L6,L79-L88`, `api/lib/license-store.js:L58,L74-L97`, `convex/http.ts:L130-L163,L411-L465`, `convex/derive.ts:L15-L21`, `convex/licences.ts:L140-L153`
- **Engineering ROI:** Eliminates 4 P0 blockers (`P0-1`, `P0-2`, `P0-3`, `P0-4`, `P0-5`) + 2 P1 blockers (`P1-1`, `P1-3`), restores `npx convex typecheck` green, and makes Vercel ↔ Convex deterministic key minting/revocation actually function end-to-end.

**Current Pattern (Audited Code):**

```js
// api/paystack/verify.js:L6,L79-L87
import { mintLicence, paymentMatchesOrder, checkRateLimit, EXPECTED_KOBO, EXPECTED_CURRENCY } from '../lib/license-store.js';
...
    const bridge = await persistBridge(reference, amount, email || undefined); // ReferenceError!
    if (!bridge.bridged) {
      logger.warn('Bridge persist failed (licence kept locally)', { reference, bridge }); // ReferenceError!
    }
```

```ts
// convex/http.ts:L147-L162 & L411-L415
    const key = makeKey(); // Random! Diverges from deriveLicenceKey
    const r = await ctx.runMutation(internal.licences.issue, { keyHash, reference, amountKobo });
    return { key: r.key ?? '', created: r.created ?? false, ... }; // Always returns ""!
...
export async function bridgeRecordLicenceHandler(ctx: any, request: Request): Promise<Response> {
    const origin = allowedOrigin(request);
    if (!origin) return json({ ok: false, reason: 'Origin not allowed' }, 403, null); // Rejects Vercel server-to-server!
```

**Target Pattern (Surgical Blueprint):**

```js
// api/paystack/verify.js
import {
  mintLicence, persistBridge, paymentMatchesOrder, checkRateLimit, EXPECTED_KOBO, EXPECTED_CURRENCY
} from '../lib/license-store.js';
import { logger } from '../lib/logger.js';
...
    return res.status(502).json({ ok: false, reason: 'Could not reach Paystack. Try again.' }); // No debug leak
```

```js
// api/lib/license-store.js (in-memory kvGet/kvSet + mintLicence null guard)
if (key.startsWith(REFUNDED_PREFIX)) {
  return memoryRefunded.has(key.slice(REFUNDED_PREFIX.length)) ? true : undefined;
}
// In mintLicence:
if (existingRef) {
  const existing = await kvGet(`${KEY_PREFIX}${existingRef}`);
  if (existing?.status === 'revoked') return { key: '', created: false, status: 'revoked' };
  if (existing?.key) return { key: existing.key, created: false, status: 'active' };
}
const secret = process.env.PAYSTACK_SECRET_KEY ?? '';
if (!secret) throw new Error('PAYSTACK_SECRET_KEY required for deterministic mint');
const newKey = await deriveLicenceKey(reference, secret); // No silent makeKey fallback
```

```ts
// convex/derive.ts
function te(s: string): Uint8Array<ArrayBuffer> {
    return new TextEncoder().encode(s) as Uint8Array<ArrayBuffer>;
}

// convex/http.ts (mintLicence + server-to-server bridge)
const secret = SECRET();
if (!secret) throw new Error('PAYSTACK_SECRET_KEY missing');
const key = await deriveLicenceKey(reference, secret);
const keyHash = await sha256Hex(key);
const r = await ctx.runMutation(internal.licences.issue, { keyHash, reference, amountKobo });
if (r.refunded) return { key: '', created: false, status: 'refunded' as const };
if (r.status === 'revoked') return { key: '', created: false, status: 'revoked' as const };
return { key, created: r.created ?? false, status: 'active' as const };

// bridgeRecordLicenceHandler / bridgeRevokeLicenceHandler:
// No allowedOrigin(request) check — server-to-server authenticated solely by bridgeTokenValid(request).
// convex/licences.ts: migrateKeysPublic -> internalMutation with .take(200) batching.
```

---

### Refactor [R2]: Reset `completedSquareCount` on Rematch & Fix `LevelsProgress` Revocation

- **Target Scope:** `convex/games/rematch.ts:L33-L38`, `src/ui/LevelsProgress.js:L108-L115,L227-L235`, `src/ui/UnlockGate.js:L94-L99,L241-L252`
- **Engineering ROI:** Fixes `P0-6` (Move-1 rematch termination) and `P1-2` (revoked licences remaining active via grandfathering heuristic + transient 503 revocations).

**Current Pattern (Audited Code):**

```ts
// convex/games/rematch.ts:L33-L38
    await armTurnTimer(ctx, args.roomId, room, now, {
        status: 'playing',
        currentPlayerIndex: 0,
        rematchVotes: [],
        updatedAt: now,
    });
```

**Target Pattern (Surgical Blueprint):**

```ts
// convex/games/rematch.ts
    await armTurnTimer(ctx, args.roomId, room, now, {
        status: 'playing',
        currentPlayerIndex: 0,
        completedSquareCount: 0,
        rematchVotes: [],
        updatedAt: now,
    });
```

```js
// src/ui/LevelsProgress.js & UnlockGate.js
// Persist explicit `entitled: false` on revocation without triggering legacy grandfathering:
// Only grandfather when `parsed.entitled === undefined` (legacy pre-paywall save) and no licence record exists.
// In validateLicenseKey(): return { valid: false, transient: true, reason: ... } on HTTP 429 or >= 500;
// revalidateStoredLicense() only calls LevelsProgress.setEntitled(false) when !result.transient && !result.valid.
```

---

### Refactor [R3]: PayPal Return URL & Authenticated Capture Hardening

- **Target Scope:** `api/paypal/create-order.js:L105`, `api/paypal/capture-order.js:L56-L69`
- **Engineering ROI:** Fixes `P0-7`: prevents authenticated PayPal path injection and ensures 100% of approved PayPal tips actually capture instead of auto-voiding after 3 days.

**Current Pattern (Audited Code):**

```js
// api/paypal/create-order.js:L105 & api/paypal/capture-order.js:L56-L62
return_url: `${origin}/donate.html?paypal=success&token={token}`,
...
const orderID = req.body?.orderID?.trim();
if (!orderID) return res.status(400).json({ error: 'Missing orderID' });
const captureRes = await fetch(`${PAYPAL_API}/v2/checkout/orders/${orderID}/capture`, { ... });
```

**Target Pattern (Surgical Blueprint):**

```js
// api/paypal/create-order.js:L105
return_url: `${origin}/donate.html?paypal=success`, // PayPal appends ?token=<ORDER_ID>&PayerID=...

// api/paypal/capture-order.js:L56-L65
const orderID = typeof req.body?.orderID === 'string' ? req.body.orderID.trim() : '';
if (!/^[A-Z0-9]{10,30}$/i.test(orderID)) {
  return res.status(400).json({ error: 'Invalid orderID' });
}
const captureRes = await fetch(`${PAYPAL_API}/v2/checkout/orders/${encodeURIComponent(orderID)}/capture`, { ... });
```

---

### Refactor [R4]: Gate `WelcomeAnimation` Alpha=0 Gameplay Draw & Guard Minimax Deadline

- **Target Scope:** `src/ui/WelcomeAnimation.js:L132-L136,L970-L1033`, `src/ai/MinimaxEngine.js:L140-L244`, `dots-and-boxes-game.js:L1101-L1109,L1215-L1302`
- **Engineering ROI:** Eliminates `1,893` wasted background canvas strokes per 2.5 s during active gameplay (`P1-6`), prevents `±Infinity` Minimax poisoning on slow devices (`P1-7`), and removes duplicate local turn-timer state (`P1-4`).

**Current Pattern (Audited Code):**

```js
// src/ui/WelcomeAnimation.js:L132-L136 & L970
} else if (screenId === 'gameScreen') {
    this.isScreenPaused = false;
    if (!this.reducedMotion && !document.hidden) this.resume(); // Draws 60Hz with alpha=0!
}
...
const particleAlpha = this.isDimmed ? 0 : 0.85; // Still runs boids + connections + trails!
```

**Target Pattern (Surgical Blueprint):**

```js
// src/ui/WelcomeAnimation.js: pause boids/trails when isDimmed === true
} else if (screenId === 'gameScreen') {
    this.isScreenPaused = true;
    this.pause();
    this.renderParticles(); // Paint clean static celestial backdrop once; re-render on theme/resize
}
// And inside renderParticles(): if (this.isDimmed) return; after drawCelestialStage(this.ctx).
```

## 5. Phased Execution Roadmap & Scoped Agent Prompts

1. **Phase 1 — Containment & Safety Lock (`P0-1..P0-7` + `P1-1..P1-3` + MVTH Baseline Tests):**
   Fix `api/paystack/verify.js`, `api/lib/license-store.js`, `convex/derive.ts`, `convex/http.ts`, `convex/licences.ts`, `convex/games/rematch.ts`, `api/paypal/create-order.js` + `capture-order.js`, `src/ui/LevelsProgress.js` + `UnlockGate.js`, and replace placeholder/broken tests in `tests/api-endpoints.test.js`, `tests/webhook-signature.test.js`, `tests/payment-surface.test.js`, `convex/http.test.ts`, and `convex/games/rematch.test.ts`.
2. **Phase 2 — Frame-Budget, Concurrency & Gameplay Hardening (`P1-4..P1-10`):**
   Wire `revealMultiplier` in `input-handler/pointer-controls.js`, sync `game.turnDurationMs` in `src/timing/turn-clock-controller.js`, pause `WelcomeAnimation` during `gameScreen`, guard `MinimaxEngine` deadline `±Infinity`, unify local turn timer in `dots-and-boxes-game.js`, harden Vercel `api/` rate limits/timeouts, and bound `sweepStaleLobbies.ts` + `joinRoom.ts`.
3. **Phase 3 — Structural De-Vibing, WCAG & Deployment Hygiene (`P2-1..P2-12`, `P3-1..P3-5`):**
   Wire `stopCelebrationAnimations()` + `dt`-normalize fireworks fade, fix `AmbientSoundscape` panner disconnect & `SoundManager` closed-context guards, guard bulk reconnect hydration in `syncHandlers.js`, add offscreen board caching, fix `donate.html` WCAG 2.5.8 target heights (`>= 44px`) + `forced-colors` rules, tighten `.vercelignore` + `vercel.json` `report-uri`, remove `api/test.js` & committed `.pyc` files, and run `npm run lint:fix` + all 4 `AGENTS.md` quality gates.

### Copy-Paste Surgical Prompts for Coding Agents

> **Prompt [P0-1..P0-5 / P1-1..P1-3] (`api/` + `convex/` Paystack & Bridge Repair):**
> "Strictly scope edits to `api/paystack/verify.js`, `api/lib/license-store.js`, `convex/derive.ts`, `convex/http.ts`, `convex/licences.ts`, `tests/api-endpoints.test.js`, `tests/webhook-signature.test.js`, and `convex/http.test.ts`. (1) Import `persistBridge` and `logger` in `api/paystack/verify.js` and omit `debug: err.message` from 502 responses. (2) Fix `REFUNDED_PREFIX` slicing in `api/lib/license-store.js` `kvGet`/`kvSet`, guard missing `existing` records in `mintLicence`, and fail closed instead of falling back to random `makeKey()`. (3) Fix `te()` return type in `convex/derive.ts` to `Uint8Array<ArrayBuffer>`. (4) In `convex/http.ts`, replace `makeKey()` in `mintLicence` with `deriveLicenceKey(reference, SECRET())` returning the derived key, and authenticate `/bridge/record-licence` & `/bridge/revoke-licence` via `bridgeTokenValid(request)` without requiring an `Origin` header. (5) Change `migrateKeysPublic` in `convex/licences.ts` to `internalMutation` with `.take(200)`. Replace all `expect(true).toBe(true)` placeholders in `tests/api-endpoints.test.js` with real handler tests and verify `npx convex typecheck` and `npx vitest run` are green."

> **Prompt [P0-6] (`convex/games/rematch.ts`):**
> "Strictly scope edits to `convex/games/rematch.ts` (lines 31–39) and `convex/games/rematch.test.ts`. Add `completedSquareCount: 0` to the `armTurnTimer` patch in `requestRematchHandler`. Add a regression test starting with `room.completedSquareCount = 4` (finished 3×3 game), running `requestRematchHandler` for both players, then calling `drawLineHandler` for one line and asserting `gameOver !== true` and `room.status === 'playing'`. Run `npx vitest run convex/games/rematch.test.ts`."

> **Prompt [P0-7] (`api/paypal/` + `tests/payment-surface.test.js`):**
> "Strictly scope edits to `api/paypal/create-order.js`, `api/paypal/capture-order.js`, `tests/payment-surface.test.js`, and `tests/api-endpoints.test.js`. Remove `&token={token}` from `return_url` in `api/paypal/create-order.js:105` so PayPal's native `?token=<ORDER_ID>` query param is parsed first by `scripts/donation-paypal.js`. In `api/paypal/capture-order.js:56-65`, validate `orderID` against `/^[A-Z0-9]{10,30}$/i` (returning 400 otherwise) and interpolate `encodeURIComponent(orderID)`. Add unit tests verifying malformed/traversal `orderID` rejection and valid `return_url` query parsing."

> **Prompt [P1-5 / P1-6 / P1-7 / P1-8] (`input-handler/`, `WelcomeAnimation.js`, `MinimaxEngine.js`, `turn-clock-controller.js`):**
> "Strictly scope edits to `input-handler/pointer-controls.js`, `src/ui/WelcomeAnimation.js`, `src/ai/MinimaxEngine.js`, `src/timing/turn-clock-controller.js`, and their paired tests. (1) Wire owner multiplier reveal (`game.revealMultiplier(clickedCell)`) in `handleCellInteraction` when tapping an unrevealed owned multiplier square. (2) Pause `WelcomeAnimation` boids/trails when `isDimmed === true` (`gameScreen`), keeping only a static celestial backdrop. (3) In `minimax()`, return `evaluatePosition(...)` instead of `±Infinity` if the deadline/node budget breaks before any child completes. (4) Sync `game.turnDurationMs = lastDurationMs` inside `onAuthoritativeRoom(room)` in `turn-clock-controller.js`. Verify with `npx vitest run` and Playwright smoke."

> **Prompt [P2-3 / P2-9] (`ui-manager/celebrations.js` + `donate.html` WCAG 2.5.8):**
> "Strictly scope edits to `ui-manager/celebrations.js`, `dots-and-boxes-game.js`, `src/ui/menu/syncHandlers.js`, `src/ui/menu/sessionEvents.js`, `donate.html`, and `checkout.html`. Call `stopCelebrationAnimations()` in `DotsAndBoxesGame.destroy()`, winner screen exit/replay handlers, and `syncHandlers.js` rematch reset; scale `launchFireworks` `destination-out` trail decay by `dtScale`. In `donate.html`, increase `.back`, `.wise-link`, and `.secondary` tap targets to `min-height: 44px` (`display: inline-flex; align-items: center`), and add `@media (forced-colors: active)` and `@media (prefers-contrast: more)` focus/border rules to `donate.html` and `checkout.html`."
