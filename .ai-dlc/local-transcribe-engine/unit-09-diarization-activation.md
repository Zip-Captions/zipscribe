---
status: in_progress   # M5 MVP-remediation (silent features); re-homed from plan's `unit-08-silent-features` grouping — see Plan deviation
phase: mvp
discipline: dev
depends_on: [unit-05-transcription-pipeline, unit-06-speaker-diarization]
workflow: tdd
mode: AHOTL   # the diarize worker + engine are done+tested (unit-06); this unit is the app wiring + honest surfacing remediation
---

# Unit 09: Speaker Diarization — Actually Run It, or Say So

## Description

Remediation of #69. With "Diarize speakers (beta)" ticked, transcription finishes with **every block "Speaker 1"**, the diarization models are **never fetched**, and the user gets **no message** that diarization was skipped or failed — a selectable no-op. The diarize worker (`src/workers/diarize.worker.ts`, `src/engine/diarize/worker-core.ts`) and engine are complete and unit/harness-tested in unit-06; this unit fixes the **app wiring and failure honesty** so the documented diarization path runs end to end against the real worker (a two-speaker fixture yields ≥ 2 speakers), or fails with human-coded copy — never a silent all-`Speaker 1` result.

Root cause (verified in the current tree) — two stacked no-ops, plus a model-fetch gap:
1. **`loadModels` is never posted.** `jobs.ts:831-832` posts `{ t:'diarize', jobId, pcm, sampleRate:16000 }` but never the `{ t:'loadModels' }` that `protocol.ts:131` defines and `worker-core.ts:305-306` handles; `runDiarize` then hits the sessions-null branch and posts `job:error MODEL_UNLOADED` (`worker-core.ts:143-148`). Only the test/e2e harness ever posts `loadModels`.
2. **Nobody listens to the diarize worker.** `createWorkerEnginePort` registers message listeners for **media and asr only** (`src/state/services/engine-port.ts:96-99`: "the diarize/export workers get no listener wiring"). So both the `MODEL_UNLOADED` `job:error` and any `diar:frames` are dropped on the floor. Speaker truth therefore comes solely from the ASR commit, which stamps every block `SPK_1` (`src/state/services/transcribe-commit.ts:54`). `diar:frames` has **no consumer anywhere in `src/**`**.
3. **The two pinned diar models are never fetched on the app path.** `pyannote-segmentation-3-0@733a93b6` + `eres2net-base-3dspeaker@e63c3752` live in `DIAR_MODEL_REGISTRY` (`src/engine/model/registry.ts:255-305`) and `models/ci-registry.json` (so `pnpm models:fetch` + the preview mirror serve them), but no production caller runs `ensureOffline`/download-confirm for the diar rows. The local `.cache/models/pyannote-segmentation-3-0/` is incomplete (`onnx/model.onnx` absent), and the e2e presence gate `e2e/diarization/helpers/diarization.ts:39-50` counts **any `.json`** as a "model file", so the setup gate passes on a broken row.

The speaker chip (`src/ui/transcript/Transcript.tsx:1147-160` + `SpeakerPopover.tsx`) is wired to real commands but renders only when `project.speakers.length >= 2` — with all `SPK_1` it never appears. `Project.speakerSource: 'auto-beta'` (`src/engine/model.ts:109`) is never set in production, so the Beta badge is unreachable.

## User Stories

**US-09.1** (US-1.3.1 as an app journey) As an editor, ticking "Diarize speakers" labels my transcript with real speaker identity, or tells me honestly why it could not.

- *Given* `fixtures/speech-2spk-2min.mp4` (two speakers) loaded and **Diarize speakers (beta)** ticked on Start, *when* transcription completes, *then* the project carries **≥ 2 distinct speakers**, blocks carry speaker identity, and the speaker chip becomes available (`speakers.length ≥ 2`) — **not** all `Speaker 1`. (L5 real-worker app e2e.)
- *Given* the diarization models are not cached, *when* I start a diarize run, *then* the app fetches them through the model-download flow (the two `DIAR_MODEL_REGISTRY` rows with their real `onnx/model.onnx` artifacts), and only then runs; if a model cannot be obtained it fails visibly. (L5 + L2.)
- *Given* any diarization failure (models unavailable → `MODEL_UNLOADED`, model load failure, or clustering collapses to one speaker), *when* the job ends, *then* the user sees a human-readable primary message + the coded reason as a secondary detail — **never** a silent all-`Speaker 1` "success". (L5 + L2.)
- *Given* diarization succeeded, *when* I inspect the transcript, *then* `speakerSource === 'auto-beta'` (the Beta badge is reachable) and the per-word speaker labels meet the accuracy bar against the two-speaker ground truth; manual reassign still works. (L5 + L2.)

## Functional Requirements

- **FR-09.1** The diarize lane is fully wired: before/with the `diarize` request the app posts `{ t:'loadModels' }` to the diarize worker (after the two diar rows are ensured-offline), and `createWorkerEnginePort` registers a diarize-lane message listener (additive, dispatched like `mediaListeners`/`asrListeners`) so `diar:frames` + `job:error`/`model:*` reach the state layer.
- **FR-09.2** A `diar:frames` consumer assigns speakers: `DiarFrames` (`protocol.ts:36-39`) → per-word `WordToken.speakerId`, block majority speaker, `project.speakers` (stable ids, ≥ 2 for the two-speaker fixture), and sets `speakerSource = 'auto-beta'`. Reuse `src/engine/diarize/assign.ts` / unit-06 primitives; the pure engine and `worker-core.ts` are **not** edited. Non-diarize runs stay all-`SPK_1` (unchanged).
- **FR-09.3** Diar model availability is honest: the two `DIAR_MODEL_REGISTRY` rows are fetched/ensured-offline through the model-download flow (same confirm/progress as ASR). The app's diar presence check (and the e2e gate) must require the **real** artifact (`onnx/model.onnx`), not "any `.json`".
- **FR-09.4** Work-or-be-unavailable ([RULING]): the "Diarize (beta)" option must never be a selectable no-op. If diarization cannot run, surface human copy + coded secondary detail (e.g. `MODEL_UNLOADED`), matching the `^[A-Z0-9_]+( · [A-Z0-9_]+)*$` code shape; never report success with one speaker.
- **FR-09.5** SECURITY-03: `diar:frames` is content-free by construction (`worker-core.ts:85-91` freezes `value`); no transcript/caption text crosses logs, assertions, or messages — speaker **ids/counts/timecodes** only.
- **FR-09.6** The speaker chip / `SpeakerPopover` become reachable once `speakers.length ≥ 2` (no change to their command wiring — just the data now arrives).

## Technical Specification

- Paths (expected edits): `src/state/services/engine-port.ts` (diarize listener), `src/state/jobs.ts` (post `loadModels`; consume `diar:frames` via the state layer or a new service), possibly `src/state/services/*` for the frames→speaker assignment consumer. **Frozen/untouched:** `src/workers/diarize.worker.ts`, `src/engine/diarize/**` (worker-core, clustering, assign), `src/engine/model.ts`, `src/engine/protocol.ts`, `MODEL_REGISTRY`/`DIAR_MODEL_REGISTRY`, `register.ts`, and the existing diarize harness/e2e.
- Contract (verbatim, unchanged): `DiarizeRequest = { t:'loadModels' } | { t:'diarize'; jobId; pcm; sampleRate:16000; vad?; maxSpeakers? } | { t:'cancel' } | { t:'unload' }` (`protocol.ts:131`); `DiarizeEvent = JobEvent | ModelEvent | { t:'diar:frames'; jobId; frames: DiarFrames }` (`:133`); `DiarFrames { speakers; frames: { start; end; speaker; prob }[] }` (`:36-39`); `WordToken.speakerId` (`model.ts:20`), `Speaker` (`:36-40`), `speakerSource` (`:109`).
- Fixtures: `fixtures/speech-2spk-2min.mp4` + ground truth `fixtures/harness/ground-truth/speech-2spk-2min.json` (136 words, `speaker-1`/`speaker-2` = 68/68) — the same corpus `e2e/diarization/accuracy-2spk.spec.ts` uses. Models from the local cache (`corepack pnpm models:fetch`), never network at test time.
- Frozen (additions-only): `e2e/diarization/accuracy-2spk.spec.ts`, `e2e/diarization/fixtures/harness.ts`, `tests/unit/diarization/**`, `e2e/intent/caption-studio-ui.spec.ts` (the mocked diarize leg stays), engine/worker/registry/register.

## Completion Criteria

- [ ] **CC-09.1** L2: `createWorkerEnginePort` delivers diarize-worker messages to a diarize listener, and the app posts `{ t:'loadModels' }` to the diarize lane before `diarize` (the two no-ops closed). Mutation (remove listener OR the `loadModels` post) reddens CC-09.2.
- [ ] **CC-09.2** L5 real-worker app e2e: `speech-2spk-2min.mp4` + Transcribe + **Diarize** → ≥ 2 distinct speakers on the blocks (assert the two-speaker split against ground truth, non-vacuity), chip becomes available, **not** all `Speaker 1`.
- [ ] **CC-09.3** L5 + L2: the two pinned diar models are fetched through the download flow with the **real** `onnx/model.onnx`; the app + e2e presence gate require the real artifact (not any `.json`).
- [ ] **CC-09.4** L5 + L2: every diar failure (`MODEL_UNLOADED`, model-load fail, degenerate one-speaker cluster) surfaces human copy + secondary code (`^[A-Z0-9_]+( · [A-Z0-9_]+)*$`), never a silent all-`Speaker 1` success.
- [ ] **CC-09.5** L5: per-word speaker accuracy ≥ 85% on `speech-2spk-2min` ground truth through the **app** path (mirrors the harness `accuracy-2spk` bar) — or an honest CC-09.4 failure.
- [ ] **CC-09.6** L2: `speakerSource === 'auto-beta'` set on auto-diarization (Beta badge reachable); manual speaker reassign commands still behave (no regression).
- [ ] **CC-09.7** L5 regression: non-diarize transcribe still yields all-`SPK_1` (no accidental assignment); manual-speaker chip/`SpeakerPopover` command wiring unchanged.
- [ ] **CC-09.8** `[MANUAL]` Mutation-truth (reviewer kill-check, recorded in `docs/overnight-reports/unit-09.md`): removing the diarize listener or the `loadModels` post reddens CC-09.2; suppressing the failure surfacing reddens CC-09.4; forcing a one-cluster result without the honest message reddens CC-09.4.

## Risks

- **Heavy real-worker e2e** (pyannote segmentation + ERes2Net embeddings + Silero in a CPU-tier browser worker) is slow; reuse cached models, keep within the chromium project budget, mark the model-presence-gated legs `test.skip` only on genuine cache absence (setup steps).
- **Incomplete local diar cache** (pyannote `onnx/model.onnx` missing). The e2e must be gated on the REAL artifact and the models genuinely fetched (`models:fetch` from `ci-registry.json`, which includes both rows). If a real diar artifact is unobtainable in CI, that is a **criterion-level blocker** (CC-07.3/CC-06 corpus precedent) — report it, do not fake a two-speaker result or lower the ≥ 2 / ≥ 85% bar.
- **Splitting**: if the model-fetch/ensureOffline work (FR-09.3) proves large relative to the wiring, it may be lifted into a `unit-10`; the plan allows 08/09/10. Keep each PR small.
- **`diar:frames` → word assignment** must respect frozen `transcribe-commit` (ASR commits all-`SPK_1` first, then diar frames refine) and the unit-108 frontier commit doctrine; do not commit speaker re-assignment outside one logical step.

## Boundaries

- Diarization engine (worker-core clustering, `assign.ts`, embeddings/segmentation adapters) and `diarize.worker.ts`: unit-06 (frozen).
- Speakers-view / timeline-lane labeling a11y: out (owner-eyeball / future).
- Align remediation: `unit-08` (this run, separate PR). Burn-in export visibility: `styling-and-export/unit-207`.

## Plan deviation (name the conflict)

Continuation of the sanctioned M5 split (see unit-08 § Plan deviation): #69 (US-1.3.1) is a local-transcribe-engine feature → this `unit-09`; #68 (US-07.3) → `unit-08`; #61 (US-205.1/FR-202) → `styling-and-export/unit-207`. No `[RULING]` changed; work-or-be-unavailable applies verbatim.

## Docs to consult

- unit-06 spec (diarization contract, accuracy harness) · `e2e/diarization/accuracy-2spk.spec.ts` (real-worker diarize + `loadModels` self-post pattern) · `docs/overnight-reports/unit-08.md` (surfacing + verify:unit crediting pattern from this run) · docs-mcp `transformers.js` @ pinned 3.8.1 (pyannote `AutoModelForAudioFrameClassification` wasm) if the model-load leg needs it.
