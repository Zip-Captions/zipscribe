---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [caption-studio-ui/unit-101-workbench-shell, caption-studio-ui/unit-104-transcript-editor, caption-studio-ui/unit-112-caption-importer-production, caption-studio-ui/unit-120-transcribe-start-feedback]
workflow: default
mode: AHOTL
---

# Unit 123: User guide + discoverability — accurate journey docs pinned to the live DOM, actionable empty states (#49)

## Description

Issue #49 (2026-11-26 sign-off session): the owner could not operate the core journeys
(intake→transcribe, translate, style→export) from the UI alone, and an agent driving the
live app **invented controls that do not exist** ("Panels" chevron, "right sidebar",
Languages as a header tab) because its mental model came from source fragments and stale
notes, not the rendered UI. Three concrete defects were witnessed:

1. No user guide exists (`docs/` holds agent-facing ops docs only) — nothing maps
   journeys to the *actual* rendered controls.
2. The Languages empty state (`src/ui/translate/LanguagesSection.tsx:107-112`:
   `resolvedSource === null && tracked.length === 0` →
   `<p className="lang-empty">Transcribe or set a source language to enable translation.</p>`)
   has **no call-to-action** pointing at the Transcribe popover where the spoken-language
   setting lives (`transcribe-language-select`). Users read it as "feature missing".
3. A persisted project reopened with zero transcript rows renders **no explanation** —
   "not transcribed yet" is indistinguishable from "transcript lost".

This unit adds `docs/user-guide.md` (three journey walkthroughs naming **only controls
that verifiably exist**, enforced by a doc-lint e2e leg that fails if a documented
control vanishes), makes both empty states actionable, distinguishes the transcript
empty states, and records the "drive from the live DOM before instructing" agent rule.

### Code-verified findings (orchestrator, 2026-12-09, develop `50f1e4a`)

- **Popover mechanism is Workbench-local**: `popoverOpen` state at `Workbench.tsx:968`,
  toggled by `transcribe-button` (`:1631`, handler `:995-996`), forced open at `:989`
  (⋯-menu path). A CTA in `LanguagesSection`/`Transcript` reaches it via a new additive
  callback prop wired at the render sites (`Transcript` at `:1808`, `LanguagesSection`
  at `:1810`). Both components already take additive props
  (`TranscriptProps` at `Transcript.tsx:69`; `LanguagesSectionProps` with `app`, `jobs`,
  `onImportTranslation`, `source` at `LanguagesSection.tsx:48-51`) — the same pattern
  applies; **no prop reshaping**.
- **The honest "transcript lost" signal exists**: `project.language` is stamped by
  exactly two call sites — detection completion (`jobs.ts:915`
  `if (detected !== null) recordProjectLanguage(detected)`) and an explicit language at
  run start (`jobs.ts:1196` `if (options.language !== null)
  recordProjectLanguage(options.language)`). Nothing else writes it (import-scope does
  not; persistence stores the whole project atomically as one serialized string, so a
  saved-with-blocks project can never load as zero-blocks). Therefore, with
  `blocks.length === 0` and no unit-120 sticky no-speech signal:
  - `project.language !== null` → a transcription run was attempted/completed in a past
    session but produced no transcript → the **#49 failure-3 state** ("transcript
    lost"/never completed).
  - `project.language === null` → nothing was ever run → **"No transcript yet — open
    Transcribe"**.
  Persistence rows (`ProjectRow`, `persistence.ts:132-140`) need no change — the signal
  rides on the loaded project itself.
- **Unit-120 vocabulary to build on, not fork**: the sticky zero-speech signal
  (`noSpeechCompleted`, `Transcript.tsx:333`) and its canned copy "No speech detected"
  (`transcript-no-speech`, `:1117-1122`) are frozen. The new states are siblings of
  that block, never replacements.
- **No doc-lint infrastructure exists** (no `user-guide` references in `scripts/`,
  `e2e/`, `tests/`) — the leg is new. `docs/ops/ux-review-agent-brief.md` exists and is
  the correct home for the agent rule (builder cannot edit `.agent/**`).
- Verified-existing anchors for the guide (builder re-verifies ALL of them against the
  live DOM before writing): `drop-zone` (`Workbench.tsx:577`), `transcribe-button`
  (`:1631`), `transcribe-popover` / `transcribe-language-select` / `transcribe-start-button`
  (`TranscribePopover.tsx:81/84/156`), `export-button` (`:1673`), tabs
   `tab-subtitles` / `tab-media` / `tab-style` (testids via template literal
   `Workbench.tsx:1780`; the `id="tab-*"` attributes are frozen). The panels carried
   ONLY `id="tabpanel-*"` (`:1798/1855/1917`) — no testid existed; this unit adds
   `data-testid="tabpanel-*"` additively (deviation D1, accepted at build: the doc-lint
   leg waits on them; `id=`/aria/`getElementById` pins frozen),
   `languages-add` / `languages-source` (`LanguagesSection.tsx:119/130`). The guide may
  name a control **only** after seeing it in the live DOM.

### [RULING — from the plan `docs/ops/overnight-plan-2026-12-06.md` § W6; do NOT re-decide]

- The frozen perf/e2e gates, unit-120's sticky signal and "No speech detected" copy are
  byte-untouchable; this unit adds siblings, never forks.
- The agent rule goes in `docs/ops/ux-review-agent-brief.md` — NOT `.agent/**`.
- QA executes `docs/user-guide.md` top-to-bottom against the preview build exactly as
  written (orchestrator harness). First-run read of the guide is the **owner's morning
  item** — never self-ticked.

## User Stories

- **US-123.1** (owner): As the owner, I can follow a written guide that names only real
  controls, so I complete intake→transcribe, translate, and style→export without hitting
  dead ends.
- **US-123.2** (owner/user): As a user staring at an empty Languages section or an empty
  transcript, I get a state that tells me what happened and an action that fixes it.
- **US-123.3** (agent operator): As an agent asked to operate the app, the ops brief
  forbids instructing from stale notes — I must drive from the live DOM first.
- **US-123.4** (maintainer): As a maintainer, a CI leg fails the moment a documented
  control disappears, so the guide cannot rot into fiction.

## Functional Requirements

- **FR-123.1** `docs/user-guide.md` exists with three journey walkthroughs (intake →
  transcribe; translate; style → export). Every control named in prose appears in the
  guide's machine-readable controls block, and every controls-block entry is verified
  against the live DOM by the builder before commit (preview build; a11y tree /
  data-testids).
- **FR-123.2** Machine-readable contract: the guide contains one fenced block with info
  string `controls`; one entry per line, `testid|accessible-name` (name optional but
  when present asserted). A pure parser (no DOM inside; the matcher takes an injectable
  query interface so L1 tests can drive it with fixtures) extracts entries; the doc-lint
  e2e leg asserts each `testid` exists in the live app DOM and, when a name is given,
  the element's accessible name / text contains it. The leg also asserts every
  `data-testid`-shaped token mentioned in prose is listed in the controls block.
- **FR-123.3** The doc-lint leg is falsifiable: a controls entry naming a nonexistent
  testid (or a wrong name) makes the leg fail. Proven by an L1 parser/matcher test AND
  the leg's green run against the real guide (the falsification is in the matcher test;
  the live leg must not be weakened to pass).
- **FR-123.4** Languages empty state: keeps the existing copy family, adds an actionable
  CTA button `data-testid="languages-open-transcribe"` that opens the Transcribe popover
  (new additive prop on `LanguagesSection`, wired at `Workbench.tsx:1810` to
  `setPopoverOpen(true)`); the spoken-language setting (`transcribe-language-select`)
  is reachable in the opened popover. The CTA renders **only** in the empty branch
  (`resolvedSource === null && tracked.length === 0`).
- **FR-123.5** Transcript empty states (zero committed blocks, project loaded):
  - unit-120 sticky no-speech signal present → "No speech detected" — **unchanged,
    frozen**, takes precedence over everything.
  - else `project.language !== null` → a distinct "transcript lost" state
    (`data-testid="transcript-lost"`): canned copy acknowledging the last transcription
    did not produce a transcript and offering the re-run action. Copy must be honest
    for BOTH readings of the signal (run never completed; blocks later deleted) — it may
    not claim irreversible loss. Builder pins final canned wording; SECURITY-03: canned
    only, never project-derived strings.
  - else (`project.language === null`) → `data-testid="transcript-no-transcript"` with
    canned copy "No transcript yet — open Transcribe" and a CTA button
    `data-testid="transcript-open-transcribe"` opening the Transcribe popover (new
    additive prop on `Transcript`, wired at `Workbench.tsx:1808`).
  - `project === null` → no new state renders (pane contract unchanged).
- **FR-123.6** `docs/ops/ux-review-agent-brief.md` gains the agent rule: operate/instruct
  from the live DOM (a11y tree / data-testids) before giving any instruction — never from
  source fragments or stale notes. Append only; existing brief content untouched.

## Technical Specification

- **Files**: `docs/user-guide.md` (new); `docs/ops/ux-review-agent-brief.md` (append);
  `src/ui/translate/LanguagesSection.tsx` (empty-branch CTA + prop);
  `src/ui/transcript/Transcript.tsx` (two sibling empty states + prop);
  `src/ui/shell/Workbench.tsx` (additive prop wiring only — `setPopoverOpen(true)`);
  `e2e/docs/user-guide.spec.ts` + pure parser module (new, co-located);
  `tests/unit/docs/user-guide-parser.test.ts` (new);
  `tests/unit/translate/languages-empty-cta.test.tsx` (new);
  `tests/unit/transcript/transcript-empty-states.test.tsx` (new).
- **Parser purity**: the parser exports pure functions (markdown → entries; entries ×
  injectable matcher → results). L1 tests drive it with fixture markdown + fake matchers
  (falsification: fake testid → fail). The e2e leg supplies the real DOM matcher.
- **Prop wiring**: additive optional-to-required props following the existing
  `TranscriptProps` / `LanguagesSectionProps` pattern. No bridge/registry changes; no
  `history.ts`, `jobs.ts`, `project.ts`, or persistence edits.
- **Empty-state rendering**: siblings of the `transcript-no-speech` block inside the
  transcript pane (before the scroll root), same className family conventions
  (`ts-no-speech` precedent); CSS additions in the transcript stylesheet only.
- **No new dependencies.** UI + docs only; engine untouched; bundle delta negligible
  (initial JS budget ≤ 350 KB gzip unaffected).
- **Guide authoring process**: builder writes prose from the live DOM (preview build,
  a11y tree / data-testids), fills the controls block from what it actually saw, then the
  doc-lint leg + `pnpm test:e2e` prove it. QA re-executes the guide top-to-bottom.

## Completion Criteria

- [ ] **CC-123.1** (L5 + `[MANUAL]` owner item) `docs/user-guide.md` exists with the
  three journeys; every named control verified against the live DOM (doc-lint leg green;
  QA executes the guide top-to-bottom against the preview build — every named control
  found and operable, journeys complete). First-run read of the guide = owner morning
  item, never self-ticked.
- [ ] **CC-123.2** (L1+L5) Doc-lint leg: parser + live-DOM matcher assert every
  `testid|name` entry; falsifiable at L1 (nonexistent testid / wrong name → fail) and
  green at L5 against the real guide.
- [ ] **CC-123.3** (L1+L5) Languages empty-state CTA: renders only in the empty branch;
  click opens the Transcribe popover; `transcribe-language-select` reachable; non-empty
  branch unchanged (`languages-add` / `languages-source` untouched).
- [ ] **CC-123.4** (L1+L5) Transcript empty states: three-way discrimination — no-speech
  signal (frozen copy wins), language-stamped → `transcript-lost`, else →
  `transcript-no-transcript` + CTA; `project === null` renders none; existing
  zero-block rendering otherwise unchanged.
- [ ] **CC-123.5** `[MANUAL]` Agent rule appended to `docs/ops/ux-review-agent-brief.md`;
  existing content byte-untouched (doc review at QA).

Test titles carry the CC id from day one (`test('CC-123.x: …')`) so
`pnpm verify:unit` credits them.

## Risks

- **Guide rot** — mitigated by FR-123.2/3 (the leg fails when a control vanishes; that
  is the point of the unit).
- **"Lost" copy honesty** — the language-stamped signal also fires when a user
  deliberately deleted all blocks; FR-123.5 wording must stay true for both. Builder
  verifies and pins wording; if no honest wording exists, report — do not weaken the
  criterion.
- **Prop-wiring regressions** — additive props only; frozen bridges/registries and the
  unit-120 sticky signal are on the frozen list; L1 suites pin non-empty branches.
- **e2e leg flakiness** — the leg rides the existing Playwright webServer (:4310,
  build+warm-dist+preview); no new servers, no network at test time.

## Boundaries

- **Change only**: the files listed under Technical Specification.
- **Frozen / do-not-touch**: unit-120 sticky signal + "No speech detected" copy +
  `transcript-no-speech` testid; existing testids `transcribe-button`,
  `transcribe-popover`, `transcribe-language-select`, `transcribe-start-button`,
   `languages-add`, `languages-source`, `drop-zone`, `export-button`, the `tab-*`
   testids, the `id="tabpanel-*"` attributes + their `getElementById` pins;
   `src/engine/**`; `src/state/jobs.ts` (`recordProjectLanguage` call
  sites); `src/state/services/persistence.ts`; all frozen perf specs and goldens.
- **No new dependencies. No `.agent/**` edits. No user-facing copy outside the canned
  strings pinned here (SECURITY-03).**

## Docs to consult

- Issue #49 body (the witnessed failures + suggested acceptance).
- `.ai-dlc/caption-studio-ui/unit-120-transcribe-start-feedback.md` (FR-120.3 vocabulary
  — build on it, don't fork).
- `docs/overnight-reports/unit-120.md` (what shipped + residual notes).
- `docs/ops/ux-review-agent-brief.md` (existing brief — append-only target).
- `src/ui/shell/Workbench.tsx` (:577, :968-996, :1631, :1673, :1798-1810, :1855, :1917),
  `src/ui/shell/TranscribePopover.tsx`, `src/ui/translate/LanguagesSection.tsx`,
  `src/ui/transcript/Transcript.tsx` (:69-84, :324-345, :1117-1122),
  `src/state/jobs.ts` (:442, :915, :1196).
- `modern-web-guidance` skill (empty-state / CTA patterns; Baseline 2023 — plain buttons,
  nothing exotic).

## Exit gate (`knowledge/conventions.md` § Exit gates)

CC-123.2–.4 proven with tests; CC-123.1 proven by the green doc-lint leg + QA
top-to-bottom execution; CC-123.5 `[MANUAL]` at QA/owner. lint ✓ typecheck ✓ test ✓
coverage ✓ build+bundle ✓ e2e ✓ criteria ✓. Qualify re-sign at close (src changed —
orchestrator runs it last, on a clean committed tree).