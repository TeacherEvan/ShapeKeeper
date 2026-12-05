# ShapeKeeper Full Surgical Audit Remediation Evidence (2026-12-05)

## Remediation Commits (Waves 1–9)

| Wave | Commit | Scope |
| --- | --- | --- |
| Wave 1 | `d7d1d98` | Upgrade surgical audit to 100% file coverage (Rev 2) + generate OASIS SARIF 2.1.0 (`112` findings: 18 P0, 42 P1, 34 P2, 18 P3) |
| Wave 2 | `649d24e` | Fix `convex/derive.ts` `BufferSource`, `api/paystack/{verify,webhook}.js`, `api/lib/license-store.js`, `convex/http.ts` S2S bridge & deterministic `mintLicence`, `convex/licences.ts` internal migration, `api/paypal/*`, `api/license/validate.js`, `api/test.js`, `LevelsProgress.js`, `UnlockGate.js` |
| Wave 3 | `375bc84` | Fix `convex/games/rematch.ts` (`completedSquareCount: 0`), `convex/schema.ts` (`by_status_open`), `roomQueries.ts` membership & stripping, `rateLimit.js` + `updateGridSize.ts`, `updatePlayer.ts`, `sweepStaleLobbies.ts`, `joinRoom.ts`, `convex/games/shared.ts` CSPRNG, `convex-client/*` lifecycle/storage/sync guards |
| Wave 4 | `32d4cec` | Fix `renderer/` (`IndexSizeError`, reduced motion), `ui-manager` 60 Hz DOM thrashing & 3–6 player guard, `turn-clock-controller.js`, `clock-sync.js`, `time-warning.js`, `DisposableRegistry.js`, `dots-and-boxes-game.js`, `local-save-replay.js`, `tutorial-system.js`, `src/ai/{MinimaxEngine,ChainAnalysis,LocalAIController}.js`, `achievement-system.js` |
| Wave 5 | `d65194a` | Fix `input-handler/*`, `AccessibleGridTree.js`, `particle-system/*`, `src/ui/{ThemeManager,MenuNavigation,ScreenTransition,GameControlsPanel,LiveLobbyManager,LevelsScreen,WelcomeAnimation,SpriteFireworks,Toast,Fullscreen,UnlockGate}.js`, `src/ui/menu/{syncHandlers,sessionEvents}.js`, `ui-manager/celebrations.js` |
| Wave 6 | `9d4ead6` + `1645188` | Fix `styles/game.css` (`#gameScreen.turn-urgent::after` `background-image: none` + reduced-motion steady opacity `0.75`), `styles/base.css` (`width: 100%`, `--focus-ring` contrast), `styles/toast.css` (`pointer-events: none`), `styles/cosmic-identity.css` (Forced-Colors wordmark & buttons), `styles/tactile-controls.css` & `styles/loading-overlay.css` contrast, `styles/winner.css` fixed splash & `<=390px`, `checkout.html` & `donate.html` mobile/a11y/touch targets |
| Wave 7 | `68b3f89` | Fix `payments/paypal/{client,service,config}.py` (OAuth form encoding, HTTPS check, capture correlation & amount/currency verification, secret redaction), `payments/zapper/{config,signature,licence,service,server,store}.py` (canonical HMAC-SHA512 key parity, non-ASCII signatures, webhook key stripping, terminal order guard, indexed session lookup), `tools/payments/{yoco_adapter,paypal_donations,paypal_adapter}.py` (`threading.RLock`, `UNIQUE` settled event index, pre-order `store.put`, `HTTPError` cleanup) |
| Wave 8 | `a82839e` | Fix `scripts/check-deploy.sh`, `vitest.setup.js` (`Map`-backed storage polyfill), `tests/e2e/helpers/static-server.mjs` + `playwright.config.js` (blocks dotfiles & backend dirs), `scripts/build-config.js` (20 `no-useless-escape` + safe escaping + preserves template `PAYWALL_ENABLED`), `.vercelignore`, `.github/workflows/ci.yml`, `AGENTS.md`, Prettier/ESLint formatting (`0` errors) |
| Wave 9 fix | `83e5cea` | Skip `drawCelestialStage` on dimmed gameplay `gameBackgroundCanvas` (`0` wasted strokes) |

## Final Quality Gates (Run After `83e5cea`)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `npm run lint` | **Passed** — 0 errors, 3 unused-import warnings in `tests/payments-bridge-fixes.test.js` |
| Convex Typecheck | `npx convex typecheck` | **Passed** — `tsc --noEmit` exited 0 |
| Unit & Integration Tests | `npx vitest run` | **Passed** — 113 / 113 files, 841 / 841 tests |
| Python Payments (`payments/tests`) | `python3 -B -W error::ResourceWarning -m unittest discover -s payments/tests -v` | **Passed** — 41 / 41 tests, 0 `ResourceWarning`s |
| Python Zapper (`payments/zapper/tests`) | `python3 -B -W error::ResourceWarning -m unittest discover -s payments/zapper/tests -v` | **Passed** — 44 / 44 tests, 0 `ResourceWarning`s |
| Python Tools (`tools/payments`) | `python3 -B -W error::ResourceWarning -m unittest discover -s tools/payments -v` | **Passed** — 53 passed, 1 optional skipped (`zxing-cpp`), 0 `ResourceWarning`s |
| Build | `npm run build` | **Passed** — `config.js` clean (`PAYWALL_ENABLED: false`), 0 diff |
| E2E Smoke | `npm run test:e2e:smoke` | **Passed** — 1 / 1 Playwright Chromium smoke spec |

## Live Chromium Re-Probes (via `tests/e2e/helpers/static-server.mjs`)

- `GET /.env.local` -> `403 Forbidden`
- Level 100 active board idle DOM mutations over 2s -> `0` (down from 360 / 2s)
- Active gameplay `gameBackgroundCanvas` `lineTo` segments over 1.5s -> `0` (down from 1,893 / 2.5s)
- `#gameScreen.turn-urgent::after` computed `backgroundImage` -> `"none"`
- `checkout.html` (`375x667`, `forcedColors: "active"`) -> `scrollWidth: 375`, `clientWidth: 375`, `overflowX: 0`, `#pay` border `2px solid`
- `donate.html` (`375x667`) -> `0` visible interactive controls (`a, button, select, input`) under 24 px

## Dependency Audit Note

- `npm audit --omit=dev` reports 2 high-severity advisories on transitive `ws` (`GHSA-37g9-w4hg-h9qr`) inside `convex@1.42.3`. Applying `npm audit fix --force` would downgrade `convex` to `1.31.7` and break the pinned SRI/client contract; tracked for upstream Convex release.
