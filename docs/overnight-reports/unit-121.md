# Unit report: unit-121-disabled-contrast-token

Status: complete

W3 of the 2026-12-06 overnight plan. Closes #102 — disabled-state contrast: the disabled
header buttons (Transcribe/Export in the empty state) rendered `--text-disabled: #5c6470`
at **2.73:1** on `#1c2027`, below the AA 4.5:1 mandate `design.md:63` promises for all
controls. Owner ruling (2026-12-06, pre-authorized): **token change** — re-pin to
**`#9aa2ad`** (6.34:1 on `#1c2027`; 6.90:1 on `#15181d`; equals the existing light-theme
token). PR #113 (`2055178..4f5eeb7`, 7 commits) squash-merged; #102 closed with the
QA-verdict comment. QA verdict: `docs/overnight-reports/qa-pr113.md`.

## Completion criteria

`reports/criteria/unit-121-disabled-contrast-token.md` (verify:unit --from-branch, exit 0):

| ID       | level    | passing tests | result                       |
| -------- | -------- | ------------- | ---------------------------- |
| CC-121.1 | untagged | 12            | pass                         |
| CC-121.2 | untagged | 3             | pass                         |
| CC-121.3 | MANUAL   | 0             | MANUAL (outside PR pipeline) |

QA gate — `docs/overnight-reports/qa-pr113.md` (QA_PASSED via the orchestrator-run
Playwright harness; the `qa` subagent is not permitted to attempt browsers). Harness
re-measured the EXACT 2026-12-06 procedure on the production preview build (viewport
1200×757): `transcribe-button`/`export-button` **6.3376:1** (was 2.73), `project-name`
**6.9014:1** (climbs to the header `--bg-panel`), enabled ⋯ menu invariant
(`rgb(232,234,237)`) unchanged, 8/8 checks green, zero blocked hosts, console clean.
CC-121.3's reviewer-confirmation items (authorization recorded; token frozen) verified.

## [RULING] authorization record

Pre-authorized contract amendment (owner 2026-12-06, plan § W3): `design.md:15`
re-pinned AT UNIT START (`#5c6470` → `#9aa2ad`); ledger STEP 3.1 + this report + the QA
report record it. **The token is frozen at `#9aa2ad` afterwards** — any later change needs
a new owner ruling. Builder edited `src/ui/shell/workbench.css:27` (dark theme) ONLY;
light `:53` byte-identical; no per-surface overrides; the five consumers
(`workbench.css:114/159/172/740`, `transcript.css:586` — the plan's `:576` ref is drift,
recorded in the spec) all inherit the improvement.

## Pipeline notes

- **TESTS_RED** `2055178` (orchestrator re-verified): L2 contract-pin suite 6 (dark
  agreement RED — workbench.css still `#5c6470`; 5 green pins incl. the WCAG
  falsifiability half); L5 computed-contrast legs EMPTY/LOADED/ERROR RED at
  2.98/2.73/2.73:1; shared `tests/helpers/wcag-contrast.ts` (one formula, both layers).
- **Builder** `94d0cec`: the ONE src line. Post-pin measured 6.34:1 / 6.90:1; bundle
  182.5 KB; playwright 6/6 (incl. frozen worker-boot-failure).
- **Anchor adjudication** `c75429a` (orchestrator): the plan-MANDATED additive legs in
  `e2e/workbench/accessibility.spec.ts` hit the closure anchors' additions-only Tier-A
  predicate (CC-303.4 + CC-205.4 red on the TESTS_RED tree). Resolution per the unit-117
  registration precedent: the file added to `CLOSURE_ANCHOR_AUTHORIZED_MODS` with a
  documented justification (additive; only deletion = import-line extension; frozen CC-101.5
  bodies byte-identical; falsifiability preserved — any other M/D/R/C still reddens).
  Anchors 10/10 green.
- **Adversary** (cherry-picked `be68074`): 10 attacks HELD — mutation-detecting pins
  P-1…P-10 (token-revert falsifiability, vacuity, background-resolution tamper,
  third-declaration override, design.md revert, light-theme tamper, consumer rename,
  `--text-primary` tamper, anchor registration, shared-math identity). 3 findings encoded
  `test.fails`: F-1 LOADED leg lacked the FR-121.2 absence-recording branch (latent);
  F-2 alpha-suffixed token (`#9aa2ad4d`) false-greened BOTH layers (bare-prefix regex +
  alpha-dropping parseRgb — live 1.75:1 vs gate-visible 6.34:1); F-3 in-rule cascade
  override evaded the pin suite at the two tail consumers (demonstrated 2.73:1 render,
  green suite).
- **Fixer** `ccbe9fe` (test-only; src/design.md/CSS diff 0 lines): LOADED absence branch
  (additive, ERROR-leg pattern); hex-terminator regexes + `parseRgb` THROWS on alpha≠1 +
  `slice(1,-2)` extraction fix; `extractRuleBlock`/`consumerColorViolations` (exactly one
  `color:` declaration = the token var, exact-property-only) + wiring assertion. All 3
  legs re-pointed (flags off, assertions strengthened); P-1…P-10 green pre/post.
- **Qualify re-sign** `1c5be6c` (orchestrator, stash dance): `qualification/0.0.0-spike.json`
  contentHash `62791e61e8b0…`, 8/8 RQ; ACCEPT with AND without `public/samples`;
  qualify-chain verified green individually (qualify-runner 1/1,
  qualification-check-adversarial 7/7, model-coverage 1/1).
- **Formatting fix** `4f5eeb7`: the W2 closeout docs (`qa-pr111.md`, `unit-120.md`,
  `run-state.md`) carried prettier drift that reached develop via docs PR #112 —
  docs-only PRs skip CI (paths-ignore), so nothing caught it until PR #113's L0
  formatting step reddened at 57s. Fixed + full-repo `prettier --check .` clean.
  **Lesson recorded**: run `prettier --check` on docs files before committing docs meta.

## Gates

lint ✓ · typecheck ✓ · spec-lint ✓ (44 unit files) · prettier ✓ (full-repo, post-fix) ·
full suite ✓ (post-re-sign: 2469 + 5 qualify-chain = all green) · build + check-bundle ✓
**182.5 KB** / 350 KB · playwright ✓ (accessibility 5/5 + frozen worker-boot-failure) ·
frozen byte-checks ✓ (frozen-paths diff EMPTY; `workbench.css` diff = only `:27`; CC-101.5
bodies byte-identical) · qualify re-sign ✓ ACCEPT both-ways · verify:unit ✓ exit 0 ·
reviewer APPROVE (zero HIGH/MEDIUM). CI: fixtures-verify ✓; quality re-running at close.

## Deviations from spec

None. Notes: plan `transcript.css:576` → actual `:586` (drift, in the spec); 6.89-vs-6.90:1
on `#15181d` = rounding (repo helper 6.9014).

## Follow-ups

- **LOW-1 (reviewer, backlog seed)**: `scripts/make-screenshots.ts:21` — the unit-204
  screenshot generator's embedded TOKENS snapshot still carries `--text-disabled:#5c6470`
  (pre-existing dev script, out of the L2 scan scope, no runtime effect). Re-pin or mark
  explicitly as a frozen historical palette.
- **Docs-CI gap (backlog seed)**: docs-only PRs skip CI → formatting drift in `docs/**`
  merges unchecked (this run: #112 → #113's L0). Either exclude `docs/**` from
  paths-ignore for the formatting step only, or add a local `prettier --check` to the
  orchestrator's docs-commit ritual (done as of this run).
- **Frozen-harness SSIM race** (W2 backlog seed, unchanged): `caption-translation.spec.ts:466`
  `afterAll(cleanScratch)` wipes the shared `.night/export-e2e` scratch mid-extraction
  under cross-file parallelism.
- Closeout: remove `.night/review-121` worktree, delete the unit branch (local + remote),
  stop `zipprev-w3`, run-state → W4.
