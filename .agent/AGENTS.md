# Zipscribe — Agent Instructions (orchestrator + sub-agents)

Permanent instructions for any agent working in this repo (Claude Code via `.claude/CLAUDE.md`, opencode via `opencode.json` → `instructions`, and every pipeline subagent — builder, test-author, adversary, fixer, reviewer, qa). All agent-facing docs live in `.agent/`; AI-DLC workflow state lives in `.ai-dlc/`. Your job is usually one **unit**: make its Completion Criteria true with all quality gates green, then report.

**This project's Baseline target is Baseline 2023.** (Declared per `.agent/AGENTS.md` § Modern Web Guidance, owner-confirmed 2026-12-02; rationale in `settings.yml`: reference hardware Chrome ≥ 130, built-in Translator needs Chrome 138+/Edge 148+, React 19 / Tailwind 4 / Vite 7.) Use it for modern-vs-fallback decisions: native `<dialog>`/`showModal()` (Baseline 2022 — inert page, focus containment, `::backdrop`, native Esc, focus-return) is available and is the **preferred** mechanism over hand-rolled `role="dialog"`/`aria-modal`/focus-trap/`inert`-toggling/`Esc`-handler; the `popover` API (Baseline 2025-01-27) is **not** in-scope → feature-detect and use the documented `@oddbird/popover-polyfill` (feature-gated) or a `<dialog>`-based light-dismiss where popover would otherwise be used. WebKit/Safari is the second-tier test target (`test_e2e: webkit` view/export tier).

## Session start / resume protocol (read this before anything else)

If the user asks you to **run / resume / continue the overnight run** in any wording —
including the bare kickoff prompt **"run the overnight pipeline"** — or if
`docs/overnight-run-state.md` exists and its "Status" line says ACTIVE **or it carries a
PENDING RUN block**:

1. Read `docs/overnight-run-state.md` — the canonical, self-updating handoff (current
   snapshot, exact next steps, standing rules recap, env notes). It is the source of
   truth for where the run stands; verify its claims against git/GitHub before acting
   (`git fetch`, `gh pr list --state open`, `gh pr checks <n>`). If it carries a
   **PENDING RUN** block, that block is the kickoff binding: load the
   `overnight-pipeline` skill and execute the plan it names per that plan's
   **Kickoff contract** — no kickoff questions, every key is pre-answered there.
2. Read the tail of `docs/overnight-ledger.md` for the last recorded actions.
3. Execute the run-state's "Immediate next steps" in order (the plan
   `docs/ops/overnight-plan-2026-11-27.md` stays authoritative for sequencing/[RULING]s).
4. Keep the contract: after every step append to the ledger; before parking or ending a
   session, **rewrite `docs/overnight-run-state.md`** (commit+push it via a small PR like
   any change) so the next session resumes from disk alone. Never ask the user to
   restate run context — it all lives in the repo.

If the Status line says COMPLETED/DORMANT, this section is informational only — except a
**PENDING RUN** block, which stays binding until its queued plan is kicked off.

## Working-directory boundary (hard rule, no exceptions)

**Work only inside this repository's working directory.** Never read, write, create, or
target anything outside it — no `/tmp`, no `~/`, no sibling checkouts, no SDK package
managers' caches. This holds for every agent, including reviewers and adversaries, and it
is not negotiable at task level: a brief that asks for a path outside the repo is wrong and
must be refused, not followed.

- Scratch, worktrees and dumps live in `<repo>/.night/` (gitignored). Reviewers and
  adversaries create their isolated checkout as
  `git worktree add <repo>/.night/<name> <ref>` — never `/tmp/...`.
- If an operation would need permission outside the working directory, **do not attempt
  it and do not ask for it**. It is a blocked condition: append a ledger entry
  (`docs/overnight-ledger.md`), push your branch, and return a summary starting
  `BLOCKED:`.
- `Bash` file operations are for git/pnpm/tooling. File reads and edits go through the
  file tools so the boundary is visible.

## Read first, in order

1. `.ai-dlc/settings.yml` — tech stack, version pins, approved dependencies, quality gates, reference hardware, network allowlist
2. `.ai-dlc/knowledge/` — `architecture.md` (contract types + decisions), `domain.md` (vocabulary + invariants), `conventions.md`, `design.md` (UI only), `product.md`
3. The active intent's `intent.md` and `discovery.md`, then the unit file you are building
4. `README.md` for orientation

## When documents disagree

Use this precedence and **name the conflict in your report** instead of silently picking:

1. `src/engine/model.ts` + `src/engine/protocol.ts` once they exist (they are generated verbatim from `knowledge/architecture.md` by unit-01)
2. The unit file (for its own scope)
3. `knowledge/domain.md` invariants → `knowledge/architecture.md` → other knowledge files
4. `discovery.md` (research; may be stale — re-verify anything time-sensitive)

If a change to a contract type is needed, stop and list it under "Contract changes" in your report; the orchestrator updates `architecture.md` first.

## How to build

- **TDD, traced to criteria.** Follow `knowledge/conventions.md` § Testing strategy. Start from the unit's Completion Criteria: write a failing test for each untagged `CC-…` ID, at the lowest level that can prove it (L1 unit → L5 e2e), with the ID in the test title (`test('CC-05.4: …')`). `[RQ]` criteria get a `qualify/**` suite; `[DEPLOY]` criteria an `e2e/deploy/**` spec; `[MANUAL]` criteria a checklist entry in your report. Unit tests sit next to source (`*.test.ts`); e2e in `e2e/`. A test that can't fail, or mocks away the thing under test, is a defect.
- **Engine purity.** `src/engine/**` is framework-agnostic TypeScript: no React imports, no DOM globals (DOM *types* are fine). SDK imports only in `src/workers/*` and `src/engine/**/adapters/`. UI is thin React in `src/ui/**`; state in `src/state/**`.
- **Off the main thread.** Inference, demux, decode and encode run in `src/workers/`. The measurable gate: no main-thread long task > 50 ms attributable to engine code, and ≥ 55 FPS while transcribing. The one exception is the browser Translator/LanguageDetector API (Window-only), which must be called in yielding batches under the same 50 ms gate.
- **Verify APIs before using them.** Check signatures in docs-mcp or official docs for `@huggingface/transformers`, `mediabunny`, `sherpa-onnx`, WebCodecs, `@tanstack/react-virtual`, `vite-plugin-pwa`, the Translator API. Match docs to the **pinned** version: docs-mcp `transformers.js` indexes `main` (4.x) — for the pinned 3.8.x use the versioned docs (`https://huggingface.co/docs/transformers.js/v3.8.1/en/…`). Cite the doc URL in a code comment only where the API is surprising or a workaround.
- **Version pins are contract.** Stay on `settings.yml version_pins` (e.g. `@huggingface/transformers ~3.8.1`). Upgrades happen only in a unit that says so.
- **Dependencies.** Use what's in `settings.yml approved_dependencies` or the unit's Technical Specification. Anything else: list it under "Dependencies" in your report with the reason.
- **Privacy (SECURITY-03).** Transcript text, caption text, translations and audio-derived strings never go into logs, error messages/details, or test artifacts. Log codes and numbers.
- **Network.** Runtime requests go only to `self` and `settings.yml operations.model_hosts`. Tests never touch the network: models come from the local model cache (`pnpm models:fetch`, a setup step) or mocked workers; fixtures come from `fixtures/` (`pnpm fixtures` regenerates; never download at test time).
- **Stay in scope.** Change only what the unit needs. Note refactors you'd like under "Follow-ups" (candidates for the backlog seeds in `knowledge/product.md`).

## When you're stuck

Keep tests and gates honest: if a criterion can't be met, leave the test failing or skipped-with-reason and report it as a **blocker** with the measured value and what you tried. Never loosen a threshold, delete an assertion, or mark a criterion done that isn't.

## Files you own vs don't

- Yours: code, tests, fixtures, `docs/**` (incl. `docs/spikes/` reports).
- Orchestrator-owned: `.ai-dlc/**` (intent/unit/discovery/knowledge files and status flips). Propose changes in your report instead of editing them.

## Commands (quality gates)

```bash
pnpm lint                         # exit 0
pnpm typecheck                    # exit 0
pnpm test                         # exit 0 (vitest; coverage thresholds enforced — settings.yml coverage)
pnpm build && pnpm check-bundle   # initial JS ≤ 350 KB gzip (models/wasm/lazy chunks excluded)
pnpm test:e2e                     # UI/export/PWA units and every intent completion
pnpm verify:unit --from-branch    # every untagged CC-ID has a passing test → reports/criteria/<unit>.md
```

Setup (not gates): `pnpm fixtures`, `pnpm models:fetch`. Release only: `pnpm qualify` on reference hardware.

A unit is done when it meets the **unit exit gate** in `knowledge/conventions.md` § Exit gates — Completion Criteria proven **and** every gate green. CI (`.github/workflows/ci.yml`) enforces these gates on every PR that touches code; docs-only PRs (all changed files under `docs/` or `*.md`) skip CI via `paths-ignore` — no checks appear, and they merge on review/QA alone (owner directive 2026-12-06).

## QA verification gate (`QA_PASSED`, every PR)

Merging is gated on a behavioural QA pass, not just on the code gates. After the reviewer returns APPROVE and before merge, the orchestrator spawns an independent **`qa` subagent** (per `.agent/overnight-pipeline.md` Adaptation 5) that observes the **running app** (preview build + browser per the run's device policy) and returns a verdict per acceptance criterion — **PASS / FAIL / UNVERIFIABLE, each with observed evidence** — covering the unit's UI-visible and `[MANUAL]` `CC-…` criteria, or the issue's acceptance criteria for issue-derived PRs. Rules:

- A criterion is PASS only if directly observed; no evidence, no pass. QA never judges from code reading alone.
- Any **FAIL** is a deficiency → the fixer addresses the findings verbatim, the review loop re-runs, then QA re-runs — until QA approves. QA rounds count against the same `<cfg:review cap>` as review rounds; the cap reached with FAILs standing is a hard blocker (morning adjudication), never another silent round.
- **UNVERIFIABLE** is a ledger entry and morning flag, not a deficiency.
- A PR merges only with `REVIEW_PASSED` + `QA_PASSED` + `CI_GREEN`; the linked issue closes only after the merge, with the QA verdict summary in the close comment.
- QA is read-only toward repo and GitHub (evidence under `.night/qa/`, report at `docs/overnight-reports/qa-pr<n>.md`); the orchestrator posts the report, commits it, and closes the issue.

## Unit report (return this when you finish or stop)

```markdown
## Unit report: <unit file stem>
Status: complete | blocked | partial
### Completion criteria
(paste reports/criteria/<unit>.md — one row per CC-ID: level · tests · result)
- `[RQ]` items: qualify suite name, expected to run at the next release
- `[MANUAL]` items: who / date / browser+version / result
### Gates
lint ✓ | typecheck ✓ | test ✓ (engine cov 91%) | build+bundle ✓ (312 KB) | e2e ✓/n/a | criteria ✓
### Deviations from spec        (what and why; "none" if none)
### Contract changes            (proposed edits to architecture.md types; "none")
### Dependencies                (anything outside approved_dependencies; "none")
### Measurements                (perf/memory/WER numbers the unit produced)
### Follow-ups                  (seeds, refactors, open questions)
```

## Git

Git flow — full model in `knowledge/conventions.md` § Version control and § CI/CD.

- Branch per unit: `ai-dlc/<intent-slug>/<unit-file-stem>` **from `develop`**, PR back into `develop` — it auto-merges (squash) once every gate is green; there is no review step (solo team). `main` only receives `release/*` and `hotfix/*`.
- Conventional commits (`feat(engine): …`, `test(timeline): …`, `fix: …`) — the changelog is generated from them.
- Never commit directly to `main` or `develop`; never force-push shared branches. Merging to `develop` deploys staging automatically; merging a release to `main` deploys production automatically — so a green PR must really be shippable.

## docs-mcp libraries relevant here

`transformers.js` (main/4.x), `sherpa-onnx`, `mediabunny` (1.62.1, guide pages), `vite`, `vitest`, `playwright`, `react`, `@tanstack/react-virtual`, `chrome-built-in-ai` (Translator/LanguageDetector), `cactus-needle`, `github actions`, `ai-dlc` (official AWS AI-DLC workflow rules + guides, github.com/awslabs/aidlc-workflows), `ai-dlc-method` (AWS AI-DLC Method Definition Paper — the methodology's source of truth), `prompt engineering guide`. Not indexed yet (scrape at unit start): `vite-plugin-pwa`, `zustand`/`zundo`, `idb`, `@ffmpeg/ffmpeg`, `@testing-library/react`, Stryker, Web Audio API (MDN).

## Where agent docs live

- `.agent/AGENTS.md` (this file), `.agent/REVIEW.md` (review checklist — every reviewer reads both), `.agent/SPEC-GUIDE.md` (how to write and extend the spec).
- Tool bridges, not docs: `.claude/CLAUDE.md` imports this file for Claude Code; `opencode.json` lists it under `instructions` for opencode. Don't add a root `AGENTS.md` or `CLAUDE.md` — opencode would load these rules twice.
- `.ai-dlc/` holds the project's AI-DLC artifacts (intents, units, discovery logs, knowledge). Methodology reference: docs-mcp `ai-dlc` and `ai-dlc-method`.
