---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [caption-studio-ui/unit-101-workbench-shell, caption-studio-ui/unit-117-dialog-and-control-a11y, styling-and-export/unit-200-style-export-offline-design]
workflow: default
mode: AHOTL
---

# unit-121-disabled-contrast-token — disabled-state text clears AA on the dark theme (#102)

## Description

Issue #102 (owner, measured live 2026-12-04, Chrome 130-tier, viewport 1200×757): the
disabled header buttons (**Transcribe**, **Export** in the empty state) render their labels in
`--text-disabled: #5c6470` on the header background `#1c2027` — a measured contrast of
**2.73:1**, below the AA 4.5:1 text mandate that `knowledge/design.md` § Focus/a11y
(`design.md:63`) promises for **all** controls. `design.md:15` fixes the token at `#5c6470`,
so the violation is a **design-contract violation** (contract promises AA; token delivers
2.73:1) and a discoverability concern — WCAG 1.4.3 technically exempts inactive controls,
which is exactly why this persisted without an automatic gate. The owner has already called
it: **token change, not contract clarification** (the pre-authorized [RULING] below). The gap
that let it persist is a missing computed-contrast assertion — this unit adds the one the
issue's verification note asked for, in `e2e/workbench/accessibility.spec.ts`.

Measurements (verified arithmetically 2026-12-08, WCAG relative luminance, sRGB linearization):
`#5c6470` on `#1c2027` = **2.73:1** (FAIL); `#9aa2ad` on `#1c2027` = **6.34:1** (PASS, margin
over 4.5:1). `#9aa2ad` equals the existing **light-theme** `--text-disabled`
(`workbench.css:53`) — the re-pin makes the two themes agree on the value the light theme
already ships, and (dark theme only) equals `--text-secondary` (`workbench.css:26`).

### [RULING — pre-authorized contract amendment, owner 2026-12-06; plan § W3; do NOT re-decide]

1. **Re-pin `--text-disabled: #5c6470` → `#9aa2ad`** (dark theme). At unit start the
   orchestrator edits `.ai-dlc/knowledge/design.md:15` (the frozen token line) — a ledger
   entry and BOTH reports (unit + QA) record this authorization. **The token is frozen at
   `#9aa2ad` afterwards**: any later change needs a new owner ruling.
2. **Builder edits `src/ui/shell/workbench.css:27` (dark theme) ONLY.** No other `src/**`
   file changes. The light theme (`workbench.css:53`, already `#9aa2ad`) is untouched — the
   themes converge on one disabled value by design, not by fork.
3. **No per-surface overrides.** The other `--text-disabled` consumers —
   `.ws-project-name:disabled` (`workbench.css:114`), `.ws-button:disabled`
   (`workbench.css:159`), `.ws-button-primary:disabled` (`workbench.css:172`),
   `.ws-style-note` (`workbench.css:740`), `.ts-toolbar-button:disabled`
   (`transcript.css:586`) — all inherit the improved token and all improve. (The plan's
   line refs say `transcript.css:576`; the actual consumer is `:586` — plan drift, noted,
   not a scope change.) Do NOT add overrides, do NOT special-case any consumer.
4. **Required regression leg**: a computed-contrast assertion in
   `e2e/workbench/accessibility.spec.ts` — `getComputedStyle` color vs the EFFECTIVE rendered
   background (walk up while transparent — the button may inherit the header's `#1c2027`) +
   WCAG relative-luminance math — on the disabled header controls in **empty / loaded /
   error** states, each ≥ 4.5:1. No such assertion exists today; that gap is why the
   violation persisted. The two existing legs in that file (CC-101.5 axe + Alt+1/2/3 focus)
   stay green WITHOUT edits — additive legs only.

## User Stories

**US-121.1 (US-6.x / #102)** — Given the empty state, *when* I look at the disabled
Transcribe/Export header buttons, *then* their labels clear 4.5:1 against the header
background — readable, not a 2.73:1 smear.
**US-121.2 (US-6.x / #102)** — Given a project loaded or the shell in an error state, *when*
header controls are disabled, *then* they carry the same AA-clearing token — the fix is a
token, not a per-surface patch.
**US-121.3 (US-6.x / #102)** — Given the re-pin lands, *when* any future change attempts to
re-darken `--text-disabled` or add a per-surface override, *then* the contract-pin suite and
the computed-contrast leg reddened it — contract and token now agree, and stay agreed.

## Functional Requirements

- **FR-121.1 (token re-pin)** `.ai-dlc/knowledge/design.md:15` (dark token block) and
  `src/ui/shell/workbench.css:27` (dark `:root`) declare `--text-disabled: #9aa2ad`. The
  light theme (`workbench.css:53`) stays `#9aa2ad` — byte-identical. Repo-wide, exactly
  TWO `--text-disabled` declarations exist (the two `:root` theme blocks); the five consumer
  selectors listed in [RULING] 3 are unchanged.
- **FR-121.2 (computed-contrast leg)** `e2e/workbench/accessibility.spec.ts` gains legs that,
  on the production preview build, measure every `:disabled` header control present in each
  state — empty (no project), loaded (`openProject` via the ziptest bridge), error (the
  sanctioned broken-shell route: the `e2e/status/worker-boot-failure.spec.ts` pattern,
  `context.route('**/asr.worker*.js')` abort) — via `getComputedStyle` color vs effective
  background + WCAG luminance, asserting ≥ 4.5:1 for each. The EMPTY state must be
  non-vacuous (it is where 2.73:1 was measured); if a state presents no disabled header
  control, the leg records that observation in its assertion message rather than passing
  vacuously across the board. An enabled-button invariant rides along: the enabled header
  button label color is unchanged (`--text-primary`, `#e8eaed` on the dark theme).
- **FR-121.3 (contract pin, L2)** A vitest suite reads `design.md` + the CSS files and
  pins: dark token agreement (design.md ↔ workbench.css), light theme unchanged, exactly
  two declarations repo-wide, the five consumer selectors intact, and the WCAG math itself —
  `luminance('#9aa2ad')` vs `luminance('#1c2027')` ≥ 4.5 AND `luminance('#5c6470')` vs
  `luminance('#1c2027')` < 4.5 (the second half is the falsifiability pin: the suite must
  FAIL on the old token — a pin that cannot redden is a defect).
- **FR-121.4 (scope guard)** No change to: `src/engine/**` (byte-identical), any component
  CSS beyond `workbench.css:27`, `design.md` beyond `:15`, `playwright.config.ts`,
  pins/`package.json`, fixtures. No new text surfaces — this unit changes a COLOR token;
  SECURITY-03 is trivially satisfied (no content strings anywhere), but the console-capture
  hygiene of the touched spec file stays green.

## Technical Specification

Levels per `knowledge/conventions.md` § Testing strategy. **L2** (vitest, colocated under
`tests/unit/workbench/`): the FR-121.3 contract-pin suite — file-content reads of
`design.md` + `workbench.css` + `transcript.css`, the declaration-count pins, the consumer
selector pins, and the WCAG relative-luminance math (sRGB linearization: threshold
`0.03928`, `(c/255 + 0.055)/1.055` power `2.4`, coefficients `0.2126/0.7152/0.0722`; the
math must match what the L5 leg uses). **L5** — Playwright chromium on the production
preview build: the FR-121.2 computed-contrast legs in `e2e/workbench/accessibility.spec.ts`
(additive; the existing CC-101.5 legs untouched). RED-before is expected and honest: the L2
suite reddens on the dark-token agreement (design.md is re-pinned at unit start per the
ruling; `workbench.css:27` still carries `#5c6470` until the builder lands) and on the WCAG
falsifiability half only if the token regresses; the L5 leg reddens on the empty-state
2.73:1 measurement. **No-regression legs** (frozen, must stay green WITHOUT edits): the two
existing `accessibility.spec.ts` tests; `e2e/status/worker-boot-failure.spec.ts` (the error-
state route pattern this unit borrows, not modifies). **Byte-identical frozen checks**
(assert where feasible + reviewer diff): `git diff origin/develop..HEAD -- src/engine
src/ui/transcript/transcript.css src/ui/shell/Workbench.tsx e2e/status
playwright.config.ts package.json pnpm-lock.yaml` is EMPTY, and within
`src/ui/shell/workbench.css` the ONLY delta is the `--text-disabled` value on `:27`
(the light-theme block at `:53` byte-identical). `verify:unit` credits each untagged
`CC-121.x` via a leading title (`test('CC-121.x: …')` from day one — the unit-116/117
lesson). Qualify: `src/**` changes → re-sign LAST (`corepack pnpm qualify` on the committed
tree, AFTER all `src/**` edits) and prove ACCEPT both with and without `public/samples`
(`opencode.json` stash dance if the tree is dirty).

**Test status (2026-12-08, spec authored):** RED-before analysis above; TESTS_RED lands the
L2 suite + the L5 legs and the test-author re-verifies RED on the pre-builder tree (the
orchestrator re-runs).

## Completion Criteria

- [ ] **CC-121.1** (L2) The contract-pin suite passes: dark token agreement
  (design.md:15 ↔ workbench.css:27 = `#9aa2ad`), light theme `#9aa2ad` byte-unchanged,
  exactly two `--text-disabled` declarations repo-wide, the five consumer selectors intact,
  WCAG math `#9aa2ad`/`#1c2027` ≥ 4.5:1 AND `#5c6470`/`#1c2027` < 4.5:1 (falsifiability).
  (RED-before: dark agreement fails on workbench.css until the builder lands.)
- [ ] **CC-121.2** (L5) The computed-contrast legs pass on the production preview build:
  every disabled header control measured in empty / loaded / error states ≥ 4.5:1
  (getComputedStyle + effective background + WCAG luminance); empty state non-vacuous;
  enabled header button color unchanged; the two existing accessibility legs green without
  edits. (RED-before: empty state measures 2.73:1.)
- [ ] **CC-121.3** `[MANUAL]` QA re-measures the exact 2026-12-06 procedure (empty state,
  disabled Transcribe/Export, getComputedStyle + relative luminance, production preview
  build): ≥ 4.5:1; enabled buttons unchanged; screenshots to `.night/qa/`; recorded in the
  QA report. The reviewer confirms the [RULING] authorization is recorded (ledger + both
  reports) and the token is frozen at `#9aa2ad`.

**Failure cases:** a third `--text-disabled` declaration (per-surface override) reddens the
L2 pin; re-darkening the token reddens both the L2 agreement pin and the L5 leg; a
transparent-background button whose effective background is NOT resolved (raw token vs raw
page bg mismatch) reddens the L5 leg; editing a frozen consumer selector or the light-theme
block reddens the byte-checks; the existing CC-101.5 legs break on an edit (additive-only
violation).

## Risks

- **Vacuous-truth risk (highest).** A state with no disabled header controls could pass an
  empty measurement loop. Mitigation: the empty state is mandated non-vacuous (the 2.73:1
  measurement lives there); each state's leg asserts on the controls it actually finds and
  records absence explicitly.
- **Effective-background resolution.** The disabled label sits on the header background
  (`#1c2027`), but the button element itself may be transparent. The leg walks up while
  `background-color` is transparent — measuring the raw button style against the page
  background would mis-measure. The test-author pins the exact resolution at TESTS_RED with
  evidence.
- **Error-state reachability.** The sanctioned route is the `worker-boot-failure` pattern
  (context.route abort of `asr.worker*.js` + `routeAsrNetwork`). If the error state turns out
  to present NO disabled header control, the leg records that observation (the token is
  global — empty + loaded carry the fix) rather than failing on a phantom; morning flag, not
  a blocker.
- **Token freeze discipline.** After this unit `design.md:15` is frozen at `#9aa2ad`; any
  later re-pin needs a new owner ruling — the reviewer byte-checks it.

## Boundaries

- **In scope:** `.ai-dlc/knowledge/design.md:15` (orchestrator, unit start, per [RULING] 1),
  `src/ui/shell/workbench.css:27` (builder, dark theme ONLY),
  `e2e/workbench/accessibility.spec.ts` (additive legs), new L2 suite under
  `tests/unit/workbench/`, this unit file.
- **Out of scope:** any other `src/**` file; `design.md` beyond `:15`; component CSS;
  `src/engine/**`; `playwright.config.ts`; pins/`package.json`; fixtures; the light-theme
  block; per-surface overrides; re-deciding the [RULING]; `[DEPLOY]`/Cloudflare work;
  axe-core disabled-control semantics (axe skips disabled controls — the computed-contrast
  leg is the gate, not axe).

## Docs to consult

`knowledge/conventions.md` § Testing strategy, § Exit gates; `knowledge/design.md` § Design
tokens (`:15`) + § Focus/a11y (`:63` — the AA mandate this unit enforces); issue #102 body
(measurement + verification note); `docs/ops/overnight-plan-2026-12-06.md` § W3
(authoritative scope + [RULING] + QA procedure); `e2e/workbench/accessibility.spec.ts`
(existing legs + the `seededShell` bridge helper); `e2e/status/worker-boot-failure.spec.ts`
(error-state route pattern); `src/ui/testing/workbench-bridge.ts` (`openProject` — the
loaded state).

## Exit gate (`knowledge/conventions.md` § Exit gates)

**Builders MUST run `corepack pnpm exec prettier --check` (write to fix) on ALL changed files +
`corepack pnpm typecheck` + `corepack pnpm test` locally BEFORE "READY TO PUSH" — `pnpm lint`
(eslint) does NOT cover prettier; the CI L0 formatting step does.**
`verify:unit --from-branch` exit 0 (CC-121.1–.2 credited; CC-121.3 `[MANUAL]` excluded) ·
`lint` · `typecheck` · `spec-lint` · `pnpm test` (new L2 suite green; workbench suites green) ·
`build && check-bundle` (≤ 350 KB) ·
`corepack pnpm exec playwright test e2e/workbench/accessibility.spec.ts
e2e/status/worker-boot-failure.spec.ts --project=chromium` green (new legs + frozen no-
regression) · frozen byte-checks per § Technical Specification (diff EMPTY except
`workbench.css:27`) · `node scripts/qualification-check.ts` ACCEPT — **`src/**` changed →
re-sign LAST with `corepack pnpm qualify` on the committed tree AFTER all `src/**` edits,
then prove ACCEPT both with and without `public/samples`**.