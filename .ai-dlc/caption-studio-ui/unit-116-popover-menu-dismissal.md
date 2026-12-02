---
status: in_progress
phase: mvp
discipline: dev
depends_on: [caption-studio-ui/unit-101-workbench-shell, caption-studio-ui/unit-105-command-system]
workflow: default
mode: AHOTL
---

# unit-116-popover-menu-dismissal — close Transcribe popover + ⋯ menu on Escape / outside click; no stacking (closes #62)

## Description

Header overlays don't dismiss like standard menus/dialogs (UX review `7819d70`, issue #62). The **Transcribe popover** (`Workbench.tsx` `popoverOpen` → `TranscribePopover` `role=dialog` "Transcribe options") stays open after `Escape` and after switching sidebar tabs; the **⋯ menu** (`PwaChrome.tsx` `menuOpen` → `div.shell-pwa-menu` `role=menu` "More", `aria-expanded={menuOpen}`) stays open after `Escape` and after a real mouse click on the stage drop-zone (`aria-expanded` stays `true`). They then **stack**: the ⋯ menu occludes the popover's first model row and the popover occludes the project-list Delete row. Today the only dismissal is re-clicking the trigger or choosing an item. Neither surface handles `Escape` or outside pointer-down.

Fix = standard overlay dismissal via the app's existing seams: `Escape` through the **single command registry** (`src/ui/commands/`, the only keyboard surface per `knowledge/conventions.md` § UI conventions) and outside-click through a **pointer-down** listener (not a keyboard handler), plus single-overlay (mutual-exclusion) discipline so two overlays never stack.

**[RULING — orchestrator, 2026-12-02]:** `Escape` MUST be routed through the command registry, NOT via an ad-hoc `onKeyDown`/`document.addEventListener('keydown')` in a component — `knowledge/conventions.md` § UI conventions allow `onKeyDown` only inside `ui/**/editable/**` and `TimecodeInput` (lint-allowlisted), and `src/ui/commands/useCommands.ts` is the sole window-keydown→`dispatchCommand` consumer. `transcript.deselect` already binds `Escape` (`registry.ts`), and the `CommandBinding.when` gate is a closed union (`not-editing | timeline-focused | search-open`) frozen in `tests/unit/commands/unit105-api-contract.d.ts` + the `registry.test.ts` table snapshot. This unit is authorized to **EXTEND that frozen registry additively** (the established unit-103/104/105 `EXTENDS` pattern): add an `overlay-open` gate value + a command id `overlay.close` keyed to `Escape`, plus a reader-injection (`registerOverlayOpenReader`, mirroring the existing `registerSearchOpenReader` precedent) so the mounted shell reports which overlay is open. **Every existing frozen binding row stays byte-identical**; the design.md § Keyboard shortcuts row for it has already been added by the orchestrator; `registry.test.ts` snapshot + the frozen `unit105-api-contract.d.ts` gain **additive EXTENDS only** (a genuine change to any frozen row → MAJOR). No `src/engine/**`, `src/workers/**`, contract types, `package.json`/pins, `fixtures/**`, ground-truth, or `playwright.config.ts` edits. No new global store; no new dependency.

## User Stories

**US-116.1 (J-11.2 / J-12 keyboard model)** — Given the Transcribe popover or the ⋯ menu is open, When the user presses `Escape`, Then the open overlay closes (dialog unmounts / menu unmounts with `aria-expanded=false`) and focus returns to its trigger.
**US-116.2 (outside click)** — Given either overlay is open, When the user pointer-presses anywhere outside the overlay and its trigger (a sidebar tab, the stage drop-zone), Then that overlay closes.
**US-116.3 (single overlay)** — Given one overlay is open, When the user opens the other, Then the first closes; two overlays are never mounted simultaneously (removes the measured occlusion).
**US-116.4 (no regression)** — Given no overlay is open, When the user presses `Escape`, Then it still performs `transcript.deselect` (the pre-existing behavior is unchanged).

## Functional Requirements

- **FR-116.1 (Escape via registry).** Add `overlay-open` to the `CommandBinding.when` union + `WHEN_VALUES`/`gateOpen`/`precedenceRank` (rank it **above** `not-editing` so, while an overlay is open, `Escape` resolves to `overlay.close` and NOT `transcript.deselect`; when none is open the gate is closed and `transcript.deselect` handles `Escape` exactly as today). Add `{ id: 'overlay.close', keys: 'Escape', when: 'overlay-open' }` as an additive `EXTENDS` row; add `CATALOG_META['overlay.close']` (label "Close popover/menu", category "View"). Add `registerOverlayOpenReader(read: () => boolean)` + `isOverlayOpen()` mirroring `registerSearchOpenReader`/`isSearchOpen` (no reader ⇒ gate closed). `useCommands.ts` remains the only keydown consumer; it resolves the overlay-open reader the same way it resolves `search-open`. The mounted shell registers `overlay.close` → close the open overlay (popover if `popoverOpen`, else menu if `menuOpen`) and focus its trigger.
- **FR-116.2 (Transcribe popover outside-click + tab).** While `popoverOpen`, a `document` **pointerdown** whose target is outside the popover and its trigger sets `popoverOpen=false` (listener added on open, removed on close — no leak). Switching the sidebar tab (existing tab-switch handler) also closes it. Focus returns to the popover trigger.
- **FR-116.3 (⋯ menu outside-click).** While `menuOpen`, a `document` **pointerdown** outside `div.shell-pwa-menu` and the `⋯` button sets `menuOpen=false`; `aria-expanded` tracks `menuOpen`; focus returns to the `⋯` button. (Escape handled by FR-116.1.)
- **FR-116.4 (single overlay / no stacking).** Opening one overlay closes the other (mutually exclusive). The coordination lives in `Workbench.tsx` (already owns `popoverOpen` and the "both the ⋯ menu (PwaChrome) and the TranscribePopover fast-fail" coordination at `Workbench.tsx:915`) — pass a close-menu callback into `PwaChrome` / an open-menu callback down; do NOT add a global store.
- **FR-116.5 (frozen-scope).** Registry/context EXTENDS are additive; frozen binding rows byte-identical; existing frozen suites (`tests/unit/commands/*`, `tests/unit/status/transcribe-popover-filter.test.tsx`, `tests/unit/workbench/transcribe-popover*.test.tsx`, `e2e/status/popover-truth.spec.ts`) unchanged and green.

## Technical Specification

Levels per `knowledge/conventions.md` § Testing strategy. **L2** (`@testing-library/react` + `user-event`, colocated `*.test.tsx` next to the components) proves each dismissal at the lowest level that can; **L1** proves the additive registry (new rows in `getCommandBindings`/`getCommandCatalog`; frozen rows byte-identical; `createRegistry.resolve('Escape', …)` precedence: `overlay-open` true ⇒ `overlay.close`, `overlay-open` false ⇒ `transcript.deselect`; `when`-gate decision via `resolveContext`/`gateOpen`). **L5** chromium e2e replays #62 exactly: open popover → `Escape` → dialog gone + focus on trigger; open ⋯ → real mouse click on the drop-zone → `aria-expanded=false` + menu gone; switching sidebar tab → popover gone; open ⋯ then open popover → only one mounted, and the visible overlay's control boxes are not occluded by a second overlay (geometry boxes/lengths only — SECURITY-03: no transcript/file-name strings anywhere). Tests start from the criteria (failing first, `test('CC-116.x: …')` leading the title so `verify:unit` credits it). Pointer-down listeners added-on-open / removed-on-close (assert no leak via open→close→reopen→close). `Escape` never uses `onKeyDown`/`addEventListener('keydown')` outside `useCommands.ts` (additive registry only). Focus-return asserted; axe on the overlay views stays 0 critical/serious (focus-trap/`aria-modal` is **#64**, not here).

## Completion Criteria

- [ ] **CC-116.1** (L2) `Escape` closes the Transcribe popover (dialog "Transcribe options" unmounts; focus returns to trigger). RED-before: popover stays open on `Escape` (#62 step 4). Failure case: no overlay open ⇒ `Escape` still deselects (unchanged).
- [ ] **CC-116.2** (L2) outside pointer-down closes the Transcribe popover; sidebar-tab switch closes it (#62 step 5).
- [ ] **CC-116.3** (L2) `Escape` closes the ⋯ menu (`role=menu` unmounts; `aria-expanded` `false`; focus returns to `⋯`).
- [ ] **CC-116.4** (L2) outside mouse click closes the ⋯ menu (`aria-expanded` flips `true`→`false`; #62 finding).
- [ ] **CC-116.5** (L2) single-overlay discipline: opening ⋯ while popover open closes the popover and vice versa; never both mounted. Non-vacuity: trigger `aria-expanded`/mount state actually flips.
- [ ] **CC-116.6** (L1) additive registry: `overlay.close` (`Escape`, `when: overlay-open`) present in `getCommandBindings`+`getCommandCatalog`; all pre-existing frozen rows byte-identical; `resolve('Escape')` precedence — overlay open ⇒ `overlay.close`, overlay closed ⇒ `transcript.deselect`.
- [ ] **CC-116.7** (L5, chromium) app-level e2e replays #62 (popover-Escape-close + focus, ⋯ outside-click-close `aria-expanded=false`, sidebar-tab-closes-popover, no-stacking geometry boxes).
- [ ] **CC-116.8** `[MANUAL]` Reviewer confirms: (a) `document` pointer-down listeners added-on-open/removed-on-close (no leak on open→close→reopen→close), (b) focus returns to the correct trigger, (c) frozen registry/context rows byte-identical and `unit105-api-contract.d.ts`/`registry.test.ts` extended **additively only** (a mutation of a frozen row is MAJOR), (d) no `onKeyDown`/`keydown` added outside `useCommands.ts`, (e) frozen popover/menu + `popover-truth.spec` suites unchanged & green, (f) no engine/worker/config/fixtures/pin edits. Recorded in the report.

## Risks

- **Touching the frozen command registry/context** — highest risk; mitigated by additive `EXTENDS` only, frozen rows byte-identical, L1 precedence test (CC-116.6), and reviewer byte-identical check (CC-116.8c). If any frozen row must change → stop, report as blocker (do NOT edit a frozen row to pass).
- **`Escape` precedence regression** (overlay-open Esc must beat deselect; closed ⇒ deselect preserved) — covered by CC-116.1 failure-case + CC-116.6 precedence.
- **Focus-return vs axe/#64 focus-trap confusion** — kept strictly #62 (return-to-trigger only); focus-trap/`aria-modal` deferred to #64.
- **Listener leaks** — added-on-open/removed-on-close + L2 leak assertion.

## Boundaries

- **In scope:** `src/ui/shell/Workbench.tsx`, `src/ui/pwa/PwaChrome.tsx`, `src/ui/commands/{registry.ts,context.ts,useCommands.ts}` (additive EXTENDS), their colocated tests, the new e2e spec, and the frozen `unit105` EXTENDS additions (additive).
- **Out of scope:** dialog `aria-modal`/focus-trap/named Export/selection-pressed exposure (**#64**); friendly labels/defaults (**#63**); any engine/worker/contract-type/config/fixtures/pin change; global overlay store; `onKeyDown` outside `useCommands.ts`; focus-trap (Tab-cycling) within overlays.

## Docs to consult

`knowledge/design.md` § Keyboard shortcuts (the row already added by the orchestrator); `knowledge/conventions.md` § UI conventions (keyboard exclusively via the command registry; `onKeyDown` allowlist) + § Testing strategy (levels, criterion traceability) + § Coverage and flakiness; `unit-105-command-system.md` + `tests/unit/commands/unit105-api-contract.d.ts` / `unit105-registry-augmentation.d.ts` (EXTENDS precedent + snapshot); existing tests `tests/unit/status/transcribe-popover-filter.test.tsx`, `tests/unit/workbench/transcribe-popover.test.tsx` + `-labels.test.tsx`, `e2e/status/popover-truth.spec.ts`; `src/ui/commands/registry.ts` (`registerSearchOpenReader`/`isSearchOpen` reader-injection precedent, `registerBinding`/`registerCommandHandler` extension surface, `precedenceRank`).

## Exit gate (`knowledge/conventions.md` § Exit gates)

`verify:unit --from-branch` exit 0 (CC-116.1–.7 credited; CC-116.8 `[MANUAL]` excluded) · `lint` (incl. the `onKeyDown` allowlist — no violation) · `typecheck` · `spec-lint` · `pnpm test` (frozen registry/context + popover/menu suites green; new L1/L2 green) · `build && check-bundle` (≤ 350 KB initial gzip) · `corepack pnpm exec playwright test e2e/status --project=chromium` green (popover-truth + the new dismissal e2e) · `node scripts/qualification-check.ts` ACCEPT — **`src/ui/**` IS `src/**`: re-sign with `corepack pnpm qualify` LAST after all `src/ui/**`/`src/ui/commands/**` edits, then prove ACCEPT both with and without `public/samples`.**
