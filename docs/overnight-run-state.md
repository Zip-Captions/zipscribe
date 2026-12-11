# Overnight run — canonical run state

**Status: COMPLETED** — QA-backlog sweep run, kicked off 2026-12-06 ~18:55 local
(23:55 UTC), ended 2026-12-09 ~12:05 UTC. The plan is
**`docs/ops/overnight-plan-2026-12-06.md`** (authoritative for
sequencing/[RULING]s — do not re-decide them); run config:
`.agent/overnight-run-config.md` (gitignored, written at kickoff from the plan's
pre-answered table). **First run with the `QA_PASSED` gate**
(`.agent/overnight-pipeline.md` Adaptation 5): no PR merges without reviewer APPROVE +
QA pass + CI green; no issue closed before its PR is MERGED. The acting orchestrator MUST
rewrite this file (and append the ledger) before parking/ending a session, and flip Status
to COMPLETED when the run truly ends. Last updated: 2026-12-11T16:49Z (owner test session
closeout — PR #122 / unit-124-video-audible-playback merged as develop `4ba8a7c` with the
owner's audible confirmation; see the OWNER TEST SESSION section below. The COMPLETED status
above still describes the 2026-12-06 QA-backlog sweep run.)
Live trail:
`docs/overnight-ledger.md` (gitignored).

Purpose: single file to resume the remaining plan after any reboot/crash/session swap.
Read this FIRST, then the active plan below, then the tail of `docs/overnight-ledger.md`.
A one-line prompt like "resume where we left off" must be enough: this file + the
`.agent/AGENTS.md` § Session start / resume protocol carry everything.

## CURRENT STATE — owner test session closeout (2026-12-11)

**PR #122 (unit-124-video-audible-playback) is MERGED as develop `4ba8a7c` (squash).** The
owner test session on the 4181 preview found silent video playback; unit-124 routes every stage
element through the audio graph. Gate chain: CI run `48812783387` all green (quality 1h15m16s;
`verify:unit` credited CC-124.1 ×2 passing tests; criteria artifact captured
`.night/ci-reports-122/`) + the owner's audible confirmation of the initial attach
(**CC-124.2 [MANUAL] = PASS**, 2026-12-11, preview 4181 @ `fb8d5bf`; browser+version not
recorded — confirmation via owner test session; never self-ticked). Canonical report
`docs/overnight-reports/unit-124.md`. The source-swap silence is documented degradation (spec
amended at `09e0bb5`: try/catch + element-clock fallback, the audio path's `decide().catch`
doctrine) until a per-element persistent-graph unit lands. No linked issue on #122.

**Filed 2026-12-11:** owner defect issues **#124–#128** (queued as fix units) and **#129**
(`bug` + `test-reliability`): CC-110.4 `perf-1k-expand` times out deterministically on macOS
(`blk_k501` never mounts; 6/6 attempts — full suite, solo, pure-`0830eba` develop baseline),
passes on the Linux CI runner in 3.0 s with byte-identical relevant code. It blocks LOCAL
`verify:unit` e2e credit only (zero-credit doctrine); CI owns the sweep per-PR.

### Immediate next steps — fix units, owner priority

1. **#127** timeline resize-handle inverted sign (owner priority: smallest first) —
   `src/ui/shell/Workbench.tsx` ResizeHandle ~306–338; branch from develop per § Git.
2. **#126** timeline ruler labels (most contained) — `src/ui/timeline/Timeline.tsx` +
   `renderer.ts`; root cause confirmed: a `canvas.width` assignment clears the bitmap even when
   unchanged (`.night/canvas-clear-check.mjs` empirical repro); ResizeObserver/blocks-change
   paths reset without full invalidate.
3. Then the rest of **#124–#128** per owner direction; #129 is a test-reliability candidate
   (unblocks local `verify:unit` credit).

### Session environment notes

- Preview 4181 (`zipprev` screen) serves the fixed build (dist from the `fb8d5bf` tree —
  content-identical to merged develop; no relaunch needed until the next `src/**` change, which
  requires rebuild + qualification re-sign LAST with ACCEPT proven both ways).
- `opencode.json` still DIRTY (user's — never commit; proven OUTSIDE qualification hash scope).
- `docs/overnight-ledger.md` is GITIGNORED by design (`.gitignore:27`) — the docs-PR flow covers
  this file + `docs/overnight-reports/**` only; unit-spec statuses are NOT flipped on merge
  (unit-123 completed-unit precedent).
- Cleanup done: `.night/develop-base` worktree removed; unit-124 branch deleted (local+remote);
  working tree clean except `opencode.json`.
- Lesson recorded: serial heavy gates only — three concurrent heavy suites at load 23 produced
  ~30 self-inflicted flakes that masked the one genuine failure.

## PRIOR CURRENT — RUN COMPLETE (W1–W6 merged; W7 skipped) — 2026-12-09 (superseded by the owner test session above)

**W6 (`unit-123-user-guide-discoverability`, PR #119 → #49) is COMPLETE — MERGED** as
develop **`0dba949`** (squash); **#49 CLOSED** with the QA-verdict close comment
(7550394415). Gate chain green: **REVIEW_PASSED** (round 3 APPROVE @ `ad66ef3`, zero
findings; rounds: 1 APPROVE @ `047674b` → 2 REQUEST_CHANGES on the CLS fix's axe
side-effect → 3 APPROVE) + **QA_PASSED** (orchestrator-run harness `.night/qa-123.mjs`
13/13 on the final tree; visual-verifier 8/8 + 3/3 final spot-check; report
`docs/overnight-reports/qa-pr119.md`) + **CI_GREEN** (run `48283637103`, ~75 min).
Canonical report `docs/overnight-reports/unit-123.md`. Two frozen gates caught real
regressions mid-build (CC-101.1 CLS via CI; CC-101.5 axe via review round 2) — both fixed
with proof (`9d30e25` states inside the scroll root; `e151185` `role="listitem"`).

**W7a–d (#90) SKIPPED** per the plan's rule (past 09:00 UTC — 12:04 UTC at decision
time; ledger STEP 6.12). **The overnight run is COMPLETE**: W1 (#65), W2 (#50), W3
(#102), W4 (#56), W5 (#95), W6 (#49) all merged and closed. Owner morning items: the
first-run read of `docs/user-guide.md` (CC-123.1 [MANUAL] — never self-ticked) and the
backlog seeds recorded in the unit reports. This section supersedes the kickoff snapshot
in RUN IN FLIGHT below.

Standing environment notes (still true post-run):

- **`opencode.json` is DIRTY in the working tree** — the user's config, never commit;
  governance commit or revert is the user's call. Qualify record-write refuses a dirty
  tree → stash-dance proven twice (`git stash push -m … -- opencode.json` … pop).
- **node_modules eviction hazard**: iCloud under `~/Documents` partially evicted
  node_modules mid-run (`ERR_MODULE_NOT_FOUND: @playwright/test`). Repair:
  `yes | corepack pnpm install` (seconds, from the intact global store). The interactive
  pnpm purge prompt must be answered with `yes |`.
- **Frozen-harness race (backlog seed)**: `caption-translation.spec.ts:466`
  `afterAll(cleanScratch)` wipes the SHARED `.night/export-e2e` scratch while
  `styling-and-export.spec.ts` J3 (CC-I3.3 burn-in SSIM) extracts frames mid-loop — red
  under cross-file parallelism, green solo. Latent CI-flake risk (retry-pass detector).
  Fix is a harness-seed candidate, NOT this run's scope.
- Preview on 4181: `zipprev` screen session; relaunch after any merge with a fresh
  `corepack pnpm build` (`screen -dmS zipprev bash -c 'corepack pnpm run preview --
--port 4181 --strictPort >> .night/preview-screen.log 2>&1'`). NEVER 4173/4174/9222.
- Qualify re-sign mechanics: `ZIPSCRIBE_QUALIFY_WRITE=1 corepack pnpm qualify` on a CLEAN
  committed tree; prove ACCEPT with AND without `public/samples`; re-sign LAST after any
  `src/**` change. Hash scope excludes `public/samples`.
- Ledger trail through STEP 6.12 (W6: spec → TESTS_RED → builder → adversary AUDIT_CLEAN →
  re-sign → review → CI-caught CLS fix → review round 2 → axe fix → round 3 APPROVE → QA →
  CI → merge → W7 skip → closeout) in `docs/overnight-ledger.md`.
- **Docs-CI gap lesson (W3)**: docs-only PRs skip CI (paths-ignore) → prettier drift in
  `docs/**` merges unchecked (W2's #112 drifted; #113's L0 formatting reddened at 57s,
  fixed `4f5eeb7`). **Always `prettier --check` (write to fix) docs files before committing
  docs meta.** Backlog seed: scope the formatting step out of paths-ignore.

### Immediate next steps — NONE; the run is COMPLETE

The plan's workstreams are exhausted: W1–W6 merged and closed, W7a–d skipped per the
plan's past-09:00-UTC rule (ledger STEP 6.12). Owner morning items (never self-ticked):
first-run read of `docs/user-guide.md` (CC-123.1 [MANUAL]); the QA-sweep residuals
characterized in the block below remain backlog seeds (also listed in the unit reports'
Follow-ups sections).

_W6 closeout completed 2026-12-09 (STEP 6.12): preview `zipprev-w6` killed (4173/4174/9222
untouched); `.night/review-123` + `.night/adversary-123` worktrees pruned; merged
`ai-dlc/caption-studio-ui/unit-123-user-guide-discoverability` (local + remote) deleted;
canonical `docs/overnight-reports/unit-123.md` + `qa-pr119.md` written; #49 QA-verdict
close comment posted; docs PR merged._

### Parked-session environment notes

- Repo `/Users/oblivious/Documents/zipscribe`; remote `Zip-Captions/zipscribe`. develop tip
  `6c6234d` (advances when this docs PR and later PR #107 merge).
- `.cache/models/` complete; fixtures present; node_modules installed.
- **Process gap found this run:** `pnpm lint` (eslint) does NOT enforce prettier — CI step
  "L0 — formatting" runs `prettier --check .` over the whole repo. The builder's gate table
  has no L0, so a formatting-only drift in `src/**` test files reached CI and failed it
  (run `47780308839`). Before pushing ANY `src/**` or test edit, run
  `corepack pnpm exec prettier --check .`. Backlog seed: add it to the local gate list.
- Standing rules unchanged (§ Standing rules below): `corepack pnpm` always; worktrees in
  `.night/` (never /tmp); frozen surfaces byte-untouchable; SECURITY-03 codes/counts only;
  never tick `[MANUAL]`; qualification re-sign LAST after any `src/**` change (incl.
  `src/**/*.test.ts`) — prove ACCEPT both-ways.

## RUN IN FLIGHT — QA-backlog sweep (kicked off 2026-12-06T23:57Z)

- develop tip at kickoff: **f86f7b6**; no open PRs at kickoff; nothing pushed ahead.
- Workstream order (load-bearing — W2 before W6; W1 before W7c; W7a before W7b–d):
  W1 `unit-119-error-copy-integrity` (#65) → W2 `unit-120-transcribe-start-feedback`
  (#50) → W3 `unit-121-disabled-contrast-token` (#102; pre-authorized `design.md:15`
  re-pin to `#9aa2ad`, owner ruling 2026-12-06) → W4
  `unit-208-overlay-preview-style-sync` (#56) → W5 `unit-122-zoom-commit-latency` (#95)
  → W6 `unit-123-user-guide-discoverability` (#49) → W7a–d `modern-web-guidance` units
  (#90; individually skippable after ~04:00 local — ledger any skip).
- Per-unit loop: orchestrator authors the unit file (numbered `CC-…` ids) on
  `ai-dlc/<intent-slug>/<unit-stem>` from develop → test-author (TESTS_RED) → builder
  (BUILD_VERIFIED) → adversary (AUDIT_CLEAN) → PR (`Closes #n`) → review loop (cap 3,
  shared with QA deficiency rounds) → **QA loop** (fresh `qa` spawn on a preview build,
  port 4181+; PASS/FAIL/UNVERIFIABLE per criterion with evidence; report
  `docs/overnight-reports/qa-pr<n>.md`) → CI_GREEN → squash-merge → close the issue with
  the QA verdict summary.
- Per-issue residuals are already characterized (file:line) in the QA VERIFICATION SWEEP
  block below and the issue bodies — build on them, do not re-discover.
- Device/server state at kickoff: none started. Mandatory close-out: `browser_close` +
  kill every preview server at each workstream end and session end; never touch
  4173/4174/9222.

## PRIOR RUN — MVP-remediation ladder (COMPLETED 2026-12-04)

The COMPLETED status below covers the MVP-remediation ladder (started 2026-11-27; M1–M6
fully merged 2026-12-04; develop tip 2621287 at ladder end). The **MVP validation gate is
the owner's to close** (that run did not declare it closed). Final summary:
`docs/overnight-run-summary-2026-12-04.md`. Everything below this line is informational
history (per `.agent/AGENTS.md` § Session start / resume — COMPLETED ⇒ informational
only), kept because the QA sweep residuals below are this run's input.

## FINAL — COMPLETED (2026-12-04)

**develop tip `2621287`.** All M1–M6 ladder units merged + issues closed. The last unit,
**unit-118 (PR #100 → closes #66)**, landed ⌘A select-all (full ordered block list), Esc
closes find (re-using the unit-116 overlay-dismissal, no new binding), and the undo-scope
`[RULING]` (media-intake + caption-import non-undoable via additive `foldIntoHistory` +
`applyWithoutHistory`; explicit non-keyboard Remove media / Remove imported captions; frozen
FR-102 `temporal` config byte-untouched; CC-104.7 frozen re-pin falsifiable via
`AUTHORIZED_AMENDMENTS`). Reviewer READY TO MERGE; CI quality PASS (`47353148814`) incl.
criteria-traceability crediting CC-118.1–.8.

Two CI-only (non-unit) defects fixed on the #100 branch on the way to green: the
frozen-anchor base-equality leg (shallow-CI partial-checkout tolerance) and the CC-118.6/.7
e2e titles (re-parented to lead with their CC-ID so `junit-trust` credits them). Both were
correctness-of-harness fixes; no assertion/threshold was weakened.

## QA VERIFICATION SWEEP (2026-12-06) — pipeline-open issues re-verified on develop `a515fb6`

Owner-requested QA pass (scoped subagents + fresh L5 runs + live measurements on a
preview build, port 4181; artifacts `.night/qa/`). Outcomes, all recorded as issue
comments:

- **#48 CLOSED** — row clamp/expand model verified in source + non-vacuity-audited
  rect-measurement specs + L5 green (row-layout CC-110.1–.3, streaming-spill).
- **#52 CLOSED** — collapsed QC posture with TRUE-count badge (`Transcript.tsx:274/930/1065`,
  `checkCaptions` memo `:323`), speaker chip only ≥2 speakers (`:472`, CC-110.7 both
  branches), single surface (`Workbench.tsx:1665`). L5 green.
- **#50 stays OPEN** — reqs 1–3 re-verified (≤2 s WORKER_BOOT surfacing
  `engine-port.ts:148-152`→`jobs.ts:962-981`; stale-SW confirmed-reload self-heal
  `Workbench.tsx:1238`→`use-sw-update.ts`; phantom filter `TranscribePopover.tsx:56`).
  Residues precisely characterized: silent 0-rows completion (`Workbench.tsx:809`) and
  popover-stays-open on Start (`TranscribePopover.tsx:160` — only Esc/outside-close).
- **#65 stays OPEN** — caption-click human copy green (CC-112.4). Live: non-audio .mp3
  drop now surfaces `failed · UNSUPPORTED_MEDIA` in the status bar (no longer silent)
  but as a RAW CODE — `TOAST_PRIMARY_COPY` (`Workbench.tsx:470-473`) lacks the key;
  Export footer still prints raw `snapshot v<epoch>` (`ExportDialog.tsx:232`);
  `speech-2min.m4a` still "Sample rate —" / "Channels —" (`buildAsset` drops them).
- **#56 stays OPEN — NOT LANDED** — live repro holds: bg-box on/off via real UI click →
  caption-canvas pixel-identical; ⌘\ is the documented no-op
  (`useEditorCommands.ts:10-12`). Preview never repaints from the style slice. Fix +
  preset-distinctness L5 leg specified on the issue.
- **#102 stays OPEN — NOT FIXED** — re-measured 2.73:1 disabled header buttons
  (`--text-disabled #5c6470` on `#1c2027`, `workbench.css:27`). Fix collides with the
  frozen token contract (`knowledge/design.md:15`) → CONTRACT CHANGE for the owner.
- **#49 stays OPEN — untouched** — no user-guide doc exists; closest docs still mismatch
  the rendered UI. Suggested `docs/user-guide.md` generated via the UX-walk harness (#67).

Not swept (owner-gated backlog per COMPLETED plan): #90 / #95 / #75.

**No open PRs. No remaining ladder work.** The MVP validation gate is owner-owned; see
`docs/overnight-run-summary-2026-12-04.md` "Recommended owner steps" (real-Chrome
NVDA/VoiceOver CC-117.9, full `verify:intent` + per-journey UX-walk spot-check on reference
hardware via `pnpm qualify`). As of the 2026-12-06 QA sweep above: **#48/#52 CLOSED**;
#65/#50/#56/#49 open with precisely characterized residuals (small UI/doc fixes, not
un-finished ladder units); #90/#95/#75 owner-gated backlog.

## PRIOR CURRENT (2026-12-03 ~01:30) — superseded

## PRIOR CURRENT (2026-12-02 ~10:10) — superseded

**Last updated: 2026-12-02 ~10:10 local.** develop tip **b33d532**.

**M5 (silent features) COMPLETE. Flake-determinism follow-up COMPLETE.** Merged + closed + evidenced:

- unit-08 align-to-audio **PR #86 → #68**; unit-09 diarization **PR #87 → #69**; unit-207 burn-in Export MP4 **PR #88 → #61**; unit-114 status-truth **PR #83 → #60**; run-state **PR #85 / #89**.
- unit-10 frozen-e2e flake determinism **PR #91** — first two flake classes (diarization CC-09.2 → permutation-safe `wordSpeakerAccuracy ≥0.85`; `zoomKey` p95 → warmup + median-of-3-rounds, budget 16 ms byte-identical).
- **unit-11 frozen-e2e flake determinism 2 PR #94 → develop `b33d532` (closes issue #93).** Hardened the three flake classes that tripped the intentional **CC-01.12 retry-pass guard** and were blocking merges: `e2e/editor/playback-sync.spec.ts` CC-102.2 (event-driven play-ready + witnessed-max-advance gate; ±33 ms wrap + >0.5 s bar byte-preserved), `e2e/pwa/integrated.spec.ts` CC-204.8 (event-driven open-completed + pending-work witness + debounce flush + service write-confirm; IDB-row persistence assertion byte-preserved), and `e2e/timeline/perf-10k-latency.spec.ts` CC-10.2 (ZOOM_ROUNDS 3→5 + inter-round settle; **median-of-per-round-p95 preserved, never min/best-of**; `P95_BUDGET_MS=16`/`SAMPLES`/warmup/non-vacuity all FROZEN). Reviewer R1+R2 PASS (independent mutations RED → reverted; anchor AUTHORIZED_AMENDMENTS dual-pins adjudicated authentic — base == true originals, tamper → RED). **CI quality PASS `46891210650` (zero retry-pass).** Full chromium zero-flaky.

**All frozen-L5 flake classes are now FIXED (unit-10 + unit-11) — CI no longer trips on CC-01.12.** Doctrine that held: NEVER loosen a budget / non-vacuity / switch median→min; escalate genuine perf to a src-side unit instead.

**Honest residual → follow-up issue #95 (backlog, non-blocking):** at a constant 6× throttle the genuine zoomKey input→state p95 is 15.5–17.9 ms (round medians ~13) — within ~1 ms of the frozen 16 ms budget; CI is bimodal (steady ≤5×; the 25.6 burst is absorbed by the settle). Needs a **src-side zoom-commit-latency** unit (and `src/state/project.ts:111` `setProjectName` silent-null-drop guard — the root of the CC-204.8 race). Both are frozen `src`, correctly NOT touched in #94.

**IN FLIGHT — PR #92 (unit-115-ux-harness-tooling → closes #67), scripts/docs/tests-only, Reviewer-approved (R1 FAIL→R2 APPROVE, 310 files/2319 tests local).** Was merge-blocked only by the now-fixed flakes; `origin/develop` merged in (sole conflict `anchor-attestation.ts` resolved as union), head **9abbf1c**, **CI run `46909728450` pending** (quality ~1.5 h; re-poll — do NOT trust). **On green → squash-merge → closes #67.**

**Remaining plan → NEXT:**

1. **(first)** land **#92** when its CI is green (→ #67).
2. **M6 small units** (per plan `docs/ops/overnight-plan-2026-11-27.md`): **#62 / #64 / #66 / #63** — author spec → test-author RED → builder → reviewer → CI → merge → evidence + ledger, one per unit. Read each issue + the plan's [RULING]s first. (Candidate homes: `caption-studio-ui/unit-116..119`.)
3. **FINAL roll-up**: per-story coverage audit (`reports/us-coverage.md`), `verify:intent` across intents, `docs/overnight-reports/`, then flip this run Status → COMPLETED.
4. (Deferred, [DEPLOY]/owner-gated) unit-203 + CC-I3.9 + CC-01.14/15/16 Cloudflare — NOT for this run. **#95** (src-side zoom latency) is backlog, owner-gated.

Standing reminders: `corepack pnpm …` always; Playwright `corepack pnpm exec playwright test <dir> --project=chromium` (avoid `pnpm test:e2e -- <spec>` filters); qualification re-sign LAST after any `src/**` (incl. `src/**/*.test.ts`) change; verify:unit credits CC-IDs only when the **leading** test title carries the full `CC-x.y`; reviewer subagents can't post GitHub (orchestrator posts from `.night/`); builder subagent sessions that return empty twice → spawn a FRESH session, don't keep resuming; **frozen-e2e flakes are hardened measurement-only — never loosen a budget/non-vacuity or turn median→min (escalate src-side, see #95)**; SECURITY-03 codes/counts only, never the canaries.

## Where we are (snapshot at park)

CI states at park (2026-11-29 ~23:40 local, do NOT trust — re-poll): #83 quality
`in_progress` on cf3497c (run 46321800294, ETA 26–45 min from 23:10); #85 quality
re-running after its prettier fix (failed once on L0 formatting, fixed in "style(docs)"
commit).

- Repo: `/Users/oblivious/Documents/zipscribe`, remote `Zip-Captions/zipscribe`.
- develop tip: **1e25dbd** (= #81 unit-206 + #84/#79 qualification-hash fix). Fetch first.
- **In flight: PR #83** (unit-114-status-truth), head **cf3497c**, CI `quality` **in
  progress** (run 46321800294) — merge commit of develop + `chore(qualification):
re-sign contentHash on the merged tree (#79 fix landed)`. Proven at park:
  `qualification-check` ACCEPT identical both ways (contentHash `c50f5f875395…`,
  samples present/absent), `git merge-tree` vs develop exit 0.
- All work branches pushed; nothing uncommitted (main checkout sat on
  `ai-dlc/caption-studio-ui/unit-114-status-truth`).
- Open PRs: **#83** (unit-114, CI running) and **#85** (this file + the AGENTS.md resume
  protocol — docs-only meta; when green, squash-merge it yourself, no review needed).
  #84/#82/#81/#80/#78/#77/#76/#74/#73/#72 all merged.
- Preview servers 4173/4174 (owner's — orchestrator relaunched them earlier with
  `nohup corepack pnpm preview` + `node scripts/preview.mjs --port 4174` after a builder
  incident; if dead at resume, relaunch the same way; NEVER kill anything on 4173/4174/9222;
  manual servers only ≥ 4181; Playwright owns 4310/4313/4315; check listeners
  one-at-a-time `lsof -nP -iTCP:<port> -sTCP:LISTEN` — NEVER a malformed multi-`-i` union).

## Merged/completed (evidence comments posted; issues closed per plan)

- **M1** unit-304 #73 (closes #51) + #74 anchor hermeticity hotfix; #75 filed (PWA
  offline-autosave flake, retry-pass — tolerated, do not fix unless it blocks a merge).
- **M2** #76 unit-110 row-layout (evidence on #48/#52, both stay OPEN for re-sweep) and
  #77 unit-111 merge commands (closes #55; L2 undo/redo coverage added for the en-dash
  credit-policy quirk).
- **M3** #78 unit-112 caption importer (closes #53/#54; #65 partial note posted —
  still OPEN: mp3 silent-reject + Export snapshot stamp remain) and #80 unit-113
  project-integrity (closes #57/#58/#59/#70; FR-106.5a landed in unit-106 spec; canonical
  report `docs/overnight-reports/unit-113.md`).
- **M4a** #81 unit-206 offline model availability (closes #71). Reviewer APPROVE; fixer
  round added confirm-answer + seed-idempotency legs; report `docs/overnight-reports/unit-206.md`.
- **#79 fix** #84 (qualification-hash samples exclusion; ACCEPT-both-ways proof;
  reviewer APPROVE; issue closed).

## Immediate next steps (exact order)

0. If **#85** still open: `gh pr checks 85` → green → `gh pr merge 85 --squash
--delete-branch` (docs-only meta; this file's own PR).
1. `git fetch origin`; check #83: `gh pr checks 83` + `gh run list --branch
ai-dlc/caption-studio-ui/unit-114-status-truth --limit 1 --json status,conclusion`.
   - If `quality` still pending: poll (~26–45 min; earlier runs took up to 14 polls × 55 s).
   - If FAIL: pull `gh run view <id> --log-failed`; known tolerations = CC-01.2
     fixtures-pipeline env timeout (local only; CI runs it fine now), #75 PWA flake
     (single honest re-run `gh run rerun <id> --failed` — done once already for #77).
     Anything else = fix round.
2. **Reviewer round 2 for #83** (spawn `reviewer` subagent, fresh session). Round-1 was
   CHANGES_REQUESTED (its full text is posted on the PR; worktree pattern
   `<repo>/.night/review-pr83-r2`): F-1 MAJOR CC-114.3 hollowed (fixed: new
   `e2e/status/worker-import-failure.spec.ts` via precache-poison + page-route abort,
   `EnginePort.onBootFailure` seam + L2 legs, kill-checked) · F-2 MAJOR vite.config edit
   (REVERTED byte-identical; replaced by production `installChunkLoadFailureWatch` +
   toast z-index) · F-3 MINOR seam unproven (now covered) · F-4/F-5 MINOR recorded in
   `docs/overnight-reports/unit-114.md`. Round-2 brief must: re-verify frozen suite
   a6cc5ff zero-edited (`git diff a6cc5ff..HEAD -- e2e/status tests/unit/status` = new
   files only), re-run the two new legs + own mutations (seam wiring out → RED;
   chunk-watch out → frozen CC-114.4 leg RED), confirm `git diff origin/develop..HEAD
-- vite.config.ts` EMPTY, Tier-A anchors green in full-object context (`pnpm test`
   model-eval+scaffold), re-#60-prove status sampler, `verify:unit --from-branch`.
   `gh pr review` is denied to subagents → orchestrator posts from
   `.night/review-pr83-r2-comment.md` (same as every round this run).
3. On APPROVE + CI pass → `gh pr merge 83 --squash --delete-branch`. Then:
   - #60 will auto-close (title has `#60`) — post evidence comment (root cause: % was the
     PCM decode clock at `transcriber.ts:346-347`; status now committed-frontier-derived
     phase machine; cache truth via unit-206 single source; save announcements ≈6.7/10 s
     vs measured 9–15; WORKER_BOOT ≤2 s + stale-chunk self-heal on user-confirmed
     unregister→reload; popover phantom filter; bundle 176.7 KB).
   - #50 stays OPEN — post partial-progress evidence comment (status/worker-boot/
     stale-chunk + #50-A phantom-row filter done; remaining halves per issue body).
   - Ledger entry; then M5.
4. **M5** — author spec `.ai-dlc/local-transcribe-engine/unit-08-silent-features.md`
   (orchestrator-owned; status in_progress), branch `ai-dlc/local-transcribe-engine/unit-08-silent-features`
   from develop. Covers #61 (burn-in MP4 silent close — root-cause first), #68
   (align-to-audio ENGINE_INTERNAL — root-cause first; coded message on failure; success
   flips word timings `estimated → aligned`), #69 (diarization — serve the two pinned
   diarization models in the preview model mirror path + worker runs them;
   `fixtures/speech-2spk-2min.mp4` must yield ≥ 2 speakers or fail visibly). [RULING]:
   each = work or be honestly unavailable; selectable no-op = failed acceptance. Split
   08/09/10 if size demands (plan allows). Close #61/#68/#69 per plan on merge.
   Then pipeline: test-author → builder → reviewer (cap 3) → CI → merge → evidence + ledger.
5. **M6** — four small units (one PR each): #62 popover/menu dismissal (Esc+outside
   click, no stacking); #64 a11y (⋯ button name, `aria-modal`+focus for dialogs incl.
   Export/About); #66 keymap (⌘A select-all rows, Esc closes find; [RULING] undo scope =
   transcript edits only, import/media get explicit actions; ledger if frozen tests bind
   current behavior); #67 harness fix `scripts/ux-walk.template.mjs` (import path,
   downloadsPath, UTC date flag, SECURITY-03 scrub — scripts/** only, builder may edit).
   #63 (popover labels) was finished in unit-304 — verify closure note, close #63 if the
   popover half was the only outstanding item (ledger says done; check the issue body).
   Close #62/#64/#66 on merge.
6. **FINAL act** (only if all complete): harness spot-check per journey (`.night/ux-*.mjs`
   patterns from `scripts/ux-walk.template.mjs` — now fixed), journey roll-up in ledger,
   final run summary (post as comment on... nothing — write to ledger + a
   `docs/overnight-run-summary-2026-11-28.md`). Do NOT run the full independent sweep;
   do NOT declare the MVP gate closed (owner does). Kill manual servers ≥4181 you
   started; MCP Playwright: call `playwright_browser_close` at session end.

## Standing rules that bit us (repeat verbatim in every subagent brief)

- Repo working dir only; scratch `<repo>/.night/` (never /tmp — reviewers/fixers use
  `git worktree add <repo>/.night/<name> <ref>`).
- DENIED ops, no workarounds, no permission prompts: `rm -rf`, `sudo`,
  `git push --force*` (incl. --force-with-lease — rebuild branch from develop instead),
  `git reset --hard`, `git clean -fd`, gh repo create/fork/delete. One accidental
  own-branch `--force-with-lease` happened pre-rule-check (unit-111 rebuild) — disclosed
  in ledger; do not repeat.
- pnpm always via `corepack pnpm`. `pnpm test:e2e -- <spec>` forwards filters
  ineffectively (full run) → use `pnpm exec playwright test <dir> --project=chromium`.
- Frozen: pre-existing tests (additions-only; strictly-strengthening amendments need an
  explicit orchestrator ruling, precedent: unit-113 scroll-floor 412b65e), engine
  protocol/model byte-identical, MODEL_REGISTRY, register.ts, qualification hash set.
- NEVER tick `[MANUAL]`, never flip intent status; unit specs `.ai-dlc/**` are
  orchestrator-authored; `depends_on` slugs must match real unit filenames (two
  spec-lint fixes so far: unit-102-editor-core-playback, unit-03-model-manager).
- Subagents cannot `gh pr comment`/`gh pr review` — they write `.night/review-pr*-comment.md`
  and return COMMENT_POST_BLOCKED; orchestrator posts via
  `gh pr comment <n> --body-file ...`.
- SECURITY-03: no transcript/caption content in logs, assertions, issues, commits —
  codes/counts/timecodes only; canary strings ("lantern", "bridge before sunrise",
  "short letter") must never appear in added lines.
- Qualification: re-sign (`corepack pnpm qualify`, `chore(qualification):` commit) on any
  src/ change; now samples-independent post-#84 — always prove ACCEPT both-ways
  (samples present vs moved aside) before pushing a re-sign.
- CI `quality` (~26–45 min) is the merge gate + reviewer APPROVE; squash-merge; branch
  naming `ai-dlc/<intent-slug>/<unit-stem>`; conventional commits.
- Builders crashed twice with empty results (session/API); recovery pattern: verify tree
  (`git log`, `git status` — crashes left NOTHING committed), then re-spawn same
  `subagent_type` with the original brief + "restart from scratch, trust only the tree".

## Environment notes at park

- Disk: 13 GiB free at park (earlier ENOSPC at 2.3 GiB from external/backup bursts;
  `.night` ≈ 700 MB+ gitignored scratch — owner-side cleanup needs `rm -rf`, which agents
  are denied. If local batteries ENOSPC-red: prefer CI, note in ledger, don't loosen).
- `.cache/models/` complete (tiny/base/diarization); fixtures present; node_modules installed.
- Ledger `docs/overnight-ledger.md` (gitignored) has entries through the #84 merge —
  keep appending a line per step.
- reports/criteria/<unit>.md regenerates via `corepack pnpm verify:unit --from-branch`.
- Open issues to keep honest: #48 #52 (evidence posted, stay open for owner re-sweep),
  #65 (partial), #50 (partial after #83 merges), #75 (flake), #49 (docs guide — out of
  ladder), #62 #64 #66 #63 #67 (M6), #61 #68 #69 (M5).

## Useful one-liners

```bash
git fetch origin && gh pr checks 83 --json name,bucket
gh run view <id> --log-failed | grep -iE "error|✕|\[warn\]" | head
node scripts/qualification-check.ts   # must ACCEPT
corepack pnpm exec playwright test e2e/status --project=chromium
corepack pnpm exec vitest run tests/unit/model-eval tests/unit/scaffold
corepack pnpm verify:unit --from-branch
```
