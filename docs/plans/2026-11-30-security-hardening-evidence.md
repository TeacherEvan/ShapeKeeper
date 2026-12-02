# 2026-11-30 — Security hardening build: evidence

Scope: implement the P2/P3 findings of the security-focused surgical audit
(`docs/audits/shapekeeper-security-surgical-audit-2026-11-30.md`).

## Orchestration

Five disjoint WORKER scopes, no file overlap, no worktree needed:

| Worker | Scope | Changes |
| :--- | :--- | :--- |
| 1 | `convex/http.ts`, `convex/http.test.ts` | SEC-01, SEC-08 |
| 2 | `convex/utils/roomUtils.ts`, `convex/mutations/{createRoom,updatePlayer}*`, `convex/rooms/shared.ts` | SEC-02, SEC-05, SEC-09 |
| 3 | `convex-client/shared.js` | SEC-06 |
| 4 | `src/ui/LiveLobbyManager*.js` | SEC-07 |
| 5 | `vercel.json`, `tests/sri-integrity.test.js` | SEC-04 |

Orchestrator directly took the unassigned `convex/auth/token.js` + host-gated
mutation scope (SEC-03) after Worker 1–5 dispatch; no file overlap.

## Verifier-driven correction

The first VERIFIER pass found that `startGame`, `updateGridSize` and
`updateTurnDuration` checked `if (room.hostTokenHash)` before calling the auth
helper, so a legacy room bypassed the new cutover entirely. All three were
rewritten to route through `isAuthorisedHostAsync` while preserving the
existing new-scheme error strings. A mutation-level regression test was added
to `convex/mutations/startGame.test.ts` (fake clock after 2027-01-01) and the
real-clock time-bomb in `tests/auth-token-async.test.js` was pinned with
`vi.setSystemTime`.

The orchestrator also strengthened SEC-01 beyond the worker's first pass: a
`reference`-keyed bucket is still rotatable by an anonymous caller, so two
caller-independent global buckets were added (`httpVerifyPaymentGlobal` 60/min,
`httpValidateLicenseGlobal` 120/min) to cap total Paystack fetches / licence
lookups regardless of identity rotation.

## Gate results (frozen tree)

| Gate | Result |
| :--- | :--- |
| `npx convex typecheck` | PASS (exit 0) |
| `npx vitest run` | PASS — 104 files, 739 tests |
| `npm run build` | PASS (no-op per repo convention) |
| `npm run test:e2e:smoke` | PASS — 1 chromium test |
| `npm run lint` | FAIL — 37 Prettier errors, all in two pre-existing untouched files (`payments/zapper/checkout.js`, `scripts/donation-paypal.js`); 0 errors in changed files |

The SRI live-hash assertion was independently checked against the 157,073-byte
unpkg bundle and matched the pinned `index.html` hash. CSP pin is now
cross-checked against the `index.html` Convex version so a future version bump
cannot silently desynchronise the two.

No push, deploy or external action was performed.
