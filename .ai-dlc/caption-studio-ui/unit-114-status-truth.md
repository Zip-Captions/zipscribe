---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [caption-studio-ui/unit-102-editor-core-playback, styling-and-export/unit-206-offline-model-availability]
workflow: default
mode: AHOTL
---

# unit-114-status-truth — truthful status bar, announced completion, surfaced boot/worker failures, stale-chunk self-heal (M4)

## Description

Closes #60 (+ surfaces the status-bar half of #50 — #50 stays open for its other halves).
Measured (J-01, whisper-base CPU tier): status bar shows `Idle · transcribing`
simultaneously; the % is **not job progress** — starts 98 % with 1/20 rows, moves
backwards (98→91, 100→99 repeatedly); **completion never announced** — final state reads
`100% · no model · CPU · cache empty` right after a 211 MB model download; no
`role=progressbar` ever; save indicator flaps `unsaved changes`/`saved` every 1–3 s
(it is the polite live region — AT spam); status contradicts the Offline-models panel
(#60 vs #71; unit-206 supplies the single cache-truth query).

From #50's surfacing family this unit owns: worker/boot failures must surface **within
2 s with codes** (currently silent or generic), and stale-chunk recovery: SW/version
mismatch → self-heal path `unregister + reload prompt` (never a half-loaded zombie app).

**[RULING — orchestrator, plan § M4]:** Phantom model rows (cactus/sherpa from #50-A):
**remove from the Transcribe popover** until adapters exist — `MODEL_REGISTRY` rows may
stay; `src/ui/shell/TranscribePopover.tsx` filters to implemented engines. Registry rows
are frozen-adjacent (unit-304-era) — filter at the popover, not the registry.

## User Stories

**US-114.1 (J-11.3 / US-108.1)** The status bar tells me the truth while I transcribe.
- `Idle` never co-occurs with `transcribing`; during a job the % is MONOTONIC non-
  decreasing and job-derived (derived from committed blocks/frontier vs total, or
  manager-progress phases — never the audio-clock artifact measured); during model
  download the bar distinguishes `downloading p%` from `transcribing`; on completion an
  explicit announced state (`role=status`/live region: coded-completion text, no
  transcript content) — and cache state reads truthfully post-download (consumes unit-206
  single-source query; `no model · cache empty` after a completed download is a FAILURE).
- `role=progressbar` exists while progress is active, `aria-valuenow` = the % (asserted).
- Save indicator stops flapping: debounced/hysteresis so the polite live region isn't
  spammed (transition count floor during a real job).

**US-114.2 (#50 surfacing)** When something is broken I can see WHAT, fast.
- Worker boot failure (force via harness — e.g. worker import blocked) → status shows a
  coded failure (`WORKER_BOOT …`-class) within 2 s of Start; popover/Start affordance
  reflects honest capability; never silent.
- Stale-chunk scenario (SW serving outdated chunk for a changed asset — harness: alter
  route response once) → app surfaces the self-heal affordance: unregister SW + reload
  prompt (user-confirmed reload — no surprise reloads), and recovers.

**US-114.3 (#50-A ruling)** The Transcribe popover lists only engines with real adapters —
no phantom cactus/sherpa rows; registry unchanged (digest leg).

## Functional Requirements

- **FR-114.1** Progress semantics: one derivation, job-truthful (phase machine:
  `idle | downloading-model p% | warming p% | transcribing p% | completed | failed CODE`);
  monotonic within a phase; completion is a terminal state until next action; status text
  and aria aligned.
- **FR-114.2** Cache truth via unit-206's single-source query (one call, one answer) —
  contradiction legs pinned.
- **FR-114.3** Live-region hygiene: save indicator hysteresis (e.g. min-dwell or trailing
  debounce ≥ 1.5 s) — AT spam floor asserted (≤ N transitions per 10 s during a job).
- **FR-114.4** Failure surfacing ≤ 2 s (measured from Start) for worker/boot failures,
  codes-only copy (SECURITY-03), consistent toast/live-region pattern (unit-111/112
  `toast-primary`/`toast-detail` shape).
- **FR-114.5** Stale-chunk self-heal: detect (chunk load failure / SW version mismatch
  hook that already exists in `src/ui/pwa/register.ts` — find it), present
  `unregister + reload` prompt, act on confirmation; reload lands working.
- **FR-114.6** Popover filters to implemented engines (phantom rows gone; real rows +
  sizes agree with the panel — same query as FR-114.2).
- **FR-114.7** Frozen: unit-102 playback suite, status-bar existing aria contracts where
  compatible, engine digests, MODEL_REGISTRY digest, `e2e/pwa` suites, unit-304 popover
  label legs (#63 friendly labels — the filtering must not regress them). Any required
  edit → BLOCKED (ledger).

## Technical Specification

L5 (chromium, built bundle, real ASR whisper-tiny for job legs; blocked-route harness for
failure legs; offline harness patterns where needed): monotonic-% sampler during a real
job (collect status-bar text every ~300 ms; assert never-decreasing sequence + no
Idle+transcribing co-occurrence + progressbar aria-valuenow + terminal completion state);
post-download cache truth leg (not `cache empty`); worker-boot-failure leg (block worker
URL → coded status ≤ 2 s from Start, measured in the leg); stale-chunk leg (route
intercept once → prompt appears → confirm → working app); popover phantom-absence +
size-agreement legs. L2: status reducer pure-logic legs (phase machine monotonicity,
completion terminal, co-occurrence impossibility, save-indicator hysteresis with fake
timers); popover filter leg (registry stub with phantom + real row). L1: static
attestation (lead-cite `CC-114.7`): MODEL_REGISTRY + engine digests + register.ts +
`e2e/pwa` specs unchanged; additions-only vs branch base.

## Completion Criteria

- [ ] **CC-114.1** sampled real job: monotonic % + no Idle/transcribing co-occurrence +
  progressbar aria + explicit announced completion + truthful post-download cache (L5+L2)
- [ ] **CC-114.2** save-indicator live-region spam floor during a job (L5+L2 hysteresis)
- [ ] **CC-114.3** worker/boot failure → coded status within 2 s (measured) (L5)
- [ ] **CC-114.4** stale-chunk → unregister+reload prompt → working reload (L5)
- [ ] **CC-114.5** popover: no phantom engines, sizes agree with panel single-source truth (L2+L5)
- [ ] **CC-114.6** frozen attestation green (registry/engine digests, pwa suites, unit-102,
  unit-304 popover labels) (L1/static)

## Risks

- Monotonic % under a progress source that legitimately re-enters phases (download→warm→
  transcribe): monotonicity is WITHIN phase; phase transitions carry the reset explicitly
  (assert the phase label changes at the boundary — prevents faking via clamping).
- 2 s failure-surfacing floor on loaded CI: measure from Start click; generous route
  block; if legitimately 2.1 s on CI, do NOT loosen the spec floor — report measured
  value and make the leg assert the measured contract (spec floor stays).
- Live-region hysteresis could violate frozen save-state legs (unit-106 CC "saved"
  indicator semantics) — hysteresis is display-side; persistence truth unchanged.
- Stale-chunk harness interacts with FR-204.2 denylist legs — scoped route intercept,
  fresh profile.

## Boundaries

Owns: status bar component (`src/ui/shell/**` StatusBar/Workbench section), Transcribe
popover filtering, `src/ui/pwa/register.ts` self-heal wiring (prompt UI addition),
`src/state/jobs.ts` progress derivation (additive phase machine; frozen job event shapes
stay), `e2e/status/**` + unit additions. Doesn't own: MODEL_REGISTRY rows, engine,
OfflineModelsPanel internals (unit-206), ExportDialog, persistence semantics.

## Docs to consult

GitHub #60 (+ J-01 measurements table) and #50 (surfacing + #50-A); plan § M4 [RULING];
`knowledge/design.md` § status/live regions; `src/ui/pwa/register.ts`; unit-111/112
toast/live-region shapes; conventions § Testing strategy.
