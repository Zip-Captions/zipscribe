---
status: in_progress
phase: mvp
discipline: dev
depends_on: [caption-studio-ui/unit-102-editor-core-playback, caption-studio-ui/unit-101-workbench-shell]
workflow: default
mode: AHOTL
---

# unit-11-frozen-e2e-flake-determinism-2 — make the remaining flaky frozen L5 legs deterministic (closes #93)

## Description

Follow-on to unit-10 (#91), which hardened the first two frozen-e2e flake classes (zoomKey p95, diarization split). This unit hardens the **next** two (and triages any further class that surfaces) so CI's intentional **CC-01.12 "retry-pass guard"** (fail the build if any test passed only on retry) stops blocking unrelated PRs. Reproduced on CI run `46788011380` (attempt 1 → CC-102.2 flaky; honest re-run → CC-204.8 flaky; each "1 flaky" → build red). Both pass on retry and are deterministic in isolation/reviewer worktrees — classic timing flakes.

**[RULING — orchestrator, 2026-12-01]:** these are FROZEN L5 legs. Editing them is authorized **only** to make the **measurement** deterministic — never loosening a budget or a non-vacuity assertion; every assertion is preserved or made strictly more robust, re-proven by reviewer mutation kill-check (a genuine regression must still redden the leg). No `src/**`, no engine/worker, no ground-truth fixtures, no `package.json`/pins. Any such need → BLOCKED (report). Same doctrine as unit-10.

## Flakes to make deterministic

1. **`e2e/editor/playback-sync.spec.ts` CC-102.2** — "the element clock genuinely advanced (non-vacuity)": the real `<video>` `currentTime` fails to advance past the assertion window under 2-core/loaded-runner contention (the frame/decode pipeline is starved). The loop-region wrap (`b → a within ±33 ms`) assertion itself is sound; the non-vacuity "clock advanced" pre-check is the flaky gate.
2. **`e2e/pwa/integrated.spec.ts` CC-204.8** — "offline autosave reaches IndexedDB": the debounced autosave → IDB write races the assertion under load (documented as #75 "retry-pass tolerated, fix only if it blocks a merge" — it now blocks merges).

## User Stories

**US-11.1 (reliability / pipeline health)** A correct PR is never red because an unrelated frozen leg needed a retry — and a genuinely broken build still reddens.
- CC-102.2 passes deterministically across consecutive CI-equivalent runs (incl. CDP CPU-throttle reproducing the loaded runner), 0 retries; a real playback regression (the element genuinely not advancing / the loop region genuinely wrong) still reddens it.
- CC-204.8 passes deterministically under the same conditions; a real offline-autosave regression (edits genuinely not persisting to IDB) still reddens it.

## Functional Requirements

- **FR-11.1 (playback CC-102.2):** make the "element clock advanced" condition robust to load WITHOUT weakening it — e.g. wait for `currentTime` to advance by a real threshold using the page's own clock (event-driven: `timeupdate` witness / `requestAnimationFrame` poll with a generous, load-tolerant ceiling) before asserting the loop-region wrap within ±33 ms; ensure the media element is actually playing (readyState ≥ 3, `play()` resolved, not throttled) before the timing window starts. Do NOT widen the ±33 ms wrap tolerance; do NOT remove the non-vacuity (the clock must still genuinely advance — a genuinely-frozen element must still fail).
- **FR-11.2 (offline autosave CC-204.8):** wait for the autosave to reach IDB event-driven (the existing autosave/settled signal — flush the persistence debounce then await the IDB write confirmation), with a load-tolerant ceiling, instead of racing a fixed sleep. Do NOT remove the assertion that the edit persisted (a genuinely-unpersisted edit must still fail).
- **FR-11.3 (triage):** if either reproduction reveals the flake is in a shared helper/other leg, harden it the same way; if a NEW class surfaces during this unit, harden it here too (this is the designated flake-determinism unit).
- **FR-11.4 (frozen scope):** edits confined to the affected `e2e/**` spec(s) + their e2e helpers; NO `src/**`, engine/worker, `fixtures/**`, `playwright.config.ts`, ground-truth, budgets. Non-vacuity assertions preserved.

## Technical Specification

L5 chromium. Reproduce each flake first (loop the leg + CDP CPU-throttle 4–6× to load the runner; capture a genuine "passed-on-retry" as "before"), then harden with event-driven witnesses / robust settle. Reuse unit-10's throttle-reproduction technique (gitignored `.night/` NODE_OPTIONS `--import` hook — do NOT edit `playwright.config.ts`). Determinism: each hardened leg **≥ 8 consecutive** green + **8/8 under throttle**, **0 retries**; then the **full** `corepack pnpm exec playwright test --project=chromium --retries=1` with **zero flaky/retried** (the CC-01.12 proof). SECURITY-03: only labels/times/counts/codes in changed lines; canaries never appear.

## Completion Criteria

- [ ] **CC-11.1** (L5) `e2e/editor/playback-sync.spec.ts` CC-102.2 deterministic — green ≥8 consecutive + under 4–6× throttle, 0 retries; the "clock advanced" non-vacuity preserved (a genuinely-frozen element still reddens it — mutation-verified); ±33 ms wrap tolerance unchanged. (RED-before: reproduced the retry-pass flake.)
- [ ] **CC-11.2** (L5) `e2e/pwa/integrated.spec.ts` CC-204.8 deterministic — green ≥8 consecutive + throttle, 0 retries; the offline-autosave→IDB persistence assertion preserved (a genuinely-unpersisted edit still reddens — mutation-verified). (RED-before: reproduced the retry-pass flake.)
- [ ] **CC-11.3** `[MANUAL]` Reviewer mutation kill-check: (a) force the media element not to advance / loop region wrong → CC-11.1 RED; (b) suppress the autosave IDB write → CC-11.2 RED; each reddens exactly its leg; tree clean after. Recorded in `docs/spikes/2026-12-02-frozen-e2e-flake-determinism-2.md`.
- [ ] **CC-11.4** `[MANUAL]` Spike doc documents both classes (before-values, root cause, the change, ≥8-consecutive + throttle + full-suite-zero-flaky, the mutation results, the CI run IDs) and confirms the two legs are no longer flake-blockers; the ledger/run-state record the CC-01.12 unblock.

## Exit gate (`knowledge/conventions.md` § Exit gates)

`verify:unit --from-branch` exit 0 (CC-11.1/.2 credited; CC-11.3/.4 `[MANUAL]` excluded) · `lint` · `typecheck` · `spec-lint` · `pnpm test` (src untouched) · `build && check-bundle` · `corepack pnpm exec playwright test e2e/editor e2e/pwa --project=chromium` green (both hardened legs + the other legs of those specs) · **full `--project=chromium` zero flaky/retried** · `node scripts/qualification-check.ts` ACCEPT (no `src/**` → contentHash unchanged, no re-sign).

## Out of scope / follow-ups

- Real playback/persistence correctness work (if an assertion ever trends toward failing for real reasons, that is an engine/product unit, not this one).
- If further flake classes surface later, a follow-on unit reuses this pattern.
