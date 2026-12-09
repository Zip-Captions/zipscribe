# Unit report: unit-122-zoom-commit-latency

Status: complete

W5 of the 2026-12-06 overnight plan. Closes #95 — the zoom-commit path was marginal
against the frozen 16 ms p95 gate under sustained contention (measured during #93
flake-determinism: 15.5–17.9 ms at constant 6× CDP throttle, round medians ~13). PR
#117 (`0aedd16..88f0f5f`, 5 commits) squash-merged as develop `7811081`; #95 closed
with the QA-verdict comment. QA verdict: `docs/overnight-reports/qa-pr117.md`.

## Root cause (code-verified by the orchestrator before authoring the spec)

One ⌘= press's synchronous critical path carried, after the state move, `syncCanvasSize()`
(a dpr-scaled backing-store realloc on EVERY press — at 10k-block density the content
width is ~24k–120k CSS px) + `flushSync(bumpViewportRender)` (a full synchronous React
re-render of the Timeline panel) inside `onViewport` (`Timeline.tsx:344-348`). The frozen
gate's 2 ms poll observes `pxPerSec` only after the task yields — both landed inside the
measured latency. The rAF-coalesced paint was already off-path. Also in scope:
`setProjectName`'s silent null-project no-op (the root of the CC-204.8 offline-autosave
race, #93 class 2).

**[RULING — plan § W5, reaffirms #93 doctrine]:** the frozen e2e gate, budget
(`P95_BUDGET_MS = 16`), estimator (median-of-per-round-p95, never min/best-of) and
non-vacuity guards are byte-untouchable; src-side perf unit — profile, then remove work
from the critical path.

## Completion criteria

`reports/criteria/unit-122-zoom-commit-latency.md` (verify:unit --from-branch, exit 0):

| ID       | level       | passing tests | result                        |
| -------- | ----------- | ------------- | ----------------------------- |
| CC-122.1 | MANUAL      | 0             | MANUAL (measurement — report) |
| CC-122.2 | L2+L5       | 1             | pass                          |
| CC-122.3 | L2          | 2             | pass                          |
| CC-122.4 | frozen+rev. | 2             | pass                          |
| CC-122.5 | MANUAL      | 0             | MANUAL (outside PR pipeline)  |

(CC-122.2's credited count is conservative vs the 5 leading-title legs — informational;
CI criteria-traceability re-verified independently.)

QA gate — `docs/overnight-reports/qa-pr117.md` (QA_PASSED via the orchestrator-run
harness 9/9 + independent visual-verifier 3/3): 20/20 real ⌘=/⌘− presses commit (no
dropped/queued input), ruler re-grades coherently, rename guard warns statically with no
project open and applies via the UI with one open.

## Measurements (CC-122.1 [MANUAL])

|        | median p95  | margin | stalls | breakdown                                                               |
| ------ | ----------- | ------ | ------ | ----------------------------------------------------------------------- |
| BEFORE | 13.30 ms    | +2.70  | 0/150  | realloc 9.8 ms (87.5%) + flushSync bump 1.36 ms (12.1%) on-task         |
| AFTER  | **2.45 ms** | ~+13.5 | 0/150  | both off-task; residual ~2.3 ms = input-pipeline floor (registry/gates) |

Harness: `scripts/measure-zoom-latency.mjs` (dev tool, never CI-wired; frozen estimator
verbatim — real `Emulation.setCPUThrottlingRate 6`, adversary-pinned structurally ×5).

## Pipeline notes

- **Spec** `0aedd16` (orchestrator): root cause code-verified; [RULING] recorded; CC-122.1
  tagged [MANUAL] (the #93 doctrine forbids perf assertions in regular suites — the
  measurement is a report procedure).
- **TESTS_RED** `61dabd7` (5 files, +833; orchestrator re-verified: only the CC-122.3
  warn leg red — silent no-op today — all pins green): preservation pins ×4 (20-press
  commit/monotonicity, ruler re-gradation, canvas truth via the content-sized path,
  commit-path parity), setProjectName guard legs, perf-gate + golden SHA-256 byte-freeze
  pins, L5 20-real-presses leg (reuses the frozen spec's furniture without editing it),
  and the 6× measurement harness.
- **Builder** `478634a` (3 src files, +120/−15): **origin-scoped deferral** — the
  `timeline.zoom-in/out` handlers arm `deferViewportCommit`; `onViewport` consumes it
  synchronously (`ViewportState.set` always notifies — no leak). Deferred path:
  `sizeSyncPending` + invalidate + requestFrame + BATCHED bump (no flushSync); the frame
  callback runs `syncCanvasSize()` right before `renderNow` (the realloc becomes the
  canvas truth-reset one frame after the state move). Wheel pan / ⌘+wheel / ⌘0 fit /
  programmatic keep the BYTE-IDENTICAL synchronous commit. **Builder's key finding**:
  deferring EVERY viewport change trips the frozen gate's `wheelPan: every counted
sample > 0` (the µs-scale wheel path lands inside one 100 µs clock quantum — the
  documented spike phenomenon); stash-proven both ways. The `useSnapshot` store→React
  binding keeps its flushSync-on-notify doctrine untouched. FR-122.3: shared static
  `warnRenameWithoutProject()` guards BOTH `setProjectName` implementations (shell store
  - the LIVE editor-app slice in `history.ts`).
- **Adversary AUDIT_CLEAN** (`be9a868` cherry-pick): 10 attack classes, **0 findings** —
  flag-leak/accumulation (100 alternating dispatches; wheel-after-keydown sync path;
  ⌘0/programmatic never arm), wheel-path invariance (the falsifiability hook vs "defer
  everything"), frame-callback timing (pending-frame consumption, two-zooms-one-frame,
  unmount cancellation, blocks-import coexistence), state-move observability, guard
  honesty (BOTH stores, canary absent, null purity), frozen surfaces (SHA pins
  mutation-proven; frozen perf gate GREEN unedited 2/2), harness honesty, test-honesty,
  undo purity, and 8 mutation falsifiability proofs (M1–M8, all restored).
- **Qualify re-sign** `88f0f5f`: contentHash `eb70622c6525…`, 8/8 RQ; ACCEPT both-ways;
  full suite post-re-sign **2540 pass / 0 fail** (the 5 qualify-chain reds resolved —
  qualify-runner 6/6 at its real path `tests/unit/model-eval/qualify-runner.test.ts`,
  qualification-check-adversarial 7/7, model-coverage 1/1).
- **Reviewer APPROVE** @ `88f0f5f` — **zero findings**; own mutation proof (forcing
  `defer = false` reddens ADVERSE-122.3); independent SHA recomputation; both adjudicated
  spec drifts confirmed correctly implemented.

## Gates

lint ✓ · typecheck ✓ · spec-lint ✓ (46 unit files) · prettier ✓ · full suite ✓ **2540
pass / 0 fail** (post-re-sign) · build + check-bundle ✓ **182.8 KB** / 350 KB ·
playwright ✓ (frozen perf spec 2/2 unedited + keyboard-only 5/5 + zoom-commit-latency L5)
· frozen byte-checks ✓ (perf-spec SHA `e2828d46…` + golden `7ac5209a…` intact; frozen
list untouched — diff = 3 src files) · qualify re-sign ✓ ACCEPT both-ways · verify:unit ✓
exit 0 · reviewer APPROVE (zero findings) · QA_PASSED (harness 9/9 + visual 3/3) · CI ✓
(run `48233691527`, ~59 min).

## Deviations from spec

- The `history.ts` guard exceeds the spec's literal Boundaries (project.ts only) — the
  spec's FR-122.3 + the builder brief mandated the LIVE path (the UI/e2e/launch-queue
  ride the editor-app slice; the test-author flagged the duplicate). Adjudicated
  (ledger STEP 5.4); reviewer confirmed.
- The spec's "no undo step — name stays outside history as today" mischaracterizes HEAD:
  the with-project rename has always recorded one zundo step (adversary measured;
  ADVERSE-122.14 pins HEAD parity). The implementation is the correct reading; no src
  change (changing rename's undo behavior would be out of scope).
- CC-122.1 tagged [MANUAL] at spec-correction time (verify:unit mechanics — a perf
  measurement is reportable evidence, not a CI gate).

## Follow-ups

- **Backlog seeds (unchanged)**: `scripts/make-screenshots.ts:21` stale embedded token
  snapshot (W3 reviewer LOW-1); docs-CI formatting gap; frozen-harness SSIM race
  (`caption-translation.spec.ts:466`).
- **New seed**: `history.ts` carries a second `setProjectName` (the editor-app slice) —
  the guard now covers both; a future consolidation could dedupe the two implementations
  (out of this unit's scope).
- Closeout: remove `.night/review-122` worktree, delete the unit branch (local + remote),
  stop `zipprev-w5`, run-state → W6.
