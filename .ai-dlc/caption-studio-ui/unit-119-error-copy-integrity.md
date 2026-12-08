---
status: in_progress
phase: mvp
discipline: dev
depends_on: [local-transcribe-engine/unit-04-media-ingest, caption-studio-ui/unit-101-workbench-shell, caption-studio-ui/unit-107-audio-preview, caption-studio-ui/unit-109-media-intake-picker, caption-studio-ui/unit-112-caption-importer-production, caption-studio-ui/unit-114-status-truth, styling-and-export/unit-202-export]
workflow: default
mode: AHOTL
---

# unit-119-error-copy-integrity — worded rejections, human export stamp, honest media metadata (#65)

## Description

Issue #65 (independent UX review 2026-11-26, HEAD `7819d70`) + the 2026-12-06 QA sweep
residuals (`docs/overnight-run-state.md` § QA VERIFICATION SWEEP) — US-109.2 "safe **and**
understandable": a plain-language reason and what to do next, never silent. Residuals
(characterized 2026-12-06 — build on them, do not re-discover):

| # | residual (measured) | fix |
|---|---|---|
| 1 | `fixtures/audio/not-audio.mp3` drop: **no toast** — the job-error toast effect is NETWORK-scoped (`Workbench.tsx:1053`), the status-bar `job-error` span shows the raw `UNSUPPORTED_MEDIA` code, and `TOAST_PRIMARY_COPY` (`Workbench.tsx:470-481`) has no key for it | probe-side rejections of intake-posted media raise a **worded, never-silent toast** (human primary + next step; code in the secondary detail line only) |
| 2 | Export footer prints the internal stamp `snapshot v<epoch>` (`ExportDialog.tsx:231-233`); the export-progress chip prints the same (`Workbench.tsx:1550`) | human version line that **keeps the version number** (frozen US-3.2.3 provenance leg) — no `snapshot v<digits>` in user-facing copy |
| 3 | `fixtures/audio/speech-2min.m4a` card: "Sample rate —" / "Channels —" — `DecodeProbe` (`decode.ts:43-54`) carries no sample-rate/channels, `buildAsset` (`decode.ts:161-176`) drops what the decoder already knows (`mediabunny.ts:136-137` awaits `getSampleRate()`/`getNumberOfChannels()` for the **track** but not the probe; `ffmpeg.ts:210` has both in scope) | probe carries the metadata (optional fields), `buildAsset` propagates into the **existing** optional `MediaAsset.sampleRate?/channels?` (`model.ts:60-61`) — **no contract change**; card resolves to real values |
| 4 | the fallback for genuinely-absent metadata is a bare `—` (`Workbench.tsx:426,428`) | honest "Not reported by container" — never a bare `—` (**[RULING]** below; the frozen CC-107.8 degradation leg gets the one surgical amendment) |

Already green — **do not regress**: `UNSUPPORTED_TYPE` / `UNSUPPORTED_CAPTION` human copy
(unit-112 keys exist; caption-click CC-112.4 verified green 2026-12-06); the status-bar
`job-error` code surface (unit-114 doctrine — the code stays, the toast is the human half).
**Out of scope** (issue says acceptable): cancelling the system save picker (AbortError)
leaves the export dialog open silently.

### [RULING — orchestrator, from the plan `docs/ops/overnight-plan-2026-12-06.md` § W1 + this spec's frozen-seam analysis; do NOT re-decide]

1. **Probe-rejection toasts MUST merge into the visible toast, never replace/steal it.**
   The frozen CC-109.2 leg (`e2e/media/intake-picker.spec.ts:299-329`) drops
   `notes.txt` (intake reject → `UNSUPPORTED_TYPE` toast) **and** `giant.wav` (32 MiB of
   zeros → probe-side job:error) together, then asserts the FIRST toast still contains
   `UNSUPPORTED_TYPE`, `job-error` is visible, drop/picker signatures are `toEqual`-identical,
   and 0 project rows. The NETWORK-scoping comment at `Workbench.tsx:1040-1045` exists
   precisely because "an unconditional job-error announcement stole it, CC-109.2". Whatever
   mechanism the builder picks (extend the job-error effect with merge semantics, route probe
   rejections through the intake rejection flow, or an equivalent that correlates the posted
   file), the frozen leg MUST stay green **without edits**.
2. **Fallback copy amendment (surgical, recorded).** The audio card's Sample rate / Channels
   fallback becomes **"Not reported by container"** (both rows; never a bare `—`). The frozen
   CC-107.8 degradation leg (`tests/unit/audio-preview/audio-ui.test.tsx:66-71`, currently
   `toContain('—')`) receives the ONE ruling-authorized test-file edit of this unit: a
   **faithful replacement** asserting the honest copy (the leg still proves "no crash +
   degrades honestly when the probe lacked them" — it gets STRONGER: specific copy instead
   of any em-dash). Recorded: ledger entry + unit report + PR body; reviewer verifies the
   diff is exactly this replacement. Everything else in that file (the 44100 Hz pin, the
   no-resolution/fps rows, the video-card leg) is byte-preserved. The codec-row em-dashes
   (`audioCodec ?? '—'` line 420, `videoCodec ?? '—'` line 434) are **out of scope** — do
   not touch them.
3. **Export version line keeps the number.** The frozen US-3.2.3 leg
   (`tests/unit/export/export-dialog.test.tsx:106-108`) asserts `snapshot-version`
   textContent `toContain('9')` (fixture `snapshotVersion: 9`) — the human line MUST still
   contain the version number (e.g. "Built from project version 9"); it stays green without
   edits. Both `data-testid`s (`snapshot-version`, `export-snapshot-version`) are preserved.

## User Stories

**US-119.1 (US-109.2 / J-01)** — Given a file that passes intake but fails the media probe
(a non-audio `.mp3`), *when* the user drops it on the workbench, *then* a `role=alert` toast
appears with a human sentence naming the problem class and a next step; the internal code
appears only in the secondary detail line; the status-bar code surface is unchanged.
**US-119.2 (US-109.2 / J-02)** — Given the export dialog (or a running export), *when* the
user reads the version line, *then* it is a human sentence carrying the project version
number — not an internal `snapshot v<epoch>` stamp.
**US-119.3 (US-04.1)** — Given an audio project, *when* the media card renders, *then*
sample rate and channels show the decoder's real values for real files, or the honest
"Not reported by container" — never a bare em-dash, never a silently-dropped metadata.

## Functional Requirements

- **FR-119.1** A probe-side rejection (`UNSUPPORTED_MEDIA` family) of a file that passed
  intake raises the toast: `TOAST_PRIMARY_COPY` gains a `UNSUPPORTED_MEDIA` key (human
  sentence + next step, no file names — SECURITY-03 doctrine "codes, not file names, stay in
  the DOM"); the code renders in `toast-detail` only. **Merge semantics per [RULING] 1.**
- **FR-119.2** Family audit: every code that can reach the toast from a rejected dropped /
  chosen file has human copy + a next step. Existing keys (`UNSUPPORTED_TYPE`,
  `UNSUPPORTED_CAPTION`, `IMPORT_INVALID`, `INTAKE_FAILED`, `SAMPLE_FAILED`, `NETWORK`,
  `OFFLINE_MODEL_MISSING`) stay byte-identical; unknown codes keep the generic human
  fallback (`Workbench.tsx:484`) — primary never renders a raw code. The audit's reachable
  code set is documented in the unit report.
- **FR-119.3** Export footer + export-progress chip: human version line per [RULING] 3 —
  contains the version number, no `snapshot v<digits>` phrasing, both testids preserved.
- **FR-119.4** `DecodeProbe` gains **optional** `sampleRate?: number; channels?: number`
  (optional is load-bearing: seven frozen full-literal construction sites must keep
  compiling — `decode-internals.test.ts:46-48`, `src/engine/audio/decode-internals.test.ts:33`,
  `handle-playback-request.test.ts:36`, `decode.test.ts:42`, `worker-bridge-adversarial.test.ts:24`,
  `mediabunny.test.ts:325`, `unit04-api-contract.d.ts:197-208`). The mediabunny adapter sets
  both from the awaited `audioTrack.getSampleRate()`/`getNumberOfChannels()` (already awaited
  for the track — reuse); the ffmpeg adapter sets both from the conversion entry (`ffmpeg.ts:210`
  scope). `buildAsset` propagates both into the asset (fields pre-exist — **no contract
  change**; `model.ts`/`protocol.ts` byte-identical).
- **FR-119.5** Audio card fallback per [RULING] 2: "Not reported by container" for the
  Sample rate / Channels rows when the probe genuinely lacked the metadata; real values
  otherwise (`<n> Hz` / `<n>` rendering unchanged).
- **FR-119.6 (scope guard)** No change to: the status-bar `job-error` span
  (`Workbench.tsx:836`, unit-114 frozen); the `UNSUPPORTED_MEDIA` engine mapping
  (`decode.ts:137-155`); `e2e/media/fixtures/harness.ts` (its probe mirror stays as-is —
  harness-driven specs never render the card; the mirror divergence is a logged follow-up);
  the save-picker AbortError behavior (out of scope per the issue); any codec-row em-dash.

## Technical Specification

Levels per `knowledge/conventions.md` § Testing strategy. **L1/L2** (vitest, node default /
jsdom opt-in, colocated): the copy-map + toast-effect behavior (job:error
`UNSUPPORTED_MEDIA` for a posted job → worded toast, code in detail, merge over an existing
intake-rejection toast), the export-dialog version line (fixture `snapshotVersion: 9` →
human line contains `9`, no `snapshot v9`), the adapter probe fields (mediabunny fake track
48 000/2 → probe carries them; ffmpeg entry → probe carries them) and `buildAsset`
propagation (probe with values → asset carries them; probe without → asset fields
undefined → card fallback copy). **L5** — Playwright chromium on the production preview
build (the real media worker, NOT the harness): drop `fixtures/audio/not-audio.mp3` →
worded toast (primary matches no `/\[A-Z_]{5,}/`, detail carries `UNSUPPORTED_MEDIA`,
0 project rows); import `fixtures/audio/speech-2min.m4a` → media card shows numeric Hz +
channel count (not the fallback); open export → footer human version line. **No-regression
legs** (frozen, must stay green WITHOUT edits): `e2e/media/intake-picker.spec.ts`
(CC-109.1/.2/.3/.4 — parity + cancel + console hygiene), `e2e/media/probe.spec.ts`
(CC-I1.13 harness codes), `e2e/intake/caption-import-click.spec.ts` (CC-112.4), the
status-truth suites (`tests/unit/status`, `e2e/status`), `tests/unit/audio-preview/audio-ui.test.tsx`
(all legs except the one ruling-authorized replacement), `tests/unit/export/export-dialog.test.tsx`
(all legs), `tests/unit/audio/*` (error-code legs + probeWith literals).
**Byte-identical frozen checks** (assert in a test where feasible + reviewer diff):
`git diff origin/develop..HEAD -- src/engine/model.ts src/engine/protocol.ts
e2e/media/intake-picker.spec.ts e2e/media/probe.spec.ts e2e/intake/caption-import-click.spec.ts
tests/unit/status tests/unit/export/export-dialog.test.tsx` is EMPTY, and the ONLY changed
test file is `tests/unit/audio-preview/audio-ui.test.tsx` with exactly the [RULING] 2
replacement. `verify:unit` credits each untagged `CC-119.x` via a leading title (per-leg
`test.describe('CC-119.x: …')` from day one — the recurring unit-116/117 lesson). SECURITY-03:
toast/DOM/console carry words, codes (detail line), numbers and testids — never file names or
transcript/caption-derived strings; the CC-109.4 console-capture leg stays green.

## Completion Criteria

- [ ] **CC-119.1** (L2 + L5) Dropping `fixtures/audio/not-audio.mp3` raises a worded,
  never-silent `role=alert` toast: human primary copy for `UNSUPPORTED_MEDIA` + next step;
  primary matches no `/\[A-Z_]{5,}/`; the code appears in `toast-detail`; 0 project rows;
  the status-bar `job-error` span still shows the code (unchanged). (RED-before: no toast.)
- [ ] **CC-119.2** (L5) Regression: `fixtures/captions/garbage.txt` drop and caption+media
  via Choose file each still produce worded toasts (existing unit-112 copy holds; CC-112.4
  caption-click green); a second rejection MERGES into the visible toast (never steals —
  frozen CC-109.2 `toContain('UNSUPPORTED_TYPE')` parity leg green without edits).
- [ ] **CC-119.3** (L2) Rejection-family coverage: every reachable rejected-file code has
  human copy + next step; unknown codes fall back to the generic human sentence; the reachable
  code set is documented in the report.
- [ ] **CC-119.4** (L2 + L5) Export footer + export-progress chip show the human version
  line: contains the version number, no `snapshot v<digits>`; both testids preserved; the
  frozen US-3.2.3 leg green without edits. (RED-before: `snapshot v9`.)
- [ ] **CC-119.5** (L1/L2 + L5) Probe → asset propagation: adapters set the optional probe
  fields; `buildAsset` propagates; `fixtures/audio/speech-2min.m4a` card resolves to numeric
  Hz + channel count (measured values recorded in the report); frozen probeWith/ffmpegProbe
  literals compile unchanged; `model.ts`/`protocol.ts` byte-identical. (RED-before: card
  showed `—` for a real AAC file.)
- [ ] **CC-119.6** (L2 + [RULING] 2) Genuinely-absent metadata renders "Not reported by
  container" on both rows (never a bare `—`); the frozen CC-107.8 degradation leg carries
  exactly the ruling-authorized faithful replacement (diff-inspected); the 44100 Hz pin,
  no-resolution/fps rows, video-card leg and codec-row em-dashes byte-preserved.
- [ ] **CC-119.7** (test + reviewer) Frozen surfaces byte-identical or ruling-covered:
  the diff-empty list in § Technical Specification; CC-109.2 parity + cancel + console
  hygiene legs green without edits; status-truth suites green; SECURITY-03 (no file names /
  transcript strings in toast/DOM/console).
- [ ] **CC-119.8** `[MANUAL]` Reviewer confirms: (a) no raw internal codes in any
  user-facing primary copy across the rejection family (screenshot sweep of the three #65
  journeys); (b) next-step wording present on each; (c) export stamp human; (d) m4a metadata
  honest (values measured); (e) the [RULING] 2 frozen-leg edit is surgical + recorded
  (ledger + report + PR body); (f) no engine/protocol/contract-type/config/fixtures/pin
  edits. Recorded in the report.

**Failure cases:** a VALID file drop still creates the project normally (no false rejection,
no toast — CC-109.1 legs); picker cancel still raises no toast (US-109.2, frozen); a video
card is unaffected by the audio-card changes (frozen leg); an unknown job-error code still
produces the generic human fallback (never raw, never silent).

## Risks

- **Frozen CC-109.2 parity (highest risk).** The probe-rejection toast must not steal or
  reorder the intake-rejection toast, and drop/picker signatures must stay `toEqual`-identical.
  Merge semantics per [RULING] 1; the frozen leg is the guard — if no mechanism can keep it
  green without edits → STOP, blocked-to-ledger with the exact case (never edit the frozen
  leg, never loosen the assertion).
- **Probe-field optionality.** Seven frozen full-literal sites (FR-119.4 list) — required
  fields would break `typecheck` across frozen tests; optional is the only legal shape.
- **m4a measured values.** The L5 leg asserts numeric resolution, not hardcoded values
  (record what Chromium's WebCodecs reports for `speech-2min.m4a` in the report).
- **Toast dismissal semantics.** The extended effect must keep the existing dismissal/re-arm
  behavior (`lastJobToastRef` pattern) — no toast that can never be cleared; the builder
  preserves whatever clear paths exist today.

## Boundaries

- **In scope:** `src/ui/shell/Workbench.tsx` (toast copy map, job-error effect scope/merge,
  export chip line, audio-card fallback cells), `src/ui/export/ExportDialog.tsx` (footer
  line), `src/engine/audio/decode.ts` (`DecodeProbe` optional fields + `buildAsset`
  propagation), `src/engine/audio/adapters/mediabunny.ts` + `adapters/ffmpeg.ts` (probe
  fields), the ONE ruling-authorized test edit ([RULING] 2), new tests + e2e specs.
- **Out of scope:** `src/engine/model.ts`/`protocol.ts` (byte-identical — the asset fields
  pre-exist); the status-bar `job-error` span; the `UNSUPPORTED_MEDIA` engine mapping;
  `e2e/media/fixtures/harness.ts` + `unit04-api-contract.d.ts` (logged follow-up if the
  mirror drift matters later); codec-row em-dashes; the save-picker AbortError behavior
  (issue: acceptable); `package.json`/pins; `fixtures/**`; `playwright.config.ts`; new
  dependencies; any `[DEPLOY]`/Cloudflare work.

## Docs to consult

`knowledge/conventions.md` § Testing strategy, § Exit gates; `knowledge/architecture.md`
(MediaAsset — fields already exist, no amendment needed); `knowledge/design.md` § Audio
projects (media card rows); `.ai-dlc/caption-studio-ui/unit-112-caption-importer-production.md`
(toast doctrine + CC-112.4), `unit-114-status-truth.md` (job-error freeze),
`unit-107-audio-preview.md` (CC-107.8 card legs), `unit-04-media-ingest.md` (probe/asset
pipeline); issue #65 body; `docs/ops/overnight-plan-2026-12-06.md` § W1 (authoritative scope).

## Exit gate (`knowledge/conventions.md` § Exit gates)

**Builders MUST run `corepack pnpm exec prettier --check` (write to fix) on ALL changed
files + `corepack pnpm typecheck` + `corepack pnpm test` locally BEFORE "READY TO PUSH" —
`pnpm lint` (eslint) does NOT cover prettier; the CI L0 formatting step does.**
`verify:unit --from-branch` exit 0 (CC-119.1–.7 credited; CC-119.8 `[MANUAL]` excluded) ·
`lint` · `typecheck` · `spec-lint` · `pnpm test` (audio/export/workbench/status suites green —
the ONE [RULING] 2 edit only; new suites green) · `build && check-bundle` (≤ 350 KB) ·
`corepack pnpm exec playwright test e2e/media e2e/intake e2e/status --project=chromium` green
(new legs + frozen no-regression) · frozen byte-checks per § Technical Specification (diff
EMPTY except the ruling-authorized replacement) · `node scripts/qualification-check.ts`
ACCEPT — **`src/**` changed → re-sign LAST with `corepack pnpm qualify` on the committed
tree AFTER all `src/**` edits, then prove ACCEPT both with and without `public/samples`**.