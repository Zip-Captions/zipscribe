# Unit report: unit-119-error-copy-integrity

Status: complete

W1 of the 2026-12-06 overnight plan. Closes #65 — error-copy integrity: the three residuals
from the 2026-12-06 QA sweep plus adversarial-audit defect F1. PR #107 squash-merged as
develop `71e8d3c`; #65 auto-CLOSED. QA verdict: `docs/overnight-reports/qa-pr107.md`.

## Completion criteria

`reports/criteria/unit-119-error-copy-integrity.md` (verify:unit --from-branch, 8/8):

| ID       | level    | passing tests | result                       |
| -------- | -------- | ------------- | ---------------------------- |
| CC-119.1 | untagged | 1             | pass                         |
| CC-119.2 | untagged | 1             | pass                         |
| CC-119.3 | untagged | 8             | pass                         |
| CC-119.4 | untagged | 1             | pass                         |
| CC-119.5 | untagged | 1             | pass                         |
| CC-119.6 | untagged | 2             | pass                         |
| CC-119.7 | untagged | 1             | pass                         |
| CC-119.8 | MANUAL   | 0             | MANUAL (outside PR pipeline) |

QA gate — see `docs/overnight-reports/qa-pr107.md` (QA_PASSED via the Playwright-harness
mechanism; the `qa` subagent could not observe interactively, STEP 1.13). Harness-observed
PASS: CC-119.1 / .2 (drop leg) / .4 / .5 / .7. CC-119.2 caption + media-via-Choose-file and the
second-rejection merge are flagged CI-covered (frozen `intake-picker` + `error-copy` e2e green,
adversary 26 legs AUDIT_CLEAN, frozen CC-109.2 parity) — a morning flag, not a deficiency.
CC-119.3 / .6 are L2-unit (not UI-harness-observable). CC-119.8 `[MANUAL]` PASS (reviewer R1 +
harness screenshots sweeping all three #65 journeys).

## Gates

lint ✓ · typecheck ✓ · spec-lint ✓ (42 unit files) · test ✓ **331 files / 2425 pass / 1 skip /
1 todo** · build + check-bundle ✓ **182.2 KB** / 350 KB · scoped e2e chromium (error-copy +
intake-picker + probe + intake + status + offline) ✓ **57 passed** — frozen CC-109.2 parity
green WITHOUT edits · verify:unit ✓ 8/8 · qualify re-sign ✓ ACCEPT (identical hash with and
without `public/samples`). CI run `47871728515` all green (quality / fixtures-verify /
preview-deploy).

## Deviations from spec

- Mechanism = [RULING] 1 option 1 (job-error effect + per-flight merge), NOT the intake
  rejection flow: `src/state/services/intake.ts` is SHA-256-frozen (CC-112.7).
- 6 commits instead of the brief's 2: + qualify re-sign ×2 (contentHash invalidation after each
  src edit — unit-118 precedent) + closure-anchor registry + adversary-legs cherry-pick — all
  disclosed and ratified.
- Adversary worktree cleanup: stale `.night/` scratch (2.9 GB) was timing out the frozen
  fixtures-pipeline license leg's 30 s repo-copy budget; worktrees removed (branches
  `unit-119-adversary` + `archive/review-118` preserved at the time), `.night/` → 703 MB. No
  repo content changed.

## Contract changes

None. `model.ts` / `protocol.ts` byte-identical. `DecodeProbe` gained OPTIONAL `sampleRate?` /
`channels?` (additive; optional is load-bearing — the seven frozen full-literal sites compile
untouched); `buildAsset` propagates them into the PRE-EXISTING optional `MediaAsset` fields.

## Dependencies

None (nothing outside `approved_dependencies`).

## Measurements

- Bundle: 182.2 KB gzip (gate ≤ 350 KB).
- `fixtures/audio/speech-2min.m4a` card: **16000 Hz / 1 ch** (measured via Chromium WebCodecs;
  was `—` before unit-119).
- Tests: 331 files / 2425 pass / 1 skip / 1 todo (459 s). Scoped e2e chromium: 57 passed.
- Adversary: 26 counterexample legs, AUDIT_CLEAN after the F1 fix (`0cfbc9d`).
- Qualify: re-sign ACCEPT, `public/samples`-identical hash.

## Follow-ups

- `e2e/media/fixtures/harness.ts` probe mirror doesn't set the new optional fields (harness-driven
  specs never render the card).
- SM.3 foreign-jobId hole (a probe rejection with a foreign jobId while a jobs-store job is
  RUNNING records nowhere) → backlog seed (frozen, outside #65).
- Clean-flight-evicts cross-flight residual → backlog seed (pre-existing null-branch semantics).
- QA morning flag: CC-119.2 caption/Choose-file + second-rejection merge sub-legs are not
  directly harness-observed (CI-covered); regression guard, residual risk low.
