# Surgical Audit Report: ShapeKeeper (Revision 2 — 100% Coverage + Live Pixel/Tab Probes)

| Audit Metadata | Specification |
| :--- | :--- |
| **Audit Date** | 2026-12-08 (Rev 2) |
| **Audited Scope** | **100% of tracked repository at `a031cc735b8ba122e232297570c8db9d3cecbe4d`** — `157` impl files (`21,790` effective LOC), `165` test files (`20,715` effective LOC), `5` generated files (`142` LOC) = `327` scanned code files (`42,647` effective code LOC) + `1,415` HTML LOC (`index.html` 923, `donate.html` 425, `checkout.html` 67) = **`44,062` total effective LOC** + `20` CSS stylesheets (`6,149` LOC) + `2` GitHub workflows + `vercel.json` + `.vercelignore` + `npm audit` + `npm ls` reachability + git secret-history scan + live Playwright Chromium probes (`15` viewport/theme/pixel/Tab-walk contexts) |
| **Tech Stack & Runtime** | Vanilla JS (ES modules, HTML5 Canvas 2D, Web Audio API), Convex TypeScript backend (`convex/`), Vercel Node ESM serverless functions (`api/`), Python stdlib/SQLite payment adapters (`payments/`, `tools/payments/`, excluded from Vercel deploys via `.vercelignore`). Baseline gates on `a031cc7`: `npm run lint` (`0` errors, `0` warnings), `npx convex typecheck` (`0` errors), `npx vitest run` (`115/115` files, `866/866` tests passing), Python `unittest` (`42/42` in `payments/`, `54` ran / `1` skipped in `tools/payments/`) |
| **Pre/Post Audit SHA-256** | `2614eeb9696bc505 / 2614eeb9696bc505 (VERIFIED ZERO SOURCE MUTATION — clean git archive a031cc7)` (`2614eeb9696bc5056d248c23ef32171e7351d18097cefe09c37b9cf3e14ac879`) |
| **Deterministic Health Score** | **`15 / 100`** (`D_raw = 505`, `scale_factor = 0.150650`, `P_test = 8.75`, `M_kill = 41.67%` [`50 / 120` across `30` critical modules]) |
| **Vibe-Debt Risk Level** | **`CRITICAL`** (`N_P0 = 5 >= 2`) |

---

## 1. Executive Architecture & Vibe-Debt Triage

Between the 2026-12-04 audit (`0 / 100`, `18 P0`) and `a031cc7` (`15 / 100`, `5 P0`), ShapeKeeper eliminated `13` P0-equivalent defects and closed all baseline static gates (`npm run lint` dropped from `1,309` errors to `0`, `npx convex typecheck` from `2` errors to `0`, idle Level-100 DOM mutations from `360/2s` to `0/2.5s`, dimmed `#gameBackgroundCanvas` strokes from `1,893/2.5s` to `0`, dark-theme TV-static urgency overlay removed, full 12/12 sprite hue-band coverage verified live, `forced-colors` wordmark verified solid black `2,168` px on white, and `donate.html`/`checkout.html` cleared all overflow and WCAG 2.2 checks). However, **four systemic defect clusters remain open** and drive the score to **`15 / 100 (CRITICAL)`**:

1. **Payments, Grandfathering & Licence Bridge Integrity (`P0-01`..`P0-04`, `P1-01`..`P1-05`):** Because `config.js:L66` validates licences exclusively against Convex, silent bridge failures (`api/paystack/webhook.js` returning `200` on failed `persistBridgeRevoke`, `api/paystack/verify.js` returning `200` on failed `persistBridge`), untrimmed `PAYSTACK_SECRET_KEY`/`BRIDGE_TOKEN` mismatches, and non-atomic split-mutation refund revocations can orphan paid buyers or leave refunded buyers unlocked; `LevelsProgress.getState()` also treats persisted `entitled: false` as an explicit revocation, locking grandfathered pre-paywall Level 20+ players behind Level 19 and clamping `recordLevelWin(50)` back to `19`.
2. **Match Boot Crash & Core Engine / AI / Input (`P0-05`, `P1-15`..`P1-28`):** `AchievementSystem` evaluates `globalThis.window?.localStorage` outside `try/catch` in its constructor, crashing `new DotsAndBoxesGame()` before frame 1 in storage-restricted browsers; `DotsAndBoxesGame` runs split-brain dual local timers with a background-tab auto-move race; Hard AI's Nimstring double-cross is unreachable and inverted; `revealMultiplier` lacks idempotency and diverges from Convex; `AccessibleGridTree` deadlocks on shared `game.selectionLocked`; live Chromium measured `151` wasted `clearRect()` calls in `2.5s` (`60.4 Hz`) on dimmed `#gameBackgroundCanvas`; and touch's `0.68` radius eclipses `tapSquare`/`revealMultiplier`.
3. **Multiplayer Authorization, Quota Burn & Sync Races (`P1-06`..`P1-14`):** `convex/games/state.ts:getGameStateHandler` exposes live matches, `turnTimerJobId`, and unrevealed multipliers to any caller; disconnected `'playing'` matches burn ~1.51M Convex DB reads via `squares.ts` `.collect()` + unstopped `expireTurn` loops; opponent-tap penalties can be evaded by skipping reveal; and client-side lobby/sync handlers retain reconnect-state, rematch-vote, and double-click join races.
4. **Live-Probed Mobile Layout, CSS Cascade & WCAG 2.2 AA (`P1-29`..`P1-36`):** Live Chromium probing at `375×667` measured `scrollH = 761 > 667` under `overflow-y: hidden`, with live `Tab` walk hitting `#joinGameBtn` obscured by `.pager-dot.active` and `#localPlayBtn` overlapping `.home-pager-dots`; `body` safe-area padding + `.screen { height: 100dvh }` clips `.game-footer` on notched phones; `@media (prefers-contrast: more)` is clobbered bit-for-bit by later CSS imports (`0` computed token delta); Light theme exhibits `1.20:1`–`2.63:1` contrast failures; `#fireworksCanvas` (`parent: BODY`, `z-index: 0`) paints over transformed `#winnerScreen`; and `showGameOverSplash()` fails to move focus out of `#gameCanvas` because `overlay.hidden = false` runs *after* `retryBtn.focus()`.

| Severity Tier | Count | Deduction Weight | Primary Failure Domains |
| :--- | :---: | :--- | :--- |
| **P0 — Critical (Crash / Data Loss / Security / Leak)** | `5` | `-18 pts ea` | Silent Convex bridge drops (`webhook.js`, `verify.js`), untrimmed `PAYSTACK_SECRET_KEY`/`BRIDGE_TOKEN` split-brain (`license-store.js`, `convex/http.ts`), non-atomic refund revocation (`convex/http.ts`, `convex/licences.ts`), `LevelsProgress` grandfathering data-loss clamp, `AchievementSystem` `localStorage` match-boot brick |
| **P1 — High (Frame-Budget / Race / Logic Bug)** | `36` | `-8 pts ea` | Vercel 11/12 cap, destructive `npm test`, `/csp-report` & `bridgeTokenValid` DoS, `migrateKeysPublic` pagination, `checkout`/`UnlockGate` async races, `getGameState` leak, ~1.51M read burn, opponent-tap evasion, stale `rematchVotes`, lobby-disconnect fatal error, `syncHandlers` multiplier cache, `lobbyEvents` join race, mid-game rejoin lock, passcode brute-force, dual local timers, Hard AI double-cross/degree-4/loop/truncation, `revealMultiplier` parity, `local-save-replay` validation, `ClockSync` upward jump, `AccessibleGridTree` deadlock, dimmed 60 Hz boids (`151` `clearRect`/2.5s), fling/supernova clamp, pointer guards & `0.68` touch eclipse, lava `r=0` vanish, `AmbientSoundscape` disconnect, backward clock renderers, `getPlayerColor` split-brain, `#turnIndicator` cache freeze, `WelcomeAnimation` stranded canvas, notched safe-area clip, `375×667` clipping & `.home-pager-dots` occlusion, `prefers-contrast: more` clobber, Light-theme contrast (`1.20:1`–`2.63:1`), `#fireworksCanvas` z-index, `[hidden]` focus trap |
| **P2 — Medium (God File / Split-Brain State / Debt)** | `36` | `-3 pts ea` | `rateLimits` pruning deficit, unawaited `logger.alert`, `checkout`/`donation-paypal` timeouts & JSON/regex checks, `build-config.js` `LICENSE_VALIDATE_URL`, in-memory rate-limit eviction, Python `payments/` & `tools/payments/` hardening, `convex/rooms.ts` dual API, `sweepStaleLobbies` index, `draw.ts`↔`turnTimer.ts` cycle, `listOpenLobbies` N+1, `convex-client` `'online'` flap & debounce revert, `lobbyEvents` clipboard/cleanup, `syncHandlers` `animationSystem` clear, `LiveLobbyManager` falsy-0, Replay/Undo races, penalty overlay timer leak, Tutorial double-canvas & unmute, `drawLine`/`handlePopulate` fall-through, P3–6 colors & 60 Hz DOM reads, unshipped FR-4 snapshots, canvas gradient/clip churn, `WelcomeAnimation` idle `getBoundingClientRect` & stale grabs, particle pool bypass/caps, `SoundManager`/`AmbientSoundscape` & missing gameplay haptics, duplicate tab stops, `UIManager` 60 Hz queries & P3–6 badges, `launchFireworks` `dt`, `localSetupEvents` failed load leak, dead `#levelsGrid` focus selector, `#playAgain` fall-through, `#payShortcut` desktop grid-area, `.toast-close` hit-intercept, `[title]` cursor leak, CI/CD pinning & `convex/*.ts` lint |
| **P3 — Low (Magic Constants / DX / Portability)** | `19` | `-1 pt ea` | Retired `convex/entitlements.ts`, cross-stack `KEY_ALPHABET`/`deriveLicenceKey`/`ALLOWED_ORIGINS` drift, `createRoom` 122-bit token & `state.ts` God file, `dots-and-boxes-game.js` God file & dead methods, `utils.js` closure churn & `cellSize<=0`, `DisposableRegistry` timeout leak, `AchievementSystem` Levels draw-win, `SpriteFireworks` `splice`/life clamp, draw-time physics mutation, resize `lineDrawings` coords, `SpriteSparks.#place` allocs & silent catches, `GameControlsPanel.close()` sync, `HomePager` non-passive listeners, dead `MultiplayerStartup` methods, `ScreenTransition` focus & skip-link, `#winnerMainMenu` fullscreen & `Toast` showTimer, `teardownMultiplayerSession` `try/finally` & `0×0` `#brandPlateLink`, CSS dead tokens & `4.35:1` `.player-entry-status`, `vitest.setup.js` shared storage & `AGENTS.md`/`SECURITY.md` drift |

### High-Risk File Telemetry Hotspots

| File Path | Effective LOC | Risk Score / Branch Density | Silent Catches | Hot-Loop Markers | Primary Vibe-Debt Signature |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `dots-and-boxes-game.js` | `1168` | `1171.0` / `0.00` | `0` | `7` | God object + dual local timers + 60 Hz `getElementById` |
| `src/ui/WelcomeAnimation.js` | `1024` | `1076.0` / `0.00` | `1` | `7` | God animation loop + 60 Hz dimmed physics (`151` `clearRect`/2.5s) |
| `ui-manager/celebrations.js` | `657` | `697.0` / `0.06` | `0` | `8` | Split-brain `#turnIndicator` + `#fireworksCanvas` z-order + `[hidden]` focus |
| `src/audio/AmbientSoundscape.js` | `419` | `673.0` / `0.01` | `5` | `0` | Premature shared panner disconnect + untracked `setTimeout`s |
| `scripts/donation-paystack.js` | `278` | `554.0` / `0.27` | `4` | `0` | `onClose` race vs `verifyingTip` + missing `AbortController` |
| `src/ui/menu/lobbyEvents.js` | `375` | `489.0` / `0.17` | `1` | `0` | Double-click `joinLobbyByCode` race + `null` clipboard copy |
| `sound-manager.js` | `285` | `469.0` / `0.12` | `3` | `0` | Bypassed `runAudio()` + leaked `AudioContext` + flat pitch |
| `input-handler/pointer-controls.js` | `348` | `462.0` / `0.04` | `2` | `0` | Missing board-input guards + `0.68` touch radius eclipsing cells |
| `convex/http.ts` | `429` | `451.0` / `0.05` | `0` | `0` | Untrimmed `BRIDGE_TOKEN` + non-atomic refund + unthrottled `/csp-report` |
| `convex-client/room-operations.js` | `288` | `451.0` / `0.22` | `2` | `0` | Unpaired unit tests (`0` dedicated tests) + storage fallbacks |
| `renderer/effects.js` | `424` | `447.0` / `0.05` | `0` | `0` | Negative `Date.now()` scale + 40×/frame DOM reads + `shadowBlur` |
| `local-save-replay.js` | `365` | `443.0` / `0.08` | `1` | `0` | Unvalidated `squareMultipliers`/`mineCount` + 111 LOC dead FR-4 exports |
| `renderer/board.js` | `413` | `433.0` / `0.05` | `0` | `0` | Per-frame 150× gradient/clip churn + duplicate `getPlayerColor` |
| `convex/games/state.ts` | `418` | `432.0` / `0.03` | `0` | `0` | Unauthenticated `getGameState` + `turnTimerJobId`/multiplier leak |
| `src/ui/MenuNavigation.js` | `404` | `420.0` / `0.04` | `0` | `0` | Lobby disconnect `FATAL_STARTUP_FAILURE` + unpaired unit tests |

---

## 2. The 10-Principal-Engineer Deep Audit

### Lens 1: Systems Architect

- **[P1-01] Vercel Hobby 12-Function Cap Near Exhaustion (11/12) & Internal Helpers Exposed as Public Routes** — `api/lib/license-store.js:L1-L324`
  - **Root Cause Mechanism:** Vercel deploys every `.js`/`.mjs`/`.ts` file under `api/` without a leading `_` segment as an independent Serverless Function (`api/lib/{crypto,derive.mjs,http-security,license-store,logger,payment}.js`), consuming `11/12` Hobby slots for `5` HTTP endpoints and exposing `/api/lib/*` as live crashing routes.
  - **Deterministic Trigger & Failure Mode:** Adding 2 API files breaks Vercel deploys with `No more than 12 Serverless Functions can be added`; requesting `/api/lib/license-store` throws HTTP 500.
  - **Surgical Fix Specification:** Move shared helpers to `api/_lib/` (or `server-lib/`) and update relative imports across `api/{license,paypal,paystack}/` and tests.
- **[P1-09] Stale `rematchVotes` Persist Across `resetGame`, `startGame`, and `leaveRoom`** — `convex/games/state.ts:L377-L386`
  - **Root Cause Mechanism:** Neither `resetGameHandler` (`state.ts:L377-L386`) nor `startGame` (`convex/mutations/startGame.ts:L47-L52`) clears `rematchVotes: []`, and `leaveRoom` (`convex/mutations/leaveRoom.ts:L27,L59-L72`) never removes `args.sessionId` from `room.rematchVotes` in `'finished'` rooms.
  - **Deterministic Trigger & Failure Mode:** Player A votes rematch -> host runs `resetGame` + `startGame` -> Game 2 ends -> Player B clicks Rematch -> stale `'sA'` merges with `'sB'`, immediately launching Game 3 without Player A's consent; leaving after voting produces ghost counts (`votes > needed`).
  - **Surgical Fix Specification:** Reset `rematchVotes: []` in `resetGameHandler` and `startGame`; filter `args.sessionId` from `rematchVotes` in `leaveRoom`; intersect votes with connected `sessionId`s in `rematch.ts:L21-L28`.
- **[P1-13] Mid-Game Disconnected Player Cannot Rejoin & Tab Close Leaves `isConnected: true` Forever** — `convex/mutations/joinRoom.ts:L51-L74`
  - **Root Cause Mechanism:** `joinRoom.ts:L51` rejects `room.status !== 'lobby'` *before* checking `existingPlayer` (`L66-L74`), blocking a disconnected match member from flipping `isConnected` back to `true`. Conversely, `convex-client.js:L80` skips `leaveRoom()` on `pagehide` during `'playing'`, and the server has no heartbeat timeout.
  - **Deterministic Trigger & Failure Mode:** Mid-match exit blocks rejoin with `'Game already in progress'`; opponent tab-close mid-match leaves `isConnected: true` forever, stalling Rematch indefinitely at `'Waiting for opponent…'`.
  - **Surgical Fix Specification:** Check `existingPlayer` before `room.status !== 'lobby'` in `joinRoom.ts` (restoring `isConnected: true` after passcode check if private), and add presence heartbeat / rematch grace expiry.
- **[P1-15] Split-Brain Dual Local Turn Timers, Kill-Switch Freeze & Background-Tab Auto-Move Race** — `dots-and-boxes-game.js:L1117-L1348`
  - **Root Cause Mechanism:** `DotsAndBoxesGame` runs both `this.localTurnTimer` (`performance.now()`, `L1145-L1183`) and `this._localTurnClock` (`Date.now()`, `L1233-L1286`) concurrently (`L61,L95,L159-L179`). `shouldRunLocalTurnClock()` omits `FEATURE_LAVA_TIMER`, neither timer pauses if `document.hidden` becomes `true` before post-AI re-arm, `turnDurationSeconds` setter never rebuilds `localTurnTimer`, and Replay stepping does not halt timers.
  - **Deterministic Trigger & Failure Mode:** Setting `window.FEATURE_LAVA_TIMER = false` freezes local hot-seat timer at `0.0s` while locking 60 Hz redraws; tabbing away during AI's 180ms delay lets Player 1's clock expire and auto-draw random moves in the background.
  - **Surgical Fix Specification:** Delete `_localTurnClock`, `tickLocalTurnClock()`, and `shouldRunLocalTurnClock()`; route all local modes through `localTurnTimer` gated by `(FEATURE_LAVA_TIMER || isLevelsMode) && !isReplaying`, pausing immediately in `restartLocalTurnTimer()` when `document.hidden`.
- **[P1-17] `revealMultiplier` Missing Idempotency, Undefined-Owner `NaN`, Convex Formula Split-Brain & Multiplayer Fall-Through** — `effect-system/gameplay.js:L20-L108`
  - **Root Cause Mechanism:** `revealMultiplier()` never checks `revealedMultipliers.has(squareKey)` or `!player`, multiplies total cumulative score instead of Convex's additive per-square formula (`convex/games/state.ts:L160-L163`), and falls through to local mutation when `isMultiplayer` is true without `window.ShapeKeeperConvex`.
  - **Deterministic Trigger & Failure Mode:** Double-calling `revealMultiplier('0,0')` compounds score (`1 -> 5 -> 25`); uncompleted square sets `scores.undefined = NaN`; multiplayer with detached client silently mutates local state.
  - **Surgical Fix Specification:** Unconditionally `return` inside `if (game.isMultiplayer)` (using `result?.error`); guard `revealedMultipliers.has(squareKey)` and finite `scores[player]`; use additive `+ (multiplierValue - 1)` for non-mine bonuses and `Math.round(score * 0.2 * 100) / 100` for mines.
- **[P1-20] Split-Brain `game.selectionLocked` Permanent Deadlock in `AccessibleGridTree`** — `src/a11y/AccessibleGridTree.js:L238-L360`
  - **Root Cause Mechanism:** Pointer/canvas-keyboard handlers (`input-handler/pointer-controls.js:L117,L147,L163,L347`, `input-handler/keyboard-controls.js:L105,L156`) set `game.selectionLocked = true` on dot selection; `AccessibleGridTree.selectDot()` (`L247`) treats the exact same flag as an async draw mutex and early-returns, while `clearSelection()` (`L351-L360`) omits resetting it.
  - **Deterministic Trigger & Failure Mode:** Clicking a dot on `<canvas>` then Tabbing to `#accessibleGridTree` and pressing Enter silently drops every activation indefinitely.
  - **Surgical Fix Specification:** Separate `game._drawInFlight` (async mutex) from `game.selectionLocked` (sticky pointer selection) and clear `selectionLocked = false` in `clearSelection()`.
- **[P1-27] Split-Brain `getPlayerColor` Export & Divergent Theme Default Detection** — `renderer/board.js:L5-L28`
  - **Root Cause Mechanism:** `renderer/board.js:getPlayerColor` handles `POPULATE_PLAYER_ID` (`0`) and Dawn Light `resolveBoardColor()` remapping (`#ef4444`->`#c81e32`, `#3b82f6`->`#1d4ed8`); `utils.js:L29-L37` omits both; `renderer/effects.js:L12,L198` & `src/ui/WelcomeAnimation.js:L686` test `=== 'dark'` instead of `!== 'light'`.
  - **Deterministic Trigger & Failure Mode:** Dawn Light hover previews, selection ribbons, and combo flashes render mismatched neon hues vs deeper board lines/dots.
  - **Surgical Fix Specification:** Consolidate a single SSR-safe `getPlayerColor` and `isDarkTheme()` in `utils.js` and remove the `renderer/board.js` duplicate.
- **[P1-28] Split-Brain `#turnIndicator` Cache Leaves Special-Effect Banners Permanently Frozen** — `ui-manager.js:L226-L239`
  - **Root Cause Mechanism:** `trigger*Visual` helpers (`ui-manager/celebrations.js:L20-L150`) mutate `#turnIndicator.textContent` directly without invalidating `uiManager.lastRenderedState.turnText`; when the 1.5–2s timer runs `updateUI()`, same-player turn text equals the cached string and skips DOM restoration.
  - **Deterministic Trigger & Failure Mode:** Player 1 triggers Bonus Turn, Double Points, Lightning, or 2P Skip -> banner text remains frozen on `#turnIndicator` until turn passes.
  - **Surgical Fix Specification:** Route all 4 banners through `UIManager.showTurnBanner()` that invalidates `lastRenderedState.turnText = null`, cancels prior timers, and forces immediate `updateUI()` on expiry.
- **[P2-08] Duplicated Public Convex API Surface (12 Endpoints Exposed Twice)** — `convex/rooms.ts:L1-L38`
  - **Root Cause Mechanism:** `convex/mutations/*.ts` and `convex/queries/roomQueries.ts` export public `mutation`/`query` functions directly, and `convex/rooms.ts` re-exports all 12 with unused `v`, `mutation`, `query` imports (`L1-L2`).
  - **Deterministic Trigger & Failure Mode:** Doubles public Convex surface and invites drift if guards change in only one path.
  - **Surgical Fix Specification:** Export plain `*Handler` functions from `mutations/`/`queries/` and register `mutation`/`query` exclusively in `convex/rooms.ts`.
- **[P2-10] Circular `draw.ts` ↔ `turnTimer.ts` Import + Silent `scheduler.cancel` Catch & Stranded `turnTimerJobId`** — `convex/games/turnTimer.ts:L16-L79`
  - **Root Cause Mechanism:** `convex/games/draw.ts:L4` and `turnTimer.ts:L2` import each other circularly; `cancelTurnTimer` (`L20`) swallows all errors silently; `expireTurnHandler` (`L75`) omits clearing `turnTimerJobId: undefined`.
  - **Deterministic Trigger & Failure Mode:** TDZ refactor fragility, hidden scheduler errors, and dangling job IDs on stranded rooms.
  - **Surgical Fix Specification:** Extract `armTurnTimer`/`cancelTurnTimer`/`normalizeTurnDuration` into `turnTimerControl.ts`, log unexpected errors, and clear `turnTimerJobId: undefined`.
- **[P2-18] Tutorial Lifecycle & Construction Ordering: Double Canvas Replacement & Audio Unmute** — `tutorial-system.js:L82-L329`
  - **Root Cause Mechanism:** `DotsAndBoxesGame` (`L111-L140`) starts `TutorialSystem` before `disposables`/`inputHandler`/`accessibleGrid` exist; every tutorial step runs `setupCanvas()` replacing `<canvas>`; `resetBoardForNormalMatch()` resets `soundEnabled = true`; `start()` lacks `if (this.destroyed)`.
  - **Deterministic Trigger & Failure Mode:** Clicking through tutorial replaces DOM canvases on every step and unmutes a muted player; post-destroy `start()` leaks listeners.
  - **Surgical Fix Specification:** Construct `{ enabled: false }`, call `start()` post-init, only rebuild canvas on overlay visibility change, preserve `soundEnabled`, and guard `start()`.
- **[P2-20] Hardcoded 2-Player Colors for Players 3–6 & Per-Frame `getElementById('gameScreen')`** — `dots-and-boxes-game.js:L240-L615`
  - **Root Cause Mechanism:** Capture/penalty animations (`L240,L590,L615`) hardcode `playerNumber === 1 ? player1Color : player2Color`, while `animate()` (`L1123,L1244,L1273-L1276`) queries `getElementById('gameScreen')` 60×/sec.
  - **Deterministic Trigger & Failure Mode:** Players 3–6 render in Player 2's color; 60 Hz DOM lookup churn.
  - **Surgical Fix Specification:** Use `getPlayerColor(this, playerNumber)` and cache `_gameScreenEl` + `_turnUrgentActive`.
- **[P3-09] Draw-Time Physics Mutation & Redundant Guard in Lava/Effects Renderers** — `renderer/lava-timer.js:L100-L104`
  - **Root Cause Mechanism:** `drawLavaTimer` (`L104`), `drawDynamicBackground` (`renderer/effects.js:L20`), and `drawFloatingGeometry` (`effects.js:L80-L89`) step state inside `draw()`, accelerating visuals on hover/click redraws; `L100` duplicates `L96-L97`.
  - **Deterministic Trigger & Failure Mode:** Rapid mouse movement speeds up floating shapes and lava particles.
  - **Surgical Fix Specification:** Move stepping into `animate()` and delete dead `L100`.
- **[P3-12] `GameControlsPanel.close()` Programmatic DOM Desync & Missing `Escape` Dismiss** — `src/ui/GameControlsPanel.js:L90-L145`
  - **Root Cause Mechanism:** External calls to `panel.close()` (e.g. online rematch) update internal flag without syncing `panelEl.hidden`/`aria-expanded` or cancelling `primeTimer`.
  - **Deterministic Trigger & Failure Mode:** Panel remains visually open while `isOpen()` reports `false`.
  - **Surgical Fix Specification:** Sync DOM and timers inside `close()` and add `Escape` handler.

### Lens 2: Frame-Budget & Performance

- **[P1-07] Abandoned `'playing'` Match Free-Tier Burn (`O(N²)` Line Reads + Unbounded Auto-Move Chain)** — `convex/games/squares.ts:L41-L46`
  - **Root Cause Mechanism:** `expireTurnHandler` (`convex/games/turnTimer.ts:L61-L94`) never checks `players.every(p => !p.isConnected)` and bumps `room.updatedAt` (`convex/games/draw.ts:L104-L127`) every 15s, while `checkForCompletedSquares` calls `.query('lines').withIndex('by_room').collect()` on *every* move (loading up to 1,740 docs to check ≤6 neighbors).
  - **Deterministic Trigger & Failure Mode:** Two players abandon a 30×30 timed game -> up to 1,740 scheduled mutations burn **`~1.51M` Convex DB document reads** over 7.25 hours.
  - **Surgical Fix Specification:** Replace `.collect()` in `squares.ts:L41-L60` with `Promise.all` over ≤6 `by_room_and_key` point lookups (`lineKey`); stop/finish abandoned matches in `expireTurnHandler` when all players are disconnected.
- **[P1-21] 60 Hz Invisible Boids Physics + Canvas `clearRect()` Loop Still Runs During Active Gameplay (`151` Clears/2.5s Live)** — `src/ui/WelcomeAnimation.js:L132-L136`
  - **Root Cause Mechanism:** `renderParticles()` returns early when `isDimmed` (`L968-L970`), yet `screenChanged` (`gameScreen`, `L132-L136`) still calls `this.resume()`, running 60 Hz RAF ticks, spatial grid rebuilds, boids flocking for up to 300 sprites (`L1155-L1197`), and full-viewport `clearRect()` (`L961-L962`). Live Chromium probing recorded **`151` `clearRect()` calls on `#gameBackgroundCanvas` in `2,500ms` (`60.4 Hz`)** during Level 100 gameplay.
  - **Deterministic Trigger & Failure Mode:** Every active match wastes continuous 60 Hz main-thread/GPU budget competing with `DotsAndBoxesGame.animate()`.
  - **Surgical Fix Specification:** Call `this.pause()` (and clear `#gameBackgroundCanvas` once) in `transitionToGameScreen()` (`L354-L363`) / `screenChanged('gameScreen')` and refuse `resume()` while `isDimmed`.
- **[P2-01] Convex `rateLimits` Pruning Deficit (`200/15m` vs `13,500/15m`) & Silent Fallback Salt** — `convex/rateLimit.js:L29-L159`
  - **Root Cause Mechanism:** Global buckets allow up to 13,500 new `rateLimits` rows/15m while `pruneExpiredRateLimits` (`convex/crons.ts:L17-L22`) deletes max `200`/15m; empty `RATE_LIMIT_SALT=""` hashes unsalted.
  - **Deterministic Trigger & Failure Mode:** Key-rotating flood grows `rateLimits` by +13,300 rows per 15m window.
  - **Surgical Fix Specification:** Loop batch pruning in `pruneExpiredRateLimits` and warn on unset/empty `RATE_LIMIT_SALT`.
- **[P2-09] Missing `[status, updatedAt]` Index Causes Stale-Room Reaper Starvation Past 100 Rooms** — `convex/mutations/sweepStaleLobbies.ts:L51-L77`
  - **Root Cause Mechanism:** Queries `.withIndex('by_status').take(100)` (`_creationTime` order) and filters `updatedAt` in JS.
  - **Deterministic Trigger & Failure Mode:** 100 active older rooms prevent rooms 101+ from ever being reaped.
  - **Surgical Fix Specification:** Add `.index('by_status_updated', ['status', 'updatedAt'])` to `convex/schema.ts`.
- **[P2-11] N+1 `players` Queries in `listOpenLobbies` & `LOBBY` Legacy Query Mismatch** — `convex/queries/roomQueries.ts:L111-L137`
  - **Root Cause Mechanism:** `listOpenLobbies` issues up to 50 N+1 `players` queries per update, while `joinRoom('LOBBY')` (`convex/mutations/joinRoom.ts:L12,L22-L28`) omits legacy `isOpen === undefined` rooms and ignores `lobbyName`.
  - **Deterministic Trigger & Failure Mode:** 50 open lobbies trigger 51 DB queries per subscriber per mutation; `LOBBY` quick-join misses visible legacy rooms.
  - **Surgical Fix Specification:** Denormalize `playerCount`/`hostName` onto `rooms` and align legacy filter.
- **[P2-22] Per-Frame Canvas Heap Churn, Gradient/Clip/`shadowBlur` Storms & 40×/Frame DOM Reads** — `renderer/board.js:L30-L488`
  - **Root Cause Mechanism:** Level 100 allocates up to 150 `CanvasLinearGradient`s + `clip()`s per frame, runs a redundant 2nd square pass, allocates `Set`/`Map` even when empty, reads `data-theme` 40×/frame in `renderer/effects.js:L183`, and uses software `shadowBlur` (`effects.js:L400,L460,L478`).
  - **Deterministic Trigger & Failure Mode:** 10×15 late-game mobile frames drop below 60/120 Hz budget.
  - **Surgical Fix Specification:** Cache `drawBoardFrame` offscreen, merge square passes, hoist `isDark` once/frame, replace `shadowBlur` with 2-pass strokes.
- **[P2-23] Synchronous Layout Reflow on Every `window` `pointermove`/`pointerup` + 300+ DOM Reads/Frame** — `src/ui/WelcomeAnimation.js:L819-L1133`
  - **Root Cause Mechanism:** Global `window` `pointermove`/`pointerup` listeners (`L819-L865`) call `canvas.getBoundingClientRect()` before checking `grabbedSprites`/`activePointers`, and `renderParticles()` reads `isDarkTheme()` + `ctx.save()/restore()` (`src/ui/sprite-sphere.js:L161-L164`) up to 300×/frame.
  - **Deterministic Trigger & Failure Mode:** Mouse movement anywhere in the app triggers forced layout reflows.
  - **Surgical Fix Specification:** Early-return before `getBoundingClientRect()` when idle; hoist `isDark` once/frame.
- **[P2-24] Particle Pool Uncapped & Bypassed, Split-Brain Ambient Physics & Missing Reduced-Motion Guards** — `particle-system/core.js:L4-L164`
  - **Root Cause Mechanism:** `createParticlePool` never enforces `maxPoolSize`, `createEpicParticles` (`particle-system/effects.js:L353-L374`) bypasses pool & `prefersReducedMotion()` (as does `particle-system.js:L73-L82`), floor drag `0.8` is unnormalized, and ambient coordinates split between `core.js` and `renderer/effects.js:L131-L195`.
  - **Deterministic Trigger & Failure Mode:** Reduced-motion users receive burst particles; bursts bypass pool caps.
  - **Surgical Fix Specification:** Enforce pool cap, check `prefersReducedMotion()`, normalize drag, unify ambient owner.
- **[P2-28] 60–120 Hz Hot-Loop DOM Queries & Heap Churn in `UIManager.updateUI()` + Players 3–6 Missing Badges** — `ui-manager.js:L59-L212`
  - **Root Cause Mechanism:** `dots-and-boxes-game.js:L267-L292` / `updateMineCounter()` runs unthrottled before `L62`, `updateUI()` queries `connectionStatusChip` & `player3..6Info` and runs `JSON.stringify` at 60 Hz, and `updatePlayerEffectsDisplay` (`ui-manager/effects.js:L39-L76`) is skipped for Players 3–6.
  - **Deterministic Trigger & Failure Mode:** ~360 DOM queries/sec + GC churn; Players 3–6 never show effect badges.
  - **Surgical Fix Specification:** Dirty-flag `updateMineCounter`, cache dynamic DOM nodes, use scalar signature, wire Players 3–6.
- **[P3-05] `compactAnimationArray` Per-Frame Closure Churn & Unguarded `cellSize <= 0` Division** — `utils.js:L150-L196`
  - **Root Cause Mechanism:** `compactAnimationArray` ignores `now`, forcing 8 per-frame arrow allocations in `animation-system.js`; `getNearestDot()` divides by unguarded `cellSize`.
  - **Deterministic Trigger & Failure Mode:** Extra RAF allocations and `NaN` when `cellSize === 0`.
  - **Surgical Fix Specification:** Pass `(arr[i], now)` and guard `cellSize > 0`.
- **[P3-13] Non-Passive `HomePager` Pointer Listeners & Inline Reduced-Motion Transition** — `src/ui/home/HomePager.js:L80-L226`
  - **Root Cause Mechanism:** Registers `{ passive: false }` without `preventDefault()` and sets inline CSS transitions without checking `prefersReducedMotion()`.
  - **Deterministic Trigger & Failure Mode:** Unnecessary scroll-blocking listener overhead.
  - **Surgical Fix Specification:** Use `{ passive: true }` and skip transition under reduced motion.

### Lens 3: Mathematical, Physics & Algorithmic

- **[P1-04] Broken Pagination in `convex/licences.ts:migrateKeysPublic` Traps Rows > 200 Forever** — `convex/licences.ts:L140-L153`
  - **Root Cause Mechanism:** `migrateKeysPublic` queries `.take(200)` with no cursor or predicate filter.
  - **Deterministic Trigger & Failure Mode:** Past 200 licence rows, every call re-scans the first 200 rows indefinitely without migrating row 201+.
  - **Surgical Fix Specification:** Switch to `.paginate({ numItems: 200, cursor: args.cursor ?? null })` and return `continueCursor`/`isDone`.
- **[P1-16] Hard AI Nimstring Double-Cross Unreachable & Inverted Handout + Level-1 Lock + Degree-4/Loop Drops + Row-Major Truncation** — `src/ai/LocalAIController.js:L185-L201`
  - **Root Cause Mechanism:** (1) `LocalAIController.js:L185-L187` returns greedy `pickBestScoringLine` before reaching `findOptimalMinimaxMove()`, making double-cross **100% dead** in live play; (2) `src/ai/MinimaxEngine.js:L305` plays the far outer edge `edges[edges.length - 1]` on `k >= 3` chains instead of capturing `k - 2` and sacrificing 2; (3) `src/ai/ChainAnalysis.js:L45,L90-L92,L142-L182` marks `degree === 4` completed and skips `nMissing.length === 0` / drawn loop-closing edges; (4) `MinimaxEngine:L132-L135` slices `otherMoves` to `maxBranching = 24` in raw row-major order; (5) `src/ui/LevelsScreen.js:L60-L65` hardcodes `aiDifficulty: 'hard'` from Level 1 while the timer eases from `7s` (L1) to flat `30s` (L13–100).
  - **Deterministic Trigger & Failure Mode:** Hard AI never double-crosses in real matches, gifts entire chains when invoked directly, misclassifies 4-box loops & 2-box captures, plays unsafe chain-opening moves on `8×8`/`10×15` boards (playing weaker on L26–100 than L1), and hits new players with `7s` Hard AI on Level 1.
  - **Surgical Fix Specification:** Route `hard` directly to `findOptimalMinimaxMove()`; take `edges[0]` until `length === 2` (or `4` for loops) then sacrifice only when other squares remain; include `degree === 4` transitions and loop walls in `ChainAnalysis`; sort safe moves first before `slice(0, maxBranching)`; optionally ramp AI difficulty across level tiers.
- **[P1-19] Non-Monotonic `+N`s Upward Countdown Jump on `ClockSync.endPause()` & Timeout Desync** — `src/timing/clock-sync.js:L71-L103`
  - **Root Cause Mechanism:** `beginPause(latencyMs)` adds `Math.max(0, latencyMs - 600)` to `delayBufferMs` while `turn-clock-controller.js:L74-L87` caps pause at `1500ms`. Any `latencyMs > 2100ms` makes `delayBufferMs > elapsedPauseMs`, and repeated calls accumulate unboundedly.
  - **Deterministic Trigger & Failure Mode:** `3500ms` RTT spike during `FEATURE_SYNC_RESILIENCE = true` causes `remaining()` to jump **upward by `+1.4s` (`15000ms -> 16400ms`)** after `1500ms` resume while the server expires the turn normally.
  - **Surgical Fix Specification:** Enforce monotonic non-increasing `remaining()` per turn and cap `delayBufferMs` to actual elapsed pause.
- **[P1-22] Fling & Supernova Blast Velocities Nullified to `maxSpeed = 1.8` Before First Integration Step** — `src/ui/WelcomeAnimation.js:L549-L903`
  - **Root Cause Mechanism:** `handlePointerUp()` (`L870-L903`) sets `vx/vy` up to `±12` / `±14`, then `updateParticlePositions()` calls `applyFlockingBehavior()` (`L599`) *before* integrating position (`L636`), clamping `speed` to `1.8` (`L549-L554`).
  - **Deterministic Trigger & Failure Mode:** Flinging a sprite or releasing a supernova immediately throttles speed to `1.8 px/step` on tick 0; explosive dispersion never occurs.
  - **Surgical Fix Specification:** Clamp only steering force in `applyFlockingBehavior()` and decay excess speed smoothly (`speed *= 0.92`).
- **[P1-24] Lava Particles Permanently Invisible (`r = 0`) & Frozen After Any Single Zero-Width/Height Frame** — `particle-system/lava-particles.js:L35-L156`
  - **Root Cause Mechanism:** A single `0×0` frame zeroes `p.r = 0` and `vx = vy = 0` (`L35-L39,L93-L102`) while `lava.initialized` stays `true` (`renderer/lava-timer.js:L101`); subsequent positive-sized updates (`L117`) never re-seed `p.r <= 0` or zero velocity (nor guard negative `p.r` against `IndexSizeError`).
  - **Deterministic Trigger & Failure Mode:** Transient `0×0` canvas layout permanently extinguishes all 24 lava particles for the match.
  - **Surgical Fix Specification:** Re-seed `p.r` and velocity whenever `!Number.isFinite(p.r) || p.r <= 0 || p.r > maxRadius` in `updateLavaParticles`.
- **[P1-26] Remaining Backward `Date.now()` Clock-Jump Bugs in Board & Multiplier Renderers** — `renderer/board.js:L227-L406`
  - **Root Cause Mechanism:** `drawLineAnimations` (`L227-L231`), `drawInvalidLineFlash` (`L278-L294`), `drawSquaresWithAnimations` (`L395-L406`), and `drawMultiplierAnimations` (`renderer/effects.js:L389-L405`) omit `Math.max(0, ...)` clamping on `age`/`progress`.
  - **Deterministic Trigger & Failure Mode:** Backward NTP step `>300ms` yields negative progress, projecting lines backward, inflating `shadowBlur`, or inverting square/font scale.
  - **Surgical Fix Specification:** Clamp `progress = Math.max(0, Math.min(1, (now - anim.startTime) / Math.max(1, anim.duration)))` in all four renderers.
- **[P2-07] Python `tools/payments/` *(unshipped)*: Non-Finite `Decimal` Crash, Split Currency Set & Permanent OAuth Cache** — `tools/payments/pricing.py:L16-L65`
  - **Root Cause Mechanism:** Missing `.is_finite()` on `Decimal` (`InvalidOperation` DoS), `ZERO_DECIMAL_CURRENCIES` omits `HUF`/`TWD`, `tools/payments/paypal_adapter.py:L103-L242` caches OAuth tokens without expiry refresh, follows redirects, and leaks `URLError`/`TimeoutError` out of `verify_webhook_event`.
  - **Deterministic Trigger & Failure Mode:** `Decimal("Infinity")` or expired OAuth token crashes unshipped helper.
  - **Surgical Fix Specification:** Add `.is_finite()`, unify currency set, track `expires_in`, catch transport errors and disable redirects.
- **[P2-29] Non-`dt`-Normalized Trail Erasure in `launchFireworks()`** — `ui-manager/celebrations.js:L412-L416`
  - **Root Cause Mechanism:** Hardcodes fixed `rgba(0, 0, 0, 0.15)` per frame regardless of display refresh rate.
  - **Deterministic Trigger & Failure Mode:** Trails erase 2.4× faster at 144 Hz than at 60 Hz.
  - **Surgical Fix Specification:** Compute `1 - Math.pow(1 - 0.15, dtScale)`.
- **[P3-08] `SpriteFireworks` Unclamped Life Step, $O(N^2)$ `splice`, Tiny-Bounds Respawn & Grabbed Burst** — `src/ui/SpriteFireworks.js:L58-L159`
  - **Root Cause Mechanism:** Adds unclamped `safeDtMs` to `p.life` (`L154`), uses `splice(i, 1)` (`L148,L157`), spawns negative coords if `width < 40`, and explodes grabbed sprites (`src/ui/WelcomeAnimation.js:L1164-L1178`).
  - **Deterministic Trigger & Failure Mode:** Dropped frames advance lifetime faster than physics; grabbed sprites vanish into fireworks.
  - **Surgical Fix Specification:** Clamp `life` step to `50ms`, swap-and-pop dead particles, guard `Math.max(0, width - 40)`, skip `isGrabbed`.
- **[P3-10] Stale Resize Coords in `lineDrawings`, Colliding Touch IDs & Exact-Boundary Spatial Hash Drop** — `animation-system.js:L212-L241`
  - **Root Cause Mechanism:** `lineDrawings` stores pixel coords (`renderer/board.js:L226-L241`) that offset on resize; touch visuals use colliding `Date.now()` IDs; `WelcomeAnimation.js:L324-L328` drops particles at `x === logicalWidth` when divisible by `140`.
  - **Deterministic Trigger & Failure Mode:** Window resize mid-150ms animation misaligns lines; boundary particles skip neighbor checks.
  - **Surgical Fix Specification:** Store grid `{ row, col }` and clamp `gridX <= gridCols - 1`.

### Lens 4: Concurrency, Async & Determinism

- **[P0-03] Non-Atomic Split-Mutation Refund Revocation + Missing Tombstone Check in Convex Validation** — `convex/http.ts:L396-L525`
  - **Root Cause Mechanism:** `paystackWebhookHandler` (`L396-L397`) and `bridgeRevokeLicenceHandler` (`L524-L525`) execute `markRefunded` and `revokeByReference` as two separate Convex mutations, and `getByHash` (`convex/licences.ts:L60-L69`) checks only `row.status === 'active'` without consulting `paystackRefunds`.
  - **Deterministic Trigger & Failure Mode:** OCC conflict/timeout between the two mutations leaves `paystackLicences.status === 'active'` despite a refund tombstone, allowing `POST /license/validate` to keep returning `{ valid: true }` indefinitely.
  - **Surgical Fix Specification:** Merge into one atomic `internalMutation` (`recordRefundAndRevoke`) and check `paystackRefunds` by `row.reference` inside `getByHash`.
- **[P1-05] Async UI Races Clobber Verification Messages & Button State on `checkout.html` and `donate.html`** — `scripts/checkout.js:L102-L259`
  - **Root Cause Mechanism:** `checkout.js:L105` `wireButton()` clears `msg.textContent` when `inline.js` finishes loading asynchronously, wiping out `checkRedirectReference()`'s status/support-ref text; additionally, `onClose` in both `checkout.js:L140-L144` and `scripts/donation-paystack.js:L265-L271` fails to guard against an already-fired `callback` (`verifying`/`tipStatusLocked`).
  - **Deterministic Trigger & Failure Mode:** Slow `inline.js` load on redirect return erases buyer status/reference; `onClose` firing alongside `callback` resets text to `"No charge was made"` while verification is in flight.
  - **Surgical Fix Specification:** Add `paymentStatusLocked` / `verifying` guards to `wireButton` and `onClose` in `checkout.js` and `if (verifyingTip || tipStatusLocked) return;` in `donation-paystack.js:L265`.
- **[P1-06] Async Input-Mutation Race Persists Wrong Licence Key in `UnlockGate.js`** — `src/ui/UnlockGate.js:L229-L249`
  - **Root Cause Mechanism:** `writeStoredLicense(input.value.trim())` (`L239`) re-reads the live `<input>` *after* `await validateLicenseKey(input.value)` resolves instead of using the submitted string.
  - **Deterministic Trigger & Failure Mode:** User edits/clears `<input>` during the 8s fetch -> corrupt/empty key saved -> next load's `revalidateStoredLicense()` revokes valid access.
  - **Surgical Fix Specification:** Capture `const submittedKey = input.value.trim();` before `await` and persist `submittedKey`.
- **[P1-10] Brief Lobby Disconnect Triggers In-Match `FATAL_STARTUP_FAILURE` & Leaks Orphaned Game Subscription** — `src/ui/MenuNavigation.js:L184-L410`
  - **Root Cause Mechanism:** `hasActiveMultiplayerSession()` (`L184-L190`) returns `true` in `'lobby'` (`game === null`), so brief offline/online toggles invoke `retryGameStartupSync()` (`L390-L410`), arming an 8s fatal timeout and subscribing to `getGameState` while `syncHandlers.js:L212` drops snapshots because `game === null`.
  - **Deterministic Trigger & Failure Mode:** Toggle offline/online on the lobby screen -> loading skeleton pops -> 8s later `Live match sync timed out` fatal error triggers and leaks the game subscription.
  - **Surgical Fix Specification:** Gate `RECONNECTING`/`DESYNCED`/retry sync on `hasActiveMatchSession()` (`game?.isMultiplayer || lastRoomState?.status === 'playing'`) and add an in-flight guard to `retryGameStartupSync`.
- **[P1-11] Reconnect / First-Snapshot Tapped Square Permanently Displays Raw Untapped Multiplier** — `src/ui/menu/syncHandlers.js:L330-L367`
  - **Root Cause Mechanism:** First-sight initialization (`L335-L345`) writes raw `square.multiplier` instead of `square.effectiveMultiplier ?? square.multiplier`, while setting `game.squareTaps[key] = square.taps ?? 0`; later snapshots skip update because `taps` did not increase.
  - **Deterministic Trigger & Failure Mode:** Reconnecting or debouncing across a quick tap renders `2x` forever on a `0.5x` tapped square.
  - **Surgical Fix Specification:** Initialize from `square.effectiveMultiplier ?? square.multiplier` and also reconcile on value mismatch.
- **[P1-12] Concurrent `joinLobbyByCode` / `readyBtn` Double-Click Races & Stuck Startup Phase on Errors** — `src/ui/menu/lobbyEvents.js:L151-L448`
  - **Root Cause Mechanism:** `joinLobbyByCode` (`L245-L291`) and `#readyBtn` (`L427-L448`) lack in-flight locks; failed creates/joins return without resetting `multiplayerStartup` out of `CREATING_OR_JOINING_ROOM`.
  - **Deterministic Trigger & Failure Mode:** Rapidly clicking two lobbies strands a ghost player in Room A and leaves startup phase stuck.
  - **Surgical Fix Specification:** Add `joiningRoom` and `togglingReady` `try/finally` locks and reset startup phase to `IDLE` on error returns.
- **[P2-02] Unawaited Serverless Alert Fetch Silently Drops Production Security Alerts** — `api/lib/logger.js:L45-L104`
  - **Root Cause Mechanism:** `log()` invokes `alert(entry)` without returning/awaiting (`L46`), paired with a silent catch (`L101`); Vercel freezes the isolate upon HTTP response return, killing outbound `fetch(alertUrl)` calls; `redactMeta` (`L12-L25`) omits cycle/array guards.
  - **Deterministic Trigger & Failure Mode:** `alertSignatureFailure`/`alertRefundedCharge` log to stdout while dropping webhook alerts.
  - **Surgical Fix Specification:** Use `@vercel/functions` `waitUntil` (or await critical alerts) and add `WeakSet` + array recursion.
- **[P2-12] `'online'` Flap Stalls `connectionState` & Mid-Debounce Revert Commits Stale Snapshot** — `convex-client/shared.js:L115-L127`
  - **Root Cause Mechanism:** `'online'` ignores restoring `'connected'` when `subscribeToConnectionState` exists; in `convex-client/subscriptions.js:L166-L210`, a rollback matching `lastGameState` returns early without cancelling `S1`'s pending 50ms timer.
  - **Deterministic Trigger & Failure Mode:** Brief network flap freezes `#connectionStatusChip`; 50ms rollback is overwritten by stale `S1`.
  - **Surgical Fix Specification:** Check `client.connectionState?.()?.isWebSocketConnected` on `'online'` and track `pendingGameState`.
- **[P2-14] Rematch Reset Skips `game.animationSystem` Clearing & `hostTokenClaimAttempted` Never Clears** — `src/ui/menu/syncHandlers.js:L19-L274`
  - **Root Cause Mechanism:** Rematch reset (`L252-L274`) skips `game.animationSystem?.clear?.()`, and `hostTokenClaimAttempted` (`L19`) persists across room exits.
  - **Deterministic Trigger & Failure Mode:** Prior match line animations replay on rematch; rejoined hosts skip eager token claim.
  - **Surgical Fix Specification:** Clear `animationSystem` on rematch and clear `hostTokenClaimAttempted` on room exit.
- **[P2-16] Replay/Undo Concurrency Races: Uncancelled `showWinner()`, AI Hijack & History Corruption** — `game-state.js:L363-L371`
  - **Root Cause Mechanism:** 500ms `showWinner()` timeout omits `!this.isGameOver()`, `restoreMoveSnapshot()` (`dots-and-boxes-game.js:L866`) schedules AI turns during Replay stepping, and branching mid-replay appends without truncating future moves.
  - **Deterministic Trigger & Failure Mode:** Undo within 500ms of game end opens Winner modal over live game; AI plays over replay.
  - **Surgical Fix Specification:** Clear/re-check `_winnerTimeout` on Undo, pass `{ isReplay: true }`, and truncate `moveHistory.length = replayIndex` on branch.
- **[P2-19] Multiplayer Offline Fall-Through & Missing Guards in `drawLine` and `handlePopulate`** — `dots-and-boxes-game.js:L462-L502`
  - **Root Cause Mechanism:** `drawLine()` and `handlePopulate()` (`game-state.js:L412-L478`) fall through to local mutations if `ShapeKeeperConvex` is missing, lack post-`await` `isDestroyed`/`result?.error` guards, and run Populate during AI turns.
  - **Deterministic Trigger & Failure Mode:** Detached multiplayer client mutates local lines; clicking Populate mid-AI-turn corrupts board.
  - **Surgical Fix Specification:** Always `return` in `isMultiplayer` branches, guard `isDestroyed`/`result?.error`, and block Populate during AI turns/game-over.
- **[P2-32] `#playAgain` Falls Through to Stale Local Game + Uncancelled Donation Prompt Async Race** — `src/ui/menu/sessionEvents.js:L145-L179`
  - **Root Cause Mechanism:** `#playAgain` falls through to `getLastLocalConfig()` if online room closed (`getCurrentRoomId() === null`); Levels "Next Level" omits post-`await` active-game check across `maybeShowDonationPrompt()`.
  - **Deterministic Trigger & Failure Mode:** Clicking Play Again after online disconnect boots an old local config; backing out during prompt still launches Level N+1.
  - **Surgical Fix Specification:** Handle `game.isMultiplayer` unconditionally and verify active game identity after `await`.
- **[P3-16] `#winnerMainMenu` Missing `exitFullscreen()` & `Toast` `activeToastShowTimer` Race** — `src/ui/Toast.js:L63-L84`
  - **Root Cause Mechanism:** `src/ui/menu/sessionEvents.js:L129-L143` omits `exitFullscreen()`; `dismissToast()` (`Toast.js:L63-L84`) fails to clear `activeToastShowTimer`.
  - **Deterministic Trigger & Failure Mode:** Winner Menu exit stays fullscreen; closing a toast within 10ms re-adds `.show` onto `.hiding`.
  - **Surgical Fix Specification:** Call `exitFullscreen()` and clear `activeToastShowTimer` on dismiss.

### Lens 5: Memory & Resource Lifecycle

- **[P1-25] `AmbientSoundscape` Premature Shared Panner Disconnect + Untracked `setTimeout` Leaks + Level-100 Idle Lock** — `src/audio/AmbientSoundscape.js:L364-L540`
  - **Root Cause Mechanism:** Fast fling arp `releaseArp()` (`1.88s`) disconnects the shared `StereoPannerNode` before the primary chime (`2.2–3.0s`) finishes; `L380`/`L412` `setTimeout`s are never tracked/cleared in `destroy()`; Level-100 idle fireworks invoke `handleInteraction({ type: 'firework' })`, waking the audio drone every 2–8s indefinitely.
  - **Deterministic Trigger & Failure Mode:** Fast sprite flings chop mid-decay; `destroy()` leaks timers for up to 3.7s; Level-100 home idle keeps WebAudio running continuously.
  - **Surgical Fix Specification:** Reference-count `output` disconnect, track release timers in a `Set` cleared on `onended`/`destroy()`, and block `'firework'` from waking idle drone / creating `AudioContext`.
- **[P1-29] `WelcomeAnimation` Canvas Stranded on Hidden `#gameBackgroundCanvas` After Exiting Levels via Levels Grid** — `src/ui/menu/sessionEvents.js:L188-L204`
  - **Root Cause Mechanism:** `#splashLevelsGridBtn`, `#winnerLevelsBtn`, and `#backToMenuFromLevels` (`src/ui/menu/eventBindings.js:L36-L38`) navigate back to `#mainMenuScreen` without calling `welcomeAnimation.moveBackToMainMenu()` (`WelcomeAnimation.js:L354-L381`).
  - **Deterministic Trigger & Failure Mode:** Exiting a Level via Levels Grid -> Back leaves `#welcomeCanvas` and playgrounds frozen blank while `WelcomeAnimation` paints onto hidden `#gameBackgroundCanvas`.
  - **Surgical Fix Specification:** Call `welcomeAnimation?.moveBackToMainMenu?.()` on Levels-Grid exits and defensively on `shapekeeper:screenChanged` -> `mainMenuScreen`.
- **[P2-05] Vercel In-Memory Rate Limiter Bypass, Window Mismatch & Non-LRU Eviction** — `api/lib/license-store.js:L282-L314`
  - **Root Cause Mechanism:** `rateLimitMap` is per-isolate (bypassed across cold starts/lambdas), sweeps using the caller's `windowMs` instead of per-entry expiry, and evicts insertion-oldest instead of LRU.
  - **Deterministic Trigger & Failure Mode:** Concurrent requests bypass IP caps; filling 5,000 entries evicts active blocked IPs.
  - **Surgical Fix Specification:** Use KV `INCR`/`EXPIRE` when available and store `expiresAt` with LRU refresh.
- **[P2-13] Invite URL Fallback / `null` Clipboard Copy, Ignored `updatePlayer` Errors & Uncleaned `window` Listener** — `src/ui/menu/lobbyEvents.js:L139-L425`
  - **Root Cause Mechanism:** Hand-built invite URL fallback + `clipboard.writeText(null)` when `roomCode` unset (`L376-L378`), ignored `updatePlayer` `{ error }` (`L408,L422`), uncleaned `window` `shapekeeper:joinFromUrl` listener (`L311-L316`), and passcode badge shown on open lobbies (`L154-L172`).
  - **Deterministic Trigger & Failure Mode:** Copying before `roomCode` writes `"null"`; rate-limited edits diverge silently; re-binding duplicates join listeners.
  - **Surgical Fix Specification:** Require `buildInviteUrl()`, handle errors, use `AbortController` teardown, hide passcode when `isOpen`.
- **[P2-17] Untracked Penalty/Turn-Message Timers & Lingering `.active` DOM Overlays After `destroy()`** — `dots-and-boxes-game.js:L335-L349`
  - **Root Cause Mechanism:** Penalty flash/stamp timers (`L335-L349`) are not registered in `disposables` and `.active` overlays remain stuck on `#gameScreen` after mid-hit `destroy()` (`L1393-L1411`); unused `announceTurnMessage` (`effect-system/gameplay.js:L1-L18`) has an untracked timer.
  - **Deterministic Trigger & Failure Mode:** Exiting within 1.6s of hitting a mine leaves red vignette / `💣 −80%` stuck over `#gameScreen`.
  - **Surgical Fix Specification:** Register timers in `disposables` and clear `.active` in `destroy()`; remove dead `announceTurnMessage`.
- **[P2-25] `SoundManager` & `AmbientSoundscape` Lifecycle Gaps + Missing Gameplay Haptics & SFX Variation** — `sound-manager.js:L22-L383`
  - **Root Cause Mechanism:** `playTickSound`/`playGameOverSound` (`L329-L383`) bypass `runAudio()`; `initializeAudioContext()` (`L22-L33`) leaks prior `AudioContext`; `AmbientSoundscape.destroy()` leaks node refs; `playLineSound` (`L74-L93`) lacks `detune` variation; **0 gameplay haptics** (`src/ui/sprite-sparks.js:L107-L115`).
  - **Deterministic Trigger & Failure Mode:** Repeated context init leaks hardware AudioContexts; muted classroom play lacks haptic channel.
  - **Surgical Fix Specification:** Route through `runAudio()`, close old `ctx`, null nodes, decouple haptics from mute, add `detune` + gameplay haptics.
- **[P2-26] Stale `grabbedSprites`/`activePointers` Across Pause/Hide/Switch & Incomplete `destroy()`** — `src/ui/WelcomeAnimation.js:L107-L1234`
  - **Root Cause Mechanism:** `pause()`/`visibilitychange`/`transitionToGameScreen()` leave `grabbedSprites`/`activePointers` stuck (`isGrabbed = true`); `destroy()` (`L1220-L1234`) leaves fireworks/sparks/ripples/callback populated.
  - **Deterministic Trigger & Failure Mode:** Switching tabs mid-grab freezes the sprite or keeps singularity sparks firing on return.
  - **Surgical Fix Specification:** Clear pointer grabs on pause/transition and reset sub-managers in `destroy()`.
- **[P2-30] Failed Local Save Load Leaks Undestroyed `DotsAndBoxesGame` & Strands User on `#gameScreen`** — `src/ui/menu/localSetupEvents.js:L216-L230`
  - **Root Cause Mechanism:** Failed `applyValidatedLocalPayload()` returns early after `new DotsAndBoxesGame()` without calling `destroy()` or restoring `localSetupScreen`/`welcomeAnimation`.
  - **Deterministic Trigger & Failure Mode:** Invalid save payload strands user on blank `#gameScreen` with orphaned RAF loop.
  - **Surgical Fix Specification:** Destroy game, exit fullscreen, restore screen & background animation on failure.
- **[P3-06] `resizeHandler` Leaked Timeout IDs & FIFO Eviction in `DisposableRegistry`** — `src/lifecycle/DisposableRegistry.js:L26-L29`
  - **Root Cause Mechanism:** `game-state.js:L309-L323` calls `clearTimeout` without `disposables.removeTimeout()`, and >500 timers trigger FIFO eviction that drops active timers from `dispose()`.
  - **Deterministic Trigger & Failure Mode:** Long matches can miss final timer cleanup on exit.
  - **Surgical Fix Specification:** Remove completed/cleared IDs from `disposables`.

### Lens 6: Security & Trust-Boundary

- **[P0-01] Silent Convex Bridge Failure Drops Refund Revocations (HTTP 200 ACK) & Orphans Paid Buyers** — `api/paystack/webhook.js:L188-L225`
  - **Root Cause Mechanism:** `config.js:L66` routes all client licence validation strictly to Convex (`LICENSE_VALIDATE_URL`), yet `webhook.js:L191-L225` returns `200 { received: true }` when `persistBridgeRevoke()` fails, `api/paystack/verify.js:L152-L157` returns `200 { ok: true, key }` when `persistBridge()` fails, and `webhook.js:L157-L171` does not bridge `charge.success`.
  - **Deterministic Trigger & Failure Mode:** Transient Convex outage or bad `CONVEX_BRIDGE_TOKEN` during refund/verify lets Paystack stop retrying while refunded users stay `active` in Convex, or immediately locks out paying buyers on `/` with `{ valid: false }`.
  - **Surgical Fix Specification:** Return `502` on bridge failure in `webhook.js` (to trigger Paystack retry) and retry/fail-closed (`502`) in `verify.js` when `CONVEX_BRIDGE_URL` is configured (or mirror validation to KV); bridge valid `charge.success` unlocks in `webhook.js`.
- **[P0-02] Cross-Rail `PAYSTACK_SECRET_KEY` & `BRIDGE_TOKEN` Whitespace-Trimming Split-Brain** — `api/lib/license-store.js:L124-L139`
  - **Root Cause Mechanism:** `api/paystack/verify.js:L92` and `convex/http.ts:L25` `.trim()` `PAYSTACK_SECRET_KEY`, whereas `license-store.js:L124` passes untrimmed `process.env.PAYSTACK_SECRET_KEY` to `deriveLicenceKey()`. Symmetrically, `license-store.js` trims `CONVEX_BRIDGE_TOKEN` while `convex/http.ts:L442` does not trim `env.BRIDGE_TOKEN`.
  - **Deterministic Trigger & Failure Mode:** Trailing newline in Vercel `PAYSTACK_SECRET_KEY` mints a mismatched key rejected by Convex; trailing whitespace in Convex `BRIDGE_TOKEN` causes 100% HTTP `401` bridge failures.
  - **Surgical Fix Specification:** `.trim()` and validate `PAYSTACK_SECRET_KEY` in `license-store.js:L124` and `.trim()` `env.BRIDGE_TOKEN` in `convex/http.ts:L442`.
- **[P1-03] Unbounded Header CPU DoS in `bridgeTokenValid` & Unthrottled Public `/csp-report` Endpoint** — `convex/http.ts:L410-L446`
  - **Root Cause Mechanism:** `bridgeTokenValid` (`L441-L446`) feeds arbitrary-length `x-bridge-token` directly into `timingSafeHexEqual` (`convex/paystackAuth.ts:L31-L39`) without a length cap or auth rate limit; `POST /csp-report` (`L410-L426`) has zero rate limiting, no `content-length` pre-check, and pretty-prints untrusted JSON to logs.
  - **Deterministic Trigger & Failure Mode:** Oversized `x-bridge-token` headers or unauthenticated `/csp-report` floods burn Convex action quota and flood logs.
  - **Surgical Fix Specification:** Cap/SHA-256-digest `x-bridge-token` before `timingSafeHexEqual`, add global rate limiting + `content-length` cap to `/csp-report`, and log allowlisted fields only.
- **[P1-36] Unauthenticated `getGameState` Eavesdropping, `turnTimerJobId` Leak & Unrevealed Multiplier Disclosure** — `convex/games/state.ts:L52-L86`
  - **Root Cause Mechanism:** `getGameStateHandler` omits `sessionId` membership authorization, exposes `turnTimerJobId` (omitted from `projectRoomForClient` in `convex/auth/token.js:L154-L166`), and returns raw `multiplier`/`effectiveMultiplier` on unrevealed squares (`multiplierRevealed !== true`).
  - **Deterministic Trigger & Failure Mode:** Outsiders read any room's live game state and internal job ID; players inspect WebSocket payloads to target opponent `10x` squares and skip `0.5x` ones.
  - **Surgical Fix Specification:** Require `sessionId` membership (`null` otherwise), strip `turnTimerJobId` in `projectRoomForClient`, and redact `multiplier` on unrevealed squares.
- **[P1-08] Opponent-Tap Penalty Evaded by Skipping Reveal & Final-Move Multiplier Permanently Unclaimable** — `convex/games/state.ts:L108-L177`
  - **Root Cause Mechanism:** Opponent tap sets `effectiveMultiplier = 0.5`, but the `-0.5` score adjustment only executes if the owner calls `revealMultiplierHandler`; meanwhile completing the final square (`convex/games/draw.ts:L47-L102`) sets `status = 'finished'`, blocking `revealMultiplierHandler`.
  - **Deterministic Trigger & Failure Mode:** Owner skips revealing tapped squares to keep `1.0` pt; final-move bonus cannot be claimed.
  - **Surgical Fix Specification:** Apply `-0.5` immediately on first tap in `tapSquareHandler` (or settle unrevealed tapped squares on `isGameOver`) and auto-settle final-square bonuses.
- **[P1-14] Session-Rotation Bypass Enables Unthrottled Passcode Brute-Force & `rateLimits`/`rooms` Flood** — `convex/mutations/joinRoom.ts:L15-L64`
  - **Root Cause Mechanism:** `joinRoom`/`createRoom` rate limits (`convex/rateLimit.js:L29-L144`) key solely on unauthenticated `args.sessionId` with no per-room or global cap across a `3,780`-combo passcode space (`rooms/shared.ts`) checked via non-constant-time `!==`.
  - **Deterministic Trigger & Failure Mode:** Rotating random `sessionId`s brute-forces any private room passcode from `/?join=CODE` with zero throttling while flooding `rateLimits`.
  - **Surgical Fix Specification:** Add `joinPasscode:${room._id}` + global backstop rate limits and use `timingSafeEqual` for passcodes.
- **[P2-06] Python `payments/` *(unshipped)*: Open Redirects, `x-api-key` Redirect Leak & Missing Refunds** — `payments/paypal/client.py:L25-L155`
  - **Root Cause Mechanism:** Missing `approve_url`/Zapper redirect host allowlists (`payments/zapper/checkout.js:L7-L18`), 3xx `x-api-key` leak (`payments/zapper/client.py:L20-L26,L73`), missing refund webhook handling (`payments/paypal/service.py:L65-L116`, `payments/zapper/service.py:L66-L123`), `failed` order misreported as `already-paid`, unthrottled `/webhook` (`payments/zapper/server.py:L40-L151`), and query-param `claim` tokens.
  - **Deterministic Trigger & Failure Mode:** Forged redirect URLs phish buyers; refunded users keep keys; failed orders report `already-paid`.
  - **Surgical Fix Specification:** Enforce host allowlists, disable HTTP redirects, handle refund events, validate `status == 'pending'`, and rate-limit before reading body.
- **[P3-01] Retired Lemon Squeezy Public Query Still Exposed** — `convex/entitlements.ts:L18-L124`
  - **Root Cause Mechanism:** Lemon Squeezy was sunset, yet `convex/entitlements.ts` still ships a live public Convex `query` (`checkEntitlement`, `L86`) alongside `convex/schema.ts:L117-L131` with `0` production callers.
  - **Deterministic Trigger & Failure Mode:** Unneeded public query surface remains callable.
  - **Surgical Fix Specification:** Remove `convex/entitlements.ts` or convert `checkEntitlement` to `internalQuery`.

### Lens 7: Reliability & Fault Tolerance

- **[P0-05] Uncaught `window.localStorage` Getter Crash on Every Match Start & Corrupted-JSON Brick in `AchievementSystem`** — `achievement-system.js:L93-L194`
  - **Root Cause Mechanism:** `constructor(storage = globalThis.window?.localStorage)` (`L93`) evaluates the `window.localStorage` getter outside `try/catch`, and `persist()` (`L178-L193`) wraps `JSON.parse(rawExisting)` inside the same `try` block as `setItem()`. `DotsAndBoxesGame` constructs `new AchievementSystem()` unconditionally at `dots-and-boxes-game.js:L110`.
  - **Deterministic Trigger & Failure Mode:** In browsers where reading `window.localStorage` throws `SecurityError` (identical crash class to Dec 4's `P0-09` `ThemeManager.js`), `new DotsAndBoxesGame()` crashes before frame 1 on **100% of Local, Levels, and Online match starts**; malformed JSON permanently blocks achievement saves.
  - **Surgical Fix Specification:** Resolve `localStorage` inside `try/catch` in the constructor and isolate `rawExisting` parsing in `persist()`.
- **[P1-02] `npm test` Destructively Wipes Live `config.js` & Self-Fails `tests/config-paywall.test.js`** — `package.json:L16`
  - **Root Cause Mechanism:** `package.json:L16` copies `config.template.js:L46` (`PAYSTACK_PUBLIC_KEY = ''`) over `config.js:L46` before executing `vitest run`.
  - **Deterministic Trigger & Failure Mode:** `npm test` fails `tests/config-paywall.test.js` and dirties `config.js` so a subsequent `npm run build` ships with `PAYWALL_ENABLED = false`.
  - **Surgical Fix Specification:** Set `"test": "vitest run"` in `package.json:L16`.
- **[P2-03] Checkout & PayPal Tip Frontend Contract/Resilience Bugs** — `scripts/checkout.js:L55-L228`
  - **Root Cause Mechanism:** Unguarded `verifyRes.json()` hides Paystack reference on 504 HTML errors (`L166`); `copyKeyBtn` holds stale closure (`L55-L69`); hardcoded `'Pay R18'`; missing `AbortController` timeouts (`checkout.js`, `scripts/donation-paystack.js:L134`); `scripts/donation-paypal.js:L30-L126` `orderID` `{10,30}` mismatch vs `{10,32}`, missing userinfo URL check, and unwrapped `history.replaceState`.
  - **Deterministic Trigger & Failure Mode:** 504 HTML drops buyer's reference; 31–32 char PayPal IDs are rejected client-side; hung fetch disables button forever.
  - **Surgical Fix Specification:** Catch `.json()`, read `dataset.key`, format dynamic amount, add 15s abort timeouts, align PayPal regex & URL checks.
- **[P2-04] `build-config.js` Leaves `LICENSE_VALIDATE_URL` Pinned to Prod & Expands `$` in `.replace()`** — `scripts/build-config.js:L70-L122`
  - **Root Cause Mechanism:** Rewriting `CONVEX_URL` leaves `LICENSE_VALIDATE_URL` pointing at prod `precise-ladybug-504.convex.site`; `.replace(regex, str)` expands `$&`/`$$`.
  - **Deterministic Trigger & Failure Mode:** Staging builds validate licences against prod; env values containing `$` corrupt `config.js`.
  - **Surgical Fix Specification:** Derive `LICENSE_VALIDATE_URL` from `CONVEX_URL` and pass replacer functions `() => value`.
- **[P2-21] 111 LOC Test-Only FR-4 Online Snapshot Exports With Unguarded `localStorage` & Uncaught `getItem`** — `local-save-replay.js:L340-L450`
  - **Root Cause Mechanism:** 5 FR-4 online snapshot helpers (`0` production callers) evaluate `storage = localStorage` outside `try/catch`, silently catch at `L409`, and call `storage.getItem(k)` outside `try/catch` in `purgeExpiredOnlineSnapshots` (`L447`).
  - **Deterministic Trigger & Failure Mode:** Storage-restricted browsers throw unhandled on default param or purge.
  - **Surgical Fix Specification:** Either wire into reconnect UI with safe storage helpers or remove dead code.
- **[P3-11] Non-Pooled `SpriteSparks.#place()` Allocations, Dead `mouseMove` & Silent Catch Hygiene** — `src/ui/sprite-sparks.js:L36-L111`
  - **Root Cause Mechanism:** `SpriteSparks.#place()` allocates fresh spark objects on every burst; `input-handler.js:L52` binds unused `mouseMove`; 13 non-fatal catches (`input-handler.js:L116`, `pointer-controls.js:L27,L272`, `WelcomeAnimation.js:L1227`, `AccessibleGridTree.js:L380`, `AmbientSoundscape.js`) are completely silent.
  - **Deterministic Trigger & Failure Mode:** Extra spark burst GC churn and silent diagnostic swallowing.
  - **Surgical Fix Specification:** Mutate pooled spark objects in-place, delete dead handler, add debug logging where non-trivial.
- **[P3-17] Defensive `try/finally` in `teardownMultiplayerSession()` & `0×0` `#brandPlateLink` Bounding Box** — `src/ui/MenuNavigation.js:L297-L325`
  - **Root Cause Mechanism:** `teardownMultiplayerSession()` (`L311`) omits `try/finally` around `await leaveRoom()` if a failing bridge throws; `styles/cosmic-identity.css:L180` sets `.brand-plate-link { display: contents }`, producing a `0×0` anchor rect in DOM geometry probes.
  - **Deterministic Trigger & Failure Mode:** Thrown `leaveRoom()` skips local teardown; anchor box reads `0×0`.
  - **Surgical Fix Specification:** Wrap `leaveRoom()` in `try/finally` and use `display: inline-block` with `border-radius`.

### Lens 8: Type Systems, Schema & Contracts

- **[P0-04] Grandfathering Data-Loss Regression & `unlockedLevel` Clamp Bug in `LevelsProgress.getState()`** — `src/ui/LevelsProgress.js:L111-L129`
  - **Root Cause Mechanism:** `getInitialState()` (`L84`) writes `entitled: false` which `saveState()` persists to `localStorage`. On reload, `getState()` (`L112-L113`) computes `const explicitlyRevoked = parsed.entitlementRevoked === true || parsed.entitled === false;`, misclassifying every real save as explicitly revoked, skipping grandfathering (`L114-L117`), and clamping `unlockedLevel` to `Math.min(unlockedLevel, FREE_LEVELS)` (`L121`).
  - **Deterministic Trigger & Failure Mode:** 100% of players who progressed past Level 19 during the pre-paywall edition (`{ unlockedLevel: 26, completedLevels: [1..25], entitled: false }`) are clamped back to Level 19 and locked behind the paywall on `a61969c`+; even with paywall off, `recordLevelWin(50)` followed by `getState()` returns `unlockedLevel: 19`.
  - **Surgical Fix Specification:** Check only `parsed.entitlementRevoked === true` for `explicitlyRevoked` and clamp `unlockedLevel` only when `isPaywallOn() && !entitled`.
- **[P1-18] Incomplete Save Payload Validation & `applyValidatedLocalPayload` Init Ordering Bug** — `local-save-replay.js:L78-L155`
  - **Root Cause Mechanism:** `validateMoveHistoryEntry` (`L147-L155`) omits `(gridRows, gridCols)` bounds; `isValidSnapshot` skips `squareMultipliers`, `mineCount`, and cell bounds; `applyValidatedLocalPayload` (`dots-and-boxes-game.js:L1010-L1052`) calls `restoreMoveSnapshot()` *before* `setupCanvas()` computes `gridRows`/`gridCols` and skips `updateMineCounter()`, timeout flag resets, and `turnDurationSeconds` sync.
  - **Deterministic Trigger & Failure Mode:** Tampered saves strip Levels mines or inject out-of-bounds history; loading a `6×8` save over default `3×3` misclassifies the match as game-over and leaves `#mineCounter` stale.
  - **Surgical Fix Specification:** Validate bounded cell keys, `squareMultipliers`, `mineCount` (enforcing level mine floor), and history line keys; call `setupCanvas()` before `restoreMoveSnapshot()`, sync timer fields, reset flags, and call `updateMineCounter()`.
- **[P2-15] Falsy-Zero Bug in `LiveLobbyManager.applySnapshot` Drops `turnDurationMs: 0`** — `src/ui/LiveLobbyManager.js:L46-L51`
  - **Root Cause Mechanism:** `room.turnDurationMs ? ...` treats `0` (Timer Off) as falsy, retaining `turnDurationSeconds = 15`.
  - **Deterministic Trigger & Failure Mode:** Snapshots with `turnDurationMs: 0` split-brain `turnDurationSeconds: 15`.
  - **Surgical Fix Specification:** Check `typeof room.turnDurationMs === 'number'` and wire or remove unused `applySnapshot`.
- **[P3-07] Levels Draw-Win Denied `first_win` & `maxDeficitByPlayer` Not Rolled Back on Undo** — `achievement-system.js:L277-L279`
  - **Root Cause Mechanism:** `onGameOver()` ignores `winner === 0` even in Levels mode (contradicting `AGENTS.md`: *"A draw counts as a win"*), and `maxDeficitByPlayer` is never rolled back on Undo.
  - **Deterministic Trigger & Failure Mode:** Drawing Level 1 fails to unlock `first_win`.
  - **Surgical Fix Specification:** Pass `isLevelsMode` and snapshot `maxDeficitByPlayer`.

### Lens 9: Platform, Viewport & Portability

- **[P1-23] Pointer Controls Missing Board-Input Guards & Touch Hitbox (`0.68`) Eclipses `tapSquare`/`revealMultiplier`** — `input-handler/pointer-controls.js:L56-L361`
  - **Root Cause Mechanism:** `pointer-controls.js` omits `canAcceptBoardInput` (`aiThinking`, `isAITurn`, `isGameOver`, `timedOut`, `isMultiplayer && (!isMyTurn || _drawInFlight)`); all 3 input handlers (`input-handler/keyboard-controls.js:L155`, `AccessibleGridTree.js:L343`) omit `tutorialSystem.canSelectDot(dot)` on non-adjacent reselection; touch `selectionRadiusMultiplier = 0.68` overlaps `√(0.5²+0.5²) = 0.7071` corner distance inside a cell, leaving only ~3% center pinhole to tap multiplayer multipliers.
  - **Deterministic Trigger & Failure Mode:** Tapping canvas during AI/opponent turn or game-over leaves ghost selection locks; mobile players tapping unrevealed multiplier boxes select corner dots instead of revealing/tapping.
  - **Surgical Fix Specification:** Share `canAcceptBoardInput(game)` across pointer/keyboard/AT handlers, enforce `canSelectDot(dot)` on reselection, and evaluate `handleCellInteraction()` before inflated `0.68` dot hit-testing when clicking inside a tappable multiplier cell with no dot selected.
- **[P1-30] Safe-Area Padding on `body` + `height: 100dvh` on `.screen` Clips `.game-footer` on Notched Phones** — `styles/base.css:L127-L208`
  - **Root Cause Mechanism:** `body` applies `env(safe-area-inset-top/bottom)` with `height: 100dvh; overflow: hidden;` (`L142-L151`) while child `.screen` (`L203-L208`) and `#mainMenuScreen` (`styles/menu-layout.css:L10-L17`) force `height: 100dvh`, and `.game-footer` (`styles/game.css:L313`) double-applies bottom inset.
  - **Deterministic Trigger & Failure Mode:** Notched mobile browsers clip up to ~93px from `.game-footer`, `#turnIndicator`, and `.home-pager-dots`.
  - **Surgical Fix Specification:** Use `height: 100%` on `#appRoot`/`.screen`/`#mainMenuScreen` (or move safe-area padding off `body` onto child bars).
- **[P1-31] Live-Probed `375×667` Home Screen Clipping & `.home-pager-dots` Occluding Primary Buttons** — `styles/menu-layout.css:L10-L70`
  - **Root Cause Mechanism:** `#mainMenuScreen` enforces `overflow: hidden; height: 100dvh;` (`L10-L17`) while `.home-menu-layer` content exceeds `667px` (`scrollH = 761 > 667` measured live in Chromium); fixed `.home-pager-dots { bottom: 24px }` (`L61-L70`, `top: 599..643`) overlaps `#localPlayBtn` (`top: 633..677`) and live `Tab` walk proved `#joinGameBtn` center is obscured by `.pager-dot.active`.
  - **Deterministic Trigger & Failure Mode:** On iPhone SE (`375×667`), `#localPlayBtn` bottom is clipped off-screen and tapping/focusing `#joinGameBtn` center hits `.pager-dot.active`.
  - **Surgical Fix Specification:** Allow vertical scroll or tighten `<700px`-height hero spacing, and place `.home-pager-dots` in flow (or reserve `padding-bottom: 76px`) below `.welcome-container`.
- **[P1-32] CSS Cascade Clobbers `@media (prefers-contrast: more)` Bit-for-Bit** — `styles/interactions.css:L87-L103`
  - **Root Cause Mechanism:** `interactions.css` is imported 4th in `styles.css:L4` before `blueprint.css` (`L8`) and `cosmic-identity.css` (`L12`), so unconditional `:root`/`[data-theme='dark']` token blocks and `(0,2,0)` `.menu-btn` rules overwrite `interactions.css:L87-L103`. Live Chromium comparison under `contrast: 'no-preference'` vs `contrast: 'more'` confirmed **zero delta** (`--border-color: #283347`, `--text-secondary: #b9c2d1`, `borderTopWidth: 1px` identical in both modes; note `forced-colors` `.wordmark-shape`/`.wordmark-keeper` was verified clean via live screenshot pixel proof).
  - **Deterministic Trigger & Failure Mode:** Users with OS high-contrast (`prefers-contrast: more`) receive zero border or text-contrast boost across the entire UI.
  - **Surgical Fix Specification:** Move `@media (prefers-contrast: more)` into a final import after `cosmic-identity.css` overriding `--border-default`, `--border-color`, `--text-secondary`, and matching `.menu-btn`/`.start-btn` specificity (`border-width: 3px`).
- **[P1-33] Severe WCAG 2.2 AA Contrast Failures in Light Theme (`1.20:1` – `2.63:1`)** — `styles/unlock.css:L72-L147`
  - **Root Cause Mechanism:** Dark-mode pastel/neon hex literals in `unlock.css:L141-L147` (`#ff9db0` `1.96:1`, `#9dffc4` `1.20:1`) and `ui-manager/celebrations.js:L63,L93,L128,L599,L725` (`#FFD700` `1.40:1`, `#FFEB3B` `1.22:1`, `#03A9F4` `2.63:1`) render directly onto `#ffffff` in Dawn Light mode.
  - **Deterministic Trigger & Failure Mode:** Light-mode Unlock Gate status messages, Tie headings, and Double Points/Lightning/Frozen banners fail WCAG 2.2 AA legibility.
  - **Surgical Fix Specification:** Use theme tokens (`var(--accent-danger)`, `var(--accent-success)`, `var(--accent-primary)`) and CSS classes instead of inline hex styles.
- **[P1-34] Stacking-Context Inversion Paints `#fireworksCanvas` Above `.winner-container`** — `styles/base.css:L221-L225`
  - **Root Cause Mechanism:** `.screen.active { transform: translateY(0) }` isolates `#winnerScreen` (`winnerScreenTransform: matrix(0.990852, ...)`), while `#fireworksCanvas` (`position: fixed; z-index: 0`) is appended later to `document.body` (`fwParentId: "BODY"`, `fwAfterAppRoot: true` verified live in Chromium), painting over `#winnerScreen`.
  - **Deterministic Trigger & Failure Mode:** Winning a game paints rockets/sparks over winner text and buttons.
  - **Surgical Fix Specification:** Append `#fireworksCanvas` inside `#winnerScreen` (`ui-manager/celebrations.js:L348-L354`) so `z-index: 0` sits behind `.winner-container` (`z-index: 1`).
- **[P1-35] `showGameOverSplash()` Calls `retryBtn.focus()` While `#gameOverSplashOverlay` Is Still `[hidden]`** — `ui-manager/celebrations.js:L567-L573`
  - **Root Cause Mechanism:** `retryBtn.focus()` executes at `L570` before `overlay.hidden = false` at `L573`. Live Chromium execution confirmed `document.activeElement` stayed trapped on `gameCanvas` (`beforeId: "gameCanvas"`, `afterId: "gameCanvas"`, `overlayHidden: false`).
  - **Deterministic Trigger & Failure Mode:** Keyboard/AT focus remains trapped behind the modal on `#gameCanvas` on Levels timeout.
  - **Surgical Fix Specification:** Unhide `overlay.hidden = false` before calling `retryBtn.focus()`.
- **[P2-27] Duplicate Board Tab Stops & Unhandled Async `drawLine` Rejection / Post-Destroy Draw** — `src/a11y/AccessibleGridTree.js:L70-L397`
  - **Root Cause Mechanism:** Both `<canvas tabindex="0">` (`input-handler.js:L79`) and `#accessibleGridTree` are tab stops with unshared hover state; async `drawLine` rejection is swallowed silently (`.catch(() => {})`) and lacks `isDestroyed` guard.
  - **Deterministic Trigger & Failure Mode:** Keyboard users tab twice through one board; failed online moves give no screen-reader alert.
  - **Surgical Fix Specification:** Unify keyboard tab stop, announce rejections via `announceAlert()`, guard `isDestroyed`, reset focus fields on `destroy()`.
- **[P2-31] Dead Focus Selector `#levelsGrid` Never Restores Keyboard Focus After Level Unlock** — `src/ui/LevelsScreen.js:L82-L197`
  - **Root Cause Mechanism:** `LevelsScreen.js:L197` queries `#levelsGrid [data-level="${lvl}"]` instead of `#levelsGridContainer` (`index.html:L343`).
  - **Deterministic Trigger & Failure Mode:** Unlocking Level 20–100 via Unlock Gate drops keyboard focus to `document.body`.
  - **Surgical Fix Specification:** Update selector to `#levelsGridContainer [data-level="${lvl}"]`.
- **[P2-33] `#payShortcut` Missing `grid-area` in Desktop 2-Column Hero Grid (`>=900px`)** — `styles/menu-redesign.css:L130-L146`
  - **Root Cause Mechanism:** Desktop hero grid assigns named areas to every child except `#payShortcut` (`styles/unlock.css:L172-L180`), auto-placing it into an implicit 4th row under credit text.
  - **Deterministic Trigger & Failure Mode:** Desktop `>=900px` pushes hero stack downward toward playground hint & pager dots.
  - **Surgical Fix Specification:** Add explicit `shortcut` grid area.
- **[P2-34] `.toast-close` Captures Pointer Events While Hidden/Fading (`z-index: 10000`) + 10ms Flash** — `styles/toast.css:L20-L48`
  - **Root Cause Mechanism:** `.toast-close` forces `pointer-events: auto` even while `.hiding`, intercepting bottom-right clicks; `.toast-notification:not(.show)` triggers a 10ms flash before `.show` (`src/ui/Toast.js:L61-L84`).
  - **Deterministic Trigger & Failure Mode:** Fading toast swallows bottom-right taps; new toasts flash briefly.
  - **Surgical Fix Specification:** Gate `.toast-close` behind `.toast-notification.show` and animate fade-out via `.hiding`.
- **[P2-35] Unscoped Global `[title] { cursor: help; }` Overrides Interactive Cursors** — `styles/game.css:L578-L581`
  - **Root Cause Mechanism:** Matches every `[title]` element globally at `(0,1,0)`, overriding `#themeToggle`, `#brandPlateLink`, and `#payShortcut*`.
  - **Deterministic Trigger & Failure Mode:** Hovering header/payment buttons shows `?` help cursor instead of pointer.
  - **Surgical Fix Specification:** Scope to `.player-effects span[title]`.
- **[P3-15] `ScreenTransition` Hidden Focus Targets, `[hidden]` Skip-Link Target & Missing Winner Announcement** — `src/ui/ScreenTransition.js:L42-L49`
  - **Root Cause Mechanism:** `showScreen()` matches `.hidden` elements (`#tutorialOverlay.hidden`) and falls back to unfocusable `<section>`; `index.html:L67` `<a class="skip-link" href="#gameCanvas">` targets a `[hidden]` node on all non-game screens; `showWinner()` (`celebrations.js:L576-L752`) skips `announceStatus`.
  - **Deterministic Trigger & Failure Mode:** Skip link is a no-op off-board; screen transitions drop focus.
  - **Surgical Fix Specification:** Exclude `.hidden`, add `tabindex="-1"`, update skip-link target per screen, announce winner.
- **[P3-18] CSS Dead Neon Tokens, Swatch Glow Clobber & `4.35:1` `.player-entry-status` Contrast** — `styles/blueprint.css:L9-L260`
  - **Root Cause Mechanism:** `blueprint.css` ships dead neon tokens overwritten by `cosmic-identity.css` and overrides active player-swatch glow (`L255-L260`); light-mode `.player-entry-status` (`styles/lobby.css:L299-L300`) is `4.35:1` (<4.5:1 AA); `styles/menu-layout.css:L646-L730` retains dead `#welcomeScreen`/`#joinScreen`/`#lobbyCanvas` rules.
  - **Deterministic Trigger & Failure Mode:** Light-mode lobby status fails AA; active player-swatch glow turns gold.
  - **Surgical Fix Specification:** Darken light-mode status tint and prune dead selectors.

### Lens 10: Cognitive Load, Governance & AI Maintainability

- **[P2-36] CI/CD & Lint Governance Gaps (Unpinned Actions, Ungated Convex Deploy, Zero TS Linting, Missing Audit & Compat CI)** — `.github/workflows/ci.yml:L19-L52`
  - **Root Cause Mechanism:** `.github/workflows/ci.yml` and `.github/workflows/deploy-convex.yml:L16-L45` use mutable `@v4` tags without `timeout-minutes`; `deploy-convex.yml` deploys without `concurrency`, `typecheck`, or `vitest`; `eslint.config.mjs:L15-L58` skips all `convex/**/*.ts`; stale `.eslintrc.json:L1-L17` remains; `ci.yml` omits `npm audit` and `test:e2e:compat`.
  - **Deterministic Trigger & Failure Mode:** Tag compromise exposes `CONVEX_DEPLOY_KEY`; TS lint defects and failing Convex code can reach production unchecked.
  - **Surgical Fix Specification:** Pin 40-char SHAs + timeouts, gate `deploy-convex.yml` on `typecheck` + `vitest` + `concurrency`, add `typescript-eslint`, delete `.eslintrc.json`, add `npm audit` & multi-browser E2E.
- **[P3-02] Cross-Stack Code & Config Duplication (`KEY_ALPHABET` ×5, `deriveLicenceKey` ×3, Prod `localhost` Origins)** — `api/lib/derive.mjs:L11-L28`
  - **Root Cause Mechanism:** `KEY_ALPHABET` defined 5× (`convex/http.ts:L133` unused), `deriveLicenceKey` 3× (`convex/derive.ts:L23`, `payments/zapper/licence.py:L18`), `paymentMatchesOrder` 2×, `1800` fallback at `convex/http.ts:L486` instead of `EXPECTED_KOBO()`, unused `mutation` at `convex/licences.ts:L2`, `localhost` in prod `ALLOWED_ORIGINS` (`api/lib/http-security.js:L7-L11`, `convex/paystackAuth.ts:L9-L14`), unclamped `recordLevelWin(level)` (`src/ui/LevelsProgress.js:L175`), asymmetric quote strip (`payments/env.py:L38`).
  - **Deterministic Trigger & Failure Mode:** Cross-rail drift if constants diverge.
  - **Surgical Fix Specification:** Clean unused locals/imports, use `EXPECTED_KOBO()`, gate localhost behind non-prod, clamp `lvlNum`.
- **[P3-03] Host-Token / Grid-Size / Repeat-Tap / `state.ts` God-File & `rateLimit.js` Hygiene** — `convex/mutations/createRoom.ts:L21-L68`
  - **Root Cause Mechanism:** `createRoom` accepts 122-bit token & arbitrary grid `3..30` (vs `updateGridSize`'s `[5,10,20,30]`) and duplicates `hashToken` via `roomUtils.ts:getHostTokenHash`; `tapSquareHandler` (`convex/games/state.ts:L261-L270`) writes redundant patches on repeat taps; `state.ts` (418 LOC) uses `any`; `LEGACY_HOST_AUTH_CUTOVER_MS` (`convex/auth/token.js:L35`, `2027-01-01`) approaches; `convex/rateLimit.js:L140` silently falls back on catch.
  - **Deterministic Trigger & Failure Mode:** Extra DB writes on repeat taps and split-brain validation rules.
  - **Surgical Fix Specification:** Reuse `hashToken`, short-circuit repeat taps, align grid-size bounds, monitor cutover rooms.
- **[P3-04] `dots-and-boxes-game.js` God Object (`1,168` Effective LOC) & Dead Methods** — `dots-and-boxes-game.js:L1350-L1373`
  - **Root Cause Mechanism:** Single class mixes 14 responsibilities + 11 boilerplate AI proxies (`L770-L812`); `handleLevelTimeout()` (`L1350-L1373`), `AchievementSystem.resetMatchStats()` (`L107-L109`), and `announceTurnMessage()` (`effect-system/gameplay.js:L1-L18`) have `0` production callers.
  - **Deterministic Trigger & Failure Mode:** High cognitive load and dead maintenance surface.
  - **Surgical Fix Specification:** Extract TurnTimer/SaveReplay coordinators and remove or wire dead methods.
- **[P3-14] Authored-But-Unwired `onGridSizeEvent` & `syncReady` in `MultiplayerStartup`** — `src/ui/MultiplayerStartup.js:L60-L162`
  - **Root Cause Mechanism:** `onGridSizeEvent` and `syncReady` have `0` production callers (`state.syncReady` is uninitialized `undefined` and skipped in `reset()`).
  - **Deterministic Trigger & Failure Mode:** Dead FSM surface only exercised by unit tests.
  - **Surgical Fix Specification:** Remove dead methods or initialize and wire them.
- **[P3-19] Shared `vitest.setup.js` Storage, Leaked Test Mocks, `AGENTS.md`/`SECURITY.md` Drift & `8.0M` Media Bloat** — `vitest.setup.js:L30-L41`
  - **Root Cause Mechanism:** `vitest.setup.js` shares one storage instance across tests without `beforeEach` reset; `tests/reduced-motion.test.js` & `tests/levels-loss-celebration.test.js` overwrite `HTMLCanvasElement.prototype.getContext` without restore; `AGENTS.md:L16,L170,L176` misstates `npm run build` and CI compat scope; `SECURITY.md:L14` omits private contact address; `media/shapekeeper-gameplay-shorts.mp4` (`8.0M`) inflates clones.
  - **Deterministic Trigger & Failure Mode:** Cross-test leakage and stale contributor docs.
  - **Surgical Fix Specification:** Reset storage in `beforeEach`, restore prototype mocks, align `AGENTS.md` and `SECURITY.md`.

---

### Pass 2.5: Live Chromium Geometry, Pixel Truth, Hue Spectrum & WCAG 2.4.11 Tab Walk

Executed on clean `git archive a031cc7` over `127.0.0.1` with Playwright Chromium (`deviceScaleFactor: 1`, host load `1.11` / `4` CPUs, external network aborted):

| Probe Context | Viewport | Overflow X | WCAG 2.5.8 `<24px` | WCAG 2.4.11 Tab Walk | Live Canvas Geometry, Pixel Truth & Runtime Measurements |
| :--- | :---: | :---: | :---: | :---: | :--- |
| `home_dark_desktop` | `1280×800` | `0 px` | `0` | `14` tabs (canvas `2` offscreen) | `welcomeCanvas`: `36,705` segs, **`0` longCount (>300px)**, max `140px`; `#brandPlateLink` `display: contents` (`0×0` anchor rect, plate `386×217`); `--focus-ring: 0 0 0 3px #60a5fa` |
| `home_light_desktop` | `1280×800` | `0 px` | `0` | — | `welcomeCanvas`: `27,856` segs, **`0` longCount**, max `140px`; logo `href="/checkout.html"` (unentitled); `--focus-ring: 0 0 0 3px #8c5500` |
| `home_hue_spectrum` (`1` vs `100` sprites) | `1280×800` | `0 px` | `0` | — | **Dark 1 sprite:** `98.86%` azure (`213,187` vivid px). **Dark 100 sprites:** **12/12 hue bands non-zero** (`264,542` vivid px: red `4.29%`, orange `4.69%`, magenta `4.14%`, violet `3.79%`, blue `2.42%`, spring `1.68%`, pink `1.31%`, cyan `1.06%`, azure `75.51%`). **Light 100 sprites:** **12/12 hue bands non-zero** (`258,532` vivid px) |
| `home_prefers_contrast_more` | `1280×800` | `0 px` | `0` | — | **`0` computed delta (`P1-32`):** `--border-color: #283347`, `--border-default: rgba(246, 243, 235, 0.14)`, `--text-secondary: #b9c2d1`, `.menu-btn` `borderTopWidth: 1px` identical under `no-preference` vs `more` |
| `home_forced_colors` | `1280×800` | `0 px` | `0` | — | **PASS:** `.wordmark-shape`/`.wordmark-keeper` `color: rgb(0, 0, 0)`, `webkitFill: rgb(0, 0, 0)`; clipped PNG of `.wordmark-shape` (`161×50` = `8,050` px) measured **`2,168` solid dark pixels (`minLum = 1`)** against `rgb(255, 255, 255)` |
| `home_mobile_375x667` | `375×667` | `0 px` | `0` | **`#joinGameBtn` obscured** | **`scrollH = 761 > 667` (`overflow-y: hidden`)**; `.home-pager-dots` (`599..643`) overlaps `#localPlayBtn` (`633..677`, `overlap: true`); real `Tab` walk onto `#joinGameBtn` hit by `.pager-dot.active` (`P1-31`) |
| `gameplay_lvl100_mobile` | `390×844` | `0 px` | *(a11y tree `4px`)* | *(behind canvas)* | **`0` idle DOM mutations in 2.5s**, **`0` `gameBackgroundCanvas` draw strokes**, **`151` wasted `#gameBackgroundCanvas` `clearRect()` calls in 2.5s (`60.4 Hz`, `P1-21`)**, `0` longTasks, `turn-urgent::after` `bgImage: "none"`, `mineCounter`: `"💣 5 hidden"`, single-row `scoreCards` |
| `splash_&_fireworks_live` | `1280×800` | `0 px` | `0` | — | **`showGameOverSplash()` (`P1-35`):** `beforeId: "gameCanvas"` -> `afterId: "gameCanvas"` (`overlayHidden: false`, focus trapped). **`launchFireworks()` (`P1-34`):** `fwParentId: "BODY"`, `fwZIndex: "0"`, `fwAfterAppRoot: true` over transformed `#winnerScreen` (`matrix(0.990852, ...)`) |
| `donate_desktop` & `mobile` | `1280×800` / `375×812` | `0 px` | `0` | `16` tabs, **`0` issues** | Clean stack, `0` page errors |
| `checkout_desktop`, `mobile`, `forced_colors` | `1280×800` / `375×812` | `0 px` | `0` | `10` tabs, **`0` issues** | Clean stack; `forced-colors` `#pay`: `2px solid rgb(0, 0, 0)`, `#copyKeyBtn`: `1px solid rgb(0, 0, 0)` |

### Lens 11: Engagement & Game-Feel Coverage Table

| Practice | State | Verified Evidence (`a031cc7`) |
| :--- | :--- | :--- |
| **Core Loop Feedback (Multi-channel)** | **Partially Wired** | Line draw, square pop, combo/epic bursts, screen shake, and WebAudio SFX wired (`dots-and-boxes-game.js:L518-L630`), **0 gameplay haptics** (`navigator.vibrate` exists only in `src/ui/sprite-sparks.js:L108`) and flat `playLineSound()` pitch (`0` detune variation). |
| **Power-Up / Player Effects System** | **Authored, NOT Wired (Dead)** | All 6 `playerEffects` (`frozenTurns`, `shieldCount`, `doublePointsCount`, `ghostLines`, `bonusTurns`, `doubleLine`) + `protectedSquares` + `claimedCells` are initialized, consumed, rendered, and serialized with **`0` production writers**. |
| **Mines Mechanic (Levels 15–100)** | **Wired (Strong Juice)** | Policy (`0 -> 2 -> 4 -> 5`), level-start toast, `#mineCounter` chip, red vignette + `💣 −80%` stamp + shake + SFX + board marker all wired; gaps: `#mineCounter` stale on save load (`P1-18`) & `.active` stamp lingers on early exit (`P2-17`). |
| **Achievements System** | **Wired (Low Discoverability)** | Collapsed `<details id="achievementPanel">` in game footer (`0/0` in HTML until match starts), 5 achievements total, 0 Levels/mine achievements, Levels draws excluded (`P3-07`). |
| **Tutorial Onboarding** | **Wired (Hot-Seat Only)** | 4-step flow (`tutorial-system.js`) teaches dot/line/square/bonus; skips mines, lava timer, and vs-AI; replaces `<canvas>` on every click (`P2-18`). |
| **Levels Difficulty Arc (1–100)** | **Inverted / Flat in Key Axes** | Grid & mines scale cleanly, **but** `LevelsScreen.js:L61` hardcodes `aiDifficulty: 'hard'` from **Level 1**, turn timer eases from `7s` (L1) to flat `30s` (L13–100), and Hard AI degrades on L26–100 (`P1-16`). |
| **Online Reconnect Snapshots (FR-4)** | **Authored, NOT Wired (Dead)** | `111` LOC in `local-save-replay.js:L340-L450` (`0` production callers; `P2-21`). |

### Matrix D: Supply Chain, Secrets, CI/CD & Governance Summary

- **`npm audit` + `npm ls cross-spawn ws` Reachability (`3` transitive vulnerabilities — `1` Critical, `2` High):**
  - `cross-spawn@7.0.6` (**Critical**, `<7.1.0`, Windows batch command injection): `eslint@9.39.2 -> cross-spawn@7.0.6` — **devDependency-only**, zero production reachability in browser, Vercel Node serverless, or Convex runtime.
  - `ws@8.21.0` (**High**, automatic pong DoS): `convex@1.42.3 -> ws@8.21.0` (prod dep) + `jsdom@27.3.0 -> ws@8.21.0` (dev dep). Browser clients use native `WebSocket` (not `ws`), and ShapeKeeper's Vercel Node routes never host a `ws` server — **low production reachability**, track upstream `convex` major upgrade (`1.31.7+`) carefully.
- **Git Secret History Scan (`sk_live_`, `whsec_`, `pk_live_`):** Zero private keys (`sk_live_`, `whsec_`) anywhere in git history; public publishable `pk_live_...` appeared in `c6899b9`+ and is intentionally deployed in `config.js` (excluded from `config.template.js`).
- **Tracked Payload Bloat:** `media/shapekeeper-gameplay-shorts.mp4` (`8.0M`), `docs/screenshots/*.png` (`~5.1M`), `payments/` + `tools/payments/` excluded from Vercel deploys via `.vercelignore`.
- **CI/CD & Tooling:** `playwright.config.js` + `tests/e2e/helpers/static-server.mjs` and `scripts/check-deploy.sh` are properly hardened; `ci.yml` runs Python unittests (`-B -W error::ResourceWarning`), but mutable `@v4` tags, ungated `deploy-convex.yml`, missing TS lint (`convex/**/*.ts`), and destructive `package.json:L16` `npm test` remain open (`P1-02`, `P2-36`).

### Confirmed Dec 4 Remediations & Dead/Test-Only Export Triage

- **Dec 4 P0/P1 Confirmed Fixed:** `convex/derive.ts` TS fix (`5f7b80f`), `convex/games/rematch.ts:L36` `completedSquareCount: 0`, `MenuNavigation.js` `multiplayerSessionGeneration` guard, `api/paystack/webhook.js` raw-body HMAC + `refund.processed` + `SKTIP-` isolation, `api/paypal/{create,capture}-order.js` SSRF/path-traversal/`{token}` fixes, `convex/licences.ts` `migrateKeysPublic` `internalMutation`, `ThemeManager.js` `localStorage` fallback, `renderer/effects.js:L206` `drawTouchVisuals` clamp, `dots-and-boxes-game.js:L441` ended-game `drawLine` guard, `MinimaxEngine.js:L193` `explored === 0` finite return, `ui-manager.js:L115-L141` dirty-checked `lastRenderedState`, `WelcomeAnimation.js:L968` `isDimmed` early-return, `celebrations.js` `stopCelebrationAnimations()` + `destination-out` fireworks fade, `styles/game.css` TV-static removal.
- **Confirmed Dead / Test-Only Modules:** `convex/entitlements.ts` (`124` LOC, retired Lemon Squeezy); `particle-system/effects.js` (`16/17` functions ~`350` LOC dead); `convex/rooms/shared.ts:DEFAULT_COLORS` (`0` importers, divergent palette); `local-save-replay.js:L340-L450` (`5` FR-4 functions, test-only); `LiveLobbyManager.applySnapshot` (`0` prod callers); `particle-system/core.js:updateParticlesFromPool` (test-only); `sound-manager.js:playEffectRevealSound/playEffectActivationSound` (test-only); `payments/**` & `tools/payments/**` (excluded from Vercel deploy). Note: `convex/rooms.ts` flagged by `dead_export_sweep.py` is **live** (`window.convex.anyApi.rooms.*`), though dual-exposed (`P2-08`).

---

## 3. Existing Test Suite Comparison & Mutation Truth Table

- **Test-to-Code File Ratio:** `165 / 157` (`1.05`; `115` Vitest files / `866` passing, `42` `payments/` + `54` `tools/payments/` Python unittests passing, `1` skipped)
- **Shipped-Module Reachability:** `81 / 81` (`100%`) frontend JS modules statically reachable from `index.html`, `donate.html`, `checkout.html`; unshipped modules (`payments/` 19 files, `tools/payments/` 4 adapters, `convex/entitlements.ts`, 5 FR-4 `local-save-replay.js` exports) yield `0%` live production coverage.
- **Estimated Mutation Kill Score ($M_{\text{kill}}$):** **`41.67%`** (`50 / 120` across `30` sampled critical modules; `2,945` assertions, `129` negative/boundary signal files, `73` mocked test files, `12+` unpaired critical modules including `MenuNavigation.js`, `sessionEvents.js`, `LevelsScreen.js`, `lobbyEvents.js`, `room-operations.js`, `game-operations.js`, `scripts/checkout.js` [grep-only], `scripts/donation-paypal.js` [grep-only], `input-handler/keyboard-controls.js`, `particle-system/spawners.js`)

| Implementation Module | Critical Functions / Branches | Paired Test File | Pathologies Detected | Mental Mutants Killed (`M1–M4`) | High-Priority Missing Assertions |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `api/lib/license-store.js` | `mintLicence`, `getLicenceByKey`, `revokeByReference`, `persistBridge*`, `checkRateLimit` | `tests/api-endpoints.test.js`, `tests/payments-bridge-fixes.test.js`, `tests/payment-security-audit.test.js` | Shared Mutable State, Mock-Mirror, Happy-Path | **1/4 (25%)** | Exact `count===max`, 5k eviction, untrimmed `PAYSTACK_SECRET_KEY`, KV reject & bridge timeout (`M1,M2,M4`) |
| `api/paystack/verify.js` | `handler` (`SK-*` unlock, `kind:'tip'`, bridge) | `tests/api-endpoints.test.js`, `tests/payment-security-audit.test.js` | Shared Mutable State, Happy-Path, Result-Only | **1/4 (25%)** | Ref len `5/6`/`64/65`, 20 vs 21 cap, `persistBridge` 502 fail-closed, Paystack 5xx (`M1,M3,M4`) |
| `api/paystack/webhook.js` | `handler`, `readRawBody`, `timingSafeHexEqual` | `tests/webhook-signature.test.js`, `tests/payment-security-audit.test.js` | Mock-Mirror (`license-store` mocked), Happy-Path | **2/4 (50%)** | `262,144` vs `262,145` body cap, stream error, `persistBridgeRevoke` `bridged:false` -> 502 (`M1,M4`) |
| `convex/http.ts` | `validateLicenseHandler`, `verifyPaymentHandler`, `paystackWebhookHandler`, bridge, `/csp-report` | `convex/http.test.ts`, `tests/payments-bridge-fixes.test.js`, `tests/payment-security-audit.test.js` | Mock-Mirror, No-Throw Theater, Happy-Path | **1/4 (25%)** | Exact body caps, `BRIDGE_TOKEN` whitespace, atomic refund + `paystackRefunds`, `/csp-report` limit (`M1,M3,M4`) |
| `src/ui/UnlockGate.js` | `validateLicenseKey`, `openUnlockGate`, `revalidateStoredLicense`, `adoptSessionLicence` | `tests/unlock-gate.test.js`, `tests/payments-bridge-fixes.test.js`, `tests/payment-security-audit.test.js` | Happy-Path (0 submit/adopt tests), Result-Only | **2/4 (50%)** | `8000ms` timeout, `openUnlockGate` mid-fetch input mutation, `adoptSessionLicence` (`M1,M3`) |
| `src/ui/LevelsProgress.js` | `getState`, `recordLevelWin`, `isLevelUnlocked`, `setEntitled` | `tests/levels-progress.test.js`, `tests/payments-bridge-fixes.test.js` | Synthetic Fixture Bias (omits `entitled:false`), Shared State | **3/4 (75%)** | Grandfathering with `{ entitled: false, unlockedLevel: 26 }`, corrupt JSON / QuotaExceeded (`M4`) |
| `convex/auth/token.js` | `hashToken`, `timingSafeEqual`, `isAuthorisedHost`, `projectRoomForClient` | `tests/auth-token.test.js`, `tests/auth-token-async.test.js` | Mock-Mirror (inline toy stash), Boundary Gap | **2/4 (50%)** | `Date.now() === LEGACY_HOST_AUTH_CUTOVER_MS`, `turnTimerJobId` strip, `subtle.digest` reject (`M1,M4`) |
| `convex/games/state.ts` | `getGameStateHandler`, `revealMultiplierHandler`, `tapSquareHandler`, `resetGameHandler` | `convex/games/state.test.ts`, `convex/games.test.ts` | Happy-Path (0 tests for `getGameState`/`resetGame`) | **1/4 (25%)** | Non-member `getGameState`, unrevealed multiplier redact, `resetGame` clearing `rematchVotes` (`M1,M3,M4`) |
| `convex/games/draw.ts` + `turnTimer.ts` | `drawLineHandler`, `applyLineForPlayer`, `expireTurnHandler`, `checkForCompletedSquares` | `convex/games.test.ts`, `drawDuration.test.ts`, `turnTimer*.test.ts` | Happy-Path, Result-Only (no DB read count bound) | **3/4 (75%)** | Disconnected-player `expireTurn` stop, point-lookup read count, `cancelTurnTimer` error (`M4`) |
| `convex/queries/roomQueries.ts` | `getRoomByCode`, `getRoom`, `listOpenLobbies` | `convex/queries/roomQueries.test.ts` | Mock-Mirror, Happy-Path, Result-Only (N+1 uncounted) | **2/4 (50%)** | Full-room 5 vs 6 cap, 50-room cap, `turnTimerJobId` strip, DB reject (`M1,M4`) |
| `convex/mutations/{create,join,leave,start,sweep}.ts` | `createRoom`, `joinRoom`, `leaveRoom`, `startGame`, `sweepStaleLobbies` | `convex/mutations/*.test.ts` | Happy-Path, Mock-Mirror (omits `.take()`/lines) | **2/4 (50%)** | `gridSize` 2/3/30/31, mid-game rejoin, `startGame`/`leaveRoom` `rematchVotes` clear (`M1,M4`) |
| `convex-client/*` + `syncHandlers.js` + `lobbyEvents.js` | `initConvex`, `subscribeToGameState`, `handleAuthoritativeGameState`, `bindLobbyEvents` | `convex-client.test.js`, `tests/sync-handlers.test.js`, `src/ui/LiveLobbyManager.test.js` | Unpaired (`lobbyEvents`, `room-ops`, `game-ops`), Dead-Code Coverage | **2/4 (50%)** | Double-click join lock, `copyInviteLink` null guard, first-snapshot tapped multiplier (`M1,M4`) |
| `dots-and-boxes-game.js` | `drawLine`, `animate`, `applyValidatedLocalPayload`, `destroy` | `dots-and-boxes-game.test.js`, `tests/local-turn-timer*.test.js`, `tests/memory-lifecycle.test.js` | Shared State, `score=1` algebra bias, Time-Window Myopia | **2/4 (50%)** | `FEATURE_LAVA_TIMER=false` freeze, hidden-tab post-AI move, `destroy()` penalty cleanup (`M3,M4`) |
| `local-save-replay.js` | `validateLocalSavePayload`, `isValidSnapshot`, FR-4 online snapshots | `local-save-replay.test.js`, `tests/wave4-engine-fixes.test.js`, `tests/online-snapshots.test.js` | Unshipped Tested Code (FR-4), Happy-Path | **1/4 (25%)** | `squareMultipliers`/`mineCount`/out-of-bounds history, throwing `localStorage` getter (`M2,M3,M4`) |
| `src/ai/{Minimax,Chain,Controller}.js` | `chooseAIMove`, `findOptimalMinimaxMove`, `findCapturableChains` | `tests/ai-engine.test.js`, `tests/ai-chain-engine.test.js`, `tests/minimax-odd-ply.test.js` | Shared State, No-Throw Theater, Happy-Path | **2/4 (50%)** | Real double-cross via `chooseAIMove()`, 4-box loop, `8×8` safe-move truncation (`M3,M4`) |
| `effect-system/{gameplay,mines,init}.js` | `revealMultiplier`, `tapSquare`, `placeMines` | `effect-system.test.js`, `tests/mine-placement.test.js`, `tests/penalty-box-animation.test.js` | Happy-Path (`score=1`), Mock-Mirror | **2/4 (50%)** | Double `revealMultiplier` idempotency, `score > 1` additive parity, multiplayer reject (`M3,M4`) |
| `src/timing/{clock-sync,turn-clock}.js` | `sample`, `beginPause`, `endPause`, `remaining`, `tick` | `tests/clock-sync.test.js`, `tests/client-sync-integration.test.js` | Happy-Path, Time-Window Myopia | **1/4 (25%)** | `beginPause(3500)` -> `endPause()` monotonic `remaining()`, `NaN` RTT, timeout cancel (`M2,M3,M4`) |
| `achievement-system.js` + `tutorial-system.js` | `AchievementSystem`, `TutorialSystem` | `achievement-system.test.js`, `tutorial-system.test.js`, `tests/wave4-engine-fixes.test.js` | No-Throw Theater, Mock-Mirror, Happy-Path | **1/4 (25%)** | Throwing `localStorage` getter, corrupt JSON recovery, `TutorialSystem.destroy()` DOM unbind (`M2,M3,M4`) |
| `renderer/board.js` | `getPlayerColor`, `drawLines`, `drawSquares*` | `tests/mine-placement.test.js` (partial) | Happy-Path, Canvas-Stub, Result-Only | **1/4 (25%)** | Backward `Date.now()` clamp, light-theme `getPlayerColor`, alloc count (`M1,M2,M4`) |
| `particle-system/lava-particles.js` | `computeBoardBounds`, `initializeLavaParticles`, `updateLavaParticles` | `tests/lava-particles.test.js` | Happy-Path | **2/4 (50%)** | `0×0` frame -> positive resize `p.r > 0` recovery, negative `p.r`, `NaN` `dt` (`M2,M4`) |
| `src/ui/WelcomeAnimation.js` | `startAnimationLoop`, `applyFlockingBehavior`, `handlePointer*`, `destroy` | `tests/welcome-animation-{interaction,lifecycle,trail-lines}.test.js`, `tests/cosmic-identity.test.js` | Canvas-Stub, Happy-Path, Shared State | **2/4 (50%)** | Fling/supernova post-step displacement, `isDimmed` 0 `clearRect`s, `pause()` mid-grab (`M2,M4`) |
| `input-handler/pointer-controls.js` | `handlePointerDown`, `handleCellInteraction`, `processClick` | `input-handler.test.js`, `tests/pointer-hit-priority.test.js` | Mock-Mirror (stubs `0.4` instead of `0.68`), Happy-Path | **1/4 (25%)** | AI/game-over/tutorial guards, real `0.68` touch radius interior cell priority (`M1,M2,M4`) |
| `src/a11y/AccessibleGridTree.js` | `buildGridDOM`, `selectDot`, `clearSelection`, `destroy` | `tests/a11y-keyboard-navigation.test.js` | Happy-Path, No-Throw Theater | **2/4 (50%)** | Hybrid canvas->AT `selectionLocked` deadlock, rejected `drawLine` alert + post-destroy (`M2,M4`) |
| `src/audio/AmbientSoundscape.js` | `playInteractionChime`, `handleInteraction`, `destroy` | `src/audio/AmbientSoundscape.test.js` | Mock-Mirror (`L271`), Time-Window Myopia, Shared State | **2/4 (50%)** | Fast fling panner >2.2s, `destroy()` timer cleanup, `firework` idle guard (`M3,M4`) |
| `ui-manager.js` (+ `effects.js`) | `updateUI`, `renderPlayerEffects` | `ui-manager.test.js`, `tests/ui-manager.test.js` | Happy-Path, Result-Only, Shared State | **2/4 (50%)** | `turnBannerLockUntil` split-brain, P3–6 effect badges, `updateMineCounter` hot-loop (`M2,M4`) |
| `ui-manager/celebrations.js` | `showWinner`, `showGameOverSplash`, `launchFireworks`, `trigger*Visual` | `tests/celebrations-lifecycle.test.js`, `tests/levels-loss-celebration.test.js`, `tests/reduced-motion.test.js` | Canvas-Stub, Shared State, Time-Window Myopia | **1/4 (25%)** | `showGameOverSplash` focus order, `120Hz` fade parity, `#fireworksCanvas` parent (`M2,M3,M4`) |
| `src/ui/MenuNavigation.js` + `sessionEvents.js` | `teardownMultiplayerSession`, `retryGameStartupSync`, `bindSessionEvents` | **None (`0` unit tests)** | Unpaired Critical Module | **0/4 (0%)** | Lobby disconnect fatal error, Levels Grid `moveBackToMainMenu`, `#playAgain` room guard (`M1–M4`) |
| `src/ui/LevelsScreen.js` | `startLevelMatch`, `renderLevelsGrid`, focus restore | **None (`0` unit tests)** | Unpaired Critical Module | **0/4 (0%)** | `#levelsGridContainer` focus restore, paywall gating, locked free level (`M1–M4`) |
| `src/ui/home/HomePager.js` | `resolveSwipe`, `applyRubberBand`, `handleKeyDown`, `destroy` | `src/ui/home/HomePager.test.js` | Happy-Path | **2/4 (50%)** | Exact `1.4*dy`/`0.2`/`0.45`/`8px` boundaries, `dtMs=0`, multi-pointer, `aria-modal` (`M1,M4`) |
| `src/ui/GameControlsPanel.js` | `createGameControlsPanel`, `bindGameControlsPanel` | `src/ui/GameControlsPanel.test.js` | Happy-Path, Time-Window Myopia | **2/4 (50%)** | Exact `500ms` vs `501ms` edge, programmatic `close()` sync, `Escape` (`M1,M4`) |

### Why Existing Tests Missed Discovered P0/P1 Defects

- **Mock-Mirror & Missing Integration (`api/paystack/*`, `convex/http.ts`, `pointer-hit-priority`):** `webhook-signature.test.js` mocked `license-store.js`, `http.test.ts` replaced `rateLimit.js`/`licences.ts` with inline lambdas, and `pointer-hit-priority.test.js` stubbed `getNearestDot` at `0.4` instead of testing touch's real `0.68` radius — leaving bridge 200-ACK drops, untrimmed keys, non-atomic refund revokes, and mobile tap eclipse invisible.
- **Synthetic Fixture Bias (`LevelsProgress.test.js`, `dots-and-boxes-game.test.js`):** Grandfathering tests omitted `entitled: false` (which `saveState()` always writes), and `revealMultiplier` tests only ran at `score === 1` where `1 * 5 === 1 + 4`.
- **Unpaired UI & Client Modules:** `MenuNavigation.js`, `sessionEvents.js`, `LevelsScreen.js`, `lobbyEvents.js`, `room-operations.js`, `game-operations.js`, `scripts/checkout.js` (grep-only), and `scripts/donation-paypal.js` (grep-only) have zero behavioural unit tests.
- **Result-Only & Canvas-Stub Theater:** `squares.ts`, `ui-manager.js`, `WelcomeAnimation.js`, and `celebrations.js` tests never count DB reads, DOM mutations, `clearRect()` calls under `isDimmed`, or `getComputedStyle` stacking/contrast.

### Minimal Viable Test Harness (MVTH) Specifications

1. **Tier 0 — Pure Core & Geometry Proofs:** Table-driven tests for `ChainAnalysis` (degree-4, 4-box loops, walls) + `MinimaxEngine` (`k-2` double-cross via `chooseAIMove()`, `8×8` safe moves), touch `0.68` vs interior multiplier hit priority, `ClockSync` monotonic `remaining()`, and `LevelsProgress.getState()` with real `saveState()` `{ entitled: false, unlockedLevel: 26 }` fixtures.
2. **Tier 1 — Trust & Persistence Contracts:** Real handler tests for `webhook.js`/`verify.js` returning `502` on bridge failure, untrimmed secret parity between `license-store.js` and `convex/http.ts`, atomic `recordRefundAndRevoke` + `paystackRefunds` check in `getByHash`, `getGameState` non-member rejection + multiplier redaction, and `AchievementSystem` with throwing `localStorage` getter + corrupt JSON.
3. **Tier 2 — Concurrency & Lifecycle State Machines:** Tests for `MenuNavigation` lobby disconnect (must not trigger `FATAL_STARTUP_FAILURE`), `lobbyEvents` double-click join lock, `DotsAndBoxesGame` unified `localTurnTimer` with `FEATURE_LAVA_TIMER=false` & background tab hide, `AccessibleGridTree` canvas-click->Tab->Enter flow, and `AmbientSoundscape` >2.2s fling panner + `destroy()` timer cleanup.
4. **Tier 3 — Live Chromium Geometry & A11y Gates:** Playwright specs for `375×667` home screen (`scrollHeight <= clientHeight`, `#joinGameBtn` & `#localPlayBtn` unobscured), `prefers-contrast: more` token delta, Light-theme contrast tokens, `#fireworksCanvas` parented inside `#winnerScreen`, and `showGameOverSplash()` focus inside `#gameOverSplashOverlay`.

---

## 4. Surgical Refactoring Blueprints (Zero-Mutation Drafts)

### Refactor [R1]: Fail-Closed Convex Bridge, Atomic Refund Revocation & Trimmed Secret Parity
- **Target Scope:** `api/paystack/webhook.js:L188-L225`, `api/paystack/verify.js:L152-L157`, `api/lib/license-store.js:L124`, `convex/http.ts:L396-L397,L442,L524-L525`, `convex/licences.ts:L60-L69`
- **Engineering ROI:** Eliminates `P0-01`..`P0-03` (`-54` `D_raw` before scaling); stops refunded-user bypass and paid-buyer lockout.

**Current Pattern (Audited Code):**
```js
// api/lib/license-store.js:L124 + api/paystack/webhook.js:L191-L225
const secret = process.env.PAYSTACK_SECRET_KEY ?? ''; // untrimmed vs verify.js/http.ts
...
const bridge = await persistBridgeRevoke(reference);
if (!bridge?.bridged) logger.warn('Bridge revoke failed (tombstone kept locally)', ...);
return res.status(200).json({ received: true }); // Paystack stops retrying!
```

**Target Pattern (Surgical Blueprint):**
```js
// api/lib/license-store.js
const rawSecret = process.env.PAYSTACK_SECRET_KEY ?? '';
const secret = rawSecret.trim() === '[SENSITIVE]' ? '' : rawSecret.trim();

// api/paystack/webhook.js (and convex/licences.ts: recordRefundAndRevoke atomic mutation)
const bridge = await persistBridgeRevoke(reference);
if (process.env.CONVEX_BRIDGE_URL?.trim() && !bridge?.bridged) {
    return res.status(502).json({ received: false, error: 'Durable revoke bridge unavailable' });
}
```

### Refactor [R2]: Fix `LevelsProgress` Grandfathering, `AchievementSystem` Boot Safety & Hobby Cap
- **Target Scope:** `src/ui/LevelsProgress.js:L111-L129`, `achievement-system.js:L93-L99`, `api/lib/*` -> `api/_lib/*`
- **Engineering ROI:** Eliminates `P0-04` and `P0-05` (`-36` `D_raw` before scaling), restores grandfathered Level 20+ players, prevents restricted-storage match bricks, and frees `6` Vercel Hobby serverless slots (`11/12` -> `5/12`).

**Current Pattern (Audited Code):**
```js
// src/ui/LevelsProgress.js:L112-L113 + achievement-system.js:L93
const explicitlyRevoked = parsed.entitlementRevoked === true || parsed.entitled === false;
...
constructor(storage = globalThis.window?.localStorage) {
```

**Target Pattern (Surgical Blueprint):**
```js
// src/ui/LevelsProgress.js
const explicitlyRevoked = parsed.entitlementRevoked === true;

// achievement-system.js
function resolveDefaultStorage() {
    try {
        return globalThis.window?.localStorage ?? null;
    } catch {
        return null;
    }
}
constructor(storage = resolveDefaultStorage()) {
```

### Refactor [R3]: `getGameState` Authorization/Redaction & `O(1)` Neighbor Square Lookup
- **Target Scope:** `convex/games/state.ts:L52-L86`, `convex/auth/token.js:L154-L166`, `convex/games/squares.ts:L41-L60`, `convex/games/turnTimer.ts:L61-L94`
- **Engineering ROI:** Closes unauthenticated game snooping + multiplier peeking (`P1-36`) and eliminates `~1.51M` DB reads per abandoned 30×30 match (`P1-07`).

**Current Pattern (Audited Code):**
```ts
// convex/games/squares.ts:L41-L46
const allLines = await ctx.db
    .query('lines')
    .withIndex('by_room', (q: any) => q.eq('roomId', roomId))
    .collect();
```

**Target Pattern (Surgical Blueprint):**
```ts
// Point-lookup <= 6 adjacent edge keys via by_room_and_key (`lineKey` column per convex/schema.ts:L63,L69)
const neighborKeys = collectAdjacentKeys(row, col, direction, gridRows, gridCols);
const found = await Promise.all(
    neighborKeys.map((lineKey) =>
        ctx.db.query('lines')
            .withIndex('by_room_and_key', (q) => q.eq('roomId', roomId).eq('lineKey', lineKey))
            .first()
    )
);
const lineSet = new Set(found.filter(Boolean).map((l) => l!.lineKey));
```

### Refactor [R4]: Single Monotonic `localTurnTimer` & True Dimmed Pause in `WelcomeAnimation`
- **Target Scope:** `dots-and-boxes-game.js:L1117-L1348`, `src/ui/WelcomeAnimation.js:L132-L136,L354-L363`
- **Engineering ROI:** Removes split-brain dual local timers (`P1-15`) and eliminates `151` wasted `clearRect()` / 60 Hz boids physics ticks during matches (`P1-21`).

**Current Pattern (Audited Code):**
```js
// src/ui/WelcomeAnimation.js:L132-L136
if (detail.screen === 'gameScreen') {
    this.isScreenPaused = false;
    this.resume(); // keeps running 60 Hz physics + clearRect while isDimmed === true
}
```

**Target Pattern (Surgical Blueprint):**
```js
if (detail.screen === 'gameScreen') {
    this.clearCanvasOnce();
    this.clearPointerInteractions();
    this.isScreenPaused = true;
    this.pause();
}
```

### Refactor [R5]: Decouple `AccessibleGridTree` Mutex & Touch Interior Cell Hit Priority
- **Target Scope:** `src/a11y/AccessibleGridTree.js:L238-L250,L311-L360`, `input-handler/pointer-controls.js:L321-L335`
- **Engineering ROI:** Eliminates hybrid canvas/keyboard deadlock (`P1-20`) and restores mobile touch `tapSquare`/`revealMultiplier` accuracy (`P1-23`).

**Current Pattern (Audited Code):**
```js
// input-handler/pointer-controls.js:L321-L335
const hitDot = getNearestDot(this.game, coords.x, coords.y, multiplier); // 0.68 swallows cell
if (!hitDot && !this.game.selectedDot && this.handleCellInteraction(coords.x, coords.y)) return;
```

**Target Pattern (Surgical Blueprint):**
```js
// When no dot is selected on touch/pointer, prioritize tappable multiplayer multiplier cells
if (!this.game.selectedDot && this.handleCellInteraction(coords.x, coords.y)) return;
const hitDot = getNearestDot(this.game, coords.x, coords.y, multiplier);
```

---

## 5. Phased Execution Roadmap & Scoped Agent Prompts

1. **Phase 1 — Containment & Safety Lock (`P0-01`..`P0-05`, `P1-01`..`P1-08` + MVTH Tier 1):** Fail-closed Convex bridges, `.trim()` parity, atomic `recordRefundAndRevoke`, `LevelsProgress` grandfathering fix, `AchievementSystem` safe storage getter, `api/_lib` move, `package.json` `test` fix, `/csp-report` & `bridgeTokenValid` hardening, `getGameState` auth/redaction, `squares.ts` `lineKey` point lookups & disconnected timer stop.
2. **Phase 2 — Engine, AI, Concurrency, Input & Live Mobile/WCAG Hardening (`P1-09`..`P1-36`):** `rematchVotes` cleanup, `MenuNavigation` lobby reconnect fix, `syncHandlers` multiplier sync, `lobbyEvents` join lock, mid-game rejoin + passcode rate-limit, unified `localTurnTimer`, Hard AI double-cross/loop/truncation fixes, `revealMultiplier` parity, `local-save-replay`/`ClockSync`, `AccessibleGridTree` mutex, dimmed `WelcomeAnimation` pause, pointer guards + touch hit priority, lava `r=0`, `AmbientSoundscape` disconnect, backward clock clamps, `getPlayerColor` merge, `#turnIndicator` banner, Levels-Grid `moveBackToMainMenu`, notched safe-area + `375×667` home layout, `prefers-contrast: more`/light-contrast, `#fireworksCanvas` stacking & `[hidden]` focus.
3. **Phase 3 — Performance, Structural De-Vibing, Dead-Code Pruning & CI/Governance (`P2-01`..`P2-36`, `P3-01`..`P3-19`):** Offscreen board cache, `UIManager` DOM caching, particle pool caps & gameplay haptics, dead `playerEffects`/lemon-squeezy/FR-4 triage, SHA-pinned CI + `convex/**/*.ts` lint + `deploy-convex.yml` gates.

### Copy-Paste Surgical Prompts for Coding Agents

> **Prompt [P0-01..P0-03] (`api/paystack/*`, `api/lib/license-store.js`, `convex/http.ts`, `convex/licences.ts`):**
> "Strictly scope edits to `api/paystack/webhook.js`, `api/paystack/verify.js`, `api/lib/license-store.js`, `convex/http.ts`, `convex/licences.ts`, and `tests/payment-security-audit.test.js`. Trim `PAYSTACK_SECRET_KEY` in `license-store.js:L124` and `BRIDGE_TOKEN` in `convex/http.ts:L442`. Return HTTP `502` on `persistBridgeRevoke` failure in `webhook.js` and `persistBridge` failure in `verify.js` when `CONVEX_BRIDGE_URL` is configured. Merge `markRefunded` + `revokeByReference` into one atomic `internalMutation` (`recordRefundAndRevoke`) and check `paystackRefunds` inside `getByHash`. Add regression tests proving each failure mode turns red pre-fix and run `npx vitest run`."

> **Prompt [P0-04 / P0-05 / P1-02] (`src/ui/LevelsProgress.js`, `achievement-system.js`, `package.json`):**
> "Strictly scope edits to `src/ui/LevelsProgress.js`, `achievement-system.js`, `package.json`, `tests/levels-progress.test.js`, and `achievement-system.test.js`. Remove `|| parsed.entitled === false` from `explicitlyRevoked` in `LevelsProgress.js:L112-L113`, clamp `unlockedLevel` only when `isPaywallOn() && !entitled`, resolve `window.localStorage` inside `try/catch` in `AchievementSystem` constructor + isolate `rawExisting` JSON parse in `persist()`, and change `package.json:L16` `\"test\"` to `\"vitest run\"`. Add regression tests for `{ unlockedLevel: 26, completedLevels: [1..25], entitled: false }` and throwing `localStorage` getter."

> **Prompt [P1-36 / P1-07] (`convex/games/state.ts`, `convex/auth/token.js`, `convex/games/squares.ts`, `convex/games/turnTimer.ts`):**
> "Strictly scope edits to `convex/games/{state,squares,turnTimer}.ts`, `convex/auth/token.js`, `convex-client/game-operations.js`, and paired Convex tests. Require `sessionId` room membership in `getGameStateHandler`, strip `turnTimerJobId` in `projectRoomForClient`, and redact unrevealed `multiplier` values. Replace `.collect()` in `squares.ts:L41-L46` with `by_room_and_key` (`lineKey`) point lookups, and pause/finish abandoned matches in `expireTurnHandler` when all players are disconnected. Run `npx convex typecheck && npx vitest run`."

> **Prompt [P1-15 / P1-16] (`dots-and-boxes-game.js`, `src/ai/*`):**
> "Strictly scope edits to `dots-and-boxes-game.js`, `src/ai/{LocalAIController,MinimaxEngine,ChainAnalysis}.js`, and AI/timer tests. Delete `_localTurnClock` and unify all local modes on `localTurnTimer` (pausing immediately if `document.hidden` after AI turns). Route Hard AI straight to `findOptimalMinimaxMove()`, fix `ChainAnalysis` degree-4/loop detection, fix `MinimaxEngine` `k-2` double-cross move selection and safe-move priority before `maxBranching` slicing. Verify with `npx vitest run`."

> **Prompt [P1-30..P1-35] (`styles/*`, `ui-manager/celebrations.js`):**
> "Strictly scope edits to `styles/{base,menu-layout,cosmic-identity,interactions,unlock}.css`, `styles.css`, `ui-manager/celebrations.js`, and Playwright/Vitest UI tests. Fix `375×667` home screen clipping and `.home-pager-dots` occlusion of `#joinGameBtn`/`#localPlayBtn`; replace `height: 100dvh` on inner `.screen` with `100%`; move `@media (prefers-contrast: more)` last with matching specificity; fix Light-theme status/banner contrast tokens; append `#fireworksCanvas` inside `#winnerScreen`; unhide `#gameOverSplashOverlay` before `retryBtn.focus()`. Verify with Playwright `smoke` + `375×667` + `prefers-contrast: more` checks."
