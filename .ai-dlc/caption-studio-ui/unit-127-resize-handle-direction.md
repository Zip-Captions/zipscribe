---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [caption-studio-ui/unit-101-workbench-shell, caption-studio-ui/unit-103-timeline]
workflow: default
mode: AHOTL
---

# unit-127-resize-handle-direction — timeline resize handle follows the cursor (owner-reported 2026-12-10)

## Description

Owner-reported defect during the 2026-12-10 local test session (real Chrome, port 4181
preview): **the timeline resize handle drags in opposition to the mouse** — "the drag handle
that allows me to make it taller or shorter actually moves in opposition to my mouse movement
instead of following the cursor position, so dragging it down moves the bar up" (issue #127).

Root cause (code read, confirmed — `src/ui/shell/Workbench.tsx` `ResizeHandle` ~306–338):

```ts
const vertical = region === 'sidebar'
// pointerdown:  dragRef.current = { origin: vertical ? event.clientX : event.clientY, size: value }
// pointermove:
const delta = (vertical ? event.clientX : event.clientY) - dragRef.current.origin
onResize(dragRef.current.size + delta)
```

The timeline handle sits ABOVE the timeline panel (`.ws-center` flex column: stage section →
`ResizeHandle region="timeline"` → `section.ws-timeline` with inline `height: timelinePx`;
the timeline's bottom edge is fixed — the status bar renders outside `<main>`). Dragging the
handle DOWN (+ΔclientY) should SHRINK the timeline — the boundary follows the cursor down —
but `size + delta` GROWS it, so the timeline's top edge (and the handle itself) move UP,
opposite the cursor. The sidebar handle has the correct sign: it sits at the sidebar's RIGHT
edge, dragging right (+ΔclientX) grows `sidebarPx`, and the handle follows the cursor. Only
the row (timeline) handle is inverted.

**Secondary finding (issue #127, verified at code level, NOT this unit's scope):**
`MIN_TIMELINE_PX = 120` while the timeline's content stack is fixed (~144 px lanes —
ruler 24 + waveform 48 + blocks 72 (`Timeline.tsx` `LANES`) — plus toolbar + inspector ≈
200+ px), and `.ws-timeline` (workbench.css:298) carries NO overflow rule: at the minimum
panel height the content spills toward the status bar. The sign fix makes the minimum
reachable by normal dragging, so the containment strategy becomes user-visible — but it is a
design decision (clip vs scroll vs responsive lanes; raising the minimum contradicts #127's
frozen-surface note "clamp/persist policy stays … unchanged") and is deferred to a tracked
follow-up unit. The owner ranked #127's sign fix as the smallest of the filed defects; mixing
a CSS policy change into it dilutes that and risks the frozen layout gates.

## User Stories

**US-127.1 (owner test session)** — Given the shell with a project, *when* I drag the
timeline handle DOWN with the mouse, *then* the timeline panel shrinks and the handle follows
my cursor (`aria-valuenow` decreases, panel height decreases); dragging UP grows it.
**US-127.2 (regression guard)** — Given the fix, *when* the sidebar drag and the frozen
presence/clamp suites run, *then* the sidebar handle keeps its correct sign (drag right →
widen) and every existing leg stays green WITHOUT edits — the fix flips one region's delta
sign, nothing else.

## Functional Requirements

- **FR-127.1 (region-signed delta)** `ResizeHandle.onPointerMove` computes a region-signed
  delta: sidebar → `+ΔclientX` (drag right grows `sidebarPx` — UNCHANGED); timeline/row →
  `−ΔclientY` (drag down shrinks `timelinePx`; the panel boundary follows the cursor). The
  clamp/persist policy stays entirely in the settings slice (`settings.setPanelSize` clamps
  to `MIN_SIDEBAR_PX`/`MIN_TIMELINE_PX` and persists the CLAMPED value — US-2.0.1,
  `src/state/CONTRACT.md:85`); the component never re-implements clamping.
- **FR-127.2 (AT surface unchanged)** `role="separator"`, `aria-orientation`,
  `aria-valuenow={value}`, `aria-label`, testids, `tabIndex`, and the keyboard allowlist
  doctrine (pointer-drag only — components never bind keys) stay byte-identical;
  `aria-valuenow` simply reflects the now-correct `value`.
- **FR-127.3 (frozen surfaces untouched)** No edits to any existing test; the frozen CC-101.1
  presence legs (`workbench-shell.test.tsx` role/testid assertions) and the clamp/persist
  legs (`settings.test.ts`, `MIN_*` enforcement) stay green WITHOUT edits. Additive-only.

## Technical Specification

Levels per `knowledge/conventions.md` § Testing strategy.

**L2** (`tests/unit/workbench/resize-direction.test.tsx`, new additive file): the
`mountWorkbench` harness (`workbench-shell.test.tsx` pattern) + the pointer-capture stub
precedent (`timeline-component.test.tsx:27` — `Element.prototype.setPointerCapture`
no-op, extended with `hasPointerCapture → true` during the drag and a no-op
`releasePointerCapture`) → `fireEvent.pointerDown/pointerMove/pointerUp` on the handle with
`clientX/clientY` deltas; assert `settings.getState().panels.*` AND the handle's
`aria-valuenow`. Legs (timeline default 200 / sidebar default 320): timeline down +50 → 150;
timeline up −30 → 180; timeline down +200 → clamped to `MIN_TIMELINE_PX`; sidebar right +50
→ 370 (sign regression pin); sidebar left beyond minimum → clamped to `MIN_SIDEBAR_PX`.
RED-before: on develop the timeline down-drag GROWS `timelinePx` (200 → 250) — exactly the
owner-reported inversion.

**Test status (2026-12-11):** RED proven before the fix (vitest: down-drag 200 → 250 vs the
expected 150 — CC-127.1 leg RED; the CC-127.2 sidebar pin GREEN pre-fix, as a sign pin should
be). After the one-line region-signed fix: L2 15/15 (direction suite + frozen `workbench-shell`
+ `settings` legs, zero edits), L5 2/2 solo
(`.night/pw-127-direction.log`).

**Credit-traceability fix (2026-12-11, PR #131 CI run 48837670441):** the first CI pass was
green on every step (L0 lint/typecheck/spec-lint/format, L1–L3 vitest, build, bundle, L4–L5
Playwright) EXCEPT `criteria traceability`, which credited **0** to CC-127.1/.2. Root cause: the
junit test name is `describe › test` and `verify-criteria` credits a criterion only from a title
whose LEADING token is a full `CC-word.number` (`scripts/lib/junit-trust.ts` `citationsOf`). The
group describe was `CC-127: …` — `CC-127` has no `.digit`, so it led NEITHER the vitest nor the
playwright name and silently zeroed the credit (the shape pinned by
`tests/unit/scaffold/verify-criteria-e2e-backing.test.ts`). Fix: the **vitest** describes now lead
with their own valid `CC-127.1:`/`CC-127.2:` tokens (the deterministic L2 suite is the credit
gate), and the **e2e** describe is deliberately PROSE (`resize handle direction (issue #127) —
real-browser evidence`) so it does NOT lead-cite — keeping both criteria vitest-creditable rather
than gating their credit on the heavy chromium sweep. The L5 legs remain genuine real-browser
evidence (re-verified 2/2). Confirmed end-to-end through the real machinery: `playwrightBackedIds`
excludes CC-127.1/.2 (e2e `specLeadingCitations` = `[]`), and `countCitations` over the vitest junit
cases credits each ×1. No re-sign needed — the qualification `contentHash` covers `src/**`,
`public/**` (non-generated), `models/**`, `package.json`, `pnpm-lock.yaml`; these edits touch only
`tests/`+`e2e/` (qualification-check ACCEPT, `a6116865…`).

**L5** (`e2e/workbench/resize-direction.spec.ts`, new additive file, `seededShell` pattern
from `e2e/workbench/accessibility.spec.ts` — `?ziptest=1` +
`__zipWorkbenchBridge.openProject(MEDIA_ASSET)`): real-mouse drag on
`resize-handle-timeline` (bounding-box center, `mouse.down` → `mouse.move` ±50 px →
`mouse.up`): drag down → `aria-valuenow` decreases AND `panel-timeline` height decreases;
drag up → increases; sidebar handle drag right → `aria-valuenow` increases. Numeric-only
assertions (SECURITY-03: codes/numbers, never transcript content). `ZIPSCRIBE_CHILD` skip
guard per the scaffold doctrine. `verify:unit` credits via leading titles
(`test('CC-127.1: …')` — the unit-116/117 lesson). **Local caveat (unit-124 precedent):**
the local chromium sweep reddens on the unrelated CC-110.4 `perf-1k-expand` (macOS-specific,
issue #129 — deterministic locally, green on the Linux runner), so local `verify:unit`
zero-credits e2e evidence; CI owns the sweep per-PR. Qualify: `src/**` changes → re-sign LAST
(`corepack pnpm qualify` on the committed tree, AFTER all `src/**` edits) and prove ACCEPT
both with and without `public/samples` (`opencode.json` stash dance if the tree is dirty).

## Completion Criteria

- [ ] **CC-127.1** (L2+L5) The timeline handle follows the cursor: a pointer/mouse drag
  DOWN shrinks the timeline (`aria-valuenow` and panel height decrease), UP grows it, and the
  `MIN_TIMELINE_PX` clamp still applies. (RED-before: on develop a down-drag grows the panel —
  the handle moves opposite the cursor.)
- [ ] **CC-127.2** (L2) Sidebar sign regression pin: drag right widens (`sidebarPx` grows),
  drag left shrinks with the `MIN_SIDEBAR_PX` clamp — the sidebar behavior is unchanged by
  the fix, and the frozen presence/clamp legs stay green without edits.
- [ ] **CC-127.3** `[MANUAL]` The owner verifies in real Chrome during the test session
  (preview build, port 4181): dragging the timeline handle down shrinks the timeline and the
  handle tracks the cursor; recorded in the PR/session notes. Never self-ticked.

**Failure cases:** a future sign regression (either region) reddens CC-127.1/127.2; removing
the settings-slice clamp reddens the clamp legs; a sidebar sign "fix" flip reddens 127.2; an
edited frozen leg is caught by the § Boundaries byte-checks.

## Risks

- **jsdom pointer capture.** The component guards moves on `hasPointerCapture`; the L2 stubs
  must answer `true` for the duration of the drag (the `timeline-component.test.tsx` precedent
  stubs `setPointerCapture` only — this unit's stubs extend the trio consistently). The real
  browser exercises the native capture path; the L5 legs assert the AT surface
  (`aria-valuenow`) rather than pixel math.
- **Minimum-height overflow becomes reachable (deferred, tracked).** After the sign fix,
  dragging down-to-min reaches 120 px where ~200+ px of fixed content spills (no overflow
  rule). Follow-up unit owns the containment decision (clip vs scroll vs responsive lanes;
  raising the minimum contradicts the frozen clamp policy). Recorded in the PR notes so the
  owner sees it while testing.
- **Layout gates.** No CSS/layout changes in this unit (one sign in a pointer handler) → the
  frozen CLS/layout legs are structurally unaffected.

## Boundaries

- **In scope:** `src/ui/shell/Workbench.tsx` (`ResizeHandle.onPointerMove` delta sign only),
  `tests/unit/workbench/resize-direction.test.tsx` (new),
  `e2e/workbench/resize-direction.spec.ts` (new), this unit file.
- **Out of scope:** the `.ws-timeline` overflow/containment (follow-up issue — design
  decision); `MIN_*` values and the settings slice (frozen policy); timeline content
  (LANES/toolbar/inspector); handle capture/ARIA/keyboard doctrine (unchanged); any existing
  test (additive-only); issue #126 (ruler labels — different files, lands independently);
  `src/engine/**`.

## Docs to consult

Issue #127 (full root-cause read); `unit-101-workbench-shell.md` (shell + settings panel
seam); `unit-103-timeline.md` (timeline content stack); `knowledge/design.md` § Layout;
`src/state/CONTRACT.md:85` (clamp policy); `tests/unit/workbench/workbench-shell.test.tsx`
(frozen presence legs); `tests/unit/timeline/timeline-component.test.tsx` (pointer-stub
precedent); `e2e/workbench/accessibility.spec.ts` (`seededShell` pattern).

## Exit gate (`knowledge/conventions.md` § Exit gates)

**Builders MUST run `corepack pnpm exec prettier --check` (write to fix) on ALL changed files +
`corepack pnpm typecheck` + `corepack pnpm test` locally BEFORE "READY TO PUSH" — `pnpm lint`
(eslint) does NOT cover prettier; the CI L0 formatting step does.**
`verify:unit --from-branch` exit 0 on CI (CC-127.1/.2 credited; CC-127.3 `[MANUAL]` excluded;
local zero-credit caveat per issue #129 — CI owns the sweep) · `lint` · `typecheck` ·
`spec-lint` · `pnpm test` (workbench + settings suites green) · `build && check-bundle`
(≤ 350 KB) ·
`corepack pnpm exec playwright test e2e/workbench/resize-direction.spec.ts --project=chromium`
green · frozen regression legs green WITHOUT edits:
`tests/unit/workbench/workbench-shell.test.tsx` + `src/state/settings.test.ts` (presence +
clamp) · frozen byte-checks per § Boundaries (no existing test edited; clamp policy
untouched) · `node scripts/qualification-check.ts` ACCEPT — **`src/**` changed → re-sign LAST
with `corepack pnpm qualify` on the committed tree AFTER all `src/**` edits, then prove ACCEPT
both with and without `public/samples`**.