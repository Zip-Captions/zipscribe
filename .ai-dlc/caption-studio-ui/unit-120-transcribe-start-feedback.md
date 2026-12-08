---
status: in_progress
phase: mvp
discipline: dev
depends_on: [caption-studio-ui/unit-101-workbench-shell, caption-studio-ui/unit-108-stream-commit, caption-studio-ui/unit-114-status-truth, styling-and-export/unit-204-pwa-offline]
workflow: default
mode: AHOTL
---

# unit-120-transcribe-start-feedback — Start is never inert-silent; honest empty transcript (#50)

## Description

Issue #50 (owner, real Chrome, 2026-11-26, reproduced twice): media loaded, model selected,
**Start clicked → the popover does not close, no caption rows ever appear, no error, no
progress.** The app looks dead. Root problem: every failure mode in the transcribe path ends
in **zero user feedback** — a popover stuck open with a dead worker is indistinguishable from
a slow start, violating the app's own no-silent-hang commitments.

Reqs 1–3 of #50 were **verified fixed 2026-12-06** (plan § W2) — do NOT re-build them; add a
regression leg ONLY where coverage is missing:

| # | req (fixed 2026-12-06) | where it lives | existing regression coverage |
|---|---|---|---|
| 1 | worker-boot / model-load / job-death surfaced visibly ≤ 2 s (status bar + popover inline, codes-only) | `jobs.ts` `surfaceBrokenShell` → `bootError = 'WORKER_BOOT'` + phase `failed`; `engine-port.ts` boot wiring; popover `popover-error` span (`TranscribePopover.tsx:169-173`) | `e2e/status/worker-boot-failure.spec.ts` |
| 2 | stale-chunk self-heal (worker script fetch empty/404 → unregister + reload prompt, not hang) | `src/ui/pwa/use-sw-update.ts` | `use-sw-update.adversarial.test.ts`, `e2e/status/worker-import-failure.spec.ts` |
| 3 | no selectable phantom models (registry rows with no ASR adapter) | `isPhantomAsrRow` (`asr-adapter-support.ts:41`) filtered at `TranscribePopover.tsx:56` AND `jobs.ts:317` | `tests/unit/model/asr-adapter-support.test.ts`, `tests/unit/transcript/align-model-resolution.test.tsx` |

**W2's actual work = the two residuals** (characterized 2026-12-06 — build on them, do not
re-discover):

| # | residual (measured) | fix |
|---|---|---|
| a | **silent 0-rows completion**: a transcribe job that finishes with `segments.length === 0` (`jobs.ts` `setPhase('completed',100)` on `job:done`, `state.segments` stays `[]`) commits no blocks → the transcript pane is blank with NO notice, indistinguishable from a dead run | explicit **"No speech detected"** transcript state when a replace-mode transcribe completes with 0 segments — never a blank pane (**[RULING]** below; this names the empty-state vocabulary W6 builds on) |
| b | **popover stays open on Start** with no feedback (`TranscribePopover.tsx:159-161` dispatches `jobs.startTranscribe`; the parent's `popoverOpen` (`Workbench.tsx:922`) has NO close-on-accepted trigger — only Esc/outside/menu toggles close it) | **[RULING]**: Start ACCEPTED → popover closes, progress visible in the status bar; validation/submit FAILURE → stays open with the coded reason inline |

Already green — **do not regress**: the `WORKER_BOOT` / `OFFLINE_MODEL_MISSING` coded surfaces
(req 1–2, unit-114); the phase machine's terminal-copy doctrine (unit-114 — `completed`/`failed`
are announced sticky states); the stream-commit service (unit-108 — `job:done` flush, frontier
gating); the diarization "no speech" chip (`transcript-diar-error` / `DIAR_NO_SPEECH`, unit-09 —
a DIFFERENT surface from the ASR-empty state this unit adds).

### [RULING — orchestrator, from the plan `docs/ops/overnight-plan-2026-12-06.md` § W2; do NOT re-decide]

1. **Start accepted → popover closes; progress lives in the status bar.** "Accepted" = the job
   actually started (`jobsState.running` transitions null → non-null) AND no download-confirm
   gate is pending (`pendingConfirmDownload === null`). The model-download confirmation
   (`model-download-confirm` role=alertdialog) is NOT an acceptance — the popover MUST stay open
   through the confirm gate (the job has not started). Mechanism is the builder's (an effect on
   the `running` transition in `Workbench.tsx`, or a close callback threaded into the Start
   dispatch), but the observable contract is fixed: after an accepted Start the popover is gone
   and the status bar carries the phase/percent.
2. **Validation / submit failure → popover stays open with the reason inline.** A Start that does
   NOT result in a running job (broken shell → `WORKER_BOOT`; offline + missing model → the
   EngineError CODE `NETWORK` in `popover-error` — the `OFFLINE_MODEL_MISSING` **notice** fires
   separately as the FR-204.2 offline suggestion, a distinct surface; any submit error that
   leaves `running === null`) keeps the popover
   open and surfaces the code in the existing `popover-error` span (`TranscribePopover.tsx:169`,
   codes-only, never `detail` — SECURITY-03). Start is NEVER inert-silent: either it closes the
   popover (accepted) or the popover shows why it did not (failure).
3. **Completion with 0 segments → explicit "No speech detected".** A replace-mode transcribe
   that completes (`phase === 'completed'`) with `segments.length === 0` and no committed blocks
   renders an explicit, named empty state — the canned sentence **"No speech detected"** (this
   exact vocabulary; W6 extends it) — on the pinned testid `transcript-no-speech`, in the
   transcript pane, NEVER a blank pane. This is distinct from "not yet transcribed" (no job has run) and from the align-mode
   path. The sentence is canned UI copy (not transcript-derived), so it is SECURITY-03-clean.
4. **All feedback is codes-per-SECURITY-03.** Error reasons render the EngineError CODE (the
   `popover-error` span already does); "No speech detected" is canned copy. No transcript text,
   no file names, no `detail` strings ever reach the popover, the transcript empty state, the
   status bar, the console, or logs.

## User Stories

**US-120.1 (US-2.x / #50)** — Given media loaded and a model selected, *when* the user clicks
Start and the job is accepted, *then* the popover closes and the status bar shows the run
(phase + percent) — proof the click registered.
**US-120.2 (US-2.x / #50)** — Given a Start that cannot proceed (broken shell, offline missing
model), *when* the user clicks Start, *then* the popover stays open and shows the coded reason
inline within 2 s — never an inert, silent popover.
**US-120.3 (US-2.x / #50-B)** — Given a zero-speech input (`fixtures/audio/silence-10s.wav`),
*when* the transcribe job completes with 0 segments, *then* the transcript shows the explicit
"No speech detected" state — never a blank pane that looks like a dead run.

## Functional Requirements

- **FR-120.1 (residual b — accepted)** When `jobsState.running` goes null → non-null with
  `pendingConfirmDownload === null`, the transcribe popover closes (`setPopoverOpen(false)`).
  The status bar already carries the phase/percent (unit-114 phase machine) — unchanged.
- **FR-120.2 (residual b — failure)** When a Start leaves `running === null` (validation /
  submit failure: `WORKER_BOOT`, offline fast-fail `NETWORK` with the `OFFLINE_MODEL_MISSING`
  notice alongside, any submit error), the popover stays open and `popover-error` shows the
  EngineError CODE (codes-only). The download-confirm gate keeps the popover open (not an
  acceptance).
- **FR-120.3 (residual a — empty transcript)** A replace-mode transcribe completing with
  `segments.length === 0` and 0 committed blocks renders the canned "No speech detected" state
  on the pinned `transcript-no-speech` testid in the transcript pane. Not rendered for: a
  not-yet-transcribed project, an align-mode run, or a run that committed ≥ 1 block. The state is
  keyed on a STICKY per-project completion signal in the jobs slice (set when a replace-mode run
  completes with 0 segments + 0 blocks; cleared when a new run starts or the project switches) —
  NOT on the transient `phase === 'completed'` primitive: adversary findings F-1/F-2/F-3
  (2026-12-08) proved the transient predicate re-blanks the pane after the 20 s completed→idle
  dwell (`jobs.ts` COMPLETED_TO_IDLE_MS), cannot exclude align runs by kind, and leaks across
  project switches (the jobs store is app-global). The spec's jobs.ts boundary clause applies
  ("ONLY if the UI cannot derive it") — the adversary's legs prove it cannot.
- **FR-120.4 (reqs 1–3 regression)** Confirm the existing coverage rows above are sufficient;
  add a leg ONLY for a genuine gap (e.g. the popover-level phantom filter if unasserted). Do
  NOT re-build the fixes.
- **FR-120.5 (scope guard)** No change to: `model.ts` / `protocol.ts` (byte-identical); the
  stream-commit service semantics (unit-108 — `job:done` flush, frontier gating); the
  jobs-warm download/confirm gate (unit-09/204); the status-truth phase machine copy (unit-114);
  the diar `transcript-diar-error` chip (unit-09). SECURITY-03 across every new surface.

## Technical Specification

Levels per `knowledge/conventions.md` § Testing strategy. **L2** (vitest, jsdom opt-in,
colocated): the popover close-on-accepted effect (store `running` null→non-null with no pending
confirm → popover unmounts / `popoverOpen` false; pending confirm → stays open), the
failure-stays-open leg (`WORKER_BOOT` / offline `NETWORK` → popover open + `popover-error`
code), and the transcript empty state (a completed replace-mode job with 0 segments →
"No speech detected" on the pinned `transcript-no-speech` testid; ≥ 1 block or align mode → NOT
rendered). **L5** — Playwright
chromium on the production preview build (the REAL worker, NOT the harness): happy path (load
`fixtures/speech-2min.mp4` via the harness `intakeMedia` — the `e2e/transcript/**` convention;
`fixtures/audio/speech-2min.m4a` also exists, but the transcript e2e suites use the mp4 — select
model, Start → popover closes + status bar shows a transcribing phase); forced-fail (offline toggle or a killed/broken worker → visible coded reason
≤ 2 s, popover state per [RULING] 2); zero-speech (`fixtures/audio/silence-10s.wav` → Start →
"No speech detected", not a blank pane). **No-regression legs** (frozen, must stay green WITHOUT
edits): `e2e/status/worker-boot-failure.spec.ts`, `e2e/status/worker-import-failure.spec.ts`,
`e2e/persistence/interrupted-asr.spec.ts`, `e2e/intent/caption-studio-ui.spec.ts` (clicks
`transcribe-start-button` — the popover-close change MUST keep these green), the status-truth
suites (`tests/unit/status`, `e2e/status`), `src/state/services/transcribe-commit.test.ts`,
`src/state/jobs-warm.test.ts`, `tests/unit/model/asr-adapter-support.test.ts`,
`use-sw-update.adversarial.test.ts`. **Byte-identical frozen checks** (assert where feasible +
reviewer diff): `git diff origin/develop..HEAD -- src/engine/model.ts src/engine/protocol.ts
e2e/status e2e/persistence e2e/intent src/state/services/transcribe-commit.ts` is EMPTY (or the
only delta is an additive, ruling-free leg). `verify:unit` credits each untagged `CC-120.x` via
a leading title (`test.describe('CC-120.x: …')` from day one — the unit-116/117 lesson).
SECURITY-03: popover / transcript-empty-state / status-bar / console carry words, codes, numbers
and testids — never transcript text, file names or `detail` strings; the console-capture hygiene
legs stay green.

**Test status (2026-12-08, TESTS_RED):** `tests/unit/workbench/transcribe-start-feedback.test.tsx`
(CC-120.1 ×1 RED + guards ×2 green, CC-120.2 pins green, CC-120.2+120.4 gap leg green, CC-120.5
pin green) and `tests/unit/transcript/no-speech-empty-state.test.tsx` (CC-120.3 ×2 RED + guards ×3
green) — RED re-verified by the orchestrator on the pre-builder tree. L5 (test-author, real
preview build): `e2e/status/transcribe-start-accepted.spec.ts` and
`e2e/status/transcribe-zero-speech.spec.ts` RED for the right reasons;
`e2e/status/transcribe-start-failure.spec.ts` GREEN today (the CC-120.2 honest finding — kept as
pins + the coverage-gap leg). Adversary (eb37cb5): 13 legs — the close effect held all 7 attacks;
the empty state gained 3 pins + 3 findings (F-1 dwell expiry, F-2 align-kind, F-3 project-switch)
encoded `test.fails` per the findings convention; the fixer's sticky-signal fix re-points exactly
those 3 legs (orchestrator-verified).

## Completion Criteria

- [ ] **CC-120.1** (L2 + L5) An accepted Start closes the popover and the status bar shows the
  run (phase + percent). The download-confirm gate does NOT close the popover. (RED-before: the
  popover stays open on Start.)
- [ ] **CC-120.2** (L2 + L5) A failed Start (broken shell → `WORKER_BOOT`, or offline missing
  model → EngineError CODE `NETWORK` inline in `popover-error`, with the `OFFLINE_MODEL_MISSING`
  notice as the separate FR-204.2 suggestion surface) keeps the popover open with the code inline
  within 2 s — never inert-silent. (NOT red-before — test-author verified 2026-12-08: the
  req-1/2 surfacing fixed 2026-12-06 already satisfies this criterion. These legs are regression
  pins plus the CC-120.4 broken-shell coverage-gap leg; the builder keeps them green.)
- [ ] **CC-120.3** (L2 + L5) A replace-mode transcribe completing with 0 segments
  (`fixtures/audio/silence-10s.wav`) renders the explicit "No speech detected" state on the
  pinned `transcript-no-speech` testid — not a blank pane; NOT rendered for a not-yet-transcribed
  project, align mode, or a
  run with ≥ 1 committed block. (RED-before: blank transcript, no notice.)
- [ ] **CC-120.4** (L2) Reqs 1–3 regression coverage confirmed sufficient (worker-boot, stale-SW
  self-heal, phantom-filter legs exist and are green); any genuine gap gains a leg. The fixes
  themselves are NOT re-built.
- [ ] **CC-120.5** (L2 + reviewer) Frozen surfaces byte-identical or green without edits: the
  diff-empty list in § Technical Specification; `transcribe-start-button` e2e legs (intent,
  persistence) green with the popover-close change; SECURITY-03 (no transcript text / file names
  / `detail` in popover, empty state, status bar, console).
- [ ] **CC-120.6** `[MANUAL]` Reviewer confirms in a real browser: (a) happy path — Start closes
  the popover + progress in the status bar; (b) forced-fail (offline toggle or killed worker) —
  visible coded reason ≤ 2 s; (c) zero-speech fixture — "No speech detected", not blank;
  (d) no raw internal code in primary user copy beyond the coded detail surfaces; (e) no
  engine/protocol/contract/config/fixtures/pin edits. Screenshots to `.night/qa/`; recorded in
  the report.

**Failure cases:** a Start that is accepted never leaves the popover open; a Start blocked by the
download-confirm gate never closes the popover; a project that has not been transcribed shows no
"No speech detected" (the state is completion-specific); align-mode completion is unaffected; a
run that committed ≥ 1 block never shows the empty state; the diar "no speech" chip and the ASR
empty state are independent surfaces (one never masks the other).

## Risks

- **Frozen `transcribe-start-button` e2e legs (highest risk).** `e2e/intent/caption-studio-ui.spec.ts`
  and `e2e/persistence/interrupted-asr.spec.ts` click Start and then drive the run. The popover
  closing on acceptance is the intended new behavior, but those legs MUST stay green WITHOUT
  edits — if the close breaks a frozen leg, STOP, blocked-to-ledger with the exact case (never
  edit a frozen leg, never loosen an assertion).
- **Accepted-vs-confirm distinction.** The download-confirm gate (`pendingConfirmDownload`) is
  NOT an acceptance; the popover must survive it. The close effect keys on the `running`
  transition with `pendingConfirmDownload === null`, not on the Start click alone.
- **0-segment vs not-yet-transcribed vs align.** The empty state must be completion-specific
  (replace-mode, `phase === 'completed'`, 0 segments, 0 blocks) — a false positive would label an
  un-transcribed or align project "No speech detected."
- **SECURITY-03.** "No speech detected" is canned copy; the failure reason is the CODE only. No
  transcript text or file name reaches any new surface, console, or log.

## Boundaries

- **In scope:** `src/ui/shell/Workbench.tsx` (popover close-on-accepted effect),
  `src/ui/shell/TranscribePopover.tsx` (only if a close callback / failure surfacing needs a
  thread-through), `src/ui/transcript/Transcript.tsx` (the "No speech detected" empty state),
  `src/state/jobs.ts` (expose a completion-with-0-segments signal ONLY if the UI cannot derive it
  from existing `phase` + `segments` — prefer deriving, avoid new state), new tests + e2e legs.
- **Out of scope:** `src/engine/model.ts` / `protocol.ts` (byte-identical); the stream-commit
  service semantics (unit-108); the jobs-warm download/confirm gate; the status-truth phase
  machine copy (unit-114); the diar `transcript-diar-error` chip (unit-09); re-building reqs
  1–3; `fixtures/**` (`silence-10s.wav` already exists); `package.json`/pins;
  `playwright.config.ts`; new dependencies; any `[DEPLOY]`/Cloudflare work.

## Docs to consult

`knowledge/conventions.md` § Testing strategy, § Exit gates; `knowledge/architecture.md` (jobs
slice, transcribe stream); `knowledge/design.md` § Transcribe popover + § Transcript empty states
(W6 vocabulary seed); `.ai-dlc/caption-studio-ui/unit-114-status-truth.md` (WORKER_BOOT / phase
machine / #50-C broken shell), `unit-108-stream-commit.md` (job:done flush — frozen),
`unit-101-workbench-shell.md` (popover + status bar), `unit-09`/diarization (DIAR_NO_SPEECH chip
— distinct surface); issue #50 body; `docs/ops/overnight-plan-2026-12-06.md` § W2 (authoritative
scope + [RULING] + QA criteria).

## Exit gate (`knowledge/conventions.md` § Exit gates)

**Builders MUST run `corepack pnpm exec prettier --check` (write to fix) on ALL changed files +
`corepack pnpm typecheck` + `corepack pnpm test` locally BEFORE "READY TO PUSH" — `pnpm lint`
(eslint) does NOT cover prettier; the CI L0 formatting step does.**
`verify:unit --from-branch` exit 0 (CC-120.1–.5 credited; CC-120.6 `[MANUAL]` excluded) ·
`lint` · `typecheck` · `spec-lint` · `pnpm test` (transcribe/jobs/status/workbench suites green —
new suites green) · `build && check-bundle` (≤ 350 KB) ·
`corepack pnpm exec playwright test e2e/status e2e/persistence e2e/intent <new legs> --project=chromium`
green (frozen no-regression + new) · frozen byte-checks per § Technical Specification (diff EMPTY
except additive ruling-free legs) · `node scripts/qualification-check.ts` ACCEPT — **`src/**`
changed → re-sign LAST with `corepack pnpm qualify` on the committed tree AFTER all `src/**`
edits, then prove ACCEPT both with and without `public/samples`**.
