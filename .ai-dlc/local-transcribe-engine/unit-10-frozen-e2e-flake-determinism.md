---
status: in_progress
phase: mvp
discipline: dev
depends_on: [local-transcribe-engine/unit-09-diarization-activation, caption-studio-ui/unit-103-timeline]
workflow: default
mode: AHOTL
---

# unit-10-frozen-e2e-flake-determinism — make the two flaky frozen L5 e2e legs deterministic without loosening any guarantee (unblocks the merge pipeline)

## Description

Two frozen L5 e2e legs intermittently fail CI's "fail on flaky" policy, blocking otherwise-green PRs (observed on PR #88/unit-207 and the docs run-state PR #89 — neither owns these files):

1. **Diarization `e2e/diarization/app-diarization.spec.ts` CC-09.2**, line 437: `expect(earlyDominant).not.toBe(lateDominant)` — a **block-granularity** "each time-half's plurality speaker differs" pin. The real-worker pyannote clustering is nondeterministic at the **coarse block boundary**: a few blocks straddling the turn (assigned by block-majority) can tip one half's plurality, so the SAME app speaker dominates both halves even though ≥2 speakers are genuinely present (the sibling asserts `:416 ≥2 clustered`, `:423 ≥2 distinct`, `:427 not-all-S1` all PASSED in the failing run; per-WORD accuracy — CC-09.5 — was measured 98.5 %, far above its 0.85 bar). The knife-edge is the block plurality, not the split.
2. **Timeline perf `e2e/timeline/perf-10k-latency.spec.ts` CC-103.4/CC-I2.4**, `zoomKey` p95 (16 ms budget). `SAMPLES.zoomKey = 30`; `p95` takes `ceil(0.95·30)-1 = 28` = the **29th of 30** ≈ the **2nd-highest** sample, with **no warmup** — a single first-interaction JIT/GC spike (observed ~19.6 ms) flips p95 while the true steady-state p95 is ~14 ms.

This unit hardens the **measurement** of each leg so it reflects the real steady-state behaviour and is deterministic under the loaded 2-core CI runner, WITHOUT weakening any design guarantee. It is a test-reliability unit; it changes **no `src/**`, no engine/worker, no model, no harness ground-truth fixtures**.

**[RULING — orchestrator, 2026-12-01]:** the two files are frozen (unit-09 CC-09.2; unit-103 CC-103.4/CC-I2.4). This ruling authorizes editing **only** these two flaky legs in these two files, under the hard constraint that every assertion is replaced by an **equal-or-stronger, non-vacuity-preserving** form (verified by reviewer mutation kill-check). Any edit to any other frozen path, the budgets (`P95_BUDGET_MS`, `ACCURACY_BAR`), the harness ground-truth files, or `src/**` is **BLOCKED** (report, do not edit). The flake classes are documented in `docs/spikes/2026-12-01-frozen-e2e-flake-determinism.md`.

## User Stories

**US-10.1 (reliability / pipeline health)** A correct PR is not blocked by an unrelated flaky frozen e2e leg; and a genuinely broken build still reddens.
- The diarization CC-09.2 split leg passes deterministically across consecutive CI-equivalent runs (incl. CDP CPU-throttle reproducing the loaded runner), while a single-speaker (all-`Speaker 1`) or a wrong/permuted-outside-tolerance clustering still reddens it.
- The `zoomKey` p95 leg passes deterministically across consecutive runs under throttle, while an injected steady-state >budget stall in the zoom path still reddens it.

## Functional Requirements

- **FR-10.1 (diarization split, CC-09.2):** replace the block-granularity `expect(earlyDominant).not.toBe(lateDominant)` with the **permutation-safe per-word speaker accuracy** already proven stable — reuse `wordSpeakerAccuracy` (imported at `app-diarization.spec.ts:34` from `tests/unit/diarization/helpers/metrics`, the CC-09.5 scorer) over the diar frames the app received (already captured via the event tee / `framesFromTee`; the `:181` "Full frame NUMBERS for the CC-09.5 scorer" path), asserting `accuracy ≥ ACCURACY_BAR (0.85)`. **Keep** `:416 ≥2 clustered`, `:423 ≥2 distinct`, `:427 not-all-S1`, the chip-on-every-block assert, the Beta-badge visibility assert, and the network-allowlist / canary asserts. The pre/post-turn block non-vacuity (`early.length`/`late.length > 0`) MAY be kept as a cheap sanity but the **split-follows-the-truth guarantee is the accuracy bar** (permutation-safe, boundary-tolerant), not a single-sample block plurality. The `dominant` helper may stay (used elsewhere) or be dropped if now unused (drop only if unreferenced; no lint error).
- **FR-10.2 (zoomKey determinism, CC-103.4/CC-I2.4):** make the p95 estimator reflect steady state: (a) **warmup** — dispatch a few discarded interactions per category (≥ a JIT-warming count) before recording samples, so the first-interaction compile/GC spike is excluded; (b) **robust estimator** — run the sample collection over ≥ N repeated rounds (e.g. 3) and assert the **median** of the per-round `p95` (and/or increase `SAMPLES.zoomKey` so p95 is not ≈ the 2nd-highest sample) under the budget. Do **NOT** change `P95_BUDGET_MS` (16) nor any non-vacuity guard (≥90 % real changes; every counted sample `> 0`; the `finalBlockCount === 10_000` survival; the block-click sub-pixel skip). The other categories keep passing; the fix must not regress them.
- **FR-10.3 (determinism gate):** each hardened leg must be green **≥ 8 consecutive** local runs AND green under CDP CPU-throttle (e.g. 4–6× slowdown, the technique used to reproduce the unit-207 L5 contention flake) reproducing the loaded CI runner, with **zero retries needed**. Report the consecutive-run + throttle results with measured numbers.
- **FR-10.4 (non-vacuity / anti-cheat):** the hardening must not become vacuous. Reviewer mutation kill-check (CC-10.3 [MANUAL]): (a) force app labels all-`Speaker 1` (stub the diar consumer) → CC-09.2 accuracy leg RED; (b) relabel blocks so the post-turn region matches the pre-turn speaker beyond the 15 % tolerance → CC-09.2 RED; (c) inject a busy-loop / `Atomics.wait` > budget into the ⌘+`-`/`=` zoom handler → `zoomKey` p95 leg RED. Each mutation reddens exactly its leg; tree clean after.
- **FR-10.5 (frozen scope):** edits confined to the two named legs; budgets/ground-truth/engine/worker/`src/**` untouched; SECURITY-03 — only labels/times/counts/codes in the changed lines, no transcript text, canaries never appear.

## Technical Specification

- L5 chromium only (no unit tests to author — this unit's artifacts ARE L5 e2e legs; the non-vacuity is mutation-verified at [MANUAL] by the reviewer, mirroring unit-08's mutation-truth pattern).
- Reproduction: `corepack pnpm build` then run each leg's spec many times (and under `--cpus`/CDP throttle) to confirm pre-fix flake (at least one RED across attempts) and post-fix stability (≥8 green, 0 retries). Cite the CI run IDs that flaked (diarization `46592874391`/`46606461674`; zoomKey the prior #84/#83/#86 class) as the "before" evidence.
- Reuse `wordSpeakerAccuracy` (do not reimplement a scorer); reuse the existing tee/frame capture path in the diarization spec; do not modify `tests/unit/diarization/helpers/metrics.ts` or `fixtures/harness/**` (frozen).

## Completion Criteria

- [ ] **CC-10.1** (L5) Diarization CC-09.2 split leg asserts the split via permutation-safe per-word accuracy ≥ 0.85 (reusing `wordSpeakerAccuracy`), keeps the ≥2-distinct / not-all-S1 / chips / Beta-badge / network / canary asserts, and is green ≥ 8 consecutive runs + under throttle, 0 retries. (RED-before: reproduced the `earlyDominant===lateDominant` CI failure.)
- [ ] **CC-10.2** (L5) `zoomKey` p95 leg adds warmup + a median-of-rounds p95 estimator (budget unchanged at 16 ms, non-vacuity guards intact), green ≥ 8 consecutive runs + under throttle, 0 retries. (RED-before: reproduced the ~19.6 ms vs 16 flake.)
- [ ] **CC-10.3** `[MANUAL]` Reviewer mutation kill-check (FR-10.4): (a) all-`Speaker 1` → CC-10.1 RED; (b) >tolerance label swap → CC-10.1 RED; (c) injected >budget zoom stall → CC-10.2 RED; tree clean after each. Recorded in `docs/spikes/2026-12-01-frozen-e2e-flake-determinism.md`.
- [ ] **CC-10.4** `[MANUAL]` The spike report documents both flake classes (measured before-values, root cause, the measurement change, consecutive-run + throttle results, the CI run IDs) and confirms the two legs are no longer flake-blockers.

## Exit gate (`knowledge/conventions.md` § Exit gates)

`verify:unit --from-branch` exit 0 (CC-10.1/.2 credited; CC-10.3/.4 `[MANUAL]` excluded) · `lint` · `typecheck` · `spec-lint` · `pnpm test` (no src touched → unit suites + coverage unchanged) · `build && check-bundle` · `corepack pnpm exec playwright test e2e/diarization e2e/timeline --project=chromium` green incl. the two hardened legs and the other frozen legs of those specs · **full `pnpm test:e2e --project=chromium` green with zero flaky/retried** (the determinism proof) · `node scripts/qualification-check.ts` ACCEPT both ways (this unit edits no `src/**`, so contentHash is unchanged — confirm ACCEPT without re-sign).

## Out of scope / follow-ups

- Real clustering-quality work (if per-word accuracy ever trends toward the bar, that is an engine unit, not this one).
- zoomKey on lower-spec hardware ([RQ] reference-hardware floors).
- If the File System Access / other heavy legs surface further flakes, extend this determinism harness (same techniques) in a follow-up.
