# ShapeKeeper Visual Redesign Plan — 2026-12-08

## Executive Summary

A comprehensive visual polish building on the existing sophisticated cosmic identity (OKLCH tokens, nebula substrates, full-spectrum sprite palette, 3-tier button hierarchy). Focus: atmospheric depth, tier-based progression clarity, micro-interaction delight, and smooth screen choreography — without changing DOM structure or breaking existing contracts.

---

## Current Architecture Assessment

### Strengths (preserve)
- **Token system**: OKLCH perceptual uniformity with dark/light themes
- **Nebula substrates**: Radial gradients only — no grid lines (product owner mandate)
- **Sprite palette**: 9 hue families × 2 themes, HSL ≥ 60%, WCAG 1.4.11 ≥ 3:1
- **Button hierarchy**: Primary (gold), Secondary (glass), Ghost (smoked) — all accessible
- **Typography**: Space Grotesk/Oxanium/Space Mono editorial stack
- **Brand plate**: 16:9 promo art with wordmark split (SHAPE/KEEPER)
- **Levels grid**: Tier headers with accent colors, mine chips, current/100 highlights
- **Welcome animation**: Boids flocking, spatial partitioning, trails, ripples, sparks, fireworks easter egg
- **Responsive**: Desktop grid, mobile stack, landscape compaction, reduced-motion

### Opportunities (enhance)
1. **Main Menu**: Deeper atmospheric layering, editorial CTA rail, sprite playground discovery
2. **Levels Screen**: Chapter progression narrative, tier unlock animations, better state affordances
3. **Welcome Animation**: Pressure-sensitive trails, magnetic snap on grab, aurora shimmer
4. **Screen Transitions**: Shared-element morph, fade-through nebula, stagger-reveal
5. **Game Screen**: Subtle parallax nebula, score pulse, turn indicator choreography
6. **Micro-interactions**: Ripple on tap, magnetic hover, focus rings, loading skeletons

---

## Phase 1: Main Menu — Atmospheric Depth & Editorial Hierarchy

### 1.1 Nebula Layering Enhancement (`styles/menu-redesign.css`)
- Add third nebula layer at viewport center with slow parallax on mouse move
- Introduce subtle vignette at edges for focus
- Animate nebula opacity on theme toggle (cross-fade 800ms)

### 1.2 Brand Plate Refinement
- Add subtle inner glow on hover (radial, accent-primary)
- Introduce "press" state with scale(0.995) + shadow collapse
- Maintain exact-label contract: no pseudo-content on buttons

### 1.3 CTA Rail — Editorial Two-Column (Desktop) / Stacked (Mobile)
- Left: Brand plate + wordmark + credit
- Right: Glassmorphism card containing CTA buttons
- Card: backdrop-filter blur(16px), border var(--border-default), shadow-elevated
- Directional cue: CSS arrow (no pseudo-text) on primary buttons
- Tertiary "LOCAL PLAY" as ghost button below card

### 1.4 Sprite Playground Side Screens (HomePager)
- Left/right swipe reveals playground with sprite tally
- Hint bar: "◀ Swipe for Sprite Playground ▶" (mono, tertiary)
- Pager dots: 3 dots, active = accent-primary, inactive = border-subtle
- Return button: "✦ Return to Menu ✦" appears on side screens

### 1.5 Theme Toggle
- Pinned to viewport corner (safe-area aware)
- Icon transitions: 🌙 ↔️ ☀️ with 200ms rotate+scale
- Announces theme change to live region

---

## Phase 2: Levels Screen — Tier-Based Progression Narrative

### 2.1 Chapter Rails (Tier Headers)
- Counter-increment chapter number (01–05)
- Accent color per tier: 1/5=gold, 2=blue, 3=emerald, 4=violet, 5=gold
- Header badge: pill with chapter number, accent bg + border
- Divider line: gradient from accent to transparent

### 2.2 Level Cards — Mission Card Design
- Min-height 88px, radius 16px, shadow-card + specular-top
- States:
  - **Locked (free tier)**: Border border-default, icon 🔒, disabled
  - **Locked (paid tier)**: Border accent-warning, icon 🔒, opens unlock gate
  - **Unlocked**: Border transparent, icon ▶, hover → tier-accent border + glow
  - **Current**: Accent-secondary radial glow top, left accent bar (4px), pulse animation
  - **Completed**: Gold gradient bg, border gold, icon ★ with glow
  - **Has Mines**: Border accent-danger 0.38, mine chip (💣 N) in grid label
  - **Level 100**: Full-width on ≥520px, dual radial gradients (gold + blue), ★ badge

### 2.3 Grid Layout
- `repeat(auto-fill, minmax(112px, 1fr))` — responsive columns
- Gap 10px, max-height clamp(320px, 58vh, 600px) with fade mask
- Custom scrollbar: accent-primary thumb, thin width

### 2.4 Status Banner (Top)
- Three chips: Sprites Collected, Turn Timer, Progress
- Chips: surface-layer-1, border-default, specular-top, shadow-card
- Tabular numerals, icons (✨ ⏱️)

### 2.5 Unlock CTA (Below Grid When Paywall Active)
- Glassmorphism card, same as main menu CTA rail
- Copy: "Levels 1–19 are free. One payment opens levels 20–100."
- Button: Primary, opens UnlockGate

---

## Phase 3: Welcome Animation — Sophisticated Particle Behaviors

### 3.1 Pressure-Sensitive Trails
- Trail opacity scales with particle speed (slow = faint, fast = vivid)
- Trail width tapers from head to tail (1.4px → 0.4px)
- Color shifts toward accent-primary at high velocity

### 3.2 Magnetic Snap on Grab
- When pointer grabs sprite: nearby particles (≤120px) gently pulled toward cursor
- Spring force: 0.15 × (1 - dist/120), max 0.8px/frame
- Release: flung with preserved velocity + pop spring

### 3.3 Aurora Shimmer (Background Canvas)
- Subtle horizontal bands (3–5) drifting at 0.02px/frame
- Opacity 0.03–0.08, hue shifts through palette
- Respects reduced-motion (static)

### 3.4 Singularity Enhancement
- Hold 280ms on empty space → singularity forms
- Particles within 360px spiral inward (tangential + radial)
- Release → supernova: 24 sparks, ripple 280px, all particles blast outward
- Sound: descending tone + whoosh (via AmbientSoundscape)

### 3.5 Fireworks Easter Egg (Level 100)
- Each sprite has lifecycle: alive → charging → burst → fade
- Burst: 12–18 sparks in sprite's hue, gravity, fade
- Manager pools bursts, max 8 concurrent

### 3.6 Performance
- Fixed 60Hz physics (PHYSICS_STEP_MS = 16.67ms)
- Spatial partitioning (140px cells) for O(n) neighbor queries
- Trail capacity 48 points, segment split at 160px (no cross-canvas lines)

---

## Phase 4: Screen Transitions — Shared-Element Choreography

### 4.1 Transition System (`src/ui/ScreenTransition.js` + CSS)
- `showScreen(targetId, { fromElement, toElement })` API
- Shared elements (brand plate, wordmark, CTA rail) morph via FLIP
- Nebula cross-fade: outgoing fades 200ms, incoming fades 300ms (staggered)
- Stagger-reveal: children animate in with 60ms delay each

### 4.2 Main Menu ↔ Levels
- Brand plate: scale + translate to levels header position
- Wordmark: "LET'S GO!" text morph (same element, content swap)
- CTA rail: glass card slides up → becomes status banner
- Sprites: welcomeAnimation.syncWithLevelsProgress() continues seamlessly

### 4.3 Main Menu ↔ Game
- Welcome canvas → gameBackgroundCanvas (same instance, dimmed)
- Sprites fade to 30% opacity, continue flocking (isDimmed = true)
- Game header: slide down from top
- Footer: slide up from bottom

### 4.4 Levels ↔ Game
- Level button pressed → ripple → shared-element morph to game header
- Grid scrolls to center target button before transition

### 4.5 Reduced Motion
- All transitions disabled (instant swap)
- prefers-reduced-motion media query respected

---

## Phase 5: Game Screen — Subtle Atmospheric Polish

### 5.1 Parallax Nebula Background
- gameBackgroundCanvas: same nebula as menu, slower parallax (0.3× mouse)
- Dimmed sprites continue flocking (opacity 0.3, no trails)
- Respects prefers-reduced-motion (static)

### 5.2 Score Pulse Animation
- On score change: number scales 1.15×, color flashes tier-accent, 200ms ease-out
- Uses `transform: scale()` + `color` transition, no layout thrash

### 5.3 Turn Indicator Choreography
- Active player: pulse glow (accent-primary/secondary), 2s period
- Timer ring: conic-gradient progress, color shifts warning→danger at 20%
- AI thinking: subtle dot pulse in footer

### 5.4 Mine Counter
- Chip: 💣 N hidden, accent-danger bg, pulse when mine triggered
- Triggered mine: box shows 💣 ×0.2, particle burst in mine color

---

## Phase 6: Micro-Interactions & Accessibility

### 6.1 Button Ripple (CSS)
- `::before` radial gradient expanding from tap point
- 300ms, opacity 0.3 → 0, respects reduced-motion

### 6.2 Focus Rings
- All interactive: 3px solid accent-primary, offset 2px
- High contrast mode: ButtonText border

### 6.3 Loading Skeletons
- Game startup: canvas skeleton with shimmer (gradient sweep)
- Levels grid: card skeletons until data hydrated
- Lobby: player list skeletons

### 6.4 Touch Feedback
- Active state: scale(0.985) + shadow collapse
- Long press (500ms): haptic vibration (navigator.vibrate) if available

### 6.5 Live Regions
- Screen changes announced to `appLiveRegion`
- Score changes, turn changes, mine triggers announced
- Polite for progress, assertive for game over

---

## Implementation Order (Commits)

| Commit | Scope | Files | Gate |
|--------|-------|-------|------|
| C1 | Tokens & nebula enhancements | `styles/cosmic-identity.css`, `styles/menu-redesign.css` | lint, typecheck, test |
| C2 | Main menu layout & CTA rail | `styles/menu-redesign.css`, `index.html` (structure only) | lint, typecheck, test |
| C3 | Levels screen cards & grid | `styles/menu-redesign.css`, `src/ui/LevelsScreen.js` | lint, typecheck, test |
| C4 | Welcome animation enhancements | `src/ui/WelcomeAnimation.js`, `src/ui/sprite-trail.js`, `src/ui/sprite-sparks.js` | lint, typecheck, test |
| C5 | Screen transition system | `src/ui/ScreenTransition.js`, `styles/menu-redesign.css` | lint, typecheck, test |
| C6 | Game screen polish | `styles/game.css`, `src/ui/GameControlsPanel.js` | lint, typecheck, test |
| C7 | Micro-interactions & a11y | `styles/interactions.css`, `styles/base.css` | lint, typecheck, test |

---

## Quality Gates (Per Commit)

```bash
npm run lint                       # eslint .
npx convex typecheck               # tsc --noEmit on convex/
npx vitest run                     # all *.test.js + *.spec.js
npm run build                      # config.js injection
npm run test:e2e:smoke             # Playwright smoke (chromium)
```

---

## Risk Mitigation

| Risk | Mitigation |
|------|------------|
| CSP blocks inline styles | All styles in external CSS; no `style=` attributes added |
| Animation performance on low-end | `will-change` only on transforming elements; reduced-motion disables all |
| Theme toggle flash | Cross-fade nebula (800ms) + token swap synchronous |
| Sprite count >300 perf | Cap enforced in `getVisibleSpriteCount()` (min 1, max 300) |
| E2E flakiness | Deterministic selectors (`data-testid`), no timing assertions |

---

## Deliverables

1. **Updated CSS**: `cosmic-identity.css`, `menu-redesign.css`, `game.css`, `interactions.css`
2. **Updated JS**: `WelcomeAnimation.js`, `LevelsScreen.js`, `ScreenTransition.js`, `GameControlsPanel.js`
3. **Plan doc**: This file (`docs/plans/2026-12-08-visual-redesign-plan.md`)
4. **Evidence**: Test runs, lint passes, typecheck passes, smoke test video

---

## Success Criteria

- All 115 test files pass (871 tests)
- Lint clean (0 errors, 0 warnings)
- Convex typecheck clean
- Build succeeds
- Playwright smoke passes
- No regression in: passcode format, mine policy, level progression, licence flow
- Visual: deeper atmosphere, clearer progression, smoother choreography, delightful micro-interactions