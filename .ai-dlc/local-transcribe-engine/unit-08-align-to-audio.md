---
status: in_progress   # M5 MVP-remediation (silent features); re-homed from plan's `unit-08-silent-features` grouping — see Plan deviation
phase: mvp
discipline: dev
depends_on: [unit-05-transcription-pipeline, unit-07-caption-import]
workflow: tdd
mode: AHOTL   # engine align is done+tested (unit-07); this unit is the app wiring + honest surfacing remediation
---

# Unit 08: Align-to-Audio — Actually Run It, or Say So

## Description

Remediation of #68. "Align to audio" (US-07.3) currently fails silently: the toolbar action resolves a model that the ASR worker cannot load, the worker throws, the job errors with a **raw `ENGINE_INTERNAL` token appended to the status bar**, and the apply step never runs — every imported word stays `data-timing="estimated"`. The pure engine (`src/engine/captions/align.ts` `alignCaptionsToWords`, which flips matched words `'estimated' → 'aligned'` and is already unit-tested in unit-07) is correct and out of scope; this unit fixes the **app wiring and failure honesty** so the documented success path runs end to end against the real worker, or fails with human-coded copy and the code as a secondary detail — never a raw internal code and never a silent no-op.

Root cause (verified in the current tree): `startAlign()` (`src/ui/transcript/Transcript.tsx:744-752`) resolves the model via `prefs?.modelId ?? first offlineReady ?? defaultModelForTier(tier)`, but `settings.setTranscribePrefs` has **zero production callers**, so `prefs.modelId` is always the default `null` (`src/state/settings.ts:35`). On an empty cache the tier default can be a non-whisper registry row (T2 `sherpa-zipformer-en-int8`, T3 `cactus-whistle`, `src/engine/model/registry.ts:308-312`), while the ASR worker's `handleLoadModel` has **no engine dispatch** — it always builds a transformers.js whisper pipeline (`src/workers/asr.worker.ts:236`). Loading a non-whisper row throws → `model:error ENGINE_INTERNAL 'model_load_failed'` + `failPendingTranscribes` (`src/workers/asr.worker.ts:82-100`) → the align `job:error` carries the raw code, which `Workbench.tsx:648` renders verbatim after the "models download on first use" cache copy. The popover's normal Start path avoids this only because `resolveModel()` falls back to `options[0]` = whisper-base (`src/ui/shell/TranscribePopover.tsx:60-62`).

## User Stories

**US-08.1** (US-07.3 restated as an app journey) As an editor, "Align to audio" makes my imported word timings exact, or tells me honestly why it cannot.

- *Given* `fixtures/senate-veterans-2min.mp4` (real speech; the ASR-intelligible corpus the frozen align suite uses) loaded and `fixtures/captions/senate-veterans-2min-blocked.vtt` imported as the source track (words `data-timing="estimated"`), *when* I press the toolbar **Align to audio** button (`[data-testid=transcript-align-audio]`) and complete any model-download confirmation, *then* the project is transcribed in the project language on a worker-loadable (whisper) model, matched words are re-timed to `data-timing="aligned"`, the **text and cue count are unchanged**, and the result is reachable in **one** undo step. (L5 real-worker e2e; same corpus as `e2e/captions/align-mae.spec.ts`.)
- *Given* no compatible model is cached, *when* I press Align to audio, *then* the app asks me to download the model **exactly as Transcribe does** (same confirmation + progress affordance), rather than failing instantly. (L5.)
- *Given* the align job fails for any reason (model unsupported on this runtime, model load failure, decode/VAD/ASR throw), *when* it fails, *then* the user sees a **human-readable primary message** naming the action ("Align failed") with the coded reason as a **secondary detail line**, and the status bar does **not** contain a raw internal engine code (e.g. `ENGINE_INTERNAL`) as user copy. `role=status`/the align error chip carries the human copy; the code matches `^[A-Z0-9_]+( · [A-Z0-9_]+)*$`. (L5 + L2.)
- *Given* align completed, *when* I inspect any block, *then* at least the matched words report `'aligned'` and the align report's aligned ratio > 0 (non-vacuity) — the status never claims success while words remain all-`estimated`. (L5.)

## Functional Requirements

- **FR-08.1** Align reuses the unit-07 engine verbatim (`alignCaptionsToWords`); no change to `src/engine/captions/align.ts`. Matched words → `'aligned'`; unmatched re-interpolate and stay `'estimated'`; text + cue count invariant.
- **FR-08.2** Align model resolution must select a model the ASR worker can actually run. Either (a) share the single model-resolution used by the working Start path (offline-ready that is genuinely loadable by the worker's engine, else the worker-compatible default whisper row — never a non-whisper tier default through the whisper-only worker loader), or (b) make `handleLoadModel` dispatch to the correct engine adapter so the selected model loads. **A selectable model that the runtime cannot load is a failed acceptance** ([RULING] work-or-be-unavailable): if a row is genuinely unsupported in this runtime it must not be silently selectable for align/transcribe — surface it. Do not fabricate alignment on failure.
- **FR-08.3** Align failure surfacing: human copy + code-secondary (per US-08.1); the status-bar path (`Workbench.tsx:648` `job-error` span) must not append a raw `EngineErrorCode` as user-facing copy for the align job; codes are shown only as a secondary detail. SECURITY-03: no transcript/caption text in any message, code, or log (codes/counts only).
- **FR-08.4** Align success drives the existing single `captions-align-apply` dispatch on the job's done transition (`src/state/commands/captions-align-apply.ts`); cancel/error apply nothing (frozen CC-108.5 never-commits-then-align semantics preserved). The app-level e2e must drive the real toolbar button with the **real** asr worker (not the `ziptest=1` nulled worker used by the existing scripted align specs).
- **FR-08.5** Model-download confirmation on align reuses the Transcribe download flow (unit-03 `ensureOffline`/download-confirm + unit-206 cache-truth query); no separate align-only download affordance.

## Technical Specification

- Paths: `src/ui/transcript/Transcript.tsx` (`startAlign`, align error chip), `src/state/jobs.ts` (align job kind + model resolution for the align run), `src/state/settings.ts` (transcribe-prefs resolution), `src/ui/shell/Workbench.tsx` (status-bar code rendering for align), `src/workers/asr.worker.ts` (only if FR-08.2 route (b) is taken). No change to `src/engine/captions/**`.
- Contract types (verbatim, unchanged): `WordToken.timing?: 'asr' | 'aligned' | 'estimated' | 'manual'` (`src/engine/model.ts:22`); `AsrWordInput`, `AlignReport { wordsTotal; wordsAligned; alignedRatio }`, `AlignOutcome { project; report }` (`src/engine/captions/align.ts:23-39`); `CaptionsAlignApplyPayload { … asrWords }` (`src/state/commands/types.ts:178-185`); align rides `AsrRequest` (`src/engine/protocol.ts:121-126`), `mode` never crosses the wire.
- Fixtures: `fixtures/senate-veterans-2min.mp4` (real speech, Parliament Licence 1.0) + `fixtures/captions/senate-veterans-2min-blocked.vtt` (importable reference captions) + ground truth `fixtures/harness/ground-truth/senate-veterans-2min.json` — the **same** corpus the frozen `e2e/captions/align-mae.spec.ts` (CC-07.3/CC-I1.10) uses. Baseline direct-ASR MAE from `docs/spikes/model-eval-report.json` row `engine=transformers.js, ok=true, corpusClip=senate-veterans-2min` (whisper tiny T2, `wordTimingMAEms` ≈ 1619.9), exactly as `align-mae.spec.ts` reads it. **`speech-2min.mp4` + `en-clean-ref.srt` are the sine-formant *determinism* corpus and are ASR-inintelligible** (whisper hears music tokens) — they are NOT an align corpus; do not use them here.
- Frozen (additions-only; never edit pre-existing tests): `e2e/captions/align-mae.spec.ts` (harness MAE), `tests/unit/captions/align.test.ts`, `src/engine/captions/align.test.ts`, `tests/unit/transcript/align-apply.test.ts`, the adversarial align suites, and `src/state/jobs.test.ts:153-155` (align request shape). Engine `model.ts`/`protocol.ts` byte-identical; `MODEL_REGISTRY`/`DIAR_MODEL_REGISTRY`, `register.ts`, and the qualification hash set frozen.

## Completion Criteria

- [ ] **CC-08.1** L5 real-worker e2e: `senate-veterans-2min.mp4` + imported `senate-veterans-2min-blocked.vtt` → click toolbar **Align to audio** → matched words flip `data-timing="estimated" → "aligned"` (assert ≥ a measured fraction and `alignedRatio > 0`), text and cue count byte-unchanged, exactly one undo step. (drives the real asr worker; the existing scripted align specs do not satisfy this)
- [ ] **CC-08.2** L5: on a clean cache, Align to audio triggers the Transcribe download confirmation + progress (no instant silent fail); after the model is available the run completes as CC-08.1.
- [ ] **CC-08.3** L5 + L2: an align failure (model-unsupported and load-failure legs) surfaces human copy "Align failed" + the coded reason as a secondary detail line; the status bar contains **no** raw internal engine code as user copy; code shape `^[A-Z0-9_]+( · [A-Z0-9_]+)*$`; canary-clean (SECURITY-03).
- [ ] **CC-08.4** L2: align model resolution never selects a non-loadable model through the whisper-only worker loader — either the resolved row is worker-loadable, or the load-failure leg (CC-08.3) fires honestly. (Prove by driving the resolution with prefs unset + empty cache + each tier, and by the mutation below.)
- [ ] **CC-08.5** L5: `senate-veterans-2min` align `wordTimingMAEms` within 1.5× of the `A-tiny-wasm-senate-veterans` direct-ASR baseline through the **app path** (extends CC-07.3 to the real toolbar button; reuse the spike baseline + the model/tier `align-mae.spec.ts` pins, non-vacuity guard on aligned count).
- [ ] **CC-08.6** No regression: text/cue-count invariant and cancel/error-apply-nothing hold (frozen align + CC-108.5 align-never-commits legs stay green); engine coverage unchanged (no `src/engine/captions/**` edits).
- [ ] **CC-08.7** `[MANUAL]` Mutation-truth (reviewer/adversary kill-check, verified in review + recorded in `docs/overnight-reports/unit-08.md`, not a shipped test): removing the CC-08.1 real-worker apply wiring reddens CC-08.1; making the status path re-append the raw code reddens CC-08.3; forcing a non-whisper default model reddens CC-08.4 (or flips to the honest-failure leg).

## Risks

- **Selectable-but-unloadable ASR rows (sherpa/cactus) via the whisper-only worker** is the shared root with #50 trigger A / #61-class silent no-ops. This unit fixes the **align** surface; if it takes FR-08.2 route (a) (share the worker-compatible resolution), the broader "explicitly-selected non-whisper row also no-ops on Start" remains a follow-up seed (candidate: gate the picker rows to worker-loadable engines, or implement worker engine dispatch) — record under Follow-ups, do not silently expand scope.
- The real-worker align e2e is slow (whisper on CPU); keep it under the chromium project budget, reuse cached models (`pnpm models:fetch` setup, never network at test time).
- **Corpus re-pin ruling (orchestrator, CC-07.3/CC-113 precedent).** This unit originally specified `speech-2min.mp4` + `en-clean-ref.srt`; builder measurement proved `speech-2min.mp4` is a sine-formant determinism fixture that whisper-base renders as `(electronic music) (bell rings) (upbeat music)` — ASR-intelligible matchability is **0** (LCS(ASR,SRT)=0), so `alignedRatio > 0` / the MAE envelope are physically unreachable there, and `en-clean-ref.srt` pairs with it. This is a **spec-corpus defect, not a threshold to loosen**: the align proof uses the ASR-intelligible real-speech corpus `senate-veterans-2min.mp4` + `senate-veterans-2min-blocked.vtt` that the frozen `align-mae.spec.ts` already proves reaches `alignedRatio > 0` + MAE-within-1.5× (spike row `A-tiny-wasm-senate-veterans` = 1619.9 ms). `speech-2min.mp4` stays the determinism fixture for the other suites (untouched). The app-level e2e mirrors `align-mae.spec.ts`'s corpus, ground-truth, baseline row and model/tier.

## Boundaries

- Import dialog + QC panel: caption-studio-ui unit-101/unit-104 (unchanged).
- The align **engine** (matching, re-interpolation, MAE): unit-07 (frozen).
- Diarization activation: `local-transcribe-engine/unit-09` (this run, separate PR). Burn-in export visibility: `styling-and-export/unit-207` (this run, separate PR).
- Worker engine dispatch for non-whisper ASR rows (if not taken here): follow-up seed.

## Plan deviation (name the conflict)

The overnight plan (M5) named a single `local-transcribe-engine/unit-08-silent-features` covering #61/#68/#69 and sanctioned splitting by size. #68 (US-07.3) and #69 (US-1.3.1) are local-transcribe-engine features; #61 (US-205.1 / FR-202) is a **styling-and-export** feature (unit-202 family). Per "stay in scope" + intent ownership, this run splits M5 into `unit-08` (align, here), `unit-09` (diarization, same intent), and `unit-207` (burn-in, in **styling-and-export**) — three small PRs. No `[RULING]` changed; the work-or-be-unavailable ruling applies verbatim to each.

## Docs to consult

- unit-07 spec (align semantics, MAE baseline) · `e2e/captions/align-mae.spec.ts` (real-worker harness pattern) · unit-114 report (status-bar surfacing pattern, `verify:unit` crediting)
- docs-mcp `transformers.js` @ pinned 3.8.1 (whisper pipeline load) if FR-08.2 route (b) is taken.
