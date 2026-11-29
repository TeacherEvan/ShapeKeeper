# Cloning ShapeKeeper's 150-Sprite Interactive Playground to TeacherEvan

**Date:** 2026-11-11  
**Source Repo (read-only reference):** `/home/leandi-duplessis/github/workspaces/ShapeKeeper`  
**Target Repo:** `/home/leandi-duplessis/github/workspaces/TeacherEvan` (`https://github.com/teacherevan`, live at `https://TeacherEvan.github.io/TeacherEvan/`)  
**Target Version:** `5.0.0` (`v5.0`) — Dual-Engine Showcase (PickaBoo Engine + 150-Sprite Interactive Playground)

> [!IMPORTANT]
> **Scope & Invariants:**
> 1. All edits happen inside `/home/leandi-duplessis/github/workspaces/TeacherEvan`. Do NOT modify ShapeKeeper.
> 2. TeacherEvan's `tests/repo.test.js:44-48` enforces a **single `index.html`** invariant (`walk('.').filter(f => f.endsWith('index.html')) === ['docs/index.html']`).
> 3. TeacherEvan's `tests/engine.test.js:16,37` loads `docs/index.html` over **`file://`** (`pathToFileURL`) in Chromium with `args: ['--no-sandbox']` (no `--allow-file-access-from-files`). Therefore, **no ES module `<script type="module">` or `import`/`export` statements** may be used in shipped browser code; use classic `<script defer src="js/...">` IIFEs attached to `window.TeacherEvan` (matching ShapeKeeper's `'use strict'` IIFE pattern).

---

## Architecture & Design Decisions

| Concern | Decision | Rationale & Evidence |
| :--- | :--- | :--- |
| **Module Layout & `file://` CORS** | `docs/index.html` + classic `<script defer src="js/...">` IIFEs (`sprite-palette.js`, `sprite-trail.js`, `sprite-sparks.js`, `sprite-engine.js`, `ambient-soundscape.js`, `home-pager.js`, `pickaboo-engine.js`) | Classic `<script>` tags load cleanly over `file://` without CORS errors or changing `tests/engine.test.js:37`. Keeps `docs/index.html` as the sole `index.html` (`tests/repo.test.js:44-48`). |
| **Page Layout & Navigation** | **Page 0 (`position = 0`)**: Dark Academia Profile Hub + PickaBoo v5.0 Engine (`#c`). **Page 1 (`position = 1`, `translateX(-100vw)`)**: 150-Sprite Interactive Playground (`#spriteCanvas`) + `AmbientSoundscape`. | Swiping left (`dx < 0`, `delta = +1`) slides Page 0 out and reveals Page 1, matching `HomePager.js:204` (`translateX(${-position * 100}vw)`). |
| **PickaBoo Coexistence** | Page 0 runs PickaBoo (`window.__pickaboo` telemetry, `#btnSpawn`, `#btnChain`, `#btnSandbox`, `#btnSound`, `#btnMotion`) by default; switching to Page 1 pauses PickaBoo and activates the 150-sprite `SpritePlayground` + `AmbientSoundscape`. | Preserves 100% of existing `tests/engine.test.js` behavioral assertions on Page 0 while giving Page 1 the full ShapeKeeper playground. |
| **Decoupling & 150 Sprites** | Sever `LevelsProgress`, `getVisibleSpriteCount`, `SpriteFireworksManager`, `advanceSpriteLifecycle`, and `#gameBackgroundCanvas` transitions. Hardcode `SPRITE_COUNT = 150`. | ShapeKeeper `WelcomeAnimation.js:9-10, 44-51, 167-194, 240-256, 836-995` couples sprite count and lifecycle to game progression; TeacherEvan needs a standalone 150-sprite showcase. |
| **150-Sprite Performance** | Zero-allocation `forEachNeighbor(particle, visitorFn)` spatial grid query; deduplicated constellation lines (`p1.id < p2.id`) capped at `MAX_CONNECTIONS_PER_SPRITE = 4`. | Eliminates ~9,000 array allocations/sec from `getNeighboringParticles` (`WelcomeAnimation.js:149-165`) and caps worst-case `drawConnections` (`WelcomeAnimation.js:906-941`) from ~22,350 segments to ≤600. |
| **Mobile Swipe vs. Grab** | Density-scaled `hitRadius = clamp(14, 24, sqrt((W * H) / (150 * 18)))` on Page 1; on Page 0, `HomePager` owns swipes across empty space and only yields to PickaBoo/HUD interactive controls. | A fixed `36px` hit radius (`WelcomeAnimation.js:554`) with 150 sprites covers >100% of a `390×844` mobile viewport and would block `HomePager.handlePointerDown` (`HomePager.js:101-103`). |
| **Web Audio Autoplay** | Synchronous `AudioContext` creation + `ctx.resume().catch(() => {})` inside `pointerdown`/`click`/`keydown` handlers for both `'suspended'` and iOS `'interrupted'` states. | Matches `AmbientSoundscape.ensureAudioContext()` (`src/audio/AmbientSoundscape.js:104-124`) for iOS Safari/Chrome autoplay compliance. |

---

## Task 1: Port & Decouple Sprite Support Modules (`sprite-palette.js`, `sprite-trail.js`, `sprite-sparks.js`)

**Goal:** Create zero-dependency classic IIFE modules in `docs/js/` ported from ShapeKeeper's `src/ui/sprite-palette.js`, `src/ui/sprite-trail.js`, and `src/ui/sprite-sparks.js`.

### Files to Create
- `docs/js/sprite-palette.js` (from `ShapeKeeper/src/ui/sprite-palette.js:27-74`)
- `docs/js/sprite-trail.js` (from `ShapeKeeper/src/ui/sprite-trail.js:21-100`)
- `docs/js/sprite-sparks.js` (from `ShapeKeeper/src/ui/sprite-sparks.js:12-115`)

### Implementation Details
1. Wrap each file in `(function (root) { 'use strict'; ... root.TeacherEvan = root.TeacherEvan || {}; ... })(window);`.
2. **`sprite-palette.js`**: Expose `SPRITE_PALETTES` (`dark` and `light` 9-hue spectrum arrays) and `hexToRgbChannels(hex)` on `window.TeacherEvan.SpritePalette`. Default theme aligns with TeacherEvan's Dark Academia `#0e0c16` backdrop (`dark` palette).
3. **`sprite-trail.js`**: Expose `SpriteTrail` class, `TRAIL_CAPACITY = 8`, and `TRAIL_MAX_SEGMENT = 160` on `window.TeacherEvan.SpriteTrail`. Preserve `push(x, y)`, `clear()`, and `forEachRun(callback)` (splitting runs on segments `> TRAIL_MAX_SEGMENT` so edge-wraps/grabs never paint cross-canvas lines).
4. **`sprite-sparks.js`**: Expose `SpriteSparks` class (`SPARK_CAPACITY = 160`, `DRAG = 0.93`, `burst(x, y, hue, count, speed)`, `update(dtScale)`, `render(ctx)`) and `triggerHaptic(ms)` on `window.TeacherEvan.SpriteSparks`.

### Verification Gate (Task 1)
- Run `node -e "for (const f of ['docs/js/sprite-palette.js','docs/js/sprite-trail.js','docs/js/sprite-sparks.js']) new (require('vm').Script)(require('fs').readFileSync(f,'utf8'))"` — zero syntax errors.
- Confirm no `import` or `export` keywords exist in `docs/js/sprite-*.js`.

---

## Task 2: Build Decoupled 150-Sprite Engine (`docs/js/sprite-engine.js`)

**Goal:** Port `ShapeKeeper/src/ui/WelcomeAnimation.js` into `docs/js/sprite-engine.js` as `window.TeacherEvan.SpritePlayground`, decoupled from `LevelsProgress` and `SpriteFireworksManager`, hardcoded to `150` sprites, and optimized for mobile & 60fps.

### Exact Decoupling Checklist (ShapeKeeper -> TeacherEvan)
- **Remove:** `LevelsProgress` (`WelcomeAnimation.js:9, 44-46, 51, 240-256`), `SpriteFireworksManager` & `advanceSpriteLifecycle` (`WelcomeAnimation.js:10, 49, 560, 836-838, 871-873, 913, 921, 962, 978-995`), and `transitionToGameScreen`/`transitionToMainMenu` (`WelcomeAnimation.js:167-194`).
- **Hardcode:** `const SPRITE_COUNT = 150;`.
- **Keep exact physics & gesture constants:**
  - `PHYSICS_STEP_MS = 1000 / 60`, `STEP_JITTER_MS = 2`, `MAX_STEPS_PER_FRAME = 2`, `TAP_SLOP_PX = 14`, `NOTE_ZONES = 10`, `GRAB_SCALE = 1.7`, `hueForX(x, width)`.
  - `partitionCellSize = 120`, `mouseInfluenceRadius = 200`, `connectionDistance = 140`, `particleTypes = ['circle', 'square', 'triangle', 'diamond']`.
  - Boids: `neighborhoodRadius = 120`, `maxSpeed = 1.8`, `maxForce = 0.04`, `size: 2..5`, separation (`dist < 30`, `separationWeight = 1.8`), alignment (`1.0 * 0.1`), cohesion (`0.8 * 0.01`), mouse repulsion (`200px`, `influence * 0.5`).
  - Gesture state machine: `grab` (`popV += 0.25`, 6 sparks, `trail.clear()`), `drag` (move + velocity scaled to `16.67ms`), `fling` (velocity clamped `[-12, 12]`, sparks if `speed > 2`), `touch` / `swirl` (1 spark when `moveDist > 2`), `ripple` (quick tap `< 280ms` & `<= 14px`, `maxRadius: 180`, 10 sparks), `singularity_start` (hold `>= 280ms` & `<= 14px`, `pull = min(2.5, 400/(dist+50))`), `supernova` (release from singularity, `dist < 360`, `blast <= 14`, `maxRadius: 280`, 24 sparks).

### Performance & Mobile Gesture Engineering
1. **Zero-Allocation Neighbor Visitor (`forEachNeighbor`):**
   - Replace `getNeighboringParticles` (`WelcomeAnimation.js:149-165`) with:
     ```js
     forEachNeighbor(particle, visitor) {
       const gx = Math.floor(particle.x / this.partitionCellSize);
       const gy = Math.floor(particle.y / this.partitionCellSize);
       for (let dx = -1; dx <= 1; dx++) {
         for (let dy = -1; dy <= 1; dy++) {
           const cell = this.spatialGrid.get(`${gx + dx},${gy + dy}`);
           if (!cell) continue;
           for (let k = 0; k < cell.length; k++) {
             const other = cell[k];
             if (other !== particle) visitor(other);
           }
         }
       }
     }
     ```
   - Use `forEachNeighbor` in both `applyFlockingBehavior` and `drawConnections`.
2. **Deduplicated, Capped Constellation Lines (`drawConnections`):**
   - Assign each sprite an integer `id` (`0..149`).
   - Allocate `this.connectionCounts = new Uint8Array(SPRITE_COUNT)` once; `.fill(0)` at the start of `drawConnections`.
   - In `forEachNeighbor(p1, (p2) => ...)`: skip if `p1.id >= p2.id` (deduplicates every pair), skip if `this.connectionCounts[p1.id] >= 4` or `this.connectionCounts[p2.id] >= 4`, check `distSq < maxDistSq`, increment both counts, and stroke with `alpha * 0.34 * (1 - distSq / maxDistSq)`.
3. **Dynamic Grab Hit-Radius (`computeHitRadius`):**
   - Replace fixed `hitRadius = 36` (`WelcomeAnimation.js:554`) with:
     ```js
     computeHitRadius() {
       const area = Math.max(1, this.width * this.height);
       return Math.max(14, Math.min(24, Math.sqrt(area / (SPRITE_COUNT * 18))));
     }
     ```
   - Expose `hitTestSprite(x, y)` using `computeHitRadius()`.
4. **Reduced Motion & Lifecycle Control:**
   - Respect `prefers-reduced-motion: reduce` and TeacherEvan's `#btnMotion` toggle (`setReducedMotion(bool)`).
   - Expose `pause()` / `resume()` so Page 0 doesn't burn CPU/GPU while Page 1 is hidden, and `getSnapshot()` returning `{ spriteCount: this.particles.length, grabbed: this.grabbedSprites.size, ripples: this.ripples.length, activePointers: this.activePointers.size, hitRadius: this.computeHitRadius() }` for Playwright verification.

### Verification Gate (Task 2)
- Assert `snapshot.spriteCount === 150`.
- Assert `computeHitRadius()` returns `14..16` on `390×844` mobile and `24` on `1200×800` desktop.
- Assert all 150 sprite coordinates remain finite (`Number.isFinite`) under simulated grab/drag/fling, tap ripple, and 300ms hold singularity/supernova.

---

## Task 3: Port Procedural Pentatonic Soundscape (`docs/js/ambient-soundscape.js`)

**Goal:** Port `ShapeKeeper/src/audio/AmbientSoundscape.js` as `window.TeacherEvan.AmbientSoundscape`, preserving the pentatonic FM chime engine, 4-oscillator drone, stereo panning, and iOS Safari synchronous unlock.

### Implementation Details
1. Port constants verbatim from `ShapeKeeper/src/audio/AmbientSoundscape.js:15-78`:
   - `PENTATONIC_SCALE`: 10 frequencies (`220.0` A3 through `739.99` F#5).
   - `CHIME_PROFILES`: `grab`, `fling`, `ripple`, `firework`, `sparkle`, `touch`, `singularity`, `supernova`.
   - `CHIME_BUS_LEVEL = 0.6`, `GLISSANDO_GAP_MS = 80`, `SUSPEND_RETRY_MS = 500`, `maxMasterVolume = 0.22`, `maxChimes = 8`.
2. Port `setupDrone()` (`AmbientSoundscape.js:126-205`): `masterGain` (`0.0001`), separate `chimeBus` (`0.6` -> `DynamicsCompressorNode` limiter -> `destination`), lowpass `filter` (`450Hz`, `Q = 2.5`) -> `droneGain` (`0.35`) -> `masterGain`, `delayNode` (`0.36s`, feedback `0.3`, lowpass `1600Hz`), `lfo` (`0.07Hz`, `±120Hz`), and 4 detuned oscillators (`[110.0, 164.81, 220.0, 246.94]`).
3. **Synchronous Web Audio Unlock (`ensureAudioContext`):**
   - Port `AmbientSoundscape.js:104-124`: create `AudioContext || webkitAudioContext` and call `this.ctx.resume().catch(() => {})` synchronously when `this.ctx.state !== 'running'` (covers both `'suspended'` and iOS `'interrupted'`).
   - Also expose `unlockFromGesture()` so `HomePager` CTA clicks / swipes to Page 1 can synchronously unlock audio on the user gesture.
4. **Toggle & Visibility Coupling:**
   - Wire TeacherEvan's `#btnSound` state (`setEnabled(bool)`) and `document` `visibilitychange` (`fadeOut(0.3)` when hidden).

### Verification Gate (Task 3)
- Verify `AmbientSoundscape` instantiates cleanly in headless Chromium without throwing when `AudioContext` is suspended, and `setEnabled(false)` silences output without errors.

---

## Task 4: Port Multi-Modal `HomePager` (`docs/js/home-pager.js`) & Build Dual-Engine `docs/index.html`

**Goal:** Implement the Dark Academia Profile Hub (Page 0) + 150-Sprite Playground (Page 1) in `docs/index.html` with `HomePager` swipe/click/keyboard navigation, return affordances, and PickaBoo v5.0 coexistence.

### 1. `docs/js/home-pager.js` (from `ShapeKeeper/src/ui/home/HomePager.js:12-232`)
- Port `resolveSwipe({ dx, dy, dtMs, currentPosition, width })`: `absDx >= 1.4 * absDy`, `distanceRatio > 0.2 || velocity > 0.45`, clamped to `[0, 1]` (2-page model: `0 = Profile Hub`, `1 = 150-Sprite Playground`).
- Port `DRAG_DEAD_ZONE_PX = 8`, `RUBBER_BAND_FACTOR = 0.35`, `applyRubberBand(offsetPx, width)`.
- Port `HomePager` class:
  - `handlePointerDown`: aborts on `button`, `a`, `input`, `[data-no-swipe]`, or when `position === 1 && isSpriteTouchedFn(e.clientX, e.clientY)` returns `true` (on Page 0, swiping left is never blocked by background sprites).
  - `handlePointerMove`: axis-locks after `DRAG_DEAD_ZONE_PX`, updates `pagerTrack.style.transform = translateX(${totalOffset}px)`.
  - `handlePointerUp` / `pointercancel`: resolves swipe -> `goTo(newPos, true)`.
  - `handleKeyDown`: `ArrowRight` -> `goTo(1)`, `ArrowLeft` / `Escape` -> `goTo(0)` (ignoring `INPUT`/`TEXTAREA`).
  - `updateLayerTransform`: `transform 380ms cubic-bezier(0.16, 1, 0.3, 1)`, `translateX(${-position * 100}vw)`, toggles `inert` and `aria-hidden` on `#profileHubPage` (`position !== 0`) and `#spritePlaygroundPage` (`position !== 1`).

### 2. `docs/index.html` Layout & PickaBoo Coexistence
- **Single-file invariants (`tests/repo.test.js:125-132`):**
  - Keep `<meta name="viewport" content="width=device-width, initial-scale=1.0">` (NO `user-scalable=no`).
  - Keep `:focus-visible` gold outline, `@media (prefers-reduced-motion: reduce)`, `aria-pressed` on toggles, `role="img"` on canvases, and `pointerleave` stale-pointer cleanup.
  - Update version strings to `v5.0` (`<title>`, `<h1>`, `const VERSION = '5.0'`).
- **Two-Page Track (`#homePagerTrack.home-pager-track` inside `#mainViewport`):**
  - **Page 0 (`#profileHubPage`, `0vw`):**
    - Preserves PickaBoo Canvas `#c` (`role="img"`, `aria-label="..."`, `z-index: 0`) and Dark Academia CSS variables (`--bg: #0e0c16`, `--surface: #1a1630`, `--border: #3e3458`, `--gold: #d4af37`, `--crimson: #b91c1c`, `--indigo: #6d28d9`, `--parchment: #f5e6b4`, `--muted: #8b8070`, `--sage: #2d6a4f`).
    - Dark Academia Profile Hub card (`.profile-hub-card`, `pointer-events: none` container with `pointer-events: auto` buttons/links): TeacherEvan title, tagline (*"I build things that scale, things that teach, and things that explode."*), GitHub profile link (`https://github.com/TeacherEvan`), and primary CTA button **`#btnExploreSprites`** (*"✨ 150 Sprites Playground →"*).
    - Preserves PickaBoo HUD (`#cnt`, `#comboDisplay`, `#btnSpawn`, `#btnChain`, `#btnSandbox`, `#btnSound`, `#btnMotion`, `#telemetry` drawer) and `window.__pickaboo` contract (`version: '5.0'`, `constants`, `snapshot()`).
  - **Page 1 (`#spritePlaygroundPage`, `100vw`):**
    - Full-screen `<canvas id="spriteCanvas" role="img" aria-label="150 interactive colorful sprites playground"></canvas>` (`touch-action: none`).
    - Subtle Dark Academia floating hint pill (`.playground-hint`: *"Drag · Fling · Tap for ripples · Hold for supernova"*).
- **Persistent Navigation Chrome (`z-index: 20`, `pointer-events: auto`):**
  - `#sideScreenReturnBtn.side-screen-return-btn[hidden]` (`← Profile`, `aria-label="Return to Profile Hub"`), shown when `position === 1`, calls `homePager.goTo(0)`.
  - `#homePagerDots.home-pager-dots` with `.pager-dot[data-page="0"]` and `.pager-dot[data-page="1"]`.
- **Mode Synchronization (`onPageChange(pos)`):**
  - `pos === 0`: `spritePlayground.pause()`, `soundscape.fadeOut(0.4)`, `pickaboo.resume()`.
  - `pos === 1`: `pickaboo.pause()`, `spritePlayground.resize()`, `spritePlayground.resume()`, `soundscape.ensureAudioContext()` (on gesture).
  - Expose `window.__pager` (`{ getPosition, goTo }`) and `window.__sprites` (`{ snapshot }`) alongside `window.__pickaboo` for deterministic Playwright testing.

### 3. Extract PickaBoo Engine to `docs/js/pickaboo-engine.js`
- Move the inline PickaBoo script from `docs/index.html:196-1007` into `docs/js/pickaboo-engine.js` (classic IIFE), adding `pause()` / `resume()` methods and keeping `window.__pickaboo` identical except `version: '5.0'`.
- **Global Test-Hook Compatibility:** `tests/engine.test.js:91-99, 188-198, 228-230, 252` accesses top-level `sprites`, `pointers`, `particles`, `MAX_PARTICLES`, and `sandboxMode` directly inside `page.evaluate()`. Because wrapping `pickaboo-engine.js` in an IIFE would otherwise hide those lexical bindings and throw `ReferenceError`, `pickaboo-engine.js` must expose `MAX_PARTICLES` and live getters for `sprites`, `pointers`, `particles`, and `sandboxMode` on `window` (via `Object.defineProperties(window, ...)`) so all 5 existing `engine.test.js` tests continue to pass unmodified.

### Verification Gate (Task 4)
- **Transform Gate:** Click `#btnExploreSprites` (or swipe left on `#mainViewport` from `x=320` to `x=80` on `390×844`):
  - `getComputedStyle(document.getElementById('homePagerTrack')).transform` resolves to `matrix(1, 0, 0, 1, -width, 0)` (after 380ms transition).
  - `#profileHubPage` has `aria-hidden="true"` and `inert`; `#spritePlaygroundPage` has `aria-hidden="false"` and not `inert`.
  - `#sideScreenReturnBtn` is visible (`hidden === false`); clicking it returns `transform` to `matrix(1, 0, 0, 1, 0, 0)`.
- **Visual Gate:** Zero `pageerror` or `console.error` events; all PickaBoo HUD controls (`#btnSpawn`, `#btnChain`, `#btnSandbox`, `#btnSound`, `#btnMotion`) work on Page 0.

---

## Task 5: Update Banner Pipeline, `README.md`, `docs/ARCHITECTURE.md`, and Version Sync

**Goal:** Update TeacherEvan's documentation, GitHub frontpage `README.md`, and animated banner pipeline to reflect `v5.0` and the swipe-left 150-sprite playground.

### Exact File Updates
1. **`package.json`**: Bump `"version": "4.1.0"` -> `"version": "5.0.0"`.
2. **`README.md`**:
   - Update hero `alt="PickaBoo & 150-Sprite Engine v5.0"` (`README.md:4`) and footer `PickaBoo & 150-Sprite Engine v5.0 — Dark Academia Edition` (`README.md:129`).
   - Add a **Swipe-Left 150-Sprite Playground** section/feature bullets documenting: 150-sprite boids & constellation lines, grab/fling/ripple/supernova gestures, and procedural pentatonic `AmbientSoundscape` alongside PickaBoo Mode.
   - Keep all local links (`assets/pickaboo-loop.gif`, `assets/pickaboo-banner.svg`, `docs/index.html`, `docs/ARCHITECTURE.md`, `tests/`, `scripts/capture_banner.js`) resolving.
3. **`scripts/banner.html` & `assets/pickaboo-loop.gif`**:
   - Update `scripts/banner.html:432` to `PICKABOO & SPRITES  v5.0`.
   - Extend `window.__renderFrame(t)` (`scripts/banner.html:658-676`, `900×300`, `DURATION = 6.00`) to show a brief swipe-left constellation burst of colorful sprites transitioning into the PickaBoo bang.
   - Run `npm run build:gif` (`node scripts/capture_banner.js`) to regenerate `assets/pickaboo-loop.gif`.
4. **`assets/pickaboo-banner.svg`**:
   - Update `v4.1` -> `v5.0`, preserving `@keyframes`, `PICKABOO ENGINE`, and `<svg` root (`tests/repo.test.js:101-106`).
5. **`docs/ARCHITECTURE.md`**:
   - Update header to `v5.0`, update single-source-of-truth note to list `docs/index.html` + `docs/js/*.js` classic IIFE modules, and add Section 7 documenting:
     - `HomePager` 2-page swipe state machine (`translateX(-100vw)`).
     - `SpritePlayground` 150-sprite zero-allocation spatial grid, `p1.id < p2.id` deduplicated constellation lines (`MAX_CONNECTIONS_PER_SPRITE = 4`), and density-scaled `hitRadius`.
     - `AmbientSoundscape` pentatonic FM chimes & synchronous iOS `AudioContext.resume()`.

### Verification Gate (Task 5)
- Run `npm run build:gif` and verify `inspectGif('assets/pickaboo-loop.gif')` reports `width === 800`, `150 < height < 400`, `frames >= 100`, `loops === true`, `bytes < 5 * 1024 * 1024`.

---

## Task 6: Update `tests/repo.test.js` & `tests/engine.test.js` and Run Full Suite

**Goal:** Update version-sync assertions and add comprehensive Playwright tests for the swipe-left 150-sprite playground without breaking any existing PickaBoo invariants.

### 1. `tests/repo.test.js` Updates
- Line 67: Update `assert.equal(pkg.version, '4.1.0');` -> `assert.equal(pkg.version, '5.0.0');`.
- Line 77: Expand stale-tag regex `!/v3\.0|v4\.0/` -> `!/v3\.0|v4\.0|v4\.1/` across `docs/index.html`, `scripts/banner.html`, `assets/pickaboo-banner.svg`, `README.md`, `docs/ARCHITECTURE.md`.
- Add `docs/js/sprite-palette.js`, `docs/js/sprite-trail.js`, `docs/js/sprite-sparks.js`, `docs/js/sprite-engine.js`, `docs/js/ambient-soundscape.js`, `docs/js/home-pager.js`, `docs/js/pickaboo-engine.js` to `required` files (`repo.test.js:27-38`), and assert none of them contain ES module `import `/`export ` syntax (preserving `file://` compatibility).
- Lines 125-132 (`engine ships the accessibility affordances it claims`): Update `repo.test.js:126` so it checks `docs/index.html` for `!user-scalable=no`, `aria-pressed`, `role="img"`, and `prefers-reduced-motion`, and checks the combined bundle (`docs/index.html` + `docs/js/*.js`) for `pointerleave` and `prefers-reduced-motion` (since moving PickaBoo's JS to `docs/js/pickaboo-engine.js` moves `pointerleave` out of `docs/index.html`).
- Keep `assert.deepEqual(htmlFiles, ['docs/index.html'])` (`repo.test.js:46`) untouched.

### 2. `tests/engine.test.js` Updates
- Update `version === '4.1'` assertion (`engine.test.js:68`) to `'5.0'`.
- Keep all existing PickaBoo tests (hover countdown, `triggerCountdown(true)`, 12 rapid pointer moves, `pointerleave`/`mouseout` cleanup, 30fps vs 120fps `rAF` parity, `MAX_PARTICLES` ceiling, HUD toggles `#btnSandbox`/`#btnMotion`/`#btnSound`).
- Add new Playwright tests:
  1. **Swipe-left opens 150-sprite playground:** On `390×844` mobile viewport, drag from `(330, 420)` to `(70, 420)` over 120ms -> assert `window.__pager.getPosition() === 1`, `window.__sprites.snapshot().spriteCount === 150`, `#sideScreenReturnBtn` is visible, and `#profileHubPage` has `inert` + `aria-hidden="true"`.
  2. **Multi-modal navigation & return:** Click `#sideScreenReturnBtn` -> `position === 0`; press `ArrowRight` -> `position === 1`; press `Escape` -> `position === 0`; click `.pager-dot[data-page="1"]` -> `position === 1`.
  3. **Sprite gestures on Page 1:** Tap creates ripple (`ripples >= 1`), hold `320ms` + release triggers supernova, grab/drag/fling keeps all 150 sprite coordinates finite.

### Final Verification Gate (Task 6)
- Run `npm test` (`node --test --test-timeout=120000 tests/`) in `/home/leandi-duplessis/github/workspaces/TeacherEvan` — **100% pass** (0 skipped in CI, 0 `pageerror`s, 0 `console.error`s).
