# Unit report: unit-120-transcribe-start-feedback

Status: complete

W2 of the 2026-12-06 overnight plan. Closes #50 — transcribe Start feedback: an
accepted Start closes the popover while the status bar carries the run; the

> 100 MB gate is raised and survives (gate ≠ acceptance); failed Starts keep
> the popover open with the coded reason ≤ 2 s (codes-only); zero-speech
> completions render the named "No speech detected" empty state, never a blank
> pane. PR #111 (`991059b..c811e49`, 9 commits) squash-merged; #50 closed with
> the QA-verdict comment. QA verdict: `docs/overnight-reports/qa-pr111.md`.

## Completion criteria

`reports/criteria/unit-120-transcribe-start-feedback.md` (verify:unit
--from-branch, 6/6, exit 0):

| ID       | level    | passing tests | result                       |
| -------- | -------- | ------------- | ---------------------------- |
| CC-120.1 | untagged | 1             | pass                         |
| CC-120.2 | untagged | 1             | pass                         |
| CC-120.3 | untagged | 1             | pass                         |
| CC-120.4 | untagged | 1             | pass                         |
| CC-120.5 | untagged | 1             | pass                         |
| CC-120.6 | MANUAL   | 0             | MANUAL (outside PR pipeline) |

QA gate — `docs/overnight-reports/qa-pr111.md` (QA_PASSED via the
orchestrator-run Playwright harness mechanism; the `qa` subagent is not
permitted to attempt browsers). Harness-observed PASS: CC-120.1 (gate survives,
accepted at 460 ms, popover closes on an active run, human status copy),
CC-120.2 (offline+uncached forced fail: `NETWORK` code slot at 90 ms against
the 2 000 ms floor, popover stays open), CC-120.3 ("No speech detected" exact
canned copy, 0 rows, gate answered). CC-120.6 `[MANUAL]` items (a)–(e) all
observed by the harness. CC-120.4/.5 are gate-proven (L2 + reviewer), not
browser-observable.

## Pipeline notes

- **TESTS_RED honest finding**: CC-120.2 was not red — the notification-code
  and copy fixes had already landed 2026-12-06; its legs became pins plus a
  genuine broken-shell gap leg (CC-120.4). Spec corrected in `10f546e`
  (NETWORK-vs-OFFLINE_MODEL_MISSING notice code, pinned `transcript-no-speech`
  testid, `fixtures/speech-2min.mp4` alignment).
- **Adversary** (worktree `.night/adversary-120`, cherry-picked `eb37cb5`):
  13 legs. Close-effect held 7/7 attacks (R-1…R-7). Empty state: 3 pins +
  3 findings encoded `test.fails` — F-1 dwell-expiry re-blank, F-2 align-kind
  blindness, F-3 project-switch leak (user-reachable, worst). Root:
  `Transcript.tsx` keyed the transient phase primitive with no project identity
  or kind. Adjudication `7f0931a`: FR-120.3 becomes a STICKY per-project
  completion signal in the jobs slice (spec's boundary clause pre-authorizes).
- **Fixer** `4fa77d4`: `jobs.ts` sticky `noSpeechProjectId` + kind gate
  (`'transcribe'` only) + identity-drop on project move; `Transcript.tsx`
  re-keyed predicate + identity-feed effect; exactly the 3 `test.fails` legs
  re-pointed (flags removed, assertions kept). Deviation recorded: store stamps
  on 0 segments only; the 0-blocks leg stays in the predicate — observable
  contract unchanged.
- **Leg fix** `39998ea`: Playwright `isVisible()` ignores timeout and never
  waits — replaced with `confirm.waitFor({ state: 'visible' })` in
  `transcribe-start-accepted.spec.ts`.
- **Reviewer APPROVE** (`.night/review-120` @ `4fa77d4`): zero
  HIGH/MEDIUM/LOW findings; frozen surfaces byte-identical; SECURITY-03 clean
  across every new surface.
- **Qualify re-sign** `c811e49`: `qualification/0.0.0-spike.json` ACCEPT, 8/8
  RQ criteria, contentHash `523af756…`, identical with and without
  `public/samples`. Required an `opencode.json` stash dance (record-write
  refuses a dirty tree) and a node_modules repair (iCloud eviction;
  `yes | corepack pnpm install`).

## Gates

lint ✓ · typecheck ✓ · spec-lint ✓ (43 unit files) · test ✓ (full suite 2444
pass; the 5 qualify-chain failures cleared by the re-sign) · build +
check-bundle ✓ **182.4 KB** / 350 KB · e2e ✓ (scoped chromium legs
re-validated post-fix: `transcribe-start-accepted` / `-failure` /
`transcribe-zero-speech` 3 passed) · verify:unit ✓ 6/6 · qualify re-sign ✓
ACCEPT. CI run `48079245296`: fixtures-verify pass; quality gate for the merge.

## Deviations from spec

- Fixer: store stamps the sticky signal on 0 segments only; the 0-blocks
  leg stays in the predicate (observable contract unchanged, recorded in the
  fixer report).
- Spec corrections `10f546e` (TESTS_RED findings): notice code is `NETWORK`
  for the offline fast-fail (`OFFLINE_MODEL_MISSING` is the FR-204.2
  suggestion); testid/copy/fixture pinned.

## Follow-ups

- **Frozen-harness race (backlog seed)**: `caption-translation.spec.ts:466`
  `test.afterAll(cleanScratch)` wipes the SHARED `.night/export-e2e` scratch
  while `styling-and-export.spec.ts` J3 (CC-I3.3 burn-in SSIM) extracts frames
  mid-loop — red under cross-file parallelism, green solo. Latent CI-flake
  risk (retry-pass detector). Not touched by this unit.
- **I3 mid-run project-switch attribution** (reviewer INFO): pre-existing
  unit-108 property, not introduced here — backlog seed.
- Closeout: remove `.night/review-120` worktree, delete `unit-120` +
  `unit-120-adversary` branches after merge verification, stop `zipprev`.
