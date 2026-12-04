---
status: in_progress
phase: mvp
discipline: dev
depends_on: [caption-studio-ui/unit-101-workbench-shell, caption-studio-ui/unit-102-editor-core-playback, caption-studio-ui/unit-104-transcript-editor, caption-studio-ui/unit-116-popover-menu-dismissal]
workflow: default
mode: AHOTL
---

# unit-118-keymap-deviations-and-undo-scope — ⌘A select-all, Esc-closes-find, undo scope (#66)

## Description

Independent UX review (HEAD `7819d70`, issue #66) pressed every design.md § Keyboard-shortcuts binding with focus on a transcript row. Most are correct (Space, J/L, ←/→, I/O, Y, S, ⌘Z/⌘⇧Z/⌘Y, Delete, ⌘F, ⌘'/⌘⇧', ⌘=/⌘-/⌘0, Alt+1/2/3, Esc deselect, ⌘S, ⌘/ …). Three deviations remain in scope; two others are filed separately and **out of scope** (⌘⇧M merge, ⌘\ caption-visibility).

| # | deviation (measured) | fix |
|---|---|---|
| 1 | **⌘A** "Select all blocks": only 2 of 12 mounted rows get `ts-row-selected` (it reads the virtualized mounted rows) | select-all spans the **full ordered block list**, not the mounted window |
| 2 | **Esc** with the find box open: the search input stays (only `transcript.deselect` fires) | Esc closes find (route find-open into the unit-116 overlay-dismissal) |
| 3 | **Undo scope**: ⌘Z after importing captions removes **all** imported rows; a second ⌘Z removes the media from the stage | undo = transcript edits only; import/media are not undoable and get explicit removal actions (**[RULING]** below) |

Also: **⌘⇧L** (cycle transcript view) was a no-op only while no translation track could be created (#51); #51 is now closed (unit-304) → re-verify it works (CC-118.6).

### [RULING — from the plan, authoritative; do NOT re-decide]
`docs/ops/overnight-plan-2026-11-27.md` § M6: **undo scope = transcript edits only; import/media get explicit actions.** Therefore:
- **Media intake** (`src/state/services/intake.ts` → `buildProjectFromAsset`/media-set) and **user caption import** (`src/state/services/caption-import.ts`, the `captions-import` block command) are dispatched via the existing **`applyWithoutHistory`** wrapper (the same path `transcribe-commit.ts` / `translation-apply.ts` already use to avoid creating steps). After an import, ⌘Z reverts the last *edit* (or nothing), never the import.
- **NEW explicit, non-undoable actions** (none exist today): `Remove media` (clears media from the stage/project) and `Remove imported captions` (clears the imported caption rows). Surfaced as **non-keyboard** menu items (⋯-menu / Media tab) — this is the orchestrator's default precisely so the frozen keyboard `CommandRegistry`, `registry.test.ts` snapshot, and `design.md` § Keyboard shortcuts table stay **byte-identical** (no new binding rows). Both dispatched via `applyWithoutHistory`.
- The **frozen FR-102 `temporal` configuration** (`limit:150`, `partialize:{ project }`, `jumpable:false`, `equality` on the project reference) **MUST NOT change** (byte-identical) — this unit changes only *which* dispatches record steps, never the history config.
- If a frozen FR-102 / FR-102-adjacent test asserts the **old** behavior ("`captions-import`/media-set produce an undo step" / "undo restores an import"), it MAY be updated **additively to the new scope with a faithful replacement** (e.g. "⌘Z after import leaves rows intact" + "the edit before the import is still undoable"). **NEVER delete/loosen an assertion to pass.** A deleted assertion without a faithful replacement = MAJOR.

### Esc-closes-find mechanism (registry stays byte-identical)
Re-use the unit-116 overlay-dismissal: make the find/search overlay participate in the single-overlay model via the existing `registerOverlayOpenReader` path so the **already-bound** `overlay.close` (Escape) command closes it (the `overlay-open` gate already outranks `not-editing`, so `transcript.deselect` does not also fire). **No new binding row** → `registry.ts`, `registry.test.ts`, and the design keyboard table are unchanged. The `search-open` gate + `registerSearchOpenReader` (unit-104) remain for the ⌘G/F3 next/previous bindings.

## User Stories

**US-118.1 (US-2.3.1 / J-12)** — Given ≥ 10 blocks and only a few virtualized rows mounted, *when* the user presses ⌘A on a row (not editing), *then* every block is selected.
**US-118.2** — Given the find box is open, *when* the user presses Esc, *then* find closes (and focus returns to where it was), matching the ⌘/ + popover/menu dismissal behavior.
**US-118.3 (US-2.1.4)** — Given the user imported captions and/or media, *when* they press ⌘Z, *then* their edits undo normally but the import/media are **not** silently un-done; removal happens only through explicit "Remove imported captions" / "Remove media" actions (which are themselves not undoable).

## Functional Requirements

- **FR-118.1** `transcript.select-all` handler (`src/ui/commands/useEditorCommands.ts`) sets the selection range to the FIRST and LAST block of the **full** ordered `project.blocks` (via `editor.setSelection({ anchorBlockId: first.id, focusBlockId: last.id })` — or the selection model's select-all equivalent), so all rows are selected regardless of virtualization. Empty project → no-op. The frozen `{ id:'transcript.select-all', keys:'Meta+A'|'Ctrl+A', when:'not-editing' }` rows are **unchanged**.
- **FR-118.2** When the find box is open, Esc closes it (reuses the unit-116 `overlay.close` via `registerOverlayOpenReader`; no new binding). Find must also obey the single-overlay model with the popover/menu (opening one closes the other). No `onKeyDown` outside the sanctioned paths.
- **FR-118.3** `Remove media` and `Remove imported captions` commands + UI affordances (non-keyboard ⋯-menu / Media-tab items, `data-testid`s `remove-media`, `remove-imported-captions`), dispatched `applyWithoutHistory`. Removing media clears the media/stage state; removing imported captions clears the imported caption rows (leave any non-imported/edited rows per existing semantics — the reviewer confirms the exact "imported" set matches how import wrote them).
- **FR-118.4** Media-intake and user caption-import dispatches use `applyWithoutHistory`; after them ⌘Z does not revert them. Transcription/translation remain `applyWithoutHistory` (already). Real block edits (`block-edit-text` incl. the FR-102 merge window, `block-delete`, `block-split`, `block-merge`, `block-retime`, speaker ops) remain undoable exactly as FR-102 freezes.
- **FR-118.5** ⌘⇧L re-verified functional post-#51 (cycle transcript view; no crash, observable change) — if still dead for a non-#51 reason, report as blocker (do not stub).
- **FR-118.6 (scope guard)** Do NOT add ⌘⇧M / ⌘\ bindings (filed separately). Do NOT alter the "Works" bindings. Do NOT add keyboard bindings for the new removal actions.

## Technical Specification

Levels per `knowledge/conventions.md` § Testing strategy. **L1/L2** (vitest + @testing-library/react + user-event, colocated): the command-handler reducer + store — FR-118.1 (seed 12 blocks, mount a windowed subset in jsdom, ⌘A → all 12 block ids selected; non-vacuity vs a 1-block case), FR-118.4 (import then ⌘Z leaves rows/media; edit-then-⌘Z still reverts; import+edit-then-⌘Z reverts only the edit), FR-118.3 (remove actions clear the right state and are non-undoable — ⌘Z after removal does not restore), FR-118.2 (find open → Esc closes; and deselect not double-fired). **L5** — Playwright chromium (production build): ⌘A selects all 12 with a virtualized list (assert mounted-row count < total, then all rows `aria-selected`/`ts-row-selected`), Esc closes find, ⌘⇧L cycles, and the removal actions work end-to-end; **plus a no-regression leg** re-running the #66 "Works" spot bindings (Space, ⌘F, ⌘Z/⌘⇧Z, ⌘/ ) and the unit-116 popover/menu dismissal. **Byte-identical frozen checks** (assert in a test where feasible + reviewer): `git diff origin/develop..HEAD -- src/ui/commands/registry.ts src/ui/commands/helpers/design-table.ts tests/unit/commands/registry.test.ts` is EMPTY (no keyboard binding rows added/changed); `src/state/history.ts` frozen `temporal` config block byte-identical. `verify:unit` credits each untagged `CC-118.x` via a leading title (per-leg `test.describe('CC-118.x: …')` from day one). SECURITY-03: only labels/testids/codes/counts/geometry; never transcript/file-name strings or the canaries.

## Completion Criteria

- [ ] **CC-118.1** (L1/L2 + L5) ⌘A on a row selects **all** blocks (12/12 with a windowed virtualized list), non-vacuity; frozen `Meta+A`/`Ctrl+A` rows byte-identical. (RED-before: 2/12.)
- [ ] **CC-118.2** (L2 + L5) Esc with find open closes find; `transcript.deselect` does not also fire; single-overlay with popover/menu; no new binding row. (RED-before: find stayed.)
- [ ] **CC-118.3** (L2 + L5) explicit `Remove media` + `Remove imported captions` actions exist (non-keyboard), clear the correct state, and are **non-undoable** (⌘Z after removal does not restore).
- [ ] **CC-118.4** (L2) after media intake / caption import, ⌘Z does NOT remove media / imported rows; genuine prior edits still undo; transcription/translation still `applyWithoutHistory`.
- [ ] **CC-118.5** (L2) real block edits remain undoable/redoable (⌘Z/⌘⇧Z/⌘Y) with the FR-102 merge window intact; ≥ 100 undo steps invariant unaffected.
- [ ] **CC-118.6** (L5) ⌘⇧L cycles the transcript view (observable change) post-#51.
- [ ] **CC-118.7** (L5) no-regression: #66 "Works" spot bindings + unit-116 popover/menu dismissal still pass.
- [ ] **CC-118.8** (test + reviewer) frozen surfaces byte-identical: keyboard registry + `registry.test.ts` snapshot + design keyboard table unchanged; FR-102 `temporal` config unchanged.
- [ ] **CC-118.9** `[MANUAL]` Reviewer confirms: (a) undo-scope per [RULING] (no import/media step recorded); (b) frozen FR-102/adjacent tests updated **additively with faithful replacements** (none deleted — diff-inspect); (c) removal actions non-keyboard + `applyWithoutHistory`; (d) no keydown added outside `useCommands.ts`; (e) no engine/protocol/contract-type/config/fixtures/pin edits; (f) ⌘⇧M/⌘\ NOT added. Recorded in the report.

## Risks

- **FR-102 frozen undo/history** — highest risk. The `temporal` config is frozen; only the *dispatch path* (applyWithoutHistory) changes. Frozen tests asserting "import is undoable" are updated additively per [RULING] (faithful replacement, never deleted) — byte/diff inspection by the reviewer. If a frozen assertion cannot be faithfully preserved → STOP, report blocker with the exact case; do NOT weaken/delete.
- **Distinguishing "imported" rows for `Remove imported captions`** — the removal must clear the set the import wrote; if the store doesn't tag origin, derive the exact set from the import outcome (do not guess). Reviewer confirms correctness.
- **Esc double-fire / precedence** — reusing the `overlay-open` gate must not also run `transcript.deselect` when find is open (unit-116 precedent governs); tested.
- **Virtualization measurement** — the CC-118.1 L5 leg must actually mount fewer than total rows to be non-vacuous.

## Boundaries

- **In scope:** `src/ui/commands/useEditorCommands.ts` (select-all handler; find-overlay registration into the #116 reader), `src/state/services/intake.ts`, `src/state/services/caption-import.ts` (applyWithoutHistory), a removal-actions command/service + UI (⋯-menu / Media tab; new components in `src/ui/**`), and their tests + the e2e keymap/accessibility specs; additive frozen-test updates **only** where FR-102 tests bind the old undo-un-import behavior.
- **Out of scope:** ⌘⇧M merge, ⌘\ caption-visibility (filed separately); the "Works" bindings; the frozen keyboard `registry.ts`/`design-table.ts`/`registry.test.ts` and `history.ts` `temporal` config (byte-identical); `src/engine/**` protocol/contract types; `package.json`/pins; `fixtures/**`; `playwright.config.ts`; new dependencies.

## Docs to consult

`knowledge/conventions.md` § Testing strategy, § UI conventions (keyboard-only-via-registry), § Exit gates; `knowledge/design.md` § Keyboard shortcuts (must stay unchanged) + dialogs/media; `.ai-dlc/caption-studio-ui/unit-102-editor-core-playback.md` (FR-102 history/command system + `CONTRACT.md`) + `unit-104-transcript-editor.md` (search gate) + `unit-116-popover-menu-dismissal.md` (overlay-dismissal EXTENDS); `src/state/CONTRACT.md`; the #66 evidence `docs/ux-review-evidence/2026-11-27/J-12*/measurements.json`.

## Exit gate (`knowledge/conventions.md` § Exit gates)

**Builders MUST run `corepack pnpm exec prettier --check` (write to fix) on ALL changed files + `corepack pnpm typecheck` + `corepack pnpm test` locally BEFORE "READY TO PUSH" — `pnpm lint` (eslint) does NOT cover prettier; the CI L0 formatting step does.** `verify:unit --from-branch` exit 0 (CC-118.1–.8 credited; CC-118.9 `[MANUAL]` excluded) · `lint` (keyboard rule) · `typecheck` · `spec-lint` · `pnpm test` (FR-102 history suites green — additive [RULING] edits only; new suites green) · `build && check-bundle` (≤ 350 KB) · `corepack pnpm exec playwright test e2e/workbench e2e/transcript e2e/status --project=chromium` green (new keymap legs + no-regression) · frozen byte-checks: keyboard registry / `registry.test.ts` / design keyboard table / `history.ts` `temporal` config diffs EMPTY · `node scripts/qualification-check.ts` ACCEPT — **`src/**` changed → re-sign LAST with `corepack pnpm qualify` on the committed tree AFTER all `src/**` edits, then prove ACCEPT both with and without `public/samples`**.
