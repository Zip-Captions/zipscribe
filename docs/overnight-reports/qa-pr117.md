# QA verdict — PR #117 (unit-122-zoom-commit-latency, issue #95)

**Verdict: QA_PASSED** — 2026-12-09, orchestrator-run Playwright harness (the `qa`
subagent is not permitted to attempt browsers — owner directive). The harness
(`.night/qa-122.mjs`) checks the UX invariants live on the PRODUCTION preview build
(:4181, tree `88f0f5f` post-re-sign), fresh persistent profiles, route-local doctrine
(fixtures/wasm from disk, non-origin aborted). The perf numbers are the report's
measurement evidence (CC-122.1 [MANUAL] — the #93 doctrine keeps perf assertions out of
regular suites).

## Observed evidence (`.night/qa/cc-122.5-verdict.json` + 2 screenshots)

| Area                      | Observation                                                                                                                                                                       | Result |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Zoom feel (10k blocks)    | 10 000 blocks loaded (non-vacuity); Alt+3 timeline focus; **20/20 real ⌘=/⌘− presses committed** in the expected direction; net-neutral alternation ended at the default 200 px/s | PASS   |
| Dropped/queued input      | every press moved pxPerSec; stable after a 400 ms settle post-keyup (no queued commits)                                                                                           | PASS   |
| Ruler re-gradation        | timeAtX/xAtTime round-trip consistent at the zoom (4/4 probe times); screenshot shows a coherent, evenly graduated ruler                                                          | PASS   |
| Latencies                 | 1–3 ms typical; 3 GC/JIT spikes (59/62/112 ms) — the frozen estimator's warmup exists to exclude these; QA checks UX, not the estimator                                           | noted  |
| Rename guard (no project) | bridge-driven rename fired the STATIC warning (probe name absent from it); empty state persisted                                                                                  | PASS   |
| Rename (with project)     | UI input shows the new name ("qa-renamed-ok"); no warning                                                                                                                         | PASS   |
| Hygiene                   | no canary, no page errors, 0 non-allowlisted hosts                                                                                                                                | PASS   |

Visual confirmation (independent vision agent — the orchestrator model cannot read image
inputs): 3/3 PASS — dense 10k block lane with a coherent ruler, renamed project in the
header, no artifacts/dialogs.

## Perf evidence (CC-122.1 [MANUAL] — `scripts/measure-zoom-latency.mjs`, 6× CDP throttle, frozen estimator)

|        | median p95                   | margin vs 16 ms | stalls | mechanism                                                                               |
| ------ | ---------------------------- | --------------- | ------ | --------------------------------------------------------------------------------------- |
| BEFORE | 13.30 ms                     | +2.70           | 0/150  | realloc 9.8 ms (87.5%) + flushSync bump 1.36 ms (12.1%) on the input task               |
| AFTER  | **2.45 ms** (runs 2.50/2.40) | **~+13.5**      | 0/150  | both moved off-task via origin-scoped deferral; residual ~2.3 ms = input-pipeline floor |

The frozen perf spec re-ran GREEN unedited (2/2 chromium — wheel guards intact; the
builder's stash proof: deferring every viewport change trips `wheelPan: every counted
sample > 0`, hence origin-scoping).

## Gate chain at QA time

- REVIEW_PASSED ✓ — reviewer APPROVE @ `88f0f5f`, **zero findings** (no
  HIGH/MEDIUM/LOW); the reviewer ran their own mutation proof (forcing `defer = false`
  reddens ADVERSE-122.3) and independently recomputed the frozen SHA pins.
- QA_PASSED ✓ — this report (harness 9/9 + visual-verifier 3/3).
- CI_GREEN ✓ — run `48233691527` (~59 min incl. criteria traceability; fixtures-verify ✓).
- Merge precondition: all three green → squash-merge → close #95 with this summary as
  the close comment.
