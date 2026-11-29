---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [styling-and-export/unit-204-pwa-offline, local-transcribe-engine/unit-03-model-manager]
workflow: default
mode: AHOTL
---

# unit-206-offline-model-availability — "Make available offline" completes with real progress; cached models transcribe offline (M4)

## Description

Closes #71 (blocker for J-08's offline-transcription leg). Measured 2026-11-27 (fresh
profiles, `context.setOffline(true)`): the shell boots offline correctly, but **no path
produced an offline transcription**:

1. **"Make available offline" hangs at `Downloading…` forever** (whisper-base 210.6 MB,
   5-min window): no %, no `role=progressbar`, no MB counter, no completion, no error;
   status bar still `cache empty`; storage estimate unchanged. The SAME model downloads in
   seconds via the Transcribe path — so the Offline-models panel path (`src/ui/pwa/
   OfflineModelsPanel.tsx`) is stuck or silently failing while the panel lies.
2. **"Offline ready" model fails offline with `ENGINE_INTERNAL`** within ~1 s, 0 rows, no
   message, popover stays open. Root cause must be found FIRST — top suspicion: the ASR
   worker fetches wasm/model assets through URLs the service worker never precaches / the
   offline gate blocks (wasm/worker offline fetch; cf. FR-204.2 denylist
   `/assets/`, `/wasm/` NEVER served by SW — if model/wasm bytes legitimately live behind
   a denylisted or unprecached route, that IS the bug class).
3. Uncached offline fast-fail (`NETWORK` in 1.3 s) is honest behavior but cryptic copy
   (#65 family — human copy + code secondary).
4. Contradictory state: panel says stored 156.9 MB while status says `cache empty` /
   `cache partial 1/5` (#60 owns the status bar — this unit makes the CACHE TRUTH
   queryable; unit-114 consumes it).

**[RULING — orchestrator, plan § M4]:** acceptance runs `context.setOffline(true)` legs
proving cached-model transcription COMPLETES (rows > 0, honest timing); every failure path
asserts VISIBLE feedback (no silent states), codes-only text (SECURITY-03). Model hosts:
downloads go only to `settings.yml operations.model_hosts` (tests never touch network —
local `.cache/models` + sanctioned offline harness patterns from `e2e/pwa/**`).

## User Stories

**US-206.1 (US-204.3)** I prepare for my trip: "Make available offline" shows honest
progress and completes.
- *Given* a cached-in-CI model row, "Make available offline" → visible `role=progressbar`
  with monotonic % (or MB) that moves, then the row lands `Stored` + storage estimate
  increases (bounded floors); *when* I Remove, state returns honestly.
- *Given* a second (larger) model cached from the local fixture route, same completion
  proof within a generous but finite window (whisper-tiny floor; base optional if CI time
  demands — record measured wall time either way).

**US-206.2 (US-204.2 / US-03.1)** A model I cached actually transcribes offline.
- *Given* whisper-tiny stored via the PANEL path, `context.setOffline(true)`, reload →
  Start → transcription COMPLETES with rows (floors), no `ENGINE_INTERNAL`;
- *Given* an uncached model offline → fast coded `NETWORK`-class failure with HUMAN copy +
  code in secondary line, popover closes or offers honest next action — never silent,
  never a hang.

## Functional Requirements

- **FR-206.1** Root-cause #1 first (measure, then fix): trace the panel's download path vs
  the Transcribe path (same `ModelManager`/cache APIs? `src/engine/model/manager.ts`,
  `src/engine/model/cache.ts`, worker vs main-thread fetcher; `src/app/ports.ts`
  `createProductionModelCache`/`isOfflineReady`/`modelSpecPresence`). Fix the stuck path;
  both paths must agree on presence (single source of truth — the #60 contradiction dies
  here: same query, same answer).
- **FR-206.2** Progress truth: the panel renders real manager progress events (monotonic
  %/bytes; no faked easing); states are `idle | downloading p% | stored | partial |
  failed CODE` with visible elements (`role=progressbar`, MB counter, code secondary).
- **FR-206.3** Root-cause #2 first: with devtools/network capture, identify exactly which
  request fails offline producing `ENGINE_INTERNAL` (worker import? wasm fetch?
  `modelSpecPresence` lying?). Fix so cached-model offline runs complete; if the fix
  requires SW route changes, respect FR-204.2 (denylist legs stay green) and keep
  precache budget (≤ 15 MiB — check current 4.90 MiB headroom; a 156.9 MB model CANNOT be
  precached — runtime cache-first with the model cache as the offline source is the honest
  architecture; document the decision).
- **FR-206.4** Failure copy: all offline/uncached failures surface human primary +
  `CODE` secondary (never content-bearing), status bar + popover both truthful.
- **FR-206.5** Frozen surfaces unchanged: FR-204.2 SW denylist legs, unit-204 installability,
  engine digests (`protocol.ts`/`model.ts` byte-identical), unit-06 model-manager suite,
  check-bundle + precache budget. Any required edit → BLOCKED (ledger).

## Technical Specification

L5 (chromium, built bundle, existing offline harness patterns `e2e/pwa/**` — SW
controlling, `context.setOffline(true)`, sanctioned local model-cache route; fresh profile
per leg): panel download progress + completion + storage estimate delta; cached-offline
transcription completes (rows floors, no ENGINE_INTERNAL, `job:done`); uncached-offline
fast-fail (coded, human copy, bounded time, popover behavior); status/panel cache-truth
agreement (same model: same MB figure within rounding, same stored state). L2:
OfflineModelsPanel state machine (fake progress events; monotonicity; failed-with-code).
L1: static digest attestation (lead-cite `CC-206.5`, unit-303/304 pattern + hermetic
frozen-base diff) pinning engine model-manager files + `e2e/pwa` FR-204.2 spec +
`src/app/ports.ts` cache section; positive anchor for the shared presence query.

## Completion Criteria

- [ ] **CC-206.1** "Make available offline" shows moving progress (`role=progressbar` +
  counter) and reaches `Stored`; Remove reverses honestly (L5 + L2)
- [ ] **CC-206.2** panel-cached whisper-tiny transcribes OFFLINE to completion (rows > 0,
  no ENGINE_INTERNAL) — root cause documented (L5)
- [ ] **CC-206.3** uncached offline → fast coded NETWORK-class failure, human copy +
  secondary code, never silent/hanging (L5)
- [ ] **CC-206.4** panel vs status/storage report ONE truth for cache state (L5)
- [ ] **CC-206.5** frozen: FR-204.2 denylist + installability + engine digests + unit-06
  suite + precache budget unchanged (L1/static + suite runs)

## Risks

- Offline worker/wasm fetch fix may need SW route additions → budget + FR-204.2 friction;
  document route table changes in report.
- CI time for real offline ASR leg: tiny only (base optional, wall time recorded).
- "Preview server CI seed-set" fake `Offline ready` (test furniture per #71) — legs must
  cache via the PANEL path in-test, never trust seeded state (non-vacuity).
- Download progress granularity: very fast local fetch may not render intermediate % —
  assert MOVEMENT-or-steps (>= 2 distinct values or monotonic to 100) not a fixed count.

## Boundaries

Owns: `src/ui/pwa/OfflineModelsPanel.tsx`, model-cache composition (`src/app/ports.ts`
cache factories), `src/engine/model/**` ONLY if a real defect is proven (digest legs on
protocol/model only; manager/cache are unit-06 suite territory — changes need proof +
separate commits), SW route table (`src/app/**`/worker config) within budget,
`e2e/offline/**` + unit additions. Doesn't own: status-bar semantics (unit-114),
Transcribe popover filtering (unit-114 [RULING]), engine protocol/model (frozen).

## Docs to consult

GitHub #71 (+ evidence J-08/J-08b); `knowledge/domain.md` offline invariants;
`e2e/pwa/**` harness patterns; `src/engine/model/manager.ts` + `cache.ts` headers;
settings.yml model_hosts; unit-204 spec (FR-204.2 denylist doctrine).
