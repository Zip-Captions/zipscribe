---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [caption-studio-ui/unit-103-timeline, caption-studio-ui/unit-105-command-system]
workflow: default
mode: AHOTL
---

# Unit 122: Zoom-commit latency — the ⌘=/⌘− commit path clears the frozen 16 ms p95 with headroom under sustained contention (#95)

## Description

Issue #95 (surfaced honestly during #93 flake-determinism, NOT fixed there — frozen
`src`): under a **constant 6× CDP CPU-throttle** the app's real zoomKey input→state
p95 is **15.5–17.9 ms** (round medians ~13) — within ~1 ms of the frozen
`P95_BUDGET_MS = 16`. CI is bimodal (steady ≤5×-equivalent), so the frozen gate is met
at realistic CI load and CC-103.4/CC-10.2 stay green — but at sustained 6× the
zoom-commit path is marginal, and no majority-of-rounds estimator could hold 8/8 there
without a forbidden min/best-of or loosening the frozen budget (both disallowed by the
[RULING]).

The frozen gate (`e2e/timeline/perf-10k-latency.spec.ts`, CC-103.4/CC-10.2/CC-I2.4/CC-11.3)
measures **input→STATE** — the moment the bridge's `pxPerSec` moves — polled on a 2 ms
timer (`measureZoom`, unit-11 FR-11.5), verdict = **median of per-round p95** over 5
rounds of 30 samples, 6 discarded warmups, bounded inter-round settle. Every constant,
the estimator and the non-vacuity guards are FROZEN (docs/spikes/2026-12-01-frozen-e2e-flake-determinism.md
+ 2026-12-02-frozen-e2e-flake-determinism-2.md).

### Root cause (code-verified by the orchestrator, 2026-12-09, develop `0aa60c2`)

One ⌘= press's synchronous critical path (the sampler's 2 ms poll can only observe the
state move AFTER the whole task yields, so everything below lands inside the measured
latency):

1. `window keydown` → command keymap match → `dispatch('timeline.zoom-in')` →
   `Timeline.tsx:452` handler → `controller.zoomIn()` (`controller.ts:471-473`).
2. `zoomKey(viewport.get(), 1, widthPx)` — pure O(1) math (`viewport.ts:68-74`).
3. `viewport.set()` — `current` updated BEFORE listeners (`viewport.ts:123-128`) — the
   state-move point the sampler observes; listener loop then runs synchronously.
4. `onViewport` (`Timeline.tsx:344-348`) — the suspects, all synchronous in the keydown
   task:
   - `syncCanvasSize()` (`Timeline.tsx:288-305`) — content-width recompute +
     `canvas.style.width` assign + `renderer.resize()` → **dpr-scaled backing-store
     reallocation on EVERY zoom press** (at 10k-block density `duration × pxPerSec` is
     ~24k–120k CSS px, clamped by `BACKING_STORE_MAX_PX`);
   - `renderer.invalidate()` — all-layers dirty flags (cheap);
   - `requestFrame()` — rAF-coalesced paint (ASYNC — already off the critical path);
   - **`flushSync(() => bumpViewportRender(...))`** (`Timeline.tsx:347`) — a full
     **synchronous React re-render of the Timeline panel** on every viewport change, per
     the flushSync-on-notify doctrine (`Timeline.tsx:172-178`).

The rAF-coalesced DRAW is already off the path; the **React bump and the backing-store
realloc are not**. The issue's candidate root ("synchronous work in the zoom-commit
reducer/commit") is confirmed at the panel-binding layer, not in the pure math
(`viewport.ts` is O(1) and golden-pinned).

### Also in scope (frozen-src follow-up from #93)

`src/state/project.ts:109-115` — `setProjectName` **silently no-ops** when
`project === null` (the root of the CC-204.8 offline-autosave race hardened e2e-side in
#93). Plan § W5: explicit guard/warning (dev-visible, no user-copy regression); tiny
additive change, same unit.

### [RULING — from the plan `docs/ops/overnight-plan-2026-12-06.md` § W5; do NOT re-decide]

Reaffirms #93 doctrine: the frozen e2e gate, budget (`P95_BUDGET_MS = 16`), estimator
(median-of-per-round-p95, NEVER min/best-of) and non-vacuity guards are
**byte-untouchable**. This is a **src-side perf unit** — profile the ⌘=/⌘− handler →
timeline state commit path and remove work from the critical path (defer, memo, or
split the commit). Target: clears 16 ms with headroom under sustained 6× (measure with
the existing harness OUTSIDE the frozen spec; report numbers in the unit report under
Measurements).

## User Stories

**US-122.1** As a keyboard user, ⌘=/⌘− zoom commits inside the frozen p95 budget with
headroom at 10k-block density under sustained contention — the zoom feels immediate and
never drops or queues input.
- *Given* 10 000 blocks loaded and keyboard focus on the timeline, *when* I press ⌘=
  20 times (alternating ⌘−), *then* every press commits (pxPerSec moves toward the
  clamp, monotone per direction), no input is dropped or queued after keyup, and the
  ruler re-graduates visibly.

**US-122.2** As a developer, renaming a project with no project open is an explicit
dev-visible no-op, not a silent drop.
- *Given* `project === null`, *when* `setProjectName("x")` is called, *then* a static
  dev-visible warning fires (SECURITY-03: never interpolate the name or any user
  content), state is unchanged, nothing throws; *with* a project open the rename
  behaves exactly as today (name + `updatedAt`, no warning, no undo step).

## Functional Requirements

**FR-122.1 (commit-path latency).** The zoom-commit critical path carries only the work
required before the state move (keymap match → dispatch → pure zoom math →
`viewport.set` current-update). The backing-store re-derivation and the panel React bump
move OFF the keydown task (defer into the existing rAF-coalesced frame, let React batch,
or split the commit — builder's choice after profiling). Constraints: (a) state-move
semantics unchanged — every press commits `pxPerSec` (the frozen spec's non-vacuity
predicate); (b) the coalesced paint still renders into a truthful canvas (the realloc is
"the canvas truth-reset the next coalesced paint renders into" — moving it INTO the frame
callback preserves that); (c) the frozen L2 suites stay green WITHOUT edits — they define
what "synchronous DOM" must remain (the flushSync-on-notify doctrine at
`Timeline.tsx:172-178` describes the `useSnapshot` STORE→React binding — the `onStore`
path — which stays untouched; the viewport bump is a separate concern and the reviewer
adjudicates its new placement).

**FR-122.2 (zoom-math parity).** `zoomKey`/`anchorZoom`/`fitViewport`/`panBy`/`timeToX`/
`xToTime` stay byte-identical (pure, golden-table-pinned); the same input sequence
produces identical committed `{t0, pxPerSec}` before and after the fix.

**FR-122.3 (setProjectName guard).** `src/state/project.ts` `setProjectName`: explicit
guard when `project === null` — dev-visible warning with a STATIC message (SECURITY-03:
no name/content interpolation), no state change, no throw. The with-project path is
byte-behavior-identical (rename + `updatedAt` via the existing setState; no warning; no
undo step — name stays outside history as today).

**FR-122.4 (history/undo untouched).** Viewport commits remain outside history (viewport
is a separate holder, not `app.project`/`app.editor`); the guard adds no undo step.

## Technical Specification

- **Profile FIRST** (the [RULING] ask): measure the input→state task breakdown under
  sustained 6× CDP throttle — dispatch overhead / zoom math / `viewport.set` /
  `syncCanvasSize` (realloc) / `invalidate` / `flushSync` render — and report the
  breakdown + before/after p95 numbers in the unit report under **Measurements**. The
  measurement harness lives OUTSIDE the frozen spec (standalone script under `scripts/`
  or `.night/` tooling — dev tool, never a CI gate; the #93 saga forbids perf assertions
  in regular suites).
- **Fix shape (constraints pinned, mechanism open):** the suspects are `Timeline.tsx`
  `onViewport` (the `flushSync` bump + `syncCanvasSize`) and, if profiling implicates
  them, the controller wiring. `viewport.ts` math + holder semantics (current-before-
  listeners) stay as-is — the state-move point is what the frozen gate observes.
- **No-regression legs** (frozen, must stay green WITHOUT edits): the frozen perf spec
  (`e2e/timeline/perf-10k-latency.spec.ts` — runs as-is in CI; its titles CC-103.4/
  CC-I2.4/CC-10.2/CC-11.3 are NOT reused by new legs); `e2e/timeline/keyboard-only.spec.ts`
  (⌘=/⌘−/⌘0 operability, CC-103.5); `tests/unit/timeline/**` (golden table
  `viewport-golden`, `controller-commands`, `renderer`, `constraints`,
  `keyboard-live-region`); the registry snapshot (`tests/unit/commands/**` — the
  `timeline.zoom-in/out/fit` rows are existing frozen table rows); the bridge contract
  (`tests/unit/timeline/unit103-api-contract.d.ts`, `src/ui/timeline/bridge-seam.ts`,
  `src/ui/testing/timeline-bridge.ts`). Orchestrator pre-check (2026-12-09): NO timeline
  L2 suite asserts `style.width`/`clientWidth`/`flushSync` synchronously after a zoom
  (grep over `tests/unit/timeline/*.test.ts*`) — the builder must still run the full
  frozen timeline suites unedited.
- **Frozen list (byte-untouchable):** `e2e/timeline/perf-10k-latency.spec.ts`;
  `fixtures/golden/timeline/viewport-mapping.json`; the pure math functions + holder
  semantics in `src/ui/timeline/viewport.ts` (the file itself may be edited ONLY if the
  fix requires — the expected fix lives in `Timeline.tsx`); registry rows/labels;
  `unit103-api-contract.d.ts`; `bridge-seam.ts`/`timeline-bridge.ts` read surface.
  `src/state/project.ts` is NOT frozen (the plan puts the guard in scope) — additive
  change only.
- **RED-before predictions:** the measurement shows marginal p95 (15.5–17.9 ms under
  sustained 6×) BEFORE the fix; the parity/preservation legs (FR-122.2, FR-122.4, frozen
  suites) are GREEN before and after (they pin, not fix); the `setProjectName` warning
  leg is RED before (silent no-op) and GREEN after.
- **Engine purity:** all changes are `src/ui/**` + `src/state/**` (React allowed there);
  no engine/worker surface touched.

## Completion Criteria

- [ ] **CC-122.1** `[MANUAL]` (L5 measurement, REPORTABLE — not a CI gate; the #93
      doctrine forbids perf assertions in regular suites, so the measurement is a
      report procedure: the harness runs at unit time and the numbers land in the unit
      report) Under sustained 6× CDP
      CPU-throttle at 10k blocks, the zoomKey input→state p95 (median-of-per-round-p95,
      the frozen estimator, measured OUTSIDE the frozen spec) clears 16 ms with headroom;
      the task breakdown + before/after numbers are in the unit report under Measurements.
- [ ] **CC-122.2** (L2+L5) Behavior preservation: zoom-math golden parity; a 20-press
      ⌘=/⌘− sequence commits on EVERY press (pxPerSec monotone toward the clamp per
      direction; no dropped/queued input after keyup); the ruler re-graduates (ticks
      reflect the new pxPerSec — observable via the bridge/L5); the coalesced paint still
      renders a truthful canvas after the deferral.
- [ ] **CC-122.3** (L2) `setProjectName` guard: `project === null` → static dev-visible
      warning, no state change, no throw; with project → rename + `updatedAt`, no warning,
      no undo step.
- [ ] **CC-122.4** (frozen + reviewer) Frozen surfaces byte-untouched (frozen list
      above); frozen perf spec + keyboard-only + timeline L2 suites green WITHOUT edits;
      reviewer confirms the fix's synchronous/deferred boundary (what must stay sync vs
      what moved off the task) respects the flushSync-on-notify doctrine and the frozen
      non-vacuity predicates.
- [ ] **CC-122.5** `[MANUAL]` Live-app QA: zoom interaction feels right (10k-block
      fixture, keyboard focus on the timeline, 20 presses, no dropped/queued input after
      keyup, visible ruler re-graduation); renaming with no project open is a visible
      no-op (warned, not silent). Perf numbers verified by the report's measurement
      evidence — QA confirms the UX invariants.

`CC-122.x` via a leading test title (`test('CC-122.x: …')` from day one — the
unit-116/117/121 junit-trust pattern).

## Risks

- **Deferring the React bump breaks a frozen L2 suite that asserts DOM synchronously
  after viewport changes.** Pre-checked: no timeline L2 suite does (grep 2026-12-09);
  the doctrine comment describes the `useSnapshot` store binding (`onStore` path), which
  stays untouched. Builder runs the full frozen timeline suites unedited; reviewer
  adjudicates the new placement.
- **Backing-store realloc deferral leaves a stale-sized canvas for one frame.** The
  frozen spec's non-vacuity predicate is the bridge `pxPerSec` move (not canvas dims);
  the anchor-zoom test is state-based (`timeAtX`). The realloc comment itself says the
  next coalesced paint renders into it — moving it into the frame callback preserves
  paint truth. L5 ruler-re-graduation + a canvas-size-after-paint leg cover it.
- **Perf-measurement flakiness.** The measurement harness is REPORTABLE, never a CI gate
  (#93 doctrine). CI keeps the frozen spec exactly as-is — its bimodal behavior is
  documented and accepted.
- **Warning noise / content leak.** The `setProjectName` warning is STATIC (no name or
  user content — SECURITY-03); console-hygiene legs cover it.

## Boundaries

- **In scope:** `src/ui/timeline/Timeline.tsx` (`onViewport` / canvas-size wiring),
  `src/ui/timeline/controller.ts` (only if profiling implicates it), `src/state/project.ts`
  (the `setProjectName` guard — additive), new L2 legs, the measurement tooling.
- **Out of scope:** any e2e measurement change (#93 doctrine); budget/estimator/warmup/
  settle changes; the OTHER frozen perf categories (wheelPan/wheelZoom/rulerClick/
  blockClick/playheadDrag — all inside the frozen spec, untouched); zoom-math changes;
  the history/undo model; user-facing copy; the `useSnapshot` store→React binding.

## Docs to consult

- `docs/spikes/2026-12-01-frozen-e2e-flake-determinism.md` +
  `docs/spikes/2026-12-02-frozen-e2e-flake-determinism-2.md` (#93 doctrine record)
- `e2e/timeline/perf-10k-latency.spec.ts` (the frozen gate — read as contract; header
  comments carry the unit-10/11 history)
- `src/ui/timeline/Timeline.tsx:145-350` (useSnapshot doctrine, buildRenderState,
  requestFrame, onStore/onViewport, syncCanvasSize)
- `src/ui/timeline/viewport.ts` (pure math + ViewportState holder)
- `src/state/project.ts:109-115` (setProjectName)
- `knowledge/conventions.md` § Testing strategy / § Exit gates

## Exit gate (`knowledge/conventions.md` § Exit gates)

CC-122.2–.4 proven with tests; CC-122.1 `[MANUAL]` (measurement run at unit time —
builder profiles before/after, orchestrator re-verifies; numbers in the report under
Measurements); CC-122.5 `[MANUAL]` at QA/owner. lint ✓ typecheck ✓ test ✓
coverage thresholds ✓ build + bundle ✓ frozen byte-checks ✓ qualify re-sign (ACCEPT
both-ways) ✓ `verify:unit --from-branch` exit 0 ✓ reviewer APPROVE ✓ QA_PASSED ✓
CI_GREEN ✓.