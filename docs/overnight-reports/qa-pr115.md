# QA verdict — PR #115 (unit-208-overlay-preview-style-sync, issue #56)

**Verdict: QA_PASSED** — 2026-12-09, orchestrator-run Playwright harness (the `qa`
subagent is not permitted to attempt browsers — owner directive). The harness
(`.night/qa-208.mjs`) re-runs issue #56's own measurement procedure on the PRODUCTION
preview build (:4181, tree `ae9f2a0` post-re-sign): the J-05 canvas-hash formula
(data-URL sampled hash + backing dims + length), the J-12c ⌘\ window, the L5
`seekAndSettle` identity recipe, and the `openAudioProject`/`TONES`/`STAGE_BLOCKS`
furniture — verbatim from `e2e/style/preview-style-sync.spec.ts`. Three isolated
phases (fresh persistent profiles `-w4-{a,b,c}` — visibility is per-app view state),
route-local doctrine (fixtures/wasm from disk, non-origin aborted).

## Observed evidence (`.night/qa/cc-208.5-verdict.json` + 7 screenshots)

| Phase | Measurement                      | Result                                                                                                                                  |
| ----- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| A     | base frame ink                   | **6267** — the parked cue IS drawn (refutes the issue's alternative hypothesis; the defect was the missing style-change redraw trigger) |
| A     | 4 preset renders                 | hashes pairwise-distinct AND distinct from base (was: 4/4 collapsed to the base hash)                                                   |
| A     | aria-pressed matrix (×4 presets) | clicked "true", all others "false" — unit-117's fix confirmed live (the issue measured a stale HEAD; pinned, not rebuilt)               |
| B     | ⌘\ A/B/A                         | hidden ≠ drawn; second press returns byte-identical pixels (`a2 === a`)                                                                 |
| B     | clean frame                      | **0 ink** (fully cleared, not half-drawn) AND exactly the no-visible-cues frame (`b === c` at t=0.05)                                   |
| C     | orthogonality                    | hidden survives a preset click (`b2 === b`); resume draws the NEW style (`k === karaoke` hash, ink 8906) — cross-phase deterministic    |

Checks (11/11 true): all of the above + console never sees the canary, console never
sees the fixture name, no uncaught page errors, zero non-allowlisted hosts.

Visual confirmation (independent vision agent — the orchestrator model cannot read
image inputs): 5/5 PASS — the four presets are VISUALLY distinct (karaoke caps +
blue highlight / broadcast-box grey box / bold-lower / minimal regular), the selected
card matches each file, the two hidden screenshots show an empty caption area, the
resumed screenshot matches the karaoke style, no clipping/artifacts.

## Gate chain at QA time

- REVIEW_PASSED ✓ — reviewer APPROVE @ `ae9f2a0` (zero HIGH/MEDIUM; LOW-1 = the ledger
  lacked the re-sign entry — orchestrator-owned record hygiene, resolved by ledger
  STEP 4.4; no re-review round).
- CI_GREEN ✓ — run `48182200565`: fixtures-verify ✓, quality ✓ (~1h28m incl. criteria
  traceability crediting CC-208.1–.4).
- QA_PASSED ✓ — this report.
- Merge precondition: all three green → squash-merge → close #56 with this summary as
  the close comment.
