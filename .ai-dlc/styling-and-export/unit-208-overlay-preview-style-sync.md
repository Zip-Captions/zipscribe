---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [unit-201-styling-engine, unit-202-export, caption-studio-ui/unit-102-editor-core-playback, caption-studio-ui/unit-105-command-system, caption-studio-ui/unit-117-dialog-and-control-a11y]
workflow: default
mode: AHOTL
---

# unit-208-overlay-preview-style-sync — the stage preview reflects style presets and ⌘\ visibility (#56)

## Description

Issue #56 (independent UX review 2026-11-26, HEAD `7819d70`, measured vision-free): with a
project loaded and the playhead parked inside cue 2, clicking each Style preset changed the
form fields 4/4 but the `caption-canvas` data-URL hash stayed **identical** for base + all
4 presets (`1104x621:-278796374:60774`) — the preview does not reflect the preset, not even
background-box on/off. Separately, `⌘\` (Toggle caption visibility, design.md:127 keymap row)
twice left the canvas hash unchanged while the same canvas DOES redraw for layout changes
(`Ctrl+Alt+3`) — the toggle has no observable effect. Preset buttons exposed no `aria-pressed`.
Severity: **major** — styling cannot be evaluated before export.

**Root-cause status (code-verified by the orchestrator 2026-12-08, on current develop):**

1. **Stale-pixel redraw gap (the preset defect).** The overlay layer renders ONLY from the
   arbitrator's playhead samples — `overlay.ts` `start()` subscribes `(playhead) =>
   renderer.render(playhead, getProject())`, and the layer's doc comment pins the contract:
   "every flushed frame while playing, plus synchronously on seek". A style/preset change
   emits NO sample, so no redraw is scheduled; the canvas keeps the pixels of the last
   playhead-driven frame. The style DATA path is healthy — `render()` re-reads
   `getProject()` per sample and `renderNow()` draws `lastProject.style` fresh — so the fix
   is a **trigger**, not a data path. The issue's alternative hypothesis ("the overlay does
   not draw the active cue at all") is REFUTED: `resize()` calls `renderNow()` with the
   stored playhead/project, which is exactly why `Ctrl+Alt+3` changed the hash — the cue
   draws; it just never redraws on style change.
2. **⌘\ is a documented no-op.** `registry.ts:159-160` carries the binding (`Meta+\` /
   `Ctrl+\`, `when: 'not-editing'`, label `Toggle caption visibility` at `:429`), but
   `useEditorCommands.ts:10-12` deliberately registers NO handler — "caption overlay
   rendering/preview is Intent 3 … the binding is the documented no-op **until that intent
   lands**". Intent 3 HAS landed (unit-201/202 merged; intent status: non-deploy work
   COMPLETE) — the comment is stale and this unit makes the binding land. design.md:127 is
   the mandate: `| Toggle caption visibility | ⌘\ | preview |`.
3. **aria-pressed is ALREADY FIXED — do not re-build.** Measured at HEAD `7819d70`
   (2026-11-26), but unit-117 (#64 defect 7) landed the selected-state exposure since:
   `StyleTab.tsx:116-131` — the APPLIED preset exposes `aria-pressed="true"` (and only it;
   one truth source: `style-preset` sets `project.style` to the preset's complete patch, so
   "applied" = the preset shape matches, and a manual patch leaves the preset shape). This
   unit PINS that behavior; if the pin is red, that is an honest finding (W2 CC-120.2
   precedent), not a rebuild.

Evidence: `docs/ux-review-evidence/2026-11-27/J-05/measurements.json → presets` +
`preset-preset-*.png` + `dom-02-presets.txt`; `J-12c/measurements.json → keymap2`; repro
drivers `.night/ux-J-05.mjs` + `.night/ux-J-12c.mjs` (both present).

### [RULING — from the plan `docs/ops/overnight-plan-2026-12-06.md` § W4; do NOT re-decide]

1. **Bind `⌘\` to preview-caption visibility per design.md.** The handler registers (the
   stale no-op comment goes away with it); the toggle flips the stage preview between the
   drawn cue and a clean frame. View state — it must NOT create an undo step and must NOT
   touch `project.style` or history.
2. **Preset buttons expose selected state (`aria-pressed`)** — already true via unit-117;
   this unit pins it (no rebuild).
3. **Acceptance (plan, verbatim):** L5 preset-distinctness leg — cue parked inside cue 2 →
   click each preset → canvas hash pairwise-distinct 4/4 + distinct from base; `⌘\` toggles
   between hashed-visual and clean-frame (hash A/B/A); preset click sets `aria-pressed`;
   **export path untouched** (golden export suites stay green).

## User Stories

**US-208.1 (US-3.1.2 / #56)** — Given a project with captions and the playhead inside a cue,
*when* I click each Style preset, *then* the stage preview canvas changes distinctly per
preset — I can evaluate styling before export.
**US-208.2 (US-205.1 / #56)** — Given the stage preview drawing a cue, *when* I press `⌘\`
twice, *then* the preview toggles between the drawn caption and a clean frame (and back) —
the design.md:127 binding is live.
**US-208.3 (US-3.1.4 / #56)** — Given the preview now reflects style, *when* I export, *then*
burn-in output is unchanged — the shared renderer and the golden export suites stay green.

## Functional Requirements

- **FR-208.1 (style-change redraw trigger)** A `style-preset` / `style-patch` dispatch (or
  any `project.style` change) schedules a stage-canvas redraw at the CURRENT playhead —
  the canvas reflects the new style without needing a seek/playback event. Mechanism is the
  builder's; PREFERRED: a UI-layer subscription (StageMedia/overlay layer) that re-renders
  on style-slice change. The arbitrator's emission semantics are SHARED with the unit-103
  timeline repaint — do NOT change them unless root-cause verification proves the trigger
  cannot live in the UI layer (name it in the report if so).
- **FR-208.2 (⌘\ visibility handler)** `view.captions-toggle` gains a registered handler
  (the `useEditorCommands.ts` no-op comment is removed/replaced): the toggle flips preview
  caption visibility — drawn cue ↔ clean frame (cleared canvas; the clean-frame hash equals
  the no-visible-cues frame). The state is orthogonal to style (survives preset clicks and
  style changes), view-only (NO undo step, NO `project.style`/history mutation), and keeps
  the registry's `when: 'not-editing'` guard. No new registry row is needed (the binding +
  label already exist — registry-snapshot doctrine: a NEW binding would need a new row
  first; this unit registers a handler for an existing row).
- **FR-208.3 (aria-pressed pin)** The unit-117 semantics are pinned, not rebuilt: after a
  preset click the applied preset button has `aria-pressed="true"`, the others `"false"`;
  a manual style patch that breaks the preset shape clears it. (Honest-finding clause: if
  any of this is red, it is a finding — W2 CC-120.2 precedent.)
- **FR-208.4 (shared renderer + export frozen)** `src/engine/export/overlay.ts` is
  BYTE-IDENTICAL (unit-201 shared-renderer contract — the UI may not fork a second
  renderer; US-3.1.4 preview/burn-in parity stands). The golden export suites stay green
  WITHOUT edits: `e2e/export/burn-in.spec.ts`, `e2e/export/gating.spec.ts`,
  `e2e/export/sidecars.spec.ts`, `e2e/export/unit207-burnin-surfacing.spec.ts`,
  `e2e/export/webkit-export.spec.ts`. The fix lives in the trigger/visibility layer, never
  in the renderer's draw path.
- **FR-208.5 (scope guard)** No change to: the arbitrator's emission semantics (unit-103
  shared rAF — unless FR-208.1's named exception), `registry.ts` rows/labels (exist),
  `StyleTab.tsx` semantics (pin only), history/undo commands, fixtures, pins,
  `playwright.config.ts`. SECURITY-03: no new content surfaces (canvas pixels only; the
  console-capture hygiene of touched suites stays green).

## Technical Specification

Levels per `knowledge/conventions.md` § Testing strategy. **Root-cause-first obligation**:
before building, the test-author RUNS the repro drivers (`.night/ux-J-05.mjs`,
`.night/ux-J-12c.mjs`) or an equivalent harness measurement and confirms/refutes the
root-cause status above WITH EVIDENCE (canvas-hash-before/after per step). If the root
cause differs from the characterization, STOP and name it in the report (do not silently
re-decide). **L2** (vitest, colocated): the ⌘\ handler registration + toggle semantics
(view state flips; no history/undo step; orthogonal to style), the aria-pressed pin
(unit-117 semantics), and the trigger wiring at the level it lives in (e.g. a style-slice
change schedules the layer re-render — mechanism-dependent). **L5** — Playwright chromium
on the production preview build, the issue's own methodology: load a captions project (the
`e2e` intake convention), park the playhead inside cue 2, hash `caption-canvas`
(`toDataURL`); click each preset → hash pairwise-distinct 4/4 + distinct from base; `⌘\`
twice → hash A/B/A (A = drawn cue, B = clean frame); `aria-pressed` observed per click.
**No-regression legs** (frozen, must stay green WITHOUT edits): the five golden export
suites (FR-208.4); `tests/unit/commands/**` (registry snapshot — the `view.captions-toggle`
rows are existing, frozen table rows; builder correction 2026-12-08: an earlier draft named
`e2e/commands/**`, which does not exist — the command surface is L2-gated by
`tests/unit/commands/**` and the ⌘\ chord is exercised e2e by the CC-208.2 L5 legs);
unit-117's a11y legs.
**Byte-identical frozen checks** (assert where feasible + reviewer diff):
`git diff origin/develop..HEAD -- src/engine/export/overlay.ts
e2e/export tests/unit/commands/registry.test.ts` is EMPTY. `verify:unit` credits each
untagged `CC-208.x` via a leading title (`test('CC-208.x: …')` from day one — the
unit-116/117 lesson). Qualify: `src/**` changes → re-sign LAST (`corepack pnpm qualify` on
the committed tree, AFTER all `src/**` edits) and prove ACCEPT both with and without
`public/samples` (`opencode.json` stash dance if the tree is dirty).

**Test status (2026-12-08, spec authored):** root-cause status code-verified by the
orchestrator (see Description); TESTS_RED lands the L2 suites + the L5 preset-distinctness
and ⌘\ legs and re-verifies RED on the pre-builder tree (the orchestrator re-runs).

## Completion Criteria

- [ ] **CC-208.1** (L5) Preset distinctness: cue parked inside cue 2 → click each of the 4
  presets → `caption-canvas` hash pairwise-distinct 4/4 AND distinct from the base-state
  hash. (RED-before: identical hash base + 4/4 — the issue's measurement.)
- [ ] **CC-208.2** (L2 + L5) `⌘\` toggles preview caption visibility: hash A/B/A (drawn ↔
  clean frame ↔ drawn); the handler is registered (the documented no-op is gone); the
  toggle creates no undo step and does not mutate `project.style`; orthogonal to style
  (preset click while hidden keeps hidden; toggle while a new style is applied shows the
  new style). (RED-before: hash unchanged both presses.)
- [ ] **CC-208.3** (L2) aria-pressed pin: applied preset `"true"`, others `"false"` after
  click; a manual patch that breaks the preset shape clears it (unit-117 semantics —
  honest-finding clause applies).
- [ ] **CC-208.4** (L2 + reviewer) Frozen surfaces: `src/engine/export/overlay.ts`
  byte-identical; the five golden export suites green WITHOUT edits; registry rows/labels
  untouched; the shared-renderer import-graph rule holds (only `engine/export/overlay.ts`
  draws captions — no second renderer forked in the UI).
- [ ] **CC-208.5** `[MANUAL]` QA in the live app (production preview build): Style tab →
  each preset → distinct canvas; `⌘\` twice → visible toggle; `aria-pressed` observed;
  screenshots per preset to `.night/qa/`; recorded in the QA report.

**Failure cases:** a preset click that leaves the canvas hash unchanged (the defect) reddens
CC-208.1; a `⌘\` press that does nothing (the no-op) reddens CC-208.2; a toggle that creates
an undo step or mutates style/history reddens CC-208.2's L2 legs; an export-path change
reddens the golden suites; forking a second caption renderer reddens the import-graph
check; editing a frozen registry row reddens the snapshot.

## Risks

- **Arbitrator blast radius (highest).** The single rAF loop + playhead samples are shared
  with the unit-103 timeline repaint (`context.ts:72` — "the same driver the arbitrator
  runs on"). Changing emission semantics could ripple into frozen timeline legs. The
  preferred fix keeps the trigger in the UI layer (StageMedia/overlay); the arbitrator path
  is the named exception only.
- **Clean-frame hash definition.** The B hash must equal the no-visible-cues frame (the
  renderer's `visible.length === 0` early-return already clears) — the toggle's hidden state
  must produce exactly that frame, not a half-drawn one.
- **History purity.** The toggle is view state; routing it through any command that folds
  into history would violate FR-208.2 (the unit-118 undo-scope doctrine: view toggles are
  not undo steps).
- **Stale-comment discipline.** The `useEditorCommands.ts:10-12` no-op comment MUST be
  removed/replaced when the handler lands — leaving it would re-document a lie (the
  reviewer checks).
- **fonts.ready interaction.** `renderNow` is re-run on `document.fonts.ready` (existing
  path); the new trigger must not double-render in a way that breaks the coalescing rules
  (unit-102) — mechanism detail for the builder, gated by the frozen suites.

## Boundaries

- **In scope:** `src/ui/canvas/overlay.ts` (layer trigger/visibility),
  `src/ui/canvas/caption-renderer.ts` (visibility skip), `src/ui/shell/StageMedia.tsx`
  (wiring/subscription), `src/ui/commands/useEditorCommands.ts` (handler registration +
  stale-comment removal), pin-only touches to `src/ui/style/StyleTab.tsx` IF a test hook
  is genuinely required (justify in the report), new tests + e2e legs, this unit file.
- **Out of scope:** `src/engine/export/overlay.ts` (byte-identical); the arbitrator's
  emission semantics (unit-103 shared rAF — FR-208.1 named exception only); `registry.ts`
  rows/labels; history/undo commands; `StyleTab.tsx` semantics (pin only); golden export
  suites; fixtures; pins/`package.json`; `playwright.config.ts`; new dependencies; any
  `[DEPLOY]`/Cloudflare work; re-deciding the [RULING].

## Docs to consult

`knowledge/conventions.md` § Testing strategy, § Exit gates; `knowledge/design.md:127`
(the ⌘\ keymap row) + § Design tokens; issue #56 body (measurements + methodology);
`docs/ux-review-evidence/2026-11-27/J-05/` + `J-12c/`; repro drivers `.night/ux-J-05.mjs`
+ `.night/ux-J-12c.mjs`; `.ai-dlc/styling-and-export/unit-201-styling-engine.md` (shared
renderer + style slice + US-3.1.4 parity), `unit-202-export` (golden suites),
`caption-studio-ui/unit-105-command-system.md` (registry/handler doctrine),
`unit-102-editor-core-playback.md` (coalescing rule), `unit-117-dialog-and-control-a11y.md`
(aria-pressed precedent), `unit-118` (undo-scope doctrine); plan § W4 (authoritative
scope + [RULING] + QA procedure).

## Exit gate (`knowledge/conventions.md` § Exit gates)

**Builders MUST run `corepack pnpm exec prettier --check` (write to fix) on ALL changed files +
`corepack pnpm typecheck` + `corepack pnpm test` locally BEFORE "READY TO PUSH" — `pnpm lint`
(eslint) does NOT cover prettier; the CI L0 formatting step does.**
`verify:unit --from-branch` exit 0 (CC-208.1–.4 credited; CC-208.5 `[MANUAL]` excluded) ·
`lint` · `typecheck` · `spec-lint` · `pnpm test` (new suites green; commands/registry
snapshot green) · `build && check-bundle` (≤ 350 KB) ·
`corepack pnpm exec playwright test e2e/export <new legs> --project=chromium` green
(golden export suites WITHOUT edits + new L5 legs) · frozen byte-checks per § Technical
Specification (diff EMPTY on the frozen list) · `node scripts/qualification-check.ts`
ACCEPT — **`src/**` changed → re-sign LAST with `corepack pnpm qualify` on the committed
tree AFTER all `src/**` edits, then prove ACCEPT both with and without `public/samples`**.