---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [styling-and-export/unit-202-export, caption-studio-ui/unit-106-persistence]
workflow: default
mode: AHOTL
---

# unit-207-burn-in-export-surfacing — Export MP4 never fails silently: immediate progress, honest coded errors, real save-prompt reachable (M5, closes #61)

## Description

Closes #61 (UX review 2026-11-26, verdict PLAUSIBLE — harness could not reach burn-in to reproduce in headless; **this unit supplies the harness repro**).

**Symptom (#61):** Project (video) + captions → Export → Burn-in MP4 (Resolution/FPS/Track) → **Export MP4** → the dialog closes immediately; for 95 s+ afterwards there is **no `role=progressbar`, no `<progress>`, no element mentioning export/encode/render/%, no toast, no `showSaveFilePicker` call, no download** — the status bar stays `Idle`. The user cannot tell whether an export is running, failed, or never started. **Severity major** — silent failure on the final step of the styling→export journey (US-205.1 / J-06 / FR-202).

**Root cause (read at `7e80248`, `src/ui/shell/Workbench.tsx` `onBurnIn` ~1060–1096 + run-row render ~1248–1282):**
1. `onBurnIn` closes the dialog (`setExportOpen(false)`, line 1065) **before** the async source resolve; the burn-in run row (`exportRun`, `data-testid="export-progress"`) is mounted only **after** `await exportDeps.getSourceBlob(...)` resolves **and** `exportService.start(...)` returns (line 1077). So even the happy path has a "dialog closed, nothing yet" window, and any earlier throw means the row **never** mounts.
2. The work is wrapped in `void (async () => { … })()` (1067–1095) with **no `.catch` / `.finally`.** `getSourceBlob` **throws** on the not-cached path — `context.ts:425` `NO_MEDIA_SOURCE`, `:428` `MEDIA_FETCH_FAILED` (it only *resolves null* on the cached-null branch) — and `start()` can throw if the export worker is unavailable. Any of these is an **unhandled promise rejection**: no toast, no row, silent `Idle`. This is the exact #61 signature.
3. **No stall watchdog:** if the worker boots but emits no `job:progress`/terminal event, `exportRun` (when it did mount) sits at its last value forever — the "95 s Idle" family.
4. The export progress percent is a plain `<span>` (1251–1253) — **not** a `role=progressbar` with `aria-valuenow` (unlike the transcription `job-progressbar` at 762 and the unit-114 doctrine): AT gets no determinate progress.

**Scope discipline:** unit-202 already proves the burn-in **worker pipeline** (`e2e/export/burn-in.spec.ts`: mediabunny Conversion, duration ±1 s, muxed audio, overlay SSIM ≥ 0.99 vs preview, cancel ≤ 2 s). This unit does **not** touch the worker/encoder, the single overlay renderer (`engine/export/overlay.ts`), or the sidecar serializers — it is the **UI click-path robustness + honest surfacing** layer around them, plus the harness repro the UX review lacked. Follows the unit-114 honest-failure pattern (coded copy, `role=status`/`role=progressbar`, ≤-bounded surfacing, no transcript content).

## User Stories

**US-207.1 (US-205.1 / #61 / J-06)** Pressing **Export MP4** immediately tells me something started, and never leaves me guessing.
- The burn-in run row is mounted **synchronously on the click** (before the async source resolve), so there is never a "dialog closed → Idle" window (CC-207.1).
- While an export is active the row exposes a real `role=progressbar` with `aria-valuenow` (0…100) and `aria-valuemax`, advancing with `job:progress` (CC-207.1).

**US-207.2 (#61 silent-failure / work-or-be-unavailable)** When burn-in cannot run or stalls, I see **what**, in coded copy, fast — never silence.
- A source that cannot be resolved surfaces a visible coded error and clears the row: `getSourceBlob` resolving `null` → `MEDIA_UNAVAILABLE`; `getSourceBlob` **throwing** (`NO_MEDIA_SOURCE` / `MEDIA_FETCH_FAILED`) → the coded failure is surfaced (the `void async` gets a `.catch`), never an unhandled rejection (CC-207.2).
- `exportService.start()` throwing synchronously (worker unavailable) surfaces a visible coded error (CC-207.3).
- **Stall watchdog:** no `job:progress`/terminal event within a bounded window → visible coded `EXPORT_STALLED` and the row clears (CC-207.4).
- Error copy is coded (`^[A-Z0-9_]+( · [A-Z0-9_]+)*$`, e.g. `MEDIA_FETCH_FAILED`, `ENCODER_UNSUPPORTED`) with human primary copy — **SECURITY-03**: no transcript/caption/audio-derived text in any toast, log, or test artifact.

**US-207.3 (#61 harness repro)** The real "Export MP4" click on a video project reaches a save prompt (File System Access) **or** a visible coded error — with the progressbar visible throughout — so the #61 silent-Idle path is provably closed (CC-207.5, the harness the UX review could not run).

## Functional Requirements

- **FR-207.1** `onBurnIn` mounts the run row **before** awaiting the source: set `exportRun` (jobId + snapshotVersion + processedSec 0 + totalSec) synchronously on click; the source resolve/`start()` run inside a `void (async () => { … })().catch(...)` that **always** lands either progress, a `export:result`→save, or a coded error, and a `.finally`/guard so a terminal failure always clears `exportRun` (no stuck row, no orphan). Dialog may still close on click (the row is the handoff).
- **FR-207.2** Run row renders `role=progressbar` + `aria-valuenow`/`aria-valuemax` (= the % from `processedSec/totalSec`), keeping the existing `data-testid="export-progress"` / `export-cancel` contract and the CC-202.6 flush-ack cancel behaviour.
- **FR-207.3** Coded honest failure for every branch: source-null → `MEDIA_UNAVAILABLE`; source-throw → its code (`NO_MEDIA_SOURCE`/`MEDIA_FETCH_FAILED`); `start()`-throw → `WORKER_UNAVAILABLE`-class; encoder-unsupported / audio guard → existing `ENCODER_UNSUPPORTED`; stall → `EXPORT_STALLED`. Surfacing uses the existing `export-toast` `role=status` pattern (unit-111/112 `toast-primary`/`toast-detail` shape, coded secondary). Surfacing latency from click ≤ 2 s for synchronous/`start()`-throw branches.
- **FR-207.4** A bounded stall watchdog (configurable in tests; default ≥ progress interval headroom) that surfaces `EXPORT_STALLED` only while a row is mounted and not cancelling, and is cleared on any terminal event / cancel / unmount (no spurious errors after success or cancel).
- **FR-207.5** The real-click L5 repro harness drives the actual dialog (`burnin-start`), grants the File System Access write permission so `saveBlob` reaches `showSaveFilePicker`, and asserts the row+progressbar appear and a save prompt OR a coded error surfaces — no silent-Idle path. Failure legs force the source-throw via a blocked/failing source route.
- **FR-207.6 (non-regression / frozen-adjacent)** Do NOT change: the burn-in worker/encoder (`src/workers/export.worker.ts`, `burn-in-pacing.ts`, `probe-frame.ts`), `engine/export/overlay.ts` (single-renderer import-graph test), `engine/export/{srt,vtt,json,tsv,cue-model}.ts`, `ExportDialog` gating model (`export-model.ts` capability gate), `e2e/export/burn-in.spec.ts` / `gating.spec.ts` / `sidecars.spec.ts` / `webkit-export.spec.ts` / `translate/burnin-rtl-golden.spec.ts` / `intent/styling-and-export.spec.ts` assertions. Capability gating stays honest (audio → no MP4 = CC-I3.5/CC-202.4; T3 → MP4 never offered = CC-I3.4). Any required edit to a frozen file → **BLOCKED** (ledger), do not edit.

## Technical Specification

- **L2 (vitest, `tests/unit/export/`):** drive `Workbench.onBurnIn` through a scripted `ExportWorkerPort` + a `getSourceBlob` stub that (a) resolves null, (b) resolves a Blob then the handle emits `job:progress`/`export:result`/`job:error`, (c) **rejects** with `NO_MEDIA_SOURCE` / `MEDIA_FETCH_FAILED`; assert synchronous row mount (progressbar present before the awaited source settles), `role=progressbar aria-valuenow` reflects `processedSec/totalSec`, each failure branch surfaces its coded `export-toast` and clears `exportRun`, and **a rejecting source never leaves the app silent** (the pre-fix RED case: rejection unobserved → no toast, row absent). Stall leg: fake timers, no progress event within the window → `EXPORT_STALLED` + row clears; progress event clears the watchdog; cancel/success clears it (no spurious). SECURITY-03: assertions reference only codes/counts/timecodes.
- **L5 (Playwright chromium, built bundle, real media):** extend/reuse `e2e/export/helpers/export-harness.ts` (`openExportProject`, `context.grantPermissions(['write-filesystem'])` / File System Access grant so `showSaveFilePicker` is satisfiable; `?ziptest=1` bridge where a deterministic source is needed). CC-207.5 real-click leg: open Export, set Resolution/FPS/Track, click `burnin-start`; assert `export-progress` + `role=progressbar` mount within ≤ 2 s of the click and `aria-valuenow` advances, then either a save prompt is reached (picker invoked) **or** a coded `export-toast` appears — never a silent Idle with no row. CC-207.2 failure leg: intercept the source-blob resolution to throw → assert the coded toast + row clears (not silence). Keep the happy-path MP4 assertion light here (byte/SSIM goldens stay frozen in `burn-in.spec.ts`); this unit proves the *surfacing*, not the encoder.
- **Fixtures:** reuse `fixtures/` video (TAXI/SPEECH_2MIN per the export harness) + `EXPORT_BLOCKS`; no network, no model download at test time.

## Completion Criteria

- [ ] **CC-207.1** (L2) Click → run row + `role=progressbar[aria-valuenow]` mount **synchronously**, before the source resolve settles; progress advances with `job:progress`. (RED today: row only mounts after `await getSourceBlob` + `start()`.)
- [ ] **CC-207.2** (L2) Source-null → `MEDIA_UNAVAILABLE`; source-**throw** (`NO_MEDIA_SOURCE`/`MEDIA_FETCH_FAILED`) → coded toast + row clears, never an unhandled rejection / silence. (RED today: no `.catch` → unobserved rejection, silent.)
- [ ] **CC-207.3** (L2) `exportService.start()` throws synchronously → visible coded error + row clears (no silence).
- [ ] **CC-207.4** (L2) Stall watchdog: no progress/terminal event in the window → `EXPORT_STALLED` + row clears; cleared on progress/success/cancel (no spurious post-terminal error).
- [ ] **CC-207.5** (L5 chromium) Real "Export MP4" click on a video project: progressbar mounts ≤ 2 s, then reaches a File System Access save prompt **or** a coded error — never silent Idle (the #61 repro the UX review could not run).
- [ ] **CC-207.6** (L2) Non-regression: sidecar Save path unchanged; `ExportDialog` capability gate unchanged (audio → no MP4; T3 → MP4 absent); `export-model.ts` gating legs green.
- [ ] **CC-207.7** `[MANUAL]` Reviewer kill-check mutations: (a) re-remove the `.catch` → CC-207.2 RED; (b) move the row-mount back after the `await` → CC-207.1 RED; (c) neuter the watchdog → CC-207.4 RED; (d) drop `role=progressbar` → CC-207.1 aria leg RED. Each mutation reddens exactly its leg; tree clean after. (Reviewer-performed; `docs/overnight-reports/unit-207.md` checklist.)
- [ ] **CC-207.8** `[MANUAL]` Owner eyeball (chromium): press Export MP4 on a video project → progress visibly starts immediately, completes to a saved MP4 or a legible coded error; cancel mid-run returns to a clean idle. Record browser+version+result in the unit report.

## Exit gate (`.agent/` `knowledge/conventions.md` § Exit gates)

All untagged CC-207.1–.6 proven by passing tests (`verify:unit --from-branch` exit 0); gates green: `lint` · `typecheck` · `spec-lint` · `test` (coverage thresholds) · `build && check-bundle` (initial JS ≤ 350 KB — this unit adds no first-party runtime weight beyond the existing Workbench path; document the delta) · `e2e/export --project=chromium` green (incl. the frozen `burn-in.spec.ts`) · `verify:unit`; qualification re-signed **ACCEPT both ways** (any `src/**` edit — including a `src/**.test.ts` — moves the contentHash; re-sign LAST, after all src edits land). SECURITY-03: zero transcript/caption/audio-derived strings in any new test/log.

## Out of scope / follow-ups (seeds)

- Bilingual / soft-subtitle MP4 tracks, WebM burn-in for T3 (intent seeds).
- Determinate ETA text ("~Ns left") beyond the % (polish).
- If the File System Access grant cannot be driven deterministically in headless chromium for a save, keep CC-207.5 to the "progressbar mounts + a save prompt is invoked (picker opened) OR coded error" assertion and note the picker-completion as `[MANUAL]` — do NOT fake a saved file.
