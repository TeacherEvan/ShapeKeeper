# Surgical Audit Report: ShapeKeeper (Revision 2 — 100% Coverage)

| Audit Metadata | Specification |
| :--- | :--- |
| **Audit Date** | 2026-12-04 (Rev 2) |
| **Audited Scope** | **100% of tracked repository at `a3e0da6290168674e1648ddb54e409e75cab9204`** — `161` impl files (`20,502` effective LOC), `153` test files (`18,522` effective LOC), `5` generated/config files (`140` LOC), `319` scanned code files (`39,164` effective code LOC) + `1,298` HTML LOC (`index.html` 915, `donate.html` 339, `checkout.html` 44) = **`40,462` total effective LOC** + `20` CSS stylesheets (`6,046` LOC) + `2` GitHub workflows + `SECURITY.md` + `vercel.json` + `.vercelignore` + `npm audit` + git secret-history scan |
| **Tech Stack & Runtime** | Vanilla JS (ES modules, HTML5 Canvas 2D, Web Audio API), Convex TypeScript backend (`convex/`), Vercel Node ESM serverless functions (`api/`), Python stdlib/SQLite payment adapters (`payments/`, `tools/payments/`), Vitest (`110` files / `826` passing), Python `unittest` (`89` passing, `1` skipped, `ResourceWarning` in `store.py`), Playwright E2E (`1/1` smoke passing), ESLint + Prettier (**FAILS: `1,309` errors**), `npx convex typecheck` (**FAILS: `2` TS errors**) |
| **Pre/Post Audit SHA-256** | `15cb75a1a6a3591e / 15cb75a1a6a3591e (VERIFIED ZERO SOURCE MUTATION — clean HEAD archive)` |
| **Deterministic Health Score** | **`0 / 100`** (`D_raw = 780`, `scale_factor = 0.157209`, `P_test = 7.65`, `M_kill = 49.0%` [49/100 across 25 critical modules]) |
| **Vibe-Debt Risk Level** | **`CRITICAL`** (`N_P0 = 18 >= 2`) |

## 1. Executive Architecture & Vibe-Debt Triage

Revision 2 completes a **100% file-by-file inspection** across all `156` tracked non-test code/script files, `20` CSS stylesheets, `3` HTML pages, CI/CD workflows, `npm audit`, git secret history, and deep multi-viewport Playwright Chromium probes. While core Dots & Boxes board mechanics (`SpriteTrail` segment clamping, `roomUtils` CSPRNG passcodes, `lineValidation` canonical bounds) are solid, **four systemic defect clusters drive the score to `0 / 100 (CRITICAL)`**:

1. **Monetization & Licence Bridge Failures (`P0-01`..`P0-06`, `P0-13`..`P0-18`):** Every Paystack, PayPal, Zapper, and SQLite donation rail has deterministic production-breaking bugs: `api/paystack/verify.js` throws `ReferenceError: persistBridge is not defined`, `convex/http.ts` rejects server-to-server bridge calls with `403 Origin not allowed` and mints random/empty keys, `api/lib/license-store.js` drops in-memory refund tombstones via prefix mismatch, `api/paypal/create-order.js` + `capture-order.js` leak `{token}` and allow path traversal, `convex/derive.ts` fails `npx convex typecheck`, and the Python adapters fail on PayPal JSON-encoded OAuth form bodies, Capture-ID vs Order-ID mismatch, zero amount/currency checks, non-thread-safe SQLite donations, and incompatible Base32 licence keys.
2. **State-Sync, Concurrency & Gameplay Logic (`P0-07`, `P0-09`..`P0-11`, `P1-04`..`P1-33`):** `convex/games/rematch.ts` omits `completedSquareCount: 0` (ending every online rematch on Move 1); `ThemeManager.js` crashes app boot on blocked `localStorage`; stale `primeAuthoritativeGameState()` overwrites newly started Local/Levels games; `animation-system.js` + `renderer/effects.js` crash with `IndexSizeError` on backward clock steps; `local-save-replay.js` strips Levels mines; `ChainAnalysis.js` + `LocalAIController.js` leave double-cross unreachable and drop degree-4 captures; `convex/queries/roomQueries.ts` exposes private rooms to non-members and suffers private-room DoS starvation; `convex-client/shared.js` never subscribes to real WebSocket connection state.
3. **Frame-Budget & Idle DOM Thrash (`P1-05`, `P1-06`):** Live Level 100 (`390×844`) probing captured **`360` idle DOM mutations in 2 seconds** (`120` `#connectionStatusChip[hidden]` + `240` `.player-name` writes from 60 Hz `uiManager.updateUI()`), and `WelcomeAnimation.js` rasterized **`1,893` invisible segments in 2.5 s** on `#gameBackgroundCanvas` at `particleAlpha = 0`.
4. **CSS Cascade, Forced Colors & WCAG 2.2 AA (`P0-12`, `P1-34`, `P1-35`):** In dark mode, `#gameScreen.turn-urgent::after` promotes `[data-theme='dark'] .screen::after`'s full-screen SVG TV-static noise over the board at `40%–100%` opacity; `--focus-ring` yields `1.04:1`–`1.31:1` contrast; `@media (prefers-contrast: more)` and `forced-colors` are defeated by import order; `checkout.html` overflows `35px` on mobile; `donate.html` fails 3 WCAG 2.5.8 target checks; `npm run lint` fails with `1,309` errors while skipping all `convex/**/*.ts`.

| Severity Tier | Count | Deduction Weight | Primary Failure Domains |
| :--- | :--- | :--- | :--- |
| **P0 — Critical** | `18` | `-18 pts ea` | Paystack `verify.js` (`ReferenceError`), `license-store.js` (refund prefix), `convex/http.ts` (bridge `403` + empty mint), `convex/licences.ts` (public `migrateKeysPublic`), PayPal `{token}` + path traversal, `rematch.ts` (Move-1 end), `convex/derive.ts` (TS build fail), `ThemeManager.js` (boot brick), `MenuNavigation.js` (stale sync overwrite), `animation-system.js` (`IndexSizeError`), `styles/game.css` (TV-static overlay), `payments/paypal/{client,service}.py` (JSON OAuth + Capture ID + 0 amount check), `payments/zapper/service.py` (failed-order key leak), `tools/payments/paypal_donations.py` (SQLite race + orphan order) |
| **P1 — High** | `42` | `-8 pts ea` | `LevelsProgress`/`UnlockGate` revocation, `uiManager` 60 Hz DOM thrash & P3-6 crash, `WelcomeAnimation` alpha=0 60 Hz loop, `pointer-controls` unwired `revealMultiplier` & unscaled hitboxes, `MinimaxEngine`/`ChainAnalysis`/`LocalAIController`, `turn-clock-controller`/`clock-sync`, `sweepStaleLobbies`/`joinRoom`/`roomQueries`/`updateGridSize`, `convex-client/*` connection/beforeunload/token/debounce leaks, `local-save-replay` save-scum, `tutorial-system` missing `destroy`, `keyboard-controls`/`AccessibleGridTree` missing guards, `sessionEvents`/`LiveLobbyManager`/`LevelsScreen`/`HomePager`/`ScreenTransition`/`GameControlsPanel`/`SpriteFireworks`, `lava-particles`/`spawners`, WCAG 2.2 AA contrast & mobile viewports, Python signature/pricing/SSRF/licence-drift, `check-deploy.sh`, `vitest.setup.js`, `playwright.config.js`, `eslint.config.mjs` |
| **P2 — Medium** | `34` | `-3 pts ea` | Offscreen board caching, bypassed particle pool, `AmbientSoundscape`/`sound-manager`, `syncHandlers` reconnect storm, `updatePlayer` missing lobby guard, `roomQueries` N+1 & `turnTimerJobId` leak, `subscriptions` dedup break, `claimHostToken` TOCTOU, `leaveRoom` state leak, `convex/games/shared` `truthOrDare` & `Math.random`, `AchievementSystem`/`DisposableRegistry`/`time-warning`/`renderer` reduced-motion, `AccessibleGridTree` `focusout`, mobile spacing/wrap, Python `env`/`pricing`/`store`/`yoco`/`wise`/`signature` hardening, `vitest`/`eslint`/`playwright`/`SECURITY.md` configs |
| **P3 — Low** | `18` | `-1 pt ea` | Binary/bytecode repo bloat (`media/`, `__pycache__`), hardcoded email & CORS `*`, dead exports & God-file debt, CSS dead/duplicate selectors (~150+ lines), Python gateway error leak & replay window, `convex/*` logging/portability hygiene |

### High-Risk File Telemetry Hotspots

| File Path | Effective LOC | Est. Risk Score / Branch Density | Silent Catches | Primary Vibe-Debt Signature |
| :--- | :--- | :--- | :--- | :--- |
| `dots-and-boxes-game.js` | `1150` | `1153.0` / `0.00` (HL=7) | `0` | God object + split-brain dual local turn timers + unguarded `drawLine` on ended game |
| `src/ui/WelcomeAnimation.js` | `1021` | `1073.0` / `0.00` (HL=7) | `1` | God animation loop + 60 Hz alpha=0 gameplay draw (`1,893` segs/2.5 s) + cell size `120 < 140` |
| `ui-manager/celebrations.js` | `654` | `693.0` / `0.06` (HL=8) | `0` | Unwired `stopCelebrationAnimations()` lifecycle + non-`dt`-normalized fade |
| `src/audio/AmbientSoundscape.js` | `419` | `673.0` / `0.01` | `5` | Premature shared panner disconnect + untracked release timers + 5 silent catches |
| `src/ui/menu/lobbyEvents.js` | `375` | `489.0` / `0.17` | `1` | Double-click join race + hand-built invite URL fallback + long binder |
| `sound-manager.js` | `285` | `469.0` / `0.12` | `3` | Unprotected `playTickSound`/`playGameOverSound` bypassing `runAudio()` |
| `renderer/effects.js` | `423` | `446.0` / `0.05` | `0` | Negative `ctx.arc()` radius on clock step + unpooled `shadowBlur` + 40 DOM reads/frame |
| `renderer/board.js` | `413` | `433.0` / `0.05` | `0` | Per-frame 4-pass strokes + gradient/clip churn + split-brain `getPlayerColor()` |
| `convex/games/state.ts` | `418` | `432.0` / `0.03` | `0` | Authored `revealMultiplierHandler` uncalled by browser + verbose logging |
| `convex/http.ts` | `380` | `400.0` / `0.05` | `0` | Bridge `allowedOrigin` 403 rejection + random/empty `mintLicence` |

## 2. The 10-Principal-Engineer Deep Audit (+ Pass 2.5 Live Probes, Engagement Lens & Matrix D)

### Lens 1 & Lens 6: Systems Architecture, Trust Boundaries & Payments
- **[P0-01] `api/paystack/verify.js:L6,L79-L88`** — Missing `persistBridge` & `logger` imports cause guaranteed `ReferenceError` -> 502 + `debug: err.message` leak on every verification.
- **[P0-02] `api/lib/license-store.js:L58,L74-L75`** — `kvSet` strips `sk:refunded:` prefix before `memoryRefunded.add`, `kvGet` queries with prefix -> refund tombstones always return `false`.
- **[P0-03] `convex/http.ts:L86-L90,L411-L415,L461-L465`** — Server-to-server bridge endpoints require browser `Origin` header -> reject all Vercel calls with `403`.
- **[P0-04] `convex/http.ts:L130-L163,L281-L294`** — `mintLicence()` calls random `makeKey()` instead of `deriveLicenceKey()` and returns `r.key ?? ''` (`""`).
- **[P0-05] `convex/licences.ts:L140-L153`** — `migrateKeysPublic` exposed as unauthenticated public `mutation` with unbounded `.collect()`.
- **[P0-06] `api/paypal/capture-order.js:L56-L69` & `create-order.js:L105`** — Unvalidated/unencoded `orderID` path traversal + literal `&token={token}` in `return_url` voids all PayPal tips.
- **[P0-07] `convex/games/rematch.ts:L31-L39` ↔ `draw.ts:L58-L70`** — Rematch omits `completedSquareCount: 0`, ending every online rematch on Move 1.
- **[P0-08] `convex/derive.ts:L15-L21`** — `Uint8Array<ArrayBufferLike>` fails `npx convex typecheck` (`TS2769`/`TS2345`).
- **[P0-13] `payments/paypal/client.py:L24-L28,L58-L67`** — `default_transport` JSON-encodes `application/x-www-form-urlencoded` OAuth body (`b'"grant_type=client_credentials"'`), breaking 100% of PayPal token requests.
- **[P0-14] `payments/paypal/service.py:L51,L70-L76`** — `PAYMENT.CAPTURE.COMPLETED` correlates Capture ID against PayPal Order ID (`sessions_id`), never matching real orders; `capture_order()` is never called.
- **[P0-15] `payments/paypal/service.py:L80-L90`** — PayPal capture webhook performs zero `amount.value` or `amount.currency_code` verification.
- **[P0-16] `payments/zapper/service.py:L98-L108`** — Ignores `mark_paid()`/`mark_failed()` return values, issuing working licence keys for failed orders and leaking plaintext `licenceKey` in webhook HTTP 200 responses.
- **[P0-17] `tools/payments/paypal_donations.py:L66-L121,L197-L221`** — `SQLiteDonationStore` uses `check_same_thread=True` without lock, lacks `UNIQUE(settled_event_id)` (TOCTOU double-settlement), non-atomic `put()`, and leaks connections.
- **[P0-18] `tools/payments/paypal_donations.py:L153-L178`** — `create_donation_order()` calls PayPal `/v2/checkout/orders` *before* `store.put()` persistence, creating orphaned payable orders on failure/restart.
- **[P1-01] `src/ui/LevelsProgress.js:L110-L114,L227-L235` & `UnlockGate.js:L94-L99,L241-L252`** — `setEntitled(false)` re-grandfathers via `unlockedLevel > 19`, while `UnlockGate` revokes on transient `429`/`5xx`.
- **[P1-02] `api/lib/license-store.js:L87-L97`** — Null deref on `existing.key` + silent crypto downgrade to `makeKey()`.
- **[P1-03] `api/{paystack,paypal,license}/*`** — Leftmost spoofable `X-Forwarded-For`, unbounded `rateLimitMap`, missing `fetch` timeouts, `debug: err.message` leak, Paystack webhook catches throw and returns `200`.
- **[P1-11] `convex/queries/roomQueries.ts:L16-L58`** — `getRoom`/`getRoomByCode` omit membership authorization, allowing private-room eavesdropping & unthrottled `sessionId` oracle.
- **[P1-12] `convex/mutations/updateGridSize.ts:L5-L38`** — Unthrottled mutation (missing `checkRateLimit`) + host-sessionId error oracle.
- **[P1-36] `payments/zapper/signature.py:L42-L47` & `tools/payments/yoco_adapter.py:L62-L82`** — Non-ASCII signature crashes `hmac.compare_digest` with unhandled `TypeError` (500 DoS) + empty secret/`"whsec_"` 0-byte key forgery.
- **[P1-38] `payments/{paypal,zapper}/config.py` & `zapper/checkout.js`** — Silent sandbox fallback on non-exact `PAYPAL_MODE`, secrets exposed in `repr()`, unvalidated `ZAPPER_BASE_URL` SSRF & `redirectUrl` open-redirect/XSS.
- **[P1-39] `payments/zapper/licence.py:L17-L22`** — Uses `HMAC-SHA256` + RFC-4648 Base32 instead of canonical `convex/derive.ts` `HMAC-SHA512` unambiguous alphabet.
- **[P2-01] `convex/mutations/updatePlayer.ts:L13-L40`** — Missing `room` existence & `status === 'lobby'` check allows mid-match color/name spoofing.

### Lens 2 & Lens 5: Frame-Budget, Performance & Memory Lifecycle
- **[P1-05] `ui-manager.js:L107-L175`** — 60 Hz `updateUI()` writes `#connectionStatusChip.hidden` and `.player-name.textContent` every frame (**`360` idle DOM mutations in 2s** measured live on Level 100).
- **[P1-06] `src/ui/WelcomeAnimation.js:L132-L136,L970-L1033`** — Runs 60 Hz boids/constellation draw loop during active gameplay at `particleAlpha = 0` (**`1,893` wasted segments in 2.5s**).
- **[P1-09] `convex/mutations/sweepStaleLobbies.ts` & `joinRoom.ts`** — Unbounded cascade delete risks 16k write cap; `LOBBY` join does unbounded `.collect()` + N+1.
- **[P1-10] `convex/queries/roomQueries.ts:L63-L75`** — `listOpenLobbies` takes 50 oldest `lobby` rows before filtering `isOpen !== false` -> 50 private rooms globally starve public lobby browser.
- **[P1-25] `src/ui/menu/sessionEvents.js` & `MenuNavigation.js`** — `stopCelebrations()` unwired across exits/replays, leaking confetti (`z-index: 10001`) & fireworks `setInterval`.
- **[P1-30] `src/ui/SpriteFireworks.js:L139-L189`** — Non-`dt` kinematics/drag on raw RAF + per-shockwave `shadowBlur`.
- **[P2-02] `convex/queries/roomQueries.ts:L5-L14,L76-L106`** — N+1 `players` query storm in `listOpenLobbies`, unbounded `.collect()`, `turnTimerJobId` exposed.
- **[P2-11] `animation-system.js` + `utils.js:L187-L196`** — Unbounded animation arrays + per-frame closure churn from unused `now` param.
- **[P2-14] `src/lifecycle/DisposableRegistry.js`** — Unbounded `timeouts` Set over match lifetime + post-disposal `addDisposable` lacks `try/catch`.
- **[P2-21] `particle-system.js` & `spawners.js`** — `new Set`/`.includes()` in bursts, orphaned `sparkleEmojis`, non-`dt` floor drag `0.8`.

### Lens 3 & Lens 4: Math, Physics, AI, Concurrency & State Sync
- **[P0-09] `src/ui/ThemeManager.js:L16-L38`** — Uncaught `localStorage` throws crash `initializeApp()` before menu handlers bind.
- **[P0-10] `src/ui/MenuNavigation.js:L268-L310`** — Stale in-flight `primeAuthoritativeGameState()` lacks session generation guard and overwrites active Local/Levels games.
- **[P0-11] `animation-system.js:L28-L87` & `renderer/effects.js:L201-L220`** — Backward `Date.now()` step ≥ 201ms yields negative `ctx.arc` radius -> uncaught `IndexSizeError` kills RAF loop & timer.
- **[P1-04] `dots-and-boxes-game.js` & `turn-clock-controller.js:L48`** — Split-brain dual local timers + `game.turnDurationMs` never updated online (gauge stuck at 100%).
- **[P1-07] `input-handler/pointer-controls.js:L62-L89`** — `revealMultiplier` unwired in pointer input; `input-handler.js:L183-L195` omits CSS-to-logical scaling.
- **[P1-08] `src/ai/MinimaxEngine.js:L140-L243,L309`** — Deadline expiry on child 0 returns `±Infinity` poisoning parent alpha-beta.
- **[P1-13]..[P1-17] `convex-client/{shared,room-operations,subscriptions}.js` & `convex-client.js`** — `subscribeToConnectionState` never wired (`resetConnection` wipes `currentRoomId`); `beforeunload` races Convex SDK `unsavedChangesWarning`; `localStorage` throw leaks client & locks `sessionId`; `stashHostToken` drops token when `sessionStorage` throws; uncancelled `updateDebounceTimer` & missing `onError` on all 3 `onUpdate` subscriptions.
- **[P1-18]..[P1-22] `local-save-replay.js`, `tutorial-system.js`, `ChainAnalysis.js`, `LocalAIController.js`, `clock-sync.js`** — Save/load wipes Levels & mines + accepts `revealedMultipliers: 42` + omits grid/canonical validation; `TutorialSystem` missing `destroy()`; `findCapturableChains` drops degree-4 captures, breaks loops & crosses drawn walls; double-cross 100% unreachable & `safeLines` discarded; `clock-sync` `NaN` EMA poisoning & `endPause()` +2.9s jump.
- **[P1-33] `particle-system/lava-particles.js` & `spawners.js`** — Zero-width bounds invert `clamp(min > max)` + `NaN` propagation; pooled `spark`/`smoke` contamination.
- **[P1-37] `payments/{paypal,zapper}/service.py` & `tools/payments/pricing.py`** — PayPal fail-open missing `status` & O(N) scan; Zapper empty/`None` `sessionId` bypass & `KeyError`; `tools/payments/pricing.py` `NaN`/`Infinity` `InvalidOperation` DoS & missing `HUF`/`TWD`.

### Lens 7, Lens 8, Lens 9, Lens 10 & Lens 11 (UI, A11y, CSS, Live Probes & Supply Chain)
- **[P0-12] `styles/game.css:L673-L690` & `styles/cosmic-identity.css:L556-L564`** — `#gameScreen.turn-urgent::after` promotes dark-mode SVG `<feTurbulence>` noise over board at `40%–100%` opacity; reduced-motion hides urgency cue.
- **[P1-24]..[P1-32] UI/Input/A11y** — `#playAgain` permanent disabled lockout after online rematch wait; `#exitGame` leaves `#gameOverSplashOverlay` unhidden & breaks button Enter/Space; `ScreenTransition` focuses `[hidden]` elements & blanks invalid screens; `HomePager` right-click/multi-touch & `aria-hidden` focus bugs; `LiveLobbyManager` missing `toggleReady()` offline shim; `GameControlsPanel.close()` DOM desync; `LevelsScreen` opens UnlockGate on locked free levels; `ui-manager/effects.js` crashes Players 3–6; `keyboard-controls` & `AccessibleGridTree` lack turn/game-over/`selectionLocked`/tutorial guards & split `selectionLocked`.
- **[P1-34] CSS WCAG 2.2 AA & Forced Colors** — `--focus-ring` `1.04:1`–`1.31:1`; expanded Controls toggle `2.48:1`/`2.83:1`; loading/tutorial CTA `2.77:1`; UnlockGate status `1.96:1`/`1.20:1`; lobby badge `4.35:1`; `prefers-contrast: more` & `forced-colors` defeated by import order; wordmark disappears in Forced Colors.
- **[P1-35] Mobile Viewports & HTML** — `body` safe-area vs `100vw`/`100dvh` clips notched screens; `.toast-notification:not(.show)` blocks clicks (`opacity: 0; z-index: 10000`); `#gameOverSplashOverlay` trapped in `.game-container` & overflows `<=390px`; 2P mobile header ejects P2 to Row 2; `#localPlayBtn` trapped under `.home-pager-dots` on `375×667`; `checkout.html` `35px` mobile overflow & borderless Forced-Colors button; `donate.html` 3 WCAG 2.5.8 target failures (`<24px`); `index.html:L519` missing `aria-hidden="true"`.

### Matrix D: Supply Chain, Secrets, CI/CD & Tooling Audit
- **`npm audit` (`3` vulnerabilities: `1` Critical, `2` High):** `ws` `8.0.0–8.22.2` High (`GHSA-37g9-w4hg-h9qr`, DoS via HTTP headers > maxHeadersLength, transitive via `convex@1.42.3`) and `cross-spawn` `<7.1.0` Critical (`GHSA-ghv9-86vm-4v8m`, Windows batch command injection, devDep transitive).
- **Git Secret History Scan (`sk_live_|pk_live_|whsec_`):** Zero private keys (`sk_live_`/`whsec_`) anywhere in history; 1 public publishable `pk_live_...` appeared in `c6899b9`.
- **CI & Deploy Workflows (`.github/workflows/{ci,deploy-convex}.yml`):** CI omits Python `unittest` & `npm audit`, uses mutable `@v4` tags, and currently fails on `npm run lint` (1,309 errors) & `npx convex typecheck` (2 TS errors). `deploy-convex.yml` deploys on push to `main` without running typecheck or Convex tests first.
- **Tooling Defects:** `[P1-40]` `scripts/check-deploy.sh` hits dead `shapekeeper.vercel.app` 404 & allows curl option injection; `[P1-41]` `vitest.setup.js` aliases `localStorage` & `sessionStorage` to one `{}` singleton; `[P1-42]` `playwright.config.js` runs unpinned `npx http-server` serving `.env.local`; `[P1-43]` `eslint.config.mjs` skips 100% of `convex/**/*.ts`.

## 3. Existing Test Suite Comparison & Expanded Mutation Truth Table (25 Critical Modules)

- **Test-to-Code File Ratio:** `153 / 161` (`0.95`, JS/TS + Python unit + E2E specs; `110` Vitest files / `826` passing, `89` Python unittest passing)
- **Estimated Mutation Kill Score ($M_{\text{kill}}$):** **`49.0%`** (`2,723` assertions, `129` negative/boundary files, `66` mocked files, `14` unreferenced impl modules; **`49 / 100` mental mutants killed across 25 critical modules**)

| Implementation Module | Critical Functions | Paired Test File | Pathologies Detected | Mutants Killed | Missing Assertions |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `api/paystack/verify.js` | `handler()` | `tests/api-endpoints.test.js` | **4 `expect(true)` placeholders** | **0/4 (0%)** | Never imports/executes handler |
| `api/lib/license-store.js` | `mintLicence`, `isRefunded` | `tests/api-endpoints.test.js` | Mocked KV hides memory bug | **2/4 (50%)** | In-memory fallback + no-secret error |
| `api/paypal/capture-order.js` | `handler()` | `tests/payment-surface.test.js` | Source-grep only | **1/4 (25%)** | Traversal `orderID` + `{token}` return |
| `convex/http.ts` | `mintLicence`, bridge | `convex/http.test.ts` (indirect) | Never runs bridge handlers | **1/4 (25%)** | No-Origin S2S POST + non-empty key |
| `convex/games/rematch.ts` | `requestRematchHandler` | `convex/games/rematch.test.ts` | Stops before Move 1 | **2/4 (50%)** | Move 1 after rematch keeps playing |
| `convex/licences.ts` | `issue`, `migrateKeysPublic` | `convex/licences.test.ts` | Misses public export check | **3/4 (75%)** | `migrateKeysPublic` not public |
| `convex/queries/roomQueries.ts` | `getRoom`, `listOpenLobbies` | `convex/queries/roomQueries.test.ts` | Misses outsider & 50-private DoS | **2/4 (50%)** | Membership check + open index |
| `convex/mutations/updateGridSize.ts` | `updateGridSize` | `NONE` (indirect helpers only) | Unpaired | **0/4 (0%)** | Rate limit + auth + bounds |
| `convex-client/shared.js` | `initConvex`, `resetConnection` | `convex-client.test.js` | Mocked client | **2/4 (50%)** | `localStorage` throw + room preserve |
| `convex-client/subscriptions.js` | `subscribeToGameState` | `convex-client.test.js` | Happy path only | **1/4 (25%)** | Debounce timer cancel + `onError` |
| `src/ui/LevelsProgress.js` | `setEntitled`, `getState` | `tests/levels-progress.test.js` | Calls `setEntitled(true)` only | **2/4 (50%)** | `setEntitled(false)` persists |
| `src/ui/ThemeManager.js` | `initializeTheme`, `toggleTheme` | `tests/cosmic-identity.test.js` | CSS check only | **0/4 (0%)** | Storage `SecurityError` + event |
| `src/ui/MenuNavigation.js` | `primeAuthoritativeGameState` | `NONE` | Unpaired | **0/4 (0%)** | Stale snapshot cross-mode guard |
| `src/ui/home/HomePager.js` | pointer & keyboard paging | `src/ui/home/HomePager.test.js` | Happy path paging | **2/4 (50%)** | Right-click, multi-touch, modal key |
| `src/ui/WelcomeAnimation.js` | `renderParticles`, `animate` | `tests/welcome-animation-*.test.js` | Skips `isDimmed` alpha=0 check | **3/4 (75%)** | 0 strokes when `isDimmed` |
| `dots-and-boxes-game.js` | `animate`, `drawLine`, timers | `dots-and-boxes-game.test.js` | Single-timer mock | **2/4 (50%)** | Ended-game `drawLine` + `turn-urgent` |
| `animation-system.js` | `updateAnimations`, draws | `animation-system.test.js` | Forward time only | **2/4 (50%)** | Negative `Date.now()` clock jump |
| `local-save-replay.js` | `saveGame`, `validatePayload` | `local-save-replay.test.js` | Never saves Levels/mines | **2/4 (50%)** | Levels mines + `revealedMultipliers` |
| `src/ai/ChainAnalysis.js` | `findCapturableChains` | `tests/ai-chain-engine.test.js` | Tiny 2×2 open board only | **2/4 (50%)** | Degree-4, closed loops, wall barrier |
| `src/ai/MinimaxEngine.js` | `minimax` | `tests/minimax-odd-ply.test.js` | Never hits deadline on child 0 | **3/4 (75%)** | Heuristic return on deadline=0 |
| `src/timing/clock-sync.js` | `sample`, `beginPause`, `endPause` | `tests/clock-sync.test.js` | Clean finite inputs only | **3/4 (75%)** | `NaN`/negative RTT + monotonic resume |
| `input-handler/keyboard-controls.js` | `handleKeyboardSelection` | `NONE` | Unpaired | **0/4 (0%)** | AI/online turn + game-over + lock reset |
| `particle-system/spawners.js` | `createMultiplierParticles` | `NONE` | Unpaired | **0/4 (0%)** | Pool `spark`/`smoke` flag reset |
| `payments/paypal/client.py` | `default_transport`, `access_token` | `payments/tests/test_paypal.py` | Stubs out `default_transport` | **3/4 (75%)** | Form-body encoding vs JSON dumps |
| `tools/payments/paypal_donations.py` | `SQLiteDonationStore`, `create_donation_order` | `tools/payments/test_paypal_donations.py` | Single-thread happy order | **3/4 (75%)** | Multi-thread, unique event, DB-before-API |

## 4. Phased Execution Roadmap

All 112 findings are remediated sequentially in Waves 2–8, verified against all quality gates + live Chromium probes in Wave 9, and pushed to `origin/main` in Wave 10:
- **Wave 2:** Paystack / PayPal / Convex bridge / `derive.ts` / `LevelsProgress` + `UnlockGate` (`P0-01`..`P0-06`, `P0-08`, `P1-01`..`P1-03`)
- **Wave 3:** `rematch.ts` + `roomQueries` + `updateGridSize` + `updatePlayer` + `sweepStaleLobbies` + `convex-client/*` (`P0-07`, `P1-09`..`P1-17`, `P2-01`..`P2-07`)
- **Wave 4:** `animation-system` + `ui-manager` 60 Hz DOM thrash + `turn-clock-controller` + `local-save-replay` + `tutorial-system` + AI + `clock-sync` (`P0-11`, `P1-04`, `P1-05`, `P1-08`, `P1-18`..`P1-23`, `P2-08`..`P2-14`)
- **Wave 5:** `ThemeManager` + `MenuNavigation` + `sessionEvents` + `HomePager` + `WelcomeAnimation` + `input-handler` + `AccessibleGridTree` + `particle-system` (`P0-09`, `P0-10`, `P1-06`, `P1-07`, `P1-24`..`P1-33`, `P2-15`..`P2-21`)
- **Wave 6:** CSS TV-static fix + WCAG 2.2 AA contrast + Forced Colors + mobile viewports + HTML (`P0-12`, `P1-34`, `P1-35`, `P2-22`, `P2-32`)
- **Wave 7:** Python `payments/` & `tools/payments/` (`P0-13`..`P0-18`, `P1-36`..`P1-39`, `P2-23`..`P2-30`)
- **Wave 8:** ESLint/Prettier (0 errors), `vitest.setup.js`, `playwright.config.js` static server, `check-deploy.sh`, CI/deploy workflows, `npm audit`, `SECURITY.md` (`P1-40`..`P1-43`, `P2-31`, `P2-33`, `P2-34`)
