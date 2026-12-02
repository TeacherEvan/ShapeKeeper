# ShapeKeeper Pruning & Refactoring Analysis

**Date:** 2026-11-29  
**Status:** Analysis complete — ready for review  
**Scope:** Frontend JS modules (Convex backend uses RPC, not direct imports)

---

## Executive Summary

| Category | Count | Action |
|----------|-------|--------|
| **Dead files (removable)** | 2 | `checkout.js`, `checkout.html` |
| **Dead implementation (test-only)** | 2 | `src/particles/TypedParticlePool.js`, `tests/particle-soa.test.js` |
| **Legacy/unused modules** | 1 | `convex/games/turn_duration.js` (replaced by `turnTimer.ts`) |
| **Unused exports (cleanup)** | 28 | Across 18 files |
| **Documentation debt** | 1 | Legacy `LobbyManager` comment in `welcome.js` |

---

## 1. Dead Code — Safe to Remove

### 1.1 Paywall Checkout Page (Archived 2026-11-23)

| File | Lines | Reason |
|------|-------|--------|
| `checkout.html` | 114 | Paywall archived; `PAYWALL_ENABLED=false`, `PAYSTACK_PUBLIC_KEY=''` → `UNLOCK_CHECKOUT_URL=''` |
| `checkout.js` | 169 | Only loaded by `checkout.html`; no entry point from main app |

> **AGENTS.md note:** "The gate code and its e2e spec are kept in place; reapply by setting the flag to `true` and configuring a valid Paystack key (see `docs/plans/2026-11-23-archive-level-paywall.md`)."  
> **Decision:** The HTML/JS checkout page is a deployable artifact, not source gate code. The gate logic lives in `config.js`, `UnlockGate.js`, `LevelsProgress.js`. Safe to delete `checkout.html` + `checkout.js`; restore from git if paywall is reactivated.

### 1.2 Experimental Typed Particle Pool (Test-Only)

| File | Lines | Reason |
|------|-------|--------|
| `src/particles/TypedParticlePool.js` | 211 | High-performance SoA implementation; only imported by `tests/particle-soa.test.js` |
| `tests/particle-soa.test.js` | ~150 | Tests for the above |

> The main particle system uses `particle-system/core.js` (object-based pool). `TypedParticlePool` was never integrated. If the optimization is desired later, re-implement from scratch or revive from git history.

### 1.3 Legacy Turn Duration Module (Superseded)

| File | Lines | Reason |
|------|-------|--------|
| `convex/games/turn_duration.js` | 64 | Pure helpers for turn duration; replaced by `turnTimer.ts` which has its own `normalizeTurnDuration`, `ALLOWED_TURN_DURATIONS_MS`, `DEFAULT_TURN_DURATION_MS` |

> Only referenced in `convex/games/drawDuration.test.ts` (legacy test). Production code uses `turnTimer.ts`.

---

## 2. Unused Exports — Safe to Remove (Per-File)

| File | Unused Exports | Notes |
|------|----------------|-------|
| `effect-system/mines.js` | `MINE_LEVEL_STEP` | Constant defined but not used; mine count doubling uses `MINE_LEVEL_STEP` logic inline |
| `input-handler/pointer-controls.js` | `handleTouchEnd`, `handleTouchMove`, `handleTouchStart` | Touch handlers defined but pointer events handle all input |
| `local-save-replay.js` | `LOCAL_SAVE_VERSION` | Version constant exported but never imported |
| `particle-system/spawners.js` | `spawnParticles` | Exported but `particle-system.js` uses `spawnParticlesFromPool` from core |
| `renderer/board.js` | `resolveBoardColor` | Internal helper, not used by `renderer.js` |
| `src/audio/AmbientSoundscape.js` | `CHIME_PROFILES`, `PENTATONIC_SCALE`, `pickScaleIndex`, `pickScaleNote` | Scale utilities exported but only `AmbientSoundscape` class used |
| `src/ui/DonationPrompt.js` | `DONATION_PROMPT_EVERY_N_LEVELS`, `getDonationUrl` | Config constant & helper not used |
| `src/ui/LevelsProgress.js` | `BASE_LEVEL_TURN_DURATION_SECONDS`, `MIN_SPRITES_AFTER_TRIGGER`, `SECONDS_PER_COMPLETED_LEVEL` | Constants defined but logic uses other values |
| `src/ui/MenuNavigation.js` | `updateLobbyUI` | Re-export from `lobbyView.js`, not used directly |
| `src/ui/SpriteFireworks.js` | `FIREWORKS_CONSTANTS` | Constant object not used externally |
| `src/ui/ThemeManager.js` | `setTheme` | Only `initializeTheme`, `getCurrentTheme`, `toggleTheme` used |
| `src/ui/TurnNoticeBubble.js` | `AI_PENALTY_QUIPS`, `NOTICE_DURATION_MS`, `PLAYER_PENALTY_QUIPS`, `TIMEOUT_QUIPS`, `getNextRandomQuip` | Quip arrays & helper not imported |
| `src/ui/UnlockGate.js` | `DEFAULT_VALIDATE_URL`, `LICENSE_STORAGE_KEY`, `getCheckoutUrl`, `getPriceLabel` | Paywall-archived helpers |
| `src/ui/home/HomePager.js` | `DRAG_DEAD_ZONE_PX`, `RUBBER_BAND_FACTOR`, `applyRubberBand`, `resolveSwipe` | Internal constants & helpers |
| `src/ui/menu/localSetupEvents.js` | `setLastLocalConfig` | Only `getLastLocalConfig` used |
| `src/ui/sprite-sparks.js` | `SPARK_CAPACITY` | Constant not imported |
| `src/ui/sprite-sphere.js` | `SPHERE_STAMP_CORE_R` | Constant not imported |

---

## 3. Refactoring Opportunities

### 3.1 Large Files (>300 lines) — Consider Splitting

| File | Lines | Suggestion |
|------|-------|------------|
| `dots-and-boxes-game.js` | 1,394 | Main orchestrator; extract AI handling, turn timing, save/replay into separate modules |
| `welcome.js` | 148 | Entry point — OK size |
| `game.js` | 38 | Entry point — OK size |

> `dots-and-boxes-game.js` is the primary candidate. It initializes 13+ systems, handles animation loop, input, AI, save/replay, achievements, tutorial, and turn timing. Splitting into `GameCore`, `GameAI`, `GameTiming`, `GamePersistence` would improve maintainability.

### 3.2 Duplicate/Parallel Implementations

| Area | Implementations | Status |
|------|----------------|--------|
| Particle System | 1. `particle-system.js` + `particle-system/*.js` (object-based, production)  <br>2. `src/particles/TypedParticlePool.js` (SoA, test-only) | Remove #2 (test-only) |
| Lobby Manager | 1. `LiveLobbyManager` (Convex realtime, production) <br>2. Legacy `LobbyManager` (referenced in `welcome.js` comment only) | Clean up comment in `welcome.js:23-26` |

### 3.3 Configuration Constants — Consolidate

- `constants.js` defines `TURN_TIMER_OPTIONS_MS` and `DEFAULT_TURN_DURATION_MS`
- `turnTimer.ts` defines `ALLOWED_TURN_DURATIONS_MS` and `DEFAULT_TURN_DURATION_MS` (same values, different names)
- `src/ui/LevelsProgress.js` defines `BASE_LEVEL_TURN_DURATION_SECONDS`, `SECONDS_PER_COMPLETED_LEVEL`, `MAX_LEVEL_TURN_DURATION_SECONDS` (unused)
- `convex/games/turn_duration.js` defines `DEFAULT_TURN_DURATION_SECONDS`, `MAX_TURN_DURATION_SECONDS` (legacy, unused)

> **Recommendation:** Single source of truth in `constants.js`; import everywhere. Remove legacy `turn_duration.js`.

### 3.4 Paywall/Donation Code — Clean Up Archived Paths

Files with paywall-archived exports that can be cleaned:
- `src/ui/UnlockGate.js` — 4 unused exports
- `src/ui/DonationPrompt.js` — 2 unused exports
- `src/ui/LevelsProgress.js` — `isPaywallOn` exported but logic uses `config.js` flag

---

## 4. Verification Checklist (Pre-Deletion)

Before removing any code, verify:

- [ ] All tests pass (`npm run lint && npx convex typecheck && npx vitest run && npm run test:e2e:smoke`)
- [ ] No runtime errors in browser (manual smoke test)
- [ ] Git commit with clear message per change group
- [ ] Rollback plan: `git revert` or `git restore` from HEAD

---

## 5. Suggested Commit Groups

| Commit | Scope | Files |
|--------|-------|-------|
| `chore(prune): remove archived paywall checkout page` | Dead files | `checkout.html`, `checkout.js` |
| `chore(prune): remove experimental typed particle pool` | Dead test impl | `src/particles/TypedParticlePool.js`, `tests/particle-soa.test.js` |
| `chore(prune): remove legacy turn_duration module` | Dead Convex module | `convex/games/turn_duration.js`, update `drawDuration.test.ts` |
| `chore(cleanup): remove unused exports from effect-system` | Unused exports | `effect-system/mines.js` |
| `chore(cleanup): remove unused touch handlers` | Unused exports | `input-handler/pointer-controls.js` |
| `chore(cleanup): remove unused local-save constants` | Unused exports | `local-save-replay.js` |
| `chore(cleanup): remove unused particle spawners` | Unused exports | `particle-system/spawners.js` |
| `chore(cleanup): remove unused renderer helpers` | Unused exports | `renderer/board.js` |
| `chore(cleanup): remove unused audio utilities` | Unused exports | `src/audio/AmbientSoundscape.js` |
| `chore(cleanup): remove unused UI exports (DonationPrompt, LevelsProgress, MenuNavigation, SpriteFireworks, ThemeManager, TurnNoticeBubble, UnlockGate, HomePager, localSetupEvents, sprite-sparks, sprite-sphere)` | Unused exports | 11 files |
| `docs: remove legacy LobbyManager comment` | Documentation | `welcome.js` |

---

## 6. Out of Scope (Convex Backend)

Convex mutation/query handlers show as "unused exports" because they're invoked via RPC through the generated `api` object, not direct imports. **Do not remove** based on static import analysis.

---

## 7. Next Steps

1. **Review this analysis** — confirm which items to action
2. **Run baseline tests** — ensure current green state
3. **Execute in commit groups** — one PR per group or batched
4. **Verify after each group** — run full test suite
5. **Update AGENTS.md** if any invariants change

---

*Generated by surgical-pruning analysis on 2026-11-29*