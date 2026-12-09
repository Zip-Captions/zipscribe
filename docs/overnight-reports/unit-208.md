# Unit report: unit-208-overlay-preview-style-sync

Status: complete

W4 of the 2026-12-06 overnight plan. Closes #56 — the stage preview ignored style
presets and the `⌘\` visibility toggle (measured 2026-11-26 at HEAD `7819d70`: preset
clicks changed the form fields 4/4 but the `caption-canvas` hash stayed identical for
base + all 4 presets; `⌘\` twice changed nothing while layout changes DID redraw;
severity major — styling could not be evaluated before export). PR #115
(`7afb14e..ae9f2a0`, 6 commits) squash-merged as develop `ef8e3a5`; #56 closed with the
QA-verdict comment. QA verdict: `docs/overnight-reports/qa-pr115.md`.

## Root cause (code-verified by the orchestrator; re-verified by the test-author with the issue's own repro drivers)

1. **Stale-pixel redraw gap** — the overlay layer renders ONLY from the arbitrator's
   playhead samples; a style change emits NO sample → no redraw. The style DATA path is
   healthy (`getProject()` re-read per sample) — the fix is a **trigger**. The issue's
   alternative ("overlay never draws the active cue") was refuted by the ink-sanity legs
   (the cue draws; `resize()` → `renderNow()` is why `Ctrl+Alt+3` changed the hash).
2. **`⌘\` was a documented no-op** — registry rows exist (`registry.ts:159-160`, label
   `:429`) but `useEditorCommands.ts` registered no handler "until Intent 3 lands".
   Intent 3 HAS landed; `design.md:127` is the mandate.
3. **aria-pressed was ALREADY FIXED** by unit-117 (#64 defect 7) — the issue measured a
   stale HEAD. Pinned, not rebuilt (honest-finding clause).

**[RULING — plan § W4]:** bind `⌘\` to preview-caption visibility (view state — no undo
step, no style/history mutation); preset buttons expose `aria-pressed` (pinned);
acceptance = L5 preset-distinctness 4/4 + distinct-from-base, `⌘\` A/B/A, aria-pressed
observed, export path untouched.

## Completion criteria

`reports/criteria/unit-208-overlay-preview-style-sync.md` (verify:unit --from-branch,
exit 0):

| ID       | level       | passing tests | result                       |
| -------- | ----------- | ------------- | ---------------------------- |
| CC-208.1 | L5          | 2             | pass                         |
| CC-208.2 | L2+L5       | 4             | pass                         |
| CC-208.3 | L2          | 2             | pass                         |
| CC-208.4 | L2+reviewer | 3             | pass                         |
| CC-208.5 | MANUAL      | 0             | MANUAL (outside PR pipeline) |

QA gate — `docs/overnight-reports/qa-pr115.md` (QA_PASSED via the orchestrator-run
harness + independent visual-verifier). Harness: 11/11 checks — base ink 6267 (cue
drawn), 4/4 preset hashes pairwise-distinct + distinct from base, aria-pressed matrix
×4, ⌘\ A/B/A byte-identical return, clean frame 0-ink AND exactly the no-visible-cues
frame, hidden survives preset click, resume draws the NEW style (cross-phase
deterministic), console clean, zero blocked hosts.

## Pipeline notes

- **Spec** `7afb14e` (orchestrator): root cause code-verified before authoring; the
  issue's alternative hypothesis refuted by measurement plan.
- **TESTS_RED** `a6a72a1` (5 files, +872; orchestrator re-verified the RED legs):
  `e2e/style/preview-style-sync.spec.ts` (preset-distinctness + A/B/A + clean-frame
  identity), `tests/unit/commands/captions-toggle.test.tsx` (RED ×3 + registry pin),
  `preset-aria-pressed-208.test.tsx` + `overlay-import-graph-208.test.ts` (GREEN pins —
  honest: aria-pressed landed with unit-117; `overlay.ts` SHA-256 byte-freeze
  `f2036856…`), `style-sync-trigger.test.tsx` (RED ×2, 0 stage renders after dispatch).
- **Builder** `69f8a63`: FR-208.1 UI-layer trigger — `overlay.ts` `redraw()` (re-renders
  at the LAST SAMPLED playhead, fresh `getProject()` read) + `StageMedia.tsx` subscribes
  `app.project` with an `Object.is` style-reference comparison (fires exactly on style
  changes; immer + deep-equal reducers keep seeks/block-edits out; arbitrator emission
  semantics UNTOUCHED — no named exception needed). FR-208.2 — new
  `src/ui/canvas/caption-visibility.ts` (per-app WeakMap controller; survives remounts +
  style changes; fresh app = fresh visible state) + `view.captions-toggle` handler in
  `useEditorCommands.ts` (stale no-op comment removed) + renderer `isVisible` gate
  (hidden early-returns after clearRect → byte-identical to the no-cues frame). View
  state only: no undo step, no style/history mutation.
- **Spec correction** `fd6be6d` (builder finding 1, adjudicated): an earlier draft named
  `e2e/commands/**`, which does not exist — the command surface is
  `tests/unit/commands/**` + the L5 ⌘\ legs. Finding 2 (new file `caption-visibility.ts`
  inside the in-scope `src/ui/canvas/` dir) accepted; reviewer confirmed.
- **Adversary AUDIT_CLEAN** (`b9ebf40` cherry-pick): 10 attack classes, **0 findings**,
  25 green pins — false-trigger (no-op patches/block-edits/seeks), true-trigger
  coverage (every style-mutation path), wrong-playhead redraw + playing race, visibility
  purity (no undo step, no style mutation, `not-editing` guard, both chord spellings),
  lifecycle (project switch, remount, preset-while-hidden, fresh-app default), clean-frame
  identity under DPR/geometry stress, **export leakage** (UI-hidden cannot reach the
  worker path), frozen surfaces, handler-registration honesty, and L5 falsifiability (src
  mutations redden the legs — restored).
- **Qualify re-sign** `ae9f2a0` (orchestrator, stash dance): contentHash
  `62791e61…` → `300b9806c46f…` (matches the builder's predicted drift); ACCEPT with AND
  without `public/samples`; qualify-chain verified green individually (qualify-runner
  1/1, qualification-check-adversarial 7/7, model-coverage 1/1).
- **Reviewer APPROVE** @ `ae9f2a0` (zero HIGH/MEDIUM; LOW-1 = ledger lacked the re-sign
  entry — resolved by ledger STEP 4.4). Independent gate re-runs: vitest 11 files / 77
  tests; playwright 15/15; qualification-check ACCEPT both ways; frozen diff EMPTY;
  `overlay.ts` SHA recomputed = pin; adversary 25 pins verified non-vacuous by count.

## Gates

lint ✓ · typecheck ✓ · spec-lint ✓ (45 unit files) · prettier ✓ · full suite ✓
(post-re-sign; the 5 qualify-chain reds resolved) · build + check-bundle ✓ **182.7 KB** /
350 KB · playwright ✓ (preview-style-sync 4/4 + burn-in 3 + gating 4 + sidecars 4 =
15/15, golden suites unedited) · frozen byte-checks ✓ (frozen-paths diff EMPTY;
`overlay.ts` SHA = pin) · qualify re-sign ✓ ACCEPT both-ways · verify:unit ✓ exit 0 ·
reviewer APPROVE · QA_PASSED (harness 11/11 + visual-verifier 5/5) · CI ✓ (run
`48182200565`).

## Deviations from spec

- Spec correction `fd6be6d` (builder finding, adjudicated in ledger STEP 4.2).
- One new src file `src/ui/canvas/caption-visibility.ts` — in-scope dir, shared seam
  between handler and StageMedia wiring (reviewer confirmed).
- Honest finding honored: CC-208.3 aria-pressed pins GREEN at TESTS_RED (unit-117 had
  already fixed the issue's third complaint) — pinned, not rebuilt.

## Follow-ups

- **LOW-1 (W3 reviewer, backlog seed, unchanged)**: `scripts/make-screenshots.ts:21`
  stale embedded `#5c6470` token snapshot.
- **Docs-CI gap (backlog seed)**: docs-only PRs skip CI → formatting drift in `docs/**`
  merges unchecked; orchestrator ritual now includes `prettier --check` on docs files.
- **Frozen-harness SSIM race** (W2 backlog seed, unchanged): `caption-translation.spec.ts:466`
  `afterAll(cleanScratch)` wipes the shared `.night/export-e2e` scratch mid-extraction
  under cross-file parallelism.
- Closeout: remove `.night/review-208` worktree, delete the unit branch (local + remote),
  stop `zipprev-w4`, run-state → W5.
