---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [caption-studio-ui/unit-103-timeline]
workflow: default
mode: AHOTL
---

# unit-126-ruler-label-repaint — timeline ruler labels vanish on a bitmap reset without full-layer invalidation (owner-reported 2026-12-10)

## Description

Owner-reported during the 2026-12-10 local test session (real Chrome, dpr 2, port-4181
preview): **the timeline's ruler time labels intermittently vanish** — "the timeline UI
element underneath the playhead has rendering issues, sometimes the time labels don't
appear" (issue #126). The owner hit it while resizing the video window via the sidebar
handle; the code paths below enumerate every trigger.

Root cause (code read + empirically confirmed 2026-12-11, `.night/canvas-clear-check.mjs`):
the timeline canvas is **content-sized**, gets **cleared on every size sync**, but the
repaint covers the **dirty layers only**:

1. `src/ui/timeline/Timeline.tsx` `syncCanvasSize()` (321–339) assigns `canvas.style.width`
   and calls `renderer.resize()`, which sets `target.width`/`target.height`
   (`src/ui/timeline/renderer.ts:465–471`). Assigning `canvas.width`/`height` **resets the
   canvas bitmap — even when the value is unchanged** (Chromium 2026-12-11: red fill →
   `canvas.width = canvas.width` → pixel reads back `[0,0,0,0]`). `renderer.resize()`
   dirties NO layer.
2. `flush()` (renderer.ts:445–457) repaints ONLY the layers in the dirty set.
3. Two paths reset the bitmap WITHOUT a full invalidation:
   - **ResizeObserver path** (Timeline.tsx:434–441): `syncCanvasSize(); requestFrame()` —
     no `invalidate()`. The timeline lives in `.ws-center` (right of the sidebar), so its
     width tracks the center column: **dragging the sidebar handle** (the owner's trigger),
     a window resize, or any host-size change blanks the canvas; the next paint redraws
     nothing (dirty set empty) and later frames repaint only whatever a store event dirties
     (e.g. the playhead line during playback). The ruler labels — and potentially
     blocks/waveform/snap — stay gone until the next viewport change (pan/zoom →
     `onViewport` → `invalidate()` all) brings them back. Hence "sometimes".
   - **Blocks-change path** (Timeline.tsx:359–369): dirty is set to `blocks` + `handles`
     ONLY, then `syncCanvasSize()` clears the bitmap — after any block-set change (e.g. the
     transcription commit finishing) the ruler/waveform/playhead/snap layers stay cleared
     and unpainted.

Repro (issue): open a project with blocks → drag the sidebar handle (or resize the window) →
ruler labels disappear; ⌘+wheel zoom → they return.

**Fix (adjudicated):** make the bitmap reset honest at its source. `renderer.resize()` is the
single choke point every size-sync routes through (browser `syncCanvasSize` at Timeline.tsx:338,
the L2/initial `resize` at :342); after the `canvas.width/height` assignment it now dirties ALL
six layers, so the next coalesced frame repaints exactly what the reset cleared. This fixes BOTH
buggy paths with no `Timeline.tsx` change (both call `syncCanvasSize` → `resize`). The issue's
alternative — skip the assignment when derived dimensions are unchanged — is **ruled out**: the
frozen adversarial suite counts `target.width` assignments via a Proxy and pins **exactly one
assignment per `syncCanvasSize` call, including identical-dimension ones** ("the cheap honest
path", `zoom-commit-deferral-adversarial.test.tsx` ADVERSE-122.2a:222, 122.7, 122.10), so a
skip-when-unchanged would assign 0 times and redden those legs. Dirtying all is the frozen-safe
shape the issue itself recommends.

## User Stories

**US-126.1 (owner test session)** — Given the timeline with a project, *when* I drag the sidebar
handle (or resize the window) so the timeline host changes size, *then* the ruler time labels —
and the waveform, blocks, snap and playhead — remain painted; they never blank until the next
pan/zoom.
**US-126.2 (regression guard)** — Given the fix, *when* the frozen L2 renderer suites, the
zoom-commit deferral adversarial suite and the FR-122.1 perf gate run, *then* every op-count /
dirty-layer / `widthAssigns` expectation stays green WITHOUT edits (additive-only), and the
wheel-pan / wheel-zoom categories do not regress (they already `invalidate()` all, so
resize's dirty-all is a set-no-op for them).

## Functional Requirements

- **FR-126.1 (honest bitmap reset)** `createTimelineRenderer.resize()` dirties every layer
  (`LAYER_ORDER`) after the `target.width/height` assignment + dpr transform, so the next
  `flush()` repaints all layers the reset cleared. The dirty set is a `Set`, so a caller that
  already `invalidate()`d (the wheel/zoom/`onViewport` paths) is unaffected — dirty-all is
  idempotent with it and coalesces into the SAME single rAF pass (no double repaint).
- **FR-126.2 (frozen surfaces untouched)** No edits to any existing test; the CC-103.4
  dirty-region legs (`renderer.test.ts` playhead-only / clean-frame / coalescing), the
  `widthAssigns` accounting (`zoom-commit-deferral-adversarial.test.tsx`), the component
  recorder legs and the byte-frozen perf-gate viewport table stay green WITHOUT edits.
  Additive-only.

## Technical Specification

Levels per `knowledge/conventions.md` § Testing strategy.

**L2** (`tests/unit/timeline/ruler-repaint.test.ts`, new additive file): the
`renderer.test.ts` furniture — `makeRenderer()` (injected `createCanvasRecorder` +
`createFakeRafs` + `DEFAULT_TIMELINE_PALETTE`), the `state()` snapshot builder, and the
recorder's `countFor(layer)` / `dirtyLayers()` / `stats()` samplers. Legs:

- CC-126.1 (RED-before): (a) after a clean `renderNow`, `dirtyLayers()` is `[]`, and a
  `resize()` re-dirties **all six** layers; (b) a frame scheduled after `resize()` repaints the
  ruler (`countFor('ruler')` grows — not a blank canvas); (c) the blocks-change composition —
  `invalidate('blocks')` + `invalidate('handles')` then `resize()` — still repaints the ruler
  (resize's dirty-all subsumes the partial dirty). On develop all three are RED: `resize()`
  dirtied nothing, so the post-resize frame repainted nothing.
- CC-126.2 (GREEN-before safety pin): `resize()` + `invalidate('playhead')` + two
  `schedule()` calls sit on ONE pending frame and flush ONE pass, dirty clears — the fix's
  dirty-all does not introduce a second repaint (rAF-coalescing + FR-122.1 discipline intact).

**Credit-traceability (unit-127 lesson):** the **vitest** describes lead with their own valid
full tokens (`CC-126.1:` / `CC-126.2:` — the junit name is `describe › test` and
`scripts/lib/junit-trust.ts` `citationsOf` credits only a LEADING full `CC-word.number`), so
both criteria are credited by the deterministic L2 suite. The **e2e** describe is deliberately
PROSE (`ruler labels survive a host resize (issue #126) — real-browser evidence`) so it does
NOT lead-cite — keeping credit off the heavy chromium sweep (`playwrightBackedIds` excludes
CC-126.1/.2; e2e `specLeadingCitations` = `[]`). Shape pinned by
`tests/unit/scaffold/verify-criteria-e2e-backing.test.ts`.

**L5** (`e2e/timeline/ruler-repaint.spec.ts`, new additive file): the proven seed recipe
(`?ziptest=1` → `__zipEditorBridge.openProjectWithMedia(MEDIA_ASSET, SRC)` → `videoReady`) +
a real-browser **ruler-band pixel readback**. The ruler paints a full-width opaque
`palette.bgPanel` background `fillRect(0, 0, cssWidth, lanes.ruler)` (renderer.ts:304–306) and
the playhead line starts at `y = lanes.ruler` (renderer.ts:431), so ONLY the ruler layer paints
the top band — a clean signal. Steps: seed an EMPTY project → wait `timeline-canvas` → count
non-transparent pixels in the top `lanes.ruler·dpr` device-pixel band (baseline > 0 — the
always-on ruler is painted even on an empty project) → `captions-import` a small batch (the
**blocks-change path**: `onStore` dirties blocks+handles then `syncCanvasSize` resets the
bitmap; the reset runs SYNCHRONOUSLY inside the store flush, so the readback is race-free —
unlike the async ResizeObserver host-resize path) → `expect.poll` the band count back above 0
(the honest repaint). The ResizeObserver path (the owner's sidebar-drag trigger) shares the
SAME `resize()` choke point — its mechanism is proven by the L2 legs and its user-visible form
by the CC-126.3 owner check. Numeric-only (SECURITY-03: counts, never transcript content).
`ZIPSCRIBE_CHILD` skip guard per the scaffold doctrine. RED-before: on develop the band reads 0
after the import (bitmap cleared; only blocks+handles repaint, the ruler is not in the dirty
set) and the poll times out.

**Qualification:** `src/ui/timeline/renderer.ts` changes → the qualification `contentHash`
(covers `src/**`, `public/**` non-generated, `models/**`, `package.json`, `pnpm-lock.yaml`)
changes → **re-sign LAST** with `corepack pnpm qualify` on the committed tree AFTER all
`src/**` edits, then prove `node scripts/qualification-check.ts` ACCEPT both WITH and WITHOUT
`public/samples` (`opencode.json` stash dance while the tree carries the owner's dirty config).
Tests/e2e edits alone need no re-sign.

## Completion Criteria

- [ ] **CC-126.1** (L2+L5) A bitmap-resetting `renderer.resize()` dirties all six layers and
  the next coalesced frame repaints them — the ruler time labels (and waveform/blocks/snap/
  playhead) survive a host resize or a blocks-set change instead of vanishing. (RED-before:
  on develop `resize()` dirtied nothing, so the post-resize frame left the cleared layers
  blank until the next pan/zoom.)
- [ ] **CC-126.2** (L2) The fix is surgical: `resize()`'s dirty-all coalesces with concurrent
  invalidations into a SINGLE rAF pass (no double repaint), the frozen `widthAssigns`
  accounting is unchanged, and the CC-103.4 dirty-region discipline + FR-122.1 perf categories
  are intact — the frozen suites stay green WITHOUT edits.
- [ ] **CC-126.3** `[MANUAL]` The owner verifies in real Chrome during the test session
  (preview build, port 4181): dragging the sidebar handle / resizing the window no longer
  blanks the ruler time labels; recorded in the PR/session notes. Never self-ticked.

**Failure cases:** a future `resize()` that stops dirtying all (or a new bitmap-reset path that
bypasses it) reddens CC-126.1; an implementation that repaints on a second pass reddens
CC-126.2; an edited frozen leg is caught by the § Boundaries byte-checks.

## Risks

- **Perf gate (FR-122.1).** The wheelPan/wheelZoom categories already `invalidate()` all before
  their frame, so resize's dirty-all is a set-no-op for them — the frame repaints the same
  layers, one pass. The blocks-change path now repaints all layers instead of blocks+handles,
  but that path fires on block-SET changes (not a measured perf category; `blockClick` is a
  selection change that never calls `syncCanvasSize`). No measured-category regression.
- **Pixel-readback fragility (L5).** The assertion leans on the ruler's opaque full-width
  background fill + `expect.poll` for the repaint frame. If a theme ever made `bgPanel`
  transparent the signal would weaken — the L2 recorder proof (op-count, not pixels) remains
  the creditable gate; the L5 leg is real-browser supplementary evidence, CI-owned.
- **Local sweep caveat (unit-124 precedent).** The local chromium sweep reddens on the unrelated
  CC-110.4 `perf-1k-expand` (macOS-specific, issue #129), so local `verify:unit` zero-credits
  e2e evidence; CI owns the per-PR sweep.

## Boundaries

- **In scope:** `src/ui/timeline/renderer.ts` (`createTimelineRenderer.resize()` — dirty all
  after the backing-store assign, the one honest-reset line),
  `tests/unit/timeline/ruler-repaint.test.ts` (new), `e2e/timeline/ruler-repaint.spec.ts`
  (new), this unit file.
- **Out of scope:** `src/ui/timeline/Timeline.tsx` (both buggy paths route through `resize()` —
  no component change needed); the issue's skip-when-unchanged alternative (ruled out by the
  frozen `widthAssigns` accounting); `src/ui/canvas/overlay.ts` `resize(geometry, dpr)` (a
  DIFFERENT renderer — 2-arg signature, not `createTimelineRenderer`); `MIN_*`/clamp policy;
  issue #121 (playhead auto-follow — coordinate, but it touches the same renderer only via
  viewport state, not `resize()`); any existing test (additive-only); `src/engine/**`.

## Docs to consult

Issue #126 (full root-cause read + repro); `unit-103-timeline.md` (renderer/layers contract);
`unit-127-resize-handle-direction.md` (credit-traceability + qualification template);
`knowledge/conventions.md` § Testing strategy + § Exit gates; `tests/unit/timeline/renderer.test.ts`
(frozen dirty-region legs); `tests/unit/timeline/adversarial/zoom-commit-deferral-adversarial.test.tsx`
(frozen `widthAssigns` accounting); `tests/unit/timeline/helpers/canvas-recorder.ts` +
`tests/unit/editor/helpers/fake-rafs.ts` (L2 furniture); `e2e/timeline/zoom-commit-latency.spec.ts`
(`bootAndSeed` recipe); `.night/canvas-clear-check.mjs` (empirical bitmap-reset proof).

## Exit gate (`knowledge/conventions.md` § Exit gates)

**Builders MUST run `corepack pnpm exec prettier --check` (write to fix) on ALL changed files +
`corepack pnpm typecheck` + `corepack pnpm test` locally BEFORE "READY TO PUSH" — `pnpm lint`
(eslint) does NOT cover prettier; the CI L0 formatting step does.**
`verify:unit --from-branch` exit 0 on CI (CC-126.1/.2 credited; CC-126.3 `[MANUAL]` excluded;
local zero-credit caveat per issue #129 — CI owns the sweep) · `lint` · `typecheck` ·
`spec-lint` · `pnpm test` (timeline renderer + component + adversarial suites green WITHOUT
edits) · `build && check-bundle` (≤ 350 KB) ·
`corepack pnpm exec playwright test e2e/timeline/ruler-repaint.spec.ts --project=chromium`
green · frozen regression legs green WITHOUT edits:
`tests/unit/timeline/renderer.test.ts` + `tests/unit/timeline/adversarial/zoom-commit-deferral-adversarial.test.tsx`
+ `tests/unit/timeline/timeline-component.test.tsx` (dirty-region / `widthAssigns` / recorder) ·
frozen byte-checks per § Boundaries (no existing test edited; the perf-gate viewport table
untouched) · `node scripts/qualification-check.ts` ACCEPT — **`src/**` changed → re-sign LAST
with `corepack pnpm qualify` on the committed tree AFTER all `src/**` edits, then prove ACCEPT
both with and without `public/samples`**.