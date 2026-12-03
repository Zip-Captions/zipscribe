# Overnight run — canonical run state

**Status: ACTIVE** (overnight MVP-remediation run, started 2026-11-27)

This is the canonical handoff file wired into `.agent/AGENTS.md` § Session start / resume
protocol. A new session needs only the words "resume where we left off" — the protocol
section sends it here. Last updated: 2026-12-03 ~03:00 local (see CURRENT block below). The acting orchestrator
MUST rewrite this file (and append the ledger) before parking/ending a session, and flip
Status to COMPLETED/DORMANT when the run truly ends.

Purpose: single file to resume the remaining plan after any reboot/crash/session swap.
Read this FIRST, then `docs/ops/overnight-plan-2026-11-27.md` (authoritative sequencing;
do not re-decide its [RULING]s) and the tail of `docs/overnight-ledger.md`.

FALLBACK: if this file is missing from your checkout (PR #85 not merged yet and you are
on a develop-based branch), read the identical-content backup
`.night/RUNSTATE-2026-11-29.md` (gitignored scratch — survives branch switches). A
one-line user prompt like "resume our planned work" must be enough: this file + the
AGENTS.md § Session start / resume protocol carry everything.

## CURRENT (2026-12-03 ~01:30) — supersedes the park snapshot below

**Last updated: 2026-12-03 ~03:00 local.** develop tip **0bcc237** (#98/unit-117 merged → #64 closed; #97/unit-116 → #62; #92 → #67; **#63 verified-and-closed** — labels/defaults were unit-304 CC-304.5, download-confirm focus-in was unit-117).

**unit-117 (#64) MERGED** (PR #98, squash → develop `0bcc237`): ⋯ `aria-label`, About/Offline/download-confirm/Export migrated to native `<dialog>.showModal()` (MWG; Baseline 2023 declared in `.agent/AGENTS.md`), transcript `aria-current`, preset `aria-pressed`, distinct offline button names. Reviewer READY TO MERGE (0 MAJOR; Escape deferral in `useCommands.ts` cannot reach #62 popover/menu — `dialog:modal` matches only native modals; frozen CommandBinding byte-check 0; package.json empty diff). CC-117.9 `[MANUAL]` (NVDA/VoiceOver sweep) deferred to release. **#63 verified-and-closed** (unit-304 CC-304.5 `tests/unit/workbench/transcribe-popover-labels.test.tsx` + `src/ui/language-labels.ts` for model/language friendly labels + Auto-detect default; unit-117 fixed the download-confirm focus-in; no-cancel/popover-stays-open residual = #50-A, out of #63's scope).

**ONLY #66 remains, then FINAL roll-up.** #66 (keymap, `caption-studio-ui`, `Meta+A`/`Ctrl+A`+Esc-find+undo-scope) is **grounded** — 3 fixes: (1) **⌘A select-all** — handler `src/ui/commands/useEditorCommands.ts` `registerCommandHandler('transcript.select-all', …)` sets `editor.setSelection({anchor,focus})` from **mounted virtualized** rows → fix to full ordered block list (the frozen `Meta+A`/`Ctrl+A when:not-editing` binding rows in `registry.ts` stay **byte-identical** — fix is the handler body only); (2) **Esc closes find** — route find-open into the #62 overlay-dismissal (the `search-open` gate + `registerSearchOpenReader` already exist; add Escape→close-find gated on `search-open`, EXTENDS pattern, registry-only keydown rule); (3) **undo scope per plan [RULING]** (authoritative — do NOT re-decide): media-intake (`src/state/services/intake.ts`) + caption-import (`src/state/services/caption-import.ts`) currently create undo steps → route via the existing `applyWithoutHistory` path (as transcribe-commit/translation-apply already do), **frozen FR-102 `temporal` config (`partialize:{project}`, `limit:150`, `jumpable:false`) MUST NOT change**; and **ADD explicit non-undoable removal actions** "Remove media" + "Remove imported captions" (none exist today). Re-verify **⌘⇧L** cycle-view now works post-#51. **OUT of scope:** ⌘⇧M merge, ⌘\ caption-visibility (filed separately); the "Works" bindings (don't touch).

- **Orchestrator proposed default for the under-specified half** (owner-redirectable): expose "Remove media"/"Remove imported captions" as **non-keyboard menu items** (⋯-menu / Media tab) to keep the frozen keyboard registry + `registry.test.ts` snapshot + design.md keyboard table byte-identical (no new binding rows). Non-undoable. A [RULING] authorizes additive updates to any frozen FR-102 test that asserts the OLD "undo un-imports transcript/media" behavior (faithful replacement, never deleted) — plan: "ledger if frozen tests bind current behavior."
- **NEXT ACTION:** author `.ai-dlc/caption-studio-ui/unit-118-keymap-deviations-and-undo-scope.md` (SPEC-GUIDE sections + [RULING] + undo-scope per plan) → branch off develop `0bcc237` → builder (pre-push prettier/typecheck/test gates + re-sign `qualify` LAST) → reviewer (≥ the FR-102 frozen-surface scrutiny) → CI → squash-merge closes #66 → **FINAL roll-up** (us-coverage/verify:intent, harness spot-check per journey, `docs/overnight-run-summary-2026-11-28.md`, Status→COMPLETED; do NOT declare MVP gate closed — owner does).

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
