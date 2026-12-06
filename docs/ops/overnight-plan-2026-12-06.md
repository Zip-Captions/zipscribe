# Overnight run plan — QA-backlog sweep: all open issues (2026-12-06)

Input for the `overnight` agent. You are the unattended orchestrator: git/gh mechanics,
gate re-verification, ledger, subagent spawns — **you never write feature code yourself**
(builder/test-author/adversary/reviewer/fixer/qa subagents per `.agent/AGENTS.md`). You
cannot ask the owner questions; anything you cannot decide from this plan is a **blocked
condition**: append a ledger entry (`docs/overnight-ledger.md`), push the branch, mark the
item blocked, move to the next item. Never tick `[MANUAL]` boxes, never flip intent
status. `.ai-dlc/**` is orchestrator-owned: you may create the issue-derived unit files
this plan names (number `CC-…` ids so tests can trace) and apply only the **pre-authorized
contract amendment in W3** — every other knowledge edit is a report proposal.

**This is the first run with the `QA_PASSED` gate (`.agent/overnight-pipeline.md`
Adaptation 5). No PR merges without it. No issue is closed before its PR is `MERGED`.**

## Kickoff contract — the bare prompt is enough

Start a fresh session at this repo root with the **`overnight`** primary agent and type
exactly:

```
run the overnight pipeline
```

CLI form: `opencode run --agent overnight "run the overnight pipeline"` (TUI:
`opencode --agent overnight`, or select `overnight` in the agent picker, then type it).
The prompt reaches this plan through two independent routes: the `overnight-pipeline`
skill trigger, and `.agent/AGENTS.md` § Session start / resume via the **PENDING RUN**
block at the top of `docs/overnight-run-state.md`. On receiving it, do exactly this:

1. Read, in order: `.agent/AGENTS.md` → `.agent/overnight-pipeline.md` (Adaptation 5 +
   Fixed run-config values) → `docs/overnight-run-state.md` § PENDING RUN → **this plan in
   full** → `~/.config/opencode/skills/overnight-pipeline/process.md` (SKILL.md Phases D–F
   only).
2. **Skip skill Phases A–C — there are no unresolved keys.** Write this run's
   `.agent/overnight-run-config.md` from the pre-answered table below (confirm it and the
   ledger are gitignored), then go to Phase D (Step 0 preflight) and Phase E with
   `units` = W1→W7a-d below.
3. Never call `question` (denied at the `overnight` agent level anyway); anything you
   cannot decide from these documents is blocked-to-ledger per the preamble, not a
   question.
4. `RUN_UNIQUE` caveat: the ledger's last entries are the **2026-12-06 QA sweep** — a
   finished owner session, not a live orchestrator (confirm with `gh pr list --state open`
   and no listener on ports 4181+). If the last entry is < 30 min old, wait it out rather
   than taking over; then write the Step 0 entry.
5. Follow this plan exactly from Step 0 on — boundaries, browser close-out, workstream
   order, the QA gate on every PR, close discipline — and end with the run-state rewrite +
   final summary this plan requires.

### Pre-answered run config (for step 2)

| key                  | value                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `repo`               | `Zip-Captions/zipscribe`, remote `origin` (SSH), base `develop` (remote default), merge **squash**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `units`              | W1 `ai-dlc/caption-studio-ui/unit-119-error-copy-integrity` → W2 `…/unit-120-transcribe-start-feedback` → W3 `…/unit-121-disabled-contrast-token` → W4 `ai-dlc/styling-and-export/unit-208-overlay-preview-style-sync` → W5 `…/unit-122-zoom-commit-latency` → W6 `…/unit-123-user-guide-discoverability` → W7a–d `ai-dlc/modern-web-guidance/unit-mwg-policy-config`, `…unit-mwg-modern-js`, `…unit-mwg-native-dialogs`, `…unit-mwg-popover-forms`; spec = this plan's workstream section + the linked issue body; unit files created by the orchestrator with numbered `CC-…` ids |
| `prior state`        | none — no open PRs (verify `gh pr list --state open`); nothing pushed ahead of `develop`; first unit starts at build                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `standing file`      | `.agent/AGENTS.md` (via `opencode.json` `instructions`) — unit exit gate = `knowledge/conventions.md` § Exit gates                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `gates`              | `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build && pnpm check-bundle`, `pnpm test:e2e` (scoped legs per unit + full suite at intent-relevant units), `pnpm verify:unit --from-branch`                                                                                                                                                                                                                                                                                                                                                                                       |
| `test conventions`   | verbatim from `.agent/overnight-run-config.md` § 2026-10-28 `test conventions` (beside-source vitest, jsdom opt-in, Playwright e2e, no mocking the unit under test, no network in tests, coverage from `settings.yml`)                                                                                                                                                                                                                                                                                                                                                              |
| `test quality probe` | `kill-check` (reviewer spot-mutates in its worktree; Stryker not run)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `report format`      | `docs/overnight-reports/unit-<stem>.md` per the AGENTS.md Unit report template; QA reports `docs/overnight-reports/qa-pr<n>.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `qa`                 | **on for every PR** — Adaptation 5 (see § QA gate recap above); `qa` subagent from `opencode.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `external deps`      | npm registry (installs); `https://huggingface.co` + `*.hf.co` (model fetch only, SHA-256 verified); local `ffmpeg`. Never other origins at runtime; SECURITY-03 always                                                                                                                                                                                                                                                                                                                                                                                                              |
| `device policy`      | Playwright chromium headless via the session's Playwright MCP browser tools; app served by you: `corepack pnpm build && corepack pnpm preview --port <4181+>`; never touch 4173/4174 (owner) or 9222; `browser_close` + kill servers at every workstream end and session end (mandatory close-out)                                                                                                                                                                                                                                                                                  |
| `review grounding`   | `.agent/REVIEW.md` (14 always-check items) + `.agent/AGENTS.md` + `.agent/SPEC-GUIDE.md`; `.ai-dlc/knowledge/{architecture,domain,conventions,design}.md`; unit file + issue body as spec; docs-mcp at pinned versions per `.agent/AGENTS.md` § docs-mcp libraries + `modern-web-guidance`. Known open defects not to re-report: the open issues themselves (they are the work)                                                                                                                                                                                                     |
| `unit exceptions`    | W3: pre-authorized `design.md:15` token re-pin to `#9aa2ad` (owner ruling 2026-12-06) — you apply the knowledge edit before build, ledger it. W7: you create the `modern-web-guidance` intent + unit files; pre-authorized `@oddbird/popover-polyfill` addition to `settings.yml approved_dependencies`; Phase 5 + Invoker Commands **deferred** (owner 2026-12-06); the two `.agent/AGENTS.md` doc lines in W7a are yours. All `[MANUAL]` items are owner-morning only, never self-ticked                                                                                          |
| `review cap`         | 3 — shared with QA deficiency rounds (Adaptation 5)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `ledger path`        | `docs/overnight-ledger.md` (confirm gitignored in Step 0; append-only; never committed)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `builder_worker`     | `local`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `mcp tools`          | docs-mcp for every role (verify APIs at pinned versions, cite doc URLs); Playwright MCP = orchestrator + `qa` for live observation/evidence; `pdf-reader`/`paper-search` unused; no puppeteer/arxiv/obsidian                                                                                                                                                                                                                                                                                                                                                                        |

## Read first

1. `.agent/AGENTS.md` (rules, commands, **QA verification gate**, unit report format, git flow)
2. `.agent/overnight-pipeline.md` (Adaptation 5 + fixed run-config values incl. `qa`)
3. `docs/overnight-run-state.md` § "QA VERIFICATION SWEEP (2026-12-06)" — per-issue
   residuals already characterized with file:line; do **not** re-discover, re-verify cheaply
   and build on it. The originating issue bodies carry the acceptance detail.
4. This plan (sequencing, rulings, acceptance + QA criteria per workstream)

## Hard boundaries (all runs)

- Nothing outside the repo. No Cloudflare/deploy/CDN/CI-deploy work. Do not touch ports
  **4173/4174** (owner's session) or Chrome debug port 9222; preview servers on **4181+**.
- `git push --force`, `git reset --hard`, `rm -rf`, `sudo`: denied tools — don't route
  around them. Branch per unit `ai-dlc/<intent-slug>/<unit-stem>` from `develop`, PR back
  to `develop`, squash merge, conventional commits.
- SECURITY-03: no transcript/owner content in logs, issues, commits, PR comments, test
  artifacts. Fixture media only (`corepack pnpm fixtures`); user-visible copy carries words,
  codes belong in logs/secondary detail lines.
- Unit exit gate per conventions: `CC-…` ids proven by traced tests + all gates green
  (`pnpm lint typecheck test build check-bundle`, plus scoped `pnpm test:e2e -- <spec>` legs
  you add). Then the PR gate: `REVIEW_PASSED` → `QA_PASSED` → `CI_GREEN` → merge.
- Frozen seams: frozen e2e suites, budgets and estimators (CC-01.12 retry guard,
  `P95_BUDGET_MS=16`, non-vacuity, median-of-rounds) are byte-untouchable. A frozen
  assertion that blocks the fix → blocked-to-ledger, never a loosened threshold.

## QA gate (Adaptation 5 — recap of what is new)

After the reviewer APPROVEs: start the preview server per device policy (ledger records it
as device state), spawn the **`qa` subagent** with the PR, the unit's `CC-…` criteria (or
the issue's acceptance criteria), the server URL, and the standing/unattended blocks
verbatim. QA observes the running app and returns per-criterion **PASS/FAIL/UNVERIFIABLE +
evidence** (no pass without observation). Any **FAIL** = deficiency → fixer gets the
findings verbatim → review loop re-runs → QA re-runs; these rounds share the
`<cfg:review cap>` (3); cap with FAILs standing = hard blocker. **UNVERIFIABLE** = ledger +
morning flag, never a pass and never a loop trigger. Orchestrator posts QA's report to the
PR and commits `docs/overnight-reports/qa-pr<n>.md`. Every issue-derived PR body carries
`Closes #<n>`; after `MERGED` confirm the issue is closed and post the QA verdict summary
as the close comment.

## Browser surface + mandatory close-out

Session browser: Playwright MCP tools (repro, live DOM inspection, before/after evidence
for issue comments). Harness drivers in `.night/` remain the e2e verdict surface. QA
artifacts go under `.night/qa/`. Serve the app yourself:
`corepack pnpm build && corepack pnpm preview --port <4181+>`, fresh-profile expectations
per `docs/ops/ux-review-plan.md`. **MANDATORY CLOSE-OUT:** at the end of every workstream
and before ending the session — `browser_close` + kill every preview server you started
(`lsof -ti :<port> | xargs kill`). On crash recovery, close the browser first.

## Workstreams (execute in order; each = one unit unless split is authorized)

Pre-authorized rulings are **[RULING]** — follow them; deviating is blocked-to-ledger, not
a judgment call. "QA:" lists the observable checks the `qa` subagent must confirm before
merge (its report is the merge evidence).

### W1 · Error-copy integrity — Closes #65

Unit: `caption-studio-ui/unit-119-error-copy-integrity`. Residuals (2026-12-06 sweep):

- Non-audio `.mp3` drop → raw `UNSUPPORTED_MEDIA` in the status bar: `TOAST_PRIMARY_COPY`
  (`Workbench.tsx:470-473`) lacks keys → raw codes leak to user copy. Same family:
  `UNSUPPORTED_CAPTION`, `UNSUPPORTED_TYPE` (`fixtures/captions/garbage.txt`).
- Export footer prints internal `snapshot v<epoch>` (`ExportDialog.tsx:232`).
- `fixtures/audio/speech-2min.m4a` card: "Sample rate —" / "Channels —" (`buildAsset` drops
  container metadata for plain AAC).
  Scope: human copy + next step for every rejection toast (codes allowed in a secondary
  detail line only); never-silent non-audio drop; export footer shows a human version line;
  asset card shows real metadata or an honest "not reported by container" — never a bare `—`.
  Caption-click copy is already green (CC-112.4): don't regress it.
  QA: drop `fixtures/audio/not-audio.mp3`, `fixtures/captions/garbage.txt`, caption+media via
  Choose file… → each produces a worded, actionable toast/alert (screenshot evidence, no raw
  `[A-Z_]{5,}` codes in primary copy); Export footer free of `snapshot v<digits>`; m4a card
  resolves to values or honest copy.

### W2 · Transcribe Start honesty — Closes #50

Unit: `caption-studio-ui/unit-120-transcribe-start-feedback`. Reqs 1–3 verified fixed
2026-12-06 (WORKER_BOOT surfacing `engine-port.ts:148-152`→`jobs.ts:962-981`; stale-SW
self-heal `Workbench.tsx:1238`→`use-sw-update.ts`; phantom-model filter
`TranscribePopover.tsx:56`) — don't re-build them; add regression legs if uncovered.
Residuals: (a) **silent 0-rows completion** (`Workbench.tsx:809`); (b) **popover stays open
on Start** with no feedback (`TranscribePopover.tsx:160` — only Esc/outside-close today).
**[RULING]** Semantics: Start accepts → popover closes, progress visible in the status bar;
validation/submit failure → stays open with the reason inline. Completion with 0 segments →
explicit **"No speech detected"** state (this names the transcript empty-state vocabulary
W6 builds on). All feedback codes-per-SECURITY-03.
QA: real-browser Start happy path → popover closes + progress; forced-fail (offline toggle
or killed worker) → visible reason ≤ 2 s; zero-speech fixture (e.g. `fixtures/audio/`
silence) → "No speech detected", not a blank transcript.

### W3 · Disabled-state contrast — Closes #102

Unit: `caption-studio-ui/unit-121-disabled-contrast-token`.
**[RULING — pre-authorized contract amendment, owner 2026-12-06]** Re-pin
`--text-disabled: #5c6470` → **`#9aa2ad`** (6.34:1 on `#1c2027`; equals the existing
light-theme token at `workbench.css:53`). At unit start you edit
`.ai-dlc/knowledge/design.md:15` (frozen token) — ledger entry + both reports record the
authorization; the token is frozen at the new value afterwards. Builder edits
`src/ui/shell/workbench.css:27` (dark theme) only.
Regression leg required: computed-contrast assertion in `e2e/workbench/accessibility.spec.ts`
(getComputedStyle + WCAG luminance) on the disabled header buttons ≥ 4.5:1 in empty/loaded/
error states — no such assertion exists today and that gap is why this persisted. Sweep the
other `--text-disabled` consumers (`transcript.css:576`, `workbench.css:114/159/172/740`) —
they all improve; no per-surface overrides added.
QA: re-measure the exact 2026-12-06 procedure (empty state, disabled Transcribe/Export,
getComputedStyle + relative luminance) → ≥ 4.5:1; enabled buttons unchanged; screenshot to
`.night/qa/`.

### W4 · Overlay preview follows style + visibility toggle — Closes #56

Unit: `styling-and-export/unit-208-overlay-preview-style-sync`. NOT LANDED — full fix.
Measured (UX review, HEAD `7819d70`): form fields change per preset 4/4 but
`caption-canvas` data-URL hash is identical for base + all 4 presets (`1104x621:
-278796374:60774`); `⌘\` twice → hash unchanged (canvas does redraw for other changes,
e.g. `Ctrl+Alt+3`); preset buttons have no `aria-pressed`. Root either: overlay never draws
the active cue, or it ignores the style slice — root-cause first (`CaptionOverlay`/
`caption-canvas` draw path vs style-slice subscription; design.md mandates `⌘\` toggles
preview caption visibility — `useEditorCommands.ts:10-12` documents a no-op today).
**[RULING]** Bind `⌘\` to preview-caption visibility per design.md; preset buttons expose
selected state (`aria-pressed`).
Acceptance: L5 preset-distinctness leg — cue parked inside cue 2 → click each preset →
canvas hash pairwise-distinct 4/4 + distinct from base; `⌘\` toggles between hashed-visual
and clean-frame (hash A/B/A); preset click sets `aria-pressed`; export path untouched
(golden export suites stay green). Evidence: `docs/ux-review-evidence/2026-11-27/J-05` +
`J-12c/measurements.json`; repro drivers `.night/ux-J-05.mjs`, `.night/ux-J-12c.mjs`.
QA: same procedure in the live app (Style tab → each preset → distinct canvas; `⌘\` twice;
`aria-pressed` observed), screenshots per preset.

### W5 · Zoom-commit latency — Closes #95

Unit: `caption-studio-ui/unit-122-zoom-commit-latency`. Real margin: at constant 6× CDP
CPU-throttle the zoomKey input→state p95 is 15.5–17.9 ms vs frozen `P95_BUDGET_MS = 16`.
**[RULING]** (reaffirms #93 doctrine): the frozen e2e gate, budget, estimator and
non-vacuity are byte-untouchable; this is a **src-side** perf unit — profile the
⌘= / ⌘− handler → timeline state commit path (`src/state/jobs.ts` zoom commit,
`ui/timeline/**` hittest/commit, reducer synchronous work) and remove work from the
critical path (defer, memo, or split the commit). Target: clears 16 ms with headroom under
sustained 6× (measure with the existing harness outside the frozen spec; report numbers in
the unit report under Measurements).
Also in scope (frozen-src follow-up from #93): `src/state/project.ts:111` `setProjectName`
silent no-op when `project === null` → explicit guard/warning (dev-visible, no user copy
regression); tiny additive change, same unit.
QA: zoom interaction feels right in the live app (10k-block fixture, keyboard focus on the
timeline, 20 presses, no dropped/queued input after keyup, visible ruler re-graduation);
renaming with no project open is a visible no-op (warned, not silent). Perf numbers are
verified by the e2e/measurement evidence in the report — QA confirms the UX invariants.

### W6 · User guide + discoverability — Closes #49

Unit: `caption-studio-ui/unit-123-user-guide-discoverability`. Depends on W2 (empty-state
vocabulary — build on "No speech detected", don't fork it).
Scope: (1) `docs/user-guide.md` — walkthroughs of the three core journeys
(intake→transcribe, translate, style→export) naming **only controls that verifiably exist**
on the current build: a doc-lint or e2e leg parses every documented control label/testid
and asserts it against the live DOM (fails if a documented control vanishes — the #49
"agent invented a Panels button" failure class). (2) Languages empty state gets an
actionable CTA into the spoken-language setting (Transcribe popover), not just
"Transcribe or set a source language…". (3) Transcript empty states distinguish **"No
transcript yet — open Transcribe"** vs project-has-transcript-lost, per W2's vocabulary.
(4) Agent rule "drive from the live DOM (a11y tree/data-testids) before instructing" →
record in `docs/ops/ux-review-agent-brief.md` (builder cannot edit `.agent/**`; do not put
it there).
QA: execute `docs/user-guide.md` top-to-bottom against the preview build exactly as
written — every named control found and operable, journeys complete; Languages CTA
reaches the setting; both transcript empty states render distinctly.
`[MANUAL]`: first-run read of the guide = owner morning item, never self-ticked.

### W7 · Modern Web Guidance adoption — Closes #90 (phases 0–4)

**[RULING]** Baseline is **2023** as already declared/owner-confirmed in `.agent/AGENTS.md`
(2026-12-02) — supersedes the issue's Baseline-2024 proposal. **Deferred by owner
(2026-12-06): Phase 5 (built-in AI adoption decision) and Invoker Commands entirely** —
no Invoker migration, no `invokers-polyfill` dep. You (orchestrator) create a
`modern-web-guidance` intent (`intent.md` citing issue #90 + this section) and the unit
files below; builders work from them.
Ground all guide decisions in docs-mcp `modern-web-guidance` (indexed) — retrieve the named
guides, don't work from the issue's summary alone.

- **W7a** `unit-mwg-policy-config` (Phase 0+1, no app behaviour): `mwg:check` pnpm script
  (`modern-web-guidance legacy-scan src --json`) with the triaged keep-baseline (17 keeps;
  `engine/audio/adapters/ffmpeg.ts:148` annotated false-positive stays quiet) so the gate
  tracks regressions, not knowns; add the gate line + `modern-web-guidance` to the
  docs-mcp list in `.agent/AGENTS.md` (**you** apply those two agent-doc edits, ledger
  them); `tsconfig.json` target ES2022→ES2024, `vite.config.ts:382` build.target → es2024
  (or `baseline-widely-available`); re-verify `pnpm check-bundle` ≤ 350 KB (no delta
  expected — if > 1 KB delta, ledger + keep es2022).
- **W7b** `unit-mwg-modern-js` (Phase 2, mechanical): IME-safe Enter in
  `TimecodeInput.tsx:68` (copy frozen pattern from `BlockEditor.tsx:96` + L1 composition
  test); `toSorted()` ×8 (`engine/asr/chunker.ts:47`, `engine/asr/transcriber.ts:317`,
  `engine/export/overlay.ts:240`, `state/jobs.ts:379`, `state/services/persistence.ts:807,1060`,
  `ui/timeline/hittest.ts:30`, `ui/transcript/Transcript.tsx:338`);
  `Promise.withResolvers()` ×8 (`worker-host.ts:445,628`, `decode.ts:243-249,529-531` —
  deferred executors only). Behavior-identical; all suites unchanged-green.
- **W7c** `unit-mwg-native-dialogs` (Phase 3; split into two units at your discretion):
  hand-rolled `role=dialog`/focus-trap/Esc → native `<dialog>`+`showModal()`,
  `<form method="dialog">`, `::backdrop`, `dialog:modal { overscroll-behavior: contain }`,
  DELETE the manual trap/Esc/focus-return code (dialog guide: DON'T add them):
  `ExportDialog.tsx` (+css), `RetimeDialog.tsx`, `CaptionImportDialog.tsx`,
  `ShortcutsOverlay.tsx`, `OfflineModelsPanel.tsx`, `AboutLicensingPanel.tsx`;
  `UpdateToast.tsx` per the persistent-toast guide (non-modal `<dialog popover>`-style or
  proper alertdialog — feature-gated). ⚠️ Frozen e2e/unit dialog assertions: update in the
  same PR with `pnpm test` + scoped `pnpm test:e2e` green; frozen testids preserved unless
  the migration genuinely requires the change (ledger each).
- **W7d** `unit-mwg-popover-forms` (Phase 4): ⋯ menu (`PwaChrome.tsx`),
  `TranscribePopover.tsx`, `SpeakerPopover.tsx` → popover API + top layer + light dismiss + arrow-key nav per
  the menu guide; popover is NOT Baseline-2023 → feature-detect `'popover' in
HTMLElement.prototype` and conditionally load `@oddbird/popover-polyfill` (you add it to
  `settings.yml approved_dependencies` — pre-authorized, ledger it). Export chip `role=radio`
  groups → native radios styled (or roving tabindex after retrieving the forms guide).
  Tooltips (`Transcript.tsx:996,1008`) → evaluate only, land nothing without a finding.
  Fixes the #62-class behaviours via platform.
  QA (W7c/W7d, hard before merge): open each migrated dialog → focus contained, Esc closes,
  backdrop click per guide, focus returns to opener, `::backdrop` renders; ⋯ menu → arrow-key
  navigation + Esc/outside dismiss; Transcribe popover still functions after W2's changes;
  radio chips keyboard-navigable. Screen-reader `[MANUAL]` legs → UNVERIFIABLE-with-reason +
  morning flag.

## Cross-cutting rules

- **Order is load-bearing**: W2 before W6 (shared empty-state surface); W1 before W7c
  (`ExportDialog.tsx` footer fix lands before the dialog rewrite); W7a before W7b–d. If a
  later item is blocked by an earlier blocked one, skip and log why.
- One workstream at a time, full subagent pipeline each (test-author → TESTS_RED → builder
  → BUILD_VERIFIED → adversary → PR → review loop → **QA loop** → merge → issue close).
  Split any unit that gets too large (2026-10-28 build-decomposition policy); green partial
  > red ambitious.
- Wall-clock: ~04:00 local → W7 units become individually skippable (ledger the skip; the
  six defect issues outrank the enhancement).
- Every merged PR: comment the closed issue with before/after evidence (scrubbed,
  fixture-only, `.night/qa/` or `docs/ux-review-evidence/`).
- Ledger entry after every gate and spawn; unit report per `.agent/AGENTS.md`; final act =
  rewrite `docs/overnight-run-state.md` (Status: COMPLETED/ACTIVE, per-issue table: merged
  PR, issue state, QA verdict, morning flags) + final summary naming every PR, every
  UNVERIFIABLE, every blocked item, and device/server state.

## Kickoff

Canonical prompt + pre-answered run config: § **Kickoff contract** at the top of this file.
The **PENDING RUN** block in `docs/overnight-run-state.md` routes a bare
"run the overnight pipeline" here.
