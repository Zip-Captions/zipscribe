---
status: in_progress   # REOPENED 2026-11-27 — sweep found v1-scope features silently dead: diarization no-op (#69 — models never fetched, all-Speaker-1), offline model availability never completes (#71 blocker, US-03.1), align-to-audio silent ENGINE_INTERNAL (#68, US-07.3), caption importer ships unit-07 placeholder in production (#53, US-07.1), mid-job reload loses rows (#70). Remediation = MVP ladder M3/M4/M5 (product.md § Roadmap addendum). Prior closure record retained. conventions § Intent exit token; closed 2026-11-18: units 01–07 all done; verify:intent local-transcribe-engine exit 0 — all 11 untagged CC-I1 criteria credited (reports/criteria/local-transcribe-engine.md; closure suite PR #22 → 13704e8, CI run 44350224169). Carried: CC-I1.2/CC-I1.3 [RQ] run at release qualify on reference hardware (owner ruling 2026-11-09); Intent-exit mutation baseline + [MANUAL] sign-offs per conventions § Exit gates (release-time items); spike corpus remains PROVISIONAL (synthetic TTS ground truth — cross-engine comparisons only) until owner upgrades fixtures
workflow: tdd
created: 2026-10-27
announcements: [changelog, release-notes]
---

# Intent: Local Transcribe Engine

## Description

The zero-server inference core: given a user-selected media file of **any practical length**, decode audio entirely in-browser, run VAD-segmented Whisper transcription with word-level timestamps on WebGPU (CPU-WASM fallback), assign beta speaker labels, and emit a normalized `CaptionBlock[]` data model — all inside Web Workers, with progress, cancellation, and model caching. The same data model can instead be **imported from a user's existing caption file** (SRT/VTT/SBV/TTML/ASS), checked for quality, and aligned to the audio (unit-07). No application code may require a server or an API key.

Maps to Epic 1 (US 1.1–1.3) of the original product brief, corrected against research in `discovery.md`.

## Business Context

- Competitor free tiers cap minutes (Descript 60/mo) or length (CapCut quick tool 20 min); local processing removes both caps and the upload privacy problem.
- The engine is the moat; everything in Intents 2–3 consumes its outputs.
- Research (see `discovery.md`) established: transformers.js 3.8.x is the primary runtime (WebGPU + word timestamps); sherpa-onnx is not the primary runtime (no WebGPU) but is a candidate *engine host* via its official WASM VAD+ASR path; mp4-muxer deprecated → mediabunny.
- Everything this intent downloads (models, runtime wasm) must be cacheable for offline use (Intent 3 unit-204 makes the app an offline PWA on top of it).

## Completion Criteria

- [ ] **CC-I1.1** Model spike report committed (`docs/spikes/model-eval-report.md`) with measured WER/RTF/memory/word-timing error per engine-tier, the 3.8.1-vs-4.x leak measurement, license verifications, and the approved default registry — all downstream units build on it
- [ ] **CC-I1.2** `[RQ]` `speech-10min.mp4` → `CaptionBlock[]` with word tokens in ≤ 600 s wall on reference hardware, T1 tier, spike-approved default model (all gates green)
- [ ] **CC-I1.3** `[RQ]` `audio-120min.mp4` completes transcription without tab crash/OOM on reference hardware: JS heap (`measureUserAgentSpecificMemory`, COOP/COEP test server) shows < 1 GB sustained growth, and GPU-process memory (sampled out-of-band, method fixed by unit-02) stays below the worker-recycle ceiling
- [ ] **CC-I1.4** `cancel()` mid-run: partial blocks returned, worker torn down ≤ 2 s, no orphaned GPU buffers (leak-watchdog assertion)
- [ ] **CC-I1.5** With WebGPU disabled, the app auto-selects T2 (wasm q8) with no user configuration and still completes `tiny` transcription e2e
- [ ] **CC-I1.6** Second load of the same model makes zero requests to any `operations.model_hosts` origin, and no run ever requests a non-allowlisted origin (ORT wasm served from `/wasm`) — Playwright request audit
- [ ] **CC-I1.7** Diarization: ≥ 85% per-word speaker accuracy on the 2-speaker fixture; rename/reassign engine API propagates to every block
- [ ] **CC-I1.8** Engine unit-test coverage ≥ 85% lines (`src/engine/**`, excluding worker bootstrap glue)
- [ ] **CC-I1.9** Audio: every file in the `fixtures/audio/` format matrix (native + ffmpeg-fallback sets) probes as `kind:'audio'` and decodes within the unit-04 duration/correlation/offset thresholds; `speech-2min.m4a` transcribes to the same blocks as `speech-2min.mp4` (± 50 ms per word)
- [ ] **CC-I1.10** Caption import: every `fixtures/captions/` format/edge-case golden passes; align-to-audio keeps text unchanged and reaches MAE within 1.5× of direct ASR on `en-clean`

### Failure cases
- [ ] **CC-I1.11** Network drops mid-download → `model:error {code:'NETWORK', retryable:true}`; the partial file is not left in cache; retry resumes cleanly
- [ ] **CC-I1.12** Offline with no cached model → `OFFLINE_MODEL_MISSING` notice before any job starts (no hang, no spinner forever)
- [ ] **CC-I1.13** Unsupported codec with ffmpeg fallback unavailable → `job:error {code:'UNSUPPORTED_MEDIA'}`; no partial project created

### Completion status (orchestrator, 2026-11-18) — CLOSED

**All 11 untagged criteria CREDITED** by `verify:intent local-transcribe-engine`
(exit 0 — "all untagged criteria of intent.md covered (13 total)"; table + counts
in `reports/criteria/local-transcribe-engine.md`). Before the closure suite the
intent credited 0–1/13 (evidence existed only as unit-level citations invisible to
`citationsOf`, and `e2e/intent/` had no spec). Closure suite PR #22 (→ `13704e8`,
CI run 44350224169): new `e2e/intent/local-transcribe-engine.spec.ts` (CC-I1.5
production auto-tier under removed `navigator.gpu` + tiny e2e; CC-I1.9 m4a≡mp4
± 50 ms), `tests/unit/engine/` spike-report-anchor (I1.1) + engine-coverage-gate
(I1.8 whole-engine 85/75, glue pair excluded per the root coverage block), and
~20 assertion-preserving leading-citation amendments (incl. the
`describe › test`-head rule from [107-ADJ 25] — round 1 credited 9/11,
wrapping describes swallowed the rest). CC-I1.2/CC-I1.3 [RQ]: reference-hardware
qualify at release (owner ruling 2026-11-09). Process evidence:
`docs/overnight-reports/intent-1-closure-suite.md`, ledger `[I1-CLOSE]`.

## Units

| Unit | Discipline | Depends on |
|---|---|---|
| unit-01-scaffold-quality-gates | dev | — |
| unit-02-model-eval-spike | dev | unit-01 |
| unit-03-model-manager | dev | unit-02 |
| unit-04-media-ingest | dev | unit-01 |
| unit-05-transcription-pipeline | dev | unit-03, unit-04 |
| unit-06-speaker-diarization | dev | unit-05 |
| unit-07-caption-import | dev | unit-01, unit-05 |
| unit-08-align-to-audio | dev | unit-05, unit-07 |
| unit-09-diarization-activation | dev | unit-05, unit-06 |
| unit-10-frozen-e2e-flake-determinism | dev | unit-09-diarization-activation, caption-studio-ui/unit-103-timeline |

## Risks

1. **WebGPU Whisper memory leak** (transformers.js #1739, open; reported on 4.2.0, ~650 MB GPU per 30 s chunk *inside one pipeline call*): unit-02 measures whether 3.8.1 is affected; unit-05 implements per-window pipeline calls + ASR-worker recycling + T2 downgrade. Mandatory, not optional.
2. **fp16/q8 WebGPU instabilities** (#894, #1590): pinned dtypes per module; never deviate from the pinned recipe without a discovery note.
3. **ffmpeg.wasm 2 GB / single-thread speed**: fallback tier only; document user-facing limits honestly.
4. **Diarization quality in-browser**: beta label, manual-edit UI in Intent 2 (`caption-studio-ui/unit-104`) is the safety net.
5. **HF hosting drift**: repos at `main` change and CDN redirect hosts change (2026: `*.cdn.hf.co` xet bridge). Registry pins `revision`; allowlist is a settings list, re-verified by unit-203's request audit.

## Boundaries (out of scope)

- Any React UI (Intent 2 renders engine state).
- Burn-in/export (Intent 3).
- Multithreaded wasm / COOP-COEP in production (explicitly deferred; revisit post-launch as a follow-up intent). COOP/COEP on the *test* preview server for memory measurement is allowed.
- Service worker / install (Intent 3 unit-204) — this intent only guarantees everything it fetches is cacheable and same-origin or allowlisted.
