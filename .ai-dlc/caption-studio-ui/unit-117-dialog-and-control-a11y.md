---
status: in_progress
phase: mvp
discipline: dev
depends_on: [caption-studio-ui/unit-101-workbench-shell, caption-studio-ui/unit-116-popover-menu-dismissal]
workflow: default
mode: AHOTL
---

# unit-117-dialog-and-control-a11y — native `<dialog>` for the modal overlays + expose names/selection/pressed state (closes #64)

## Description

Independent UX review (HEAD `7819d70`, issue #64) measured, from the live DOM, seven accessibility gaps:

| # | control | defect | fix |
|---|---|---|---|
| 1 | header **⋯** button (`PwaChrome.tsx:92`) | accessible name is the glyph "⋯" (no `aria-label`) | add `aria-label` ("More") |
| 2 | ⋯ → **About & licensing** (`AboutLicensingPanel.tsx:38`) `role=dialog` | no `aria-modal`, focus stays on `<body>`, no backdrop, background interactive | migrate to native `<dialog>` (`showModal()`) |
| 3 | **Offline models** panel (`OfflineModelsPanel.tsx:283`) `role=dialog` | same non-modal/no-focus/no-backdrop | migrate to native `<dialog>` |
| 4 | **Model download confirmation** (`OfflineModelsPanel.tsx:342`) `role=alertdialog` | focus not moved into it | native `<dialog>` modal (`autofocus` on safe action) |
| 5 | **Export** dialog (`ExportDialog.tsx:44`) `role=dialog aria-modal=true` | no accessible name (label/labelledby both null) | native `<dialog>` + `aria-labelledby` (its title) |
| 6 | transcript rows (`Transcript.tsx:1162`) | selection visual-only (`ts-row-selected`), no `aria-selected`/`aria-current` | expose via `aria-current="true"` (+ `aria-selected` where the row carries a selectable role) |
| 7 | Style **preset** cards (`StyleTab.tsx:113`) + Offline **Make-available-offline** ×4 | no `aria-pressed`; identical accessible names across models | `aria-pressed` on selected preset; per-model accessible name on each action button |

**Baseline target: Baseline 2023** (declared in `.agent/AGENTS.md`). Per `modern-web-guidance` `dialog`: use the native `<dialog>` opened modally with `showModal()` — it provides inert page, focus containment, top-layer, `::backdrop`, native `Esc`, and focus-return. **DON'T** hand-add `role="dialog"`, `aria-modal`, a focus trap, `inert` toggling, or an `Esc` handler to these (that is the anti-pattern the guide forbids, and a hand Tab-trap would also violate `conventions.md` § UI conventions keyboard-only-via-registry). The `popover` API (Baseline 2025) is out of scope — these are true modals (`showModal()`), not popovers.

**[RULING — orchestrator, 2026-12-02]:** migrating the three named overlays (AboutLicensingPanel, OfflineModelsPanel incl. its download-confirmation, ExportDialog) from custom `role=dialog` `<div>`s to native `<dialog>` is authorized. This MAY require additive updates to the frozen overlay/command test surface that currently references these overlays (`tests/unit/commands/overlay.test.tsx`, `tests/unit/commands/unit105-api-contract.d.ts`, `e2e/status/stale-chunk-self-heal.spec.ts`, `e2e/intent/caption-studio-ui.spec.ts`, and any test asserting `[role="dialog"]`/`aria-modal` on a migrated overlay) — **only** to express the same behavior under native-`<dialog>` semantics: a selector `page.locator('[role="dialog"]')` becomes `page.getByRole('dialog')` (native `<dialog>` has implicit role=dialog, so role-based queries still pass); an assertion that the element HAS the `aria-modal` attribute becomes an assertion that it is a native modal (`getByRole('dialog')` visible + background inert) — never delete the assertion to go green. **No frozen `CommandBinding` row may change (byte-identical, same byte-check as unit-116).** No `src/engine/**`, `src/workers/**`, contract types, `package.json`/pins, `fixtures/**`, `playwright.config.ts`. No new dependency.

## User Stories

**US-117.1 (J-12 keyboard/a11y)** — Given the ⋯ menu is available, *when* a screen reader focuses its button, *then* it announces a real name ("More"), not "⋯".
**US-117.2 (modal semantics)** — Given the user opens About, Offline models, or Export, *when* it is open, *then* it is a real modal (background inert, focus contained, backdrop painted, Esc closes, focus returns to the opener).
**US-117.3 (state exposure)** — Given transcript rows and Style presets are selectable, *when* one is selected/active, *then* `aria-current`/`aria-pressed` reflect it, and each offline "Make available offline" button names its model.

## Functional Requirements

- **FR-117.1** ⋯ button (`PwaChrome.tsx:92`) gets `aria-label="More"` (keep `aria-haspopup`/`aria-expanded`).
- **FR-117.2** `AboutLicensingPanel` + `OfflineModelsPanel` become native `<dialog>` opened via `showModal()` when their open-state flips true, `close()` on close; remove the hand `role="dialog"`+backdrop div semantics for the modal (native `::backdrop` replaces `ws-offline-panel`'s backdrop if it fakes one); `autofocus` on the close/primary control; focus returns to the opener on close. Keep `data-testid` (`about-licensing-panel`, `offline-cache-panel`) so existing tests locate them; keep `aria-label`.
- **FR-117.3** the model-download confirmation becomes a native `<dialog>` `showModal()` with `aria-label`/`labelledby` "Model download confirmation" and `autofocus` on the safe/cancel action; `keep data-testid="model-download-confirm"`.
- **FR-117.4** `ExportDialog` becomes native `<dialog>` `showModal()` (keep the existing `data-testid`s) with an accessible name via `aria-labelledby` → its heading; remove hand `aria-modal`/backdrop div in favor of native `::backdrop`; Esc closes (native) → same `onClose` wiring (the ⌘-Esc / close button still work; `aria-label="Close"` on the close button stays).
- **FR-117.5** transcript row: the selected row carries `aria-current="true"` (and `aria-selected` if it already has a selectable role); non-vacuity — a test flips selection and asserts the attribute moves. Keep `data-testid`/`ts-row-selected`.
- **FR-117.6** Style preset cards get `aria-pressed={activePresetId === id}` (the currently applied preset is pressed). Non-vacuity: applying a preset reddens a test that expects the prior card unpressed.
- **FR-117.7** each offline model's action button gets a unique accessible name that includes the model (e.g. `aria-label={`Make ${friendlyName} available offline`}` / `Remove …`), mirroring the per-model progressbar naming already present (`${spec.id} download progress`).
- **FR-117.8 (scope guard)** Do NOT migrate/alter the Transcribe popover or ⋯ menu (unit-116 just landed their dismissal) — they are non-modal and not in #64's defect list; do not regress them.

## Technical Specification

Levels per `knowledge/conventions.md` § Testing strategy. **L2** (`@testing-library/react` + `user-event`, jsdom) for the ARIA/selection/pressed/name attributes + the native `<dialog>` open/close/focus-return behavior (jsdom supports `HTMLDialogElement.showModal`/`close`; if a jsdom version lacks them, polyfill minimally in the test setup only, never in `src/**`). **L5** — Playwright chromium (production build): axe scan (`@axe-core/playwright`, wcag2a/aa/21a/aa) with **0 critical/serious** on each view INCLUDING each dialog open, plus per-defect assertions: ⋯ accessible name ≠ "⋯"; About/Offline/Export are `getByRole('dialog')` and background inert (axe + `document` `inert`/`aria-hidden` of the shell while open) + focus is inside + Esc closes + focus returns; selected transcript row `aria-current`; applied preset `aria-pressed=true`; offline action buttons have 4 distinct names. Update any existing selector that breaks under native `<dialog>` per the [RULING] (role-query preserved, not assertion deleted). `verify:unit` credits each untagged `CC-117.x` via a leading title. SECURITY-03: only labels/testids/codes/geometry; never transcript/file-name strings or the canaries.

## Completion Criteria

- [ ] **CC-117.1** (L2) ⋯ button accessible name is "More" (not the "⋯" glyph).
- [ ] **CC-117.2** (L2+L5) About & Offline-models panels are native modal dialogs: `getByRole('dialog')`, background inert, focus moves in on open, returns to opener on close; backdrop present (native). (RED-before: focus stayed on `<body>`, background interactive.)
- [ ] **CC-117.3** (L2) model-download confirmation is a native modal with `autofocus` on the safe action; focus lands inside on open.
- [ ] **CC-117.4** (L2) Export dialog has an accessible name (`aria-labelledby`→heading) and is a native modal.
- [ ] **CC-117.5** (L2) selected transcript row exposes `aria-current="true"` (selection moves it — non-vacuity).
- [ ] **CC-117.6** (L2) the applied Style preset card has `aria-pressed="true"` (and only it) — non-vacuity on preset change.
- [ ] **CC-117.7** (L2/L5) the offline per-model action buttons have 4 DISTINCT accessible names (each includes its model).
- [ ] **CC-117.8** (L5) axe reports **0 critical/serious** (wcag2a/aa/21a/aa) on shell + each dialog open; the #62 popover/menu dismissal still passes (no regression).
- [ ] **CC-117.9** `[MANUAL]` Reviewer confirms: (a) native `<dialog>` used, NO hand `aria-modal`/focus-trap/`inert`-toggle/`Esc`-handler added in `src/**`; (b) keyboard rule intact (no keydown outside `useCommands.ts`); (c) frozen `CommandBinding` rows byte-identical (byte-check) and the frozen overlay/command tests updated **additively per [RULING]** (a deleted assertion → MAJOR); (d) existing `data-testid`s preserved; (e) no engine/worker/config/fixtures/pin edits. Recorded in the report.

## Risks

- **Frozen overlay/command test + contract surface** (`overlay.test.tsx`, `unit105-api-contract.d.ts`) — highest risk; additive edits only under the [RULING], frozen binding rows byte-identical, no assertion deleted (byte-check + reviewer). If an assertion genuinely cannot be preserved → stop, report as blocker.
- **jsdom `showModal` support** — verify the jsdom version supports `HTMLDialogElement.showModal`; if not, polyfill in test setup only.
- **Regression to unit-116 dismissal** — popover/menu untouched; CC-117.8 re-runs them.
- **axe new violations** — native `<dialog>` should reduce, not add, violations; CC-117.8 guards.

## Boundaries

- **In scope:** `src/ui/export/ExportDialog.tsx`, `src/ui/pwa/AboutLicensingPanel.tsx`, `src/ui/pwa/OfflineModelsPanel.tsx`, `src/ui/transcript/Transcript.tsx` (row attrs), `src/ui/style/StyleTab.tsx` (preset `aria-pressed`), `src/ui/pwa/PwaChrome.tsx` (⋯ `aria-label` only — no dismissal-logic change); their colocated tests + the a11y e2e spec; additive frozen-test/contract updates per [RULING].
- **Out of scope:** Transcribe popover + ⋯ menu dismissal (unit-116, do not regress); RetimeDialog/CaptionImportDialog (not in #64's list); engine/worker/config/fixtures/pins; new dependencies; the `popover` API (Baseline 2025).

## Docs to consult

`knowledge/design.md` § dialogs/export/overlay; `knowledge/conventions.md` § Accessibility (axe/live-region), § UI conventions (keyboard-only-via-registry — native Esc is fine), § Testing strategy, § Coverage and flakiness; `.agent/AGENTS.md` § Modern Web Guidance + the declared **Baseline 2023**; `modern-web-guidance` `dialog` + `accessibility` guides (native `<dialog>`, DON'T hand-aria-modal/focus-trap/inert/Esc); existing `e2e/workbench/accessibility.spec.ts`, `e2e/transcript/accessibility.spec.ts`, `e2e/status/popover-truth.spec.ts`, `tests/unit/commands/overlay.test.tsx`, `unit105-api-contract.d.ts`.

## Exit gate (`knowledge/conventions.md` § Exit gates)

**Builders MUST run `corepack pnpm exec prettier --check` (write to fix) on ALL changed files + `corepack pnpm typecheck` + `corepack pnpm test` locally BEFORE "READY TO PUSH" — `pnpm lint` (eslint) does NOT cover prettier; the CI L0 formatting step does.** `verify:unit --from-branch` exit 0 (CC-117.1–.8 credited; CC-117.9 `[MANUAL]` excluded) · `lint` (keyboard rule) · `typecheck` · `spec-lint` · `pnpm test` (frozen overlay/command suites green with additive [RULING] edits; new L2 green) · `build && check-bundle` (≤ 350 KB) · `corepack pnpm exec playwright test e2e/workbench e2e/transcript e2e/status --project=chromium` green (axe clean + the new dialog-a11y legs + no unit-116 regression) · `node scripts/qualification-check.ts` ACCEPT — **`src/ui/**` changed → re-sign LAST with `corepack pnpm qualify` on the committed tree AFTER all `src/**` edits, then prove ACCEPT both with and without `public/samples`**.
