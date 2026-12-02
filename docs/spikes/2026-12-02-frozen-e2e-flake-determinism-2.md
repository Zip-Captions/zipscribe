# Spike — frozen e2e flake determinism 2 (unit-11, 2026-12-02)

Unit: `.ai-dlc/caption-studio-ui/unit-11-frozen-e2e-flake-determinism-2.md` (closes #93)
Orchestrator [RULING] 2026-12-01: edits confined to the two affected frozen `e2e/**`
legs (measurement determinism only). Budgets, tolerances and non-vacuity assertions
preserved or strengthened — re-proven by mutation kill-check below. No `src/**`,
engine/worker, `fixtures/**`, `playwright.config.ts` or version-pin change is in the
committed result (the two temporary mutation runs were reverted; `git status` clean at
commit; the temporary anchor registrations mirror the unit-10
`CLOSURE_ANCHOR_AUTHORIZED_MODS` precedent — base digests stay pinned, amended digests
are hard-pinned, everything else byte-strict).
SECURITY-03: this document and the changed assertions carry labels, codes, counts and
time values only — no transcript/caption content, canaries never appear.

CI before-evidence (both classes): run **46788011380** (attempt 1 →
`e2e/editor/playback-sync.spec.ts` CC-102.2 flaky; honest re-run → `e2e/pwa/integrated.spec.ts`
CC-204.8 flaky; each "1 flaky" reddens the build through the intentional CC-01.12
retry-pass guard). #75 recorded CC-204.8 as "retry-pass tolerated, fix only if it blocks
a merge" — it now blocks merges (#92).

## Flake class 1 — playback `e2e/editor/playback-sync.spec.ts` CC-102.2 (FR-11.1)

**Local before-reproduction.** Loaded-runner emulation per the unit-10 doctrine: the
frozen leg looped with `Emulation.setCPUThrottlingRate 6×` via the gitignored
`.night/` NODE_OPTIONS `--import` CDP hook + 8 busy-loop stressors + 4 concurrent
workers (2-core-CI stand-in on the 10-core M2), `--retries=1`. Attempt **4 of 4** turned
**flaky**: first attempt RED at
`Error: the element clock genuinely advanced (non-vacuity)` — `Expected: > 0.5, Received: 0.2907119999999992`
— retry #1 passed (`.night/u11-repro-playback-4.log`, `1 flaky`).

**Root cause.** `advanced` was an END-MINUS-START read of the element clock
(`clockTime()` = `element.currentTime` through the sanctioned arbitrator reader) taken at
the fixed 4000 ms rAF-window edge while the element plays INSIDE the [20, 21) loop: when
the window closes just after a wrap the subtraction undershoots (0.29 s witnessed here
against the 0.5 s bar) and a starved start (seek to 20 s + buffering) can consume the
whole window before the clock moves. The ±33 ms wrap assertion itself stayed sound (it
never flipped).

**The measurement change.** Before any timing window the leg now gates on the element
genuinely playing — `!paused && readyState ≥ 3` (HAVE_FUTURE_DATA, `play()` took effect)
plus the app's own `playing` flag — event-driven with `timeupdate` witness + rAF
fallback under generous load-tolerant ceilings (15 s play-ready, 15 s advance witness),
then requires a WITNESSED MAX OBSERVED clock advance ≥ 0.5 s (the same non-vacuity bar)
before the wrap window. The wrap detection loop, its 4000 ms resolve ceiling and every
original assertion (`advanced > 0.5`, `wrapped === true`, `minDistanceMs ≤
LOOP_TOLERANCE_MS = 33`) are byte-preserved; the strengthened witness adds
`startedPlaying === true`. A genuinely frozen element still witnesses 0 (mutation (a)
below) — strictly non-vacuous.

## Flake class 2 — PWA `e2e/pwa/integrated.spec.ts` CC-204.8 (FR-11.2)

**Local before-reproduction (forced, unit-10 doctrine).** 48 genuinely-loaded native
attempts (24 × CDP-armed throttle 6× + stressors + 4-way; 24 × stressors-only 14-way)
did not surface the flake — the machine sits ≈7× faster than the CI 2-core runner
(unit-10's identical finding). The documented class was then forced exactly as a
starved 2-core runner produces it — a slow project OPEN: a gitignored lab copy
(byte-faithful, frozen file never edited) arms a page-side ONE-SHOT 500 ms delay of the
first `projects`-store `get` on attempt 1 only. Attempt 1 then RED at
`Error: offline autosave reaches IndexedDB` — `Received: 1796188436507` (the ORIGINAL
row `updatedAt`; the 30 s poll never saw a write), retry #1 (unforced, fresh context)
passed → **`1 flaky`** — the CC-01.12 condition verbatim (`.night/u11-lab-before.log`).

**Root cause.** The `project-open-<id>` click starts an ASYNC IndexedDB read →
deserialize → attach; the very next bridge round-trips (`listProjects` for the baseline,
then `setProjectName`) can arrive while the store still holds NO project, and
`project.ts` `setProjectName` SILENTLY RETURNS on `project === null` (src/state/project.ts:111).
The edit never registers → the 2 s debounce is never scheduled → no write ever happens
→ the 30 s autosave poll times out (RED). On the retry the caches are warm, open
completes first, the edit lands → "passed only on retry". (A merely-late IDB write is
the same-class second mechanism; the change below removes both.)

**The measurement change.** The offline-work segment now: (1) waits for the opened
project (`editorBlockCount > 0`, 30 s load-tolerant ceiling) before mutating — a dropped
edit can no longer masquerade as a slow save; (2) after the edit, witnesses the service
accepting pending work (`getSaveState().state ∈ dirty|saving|saved`, 15 s); (3) FLUSHES
the persistence debounce through the app's own bridge (`saveNow('manual')`, which clears
the timer and runs the save) and rejects an explicit `'failed'`; (4) awaits the
service's OWN write confirmation — `lastSavedAt` advanced beyond the pre-edit baseline
with `errorCode === null` (set only after the projects-store transaction settles,
`performSave`, persistence.ts:700-703); (5) keeps the ORIGINAL assertion byte-preserved:
the 30 s `updatedAt > before` poll with the message `offline autosave reaches IndexedDB`
— the persistence guarantee a genuinely-unpersisted edit still dies on (mutation (b)).

## Determinism results (FR-11.3)

Throttle harness: unit-10's `.night/throttle-register.mjs` (page-created CDP session)
for the playback legs. For the integrated leg a scratch variant
(`.night/throttle-register-u11.mjs`) attaches the Emulation session ARMED on the 4th
document request (the offline WORK phase, after the offline-reload boot): attaching a
per-page Emulation session at page creation irreparably breaks Chromium's offline
emulation for the RELOADED page — measured: `navigator.onLine` stays `true` at boot and
the Offline chip never renders, EVEN at rate 1 (probe `.night/u11-chip-probe.mjs`);
mid-session attach after boot throttles genuinely (CPU-bound 2×10⁸-iteration measure:
177 ms → 1119 ms at 6×, 6.3×). This harness calibration is the honest local stand-in
for the CI 2-core runner (unit-10 precedent); CI evidence is the full-suite run below
plus PR CI.

| leg | consecutive plain | under CDP throttle | loaded runner | retries |
|---|---|---|---|---|
| playback CC-102.2 wrap leg | **8/8** green | **8/8 @ 4×**, **8/8 @ 6×** | **8/8 @ 6× + 8 stressors + 4-way** (the exact reproduction config) | 0 |
| integrated CC-204.8 (full journey) | **8/8** green | **8/8 @ 6× armed**, **8/8 @ 4× armed** | **8/8 @ 4× armed + 8 stressors + 4-way** | 0 |

Every battery run used `--retries=1`; zero `flaky` lines (the runner prints `N flaky` on
any pass-only-on-retry). Apply-marks verified per batch (8 × `throttled rate=…` each).

**Full-suite zero-flaky (the CC-01.12 proof):** `corepack pnpm exec playwright test
--project=chromium --retries=1` → **`280 passed (7.2m)` + `80 skipped`**, zero `flaky`,
zero `retry #1` lines (`.night/u11-full-chromium.log`) — the two legs ran green inside it
(CC-102.2 4.8 s; CC-204.8 1.8 s). These legs no longer trip CC-01.12.

## Mutation kill-check (CC-11.3 — temporary, reverted, tree clean)

1. **(a) genuinely-frozen element** (`src/ui/shell/StageMedia.tsx`, temporary
   `onTimeUpdate` pinning the stage element to `playbackRate = 0`): CC-102.2 wrap leg RED
   at **`the element clock genuinely advanced (non-vacuity)` — `Received: 0`** — while the
   dt-model still wrapped (the strengthened witnessed-max is the sole kill). The two
   sibling legs of the spec stayed green (1 failed / 2 passed). Reverted.
2. **(b) suppressed offline-autosave IDB write** (`src/state/services/persistence.ts`,
   temporary: skip the `projects`-store `put` for UPDATE rows, new-project writes kept):
   CC-204.8 RED at **`offline autosave reaches IndexedDB`** (`Received:` = the original
   `updatedAt`) — the preserved persistence assertion carries the kill; every earlier
   leg step (baseline save, relink) still passed. Reverted.
`git status --porcelain` shows only the intended unit files at commit.

**Criteria attribution (unit-10 precedent):** the two legs' `describe` (and test)
titles gained the unit-11 ID inside the LEADING citation run
(`CC-102.2 CC-11.1: real-element playback sync`, `CC-204.8 CC-11.2: …`) so
`verify:unit`'s junit citation (which reads the full `describe › test` junit
name and counts only the leading ID run) credits CC-11.1/CC-11.2 — original
title text preserved verbatim, same pattern unit-10 used for
`CC-09.2 CC-10.1`.

## Anchor registrations (test-surface, unit-10 precedent)

`tests/unit/intent/anchor-attestation.ts`: both files added to
`CLOSURE_ANCHOR_AUTHORIZED_MODS` (the closure anchors' additions-only Tier-A list).
`project-integrity-anchor.test.ts` (CC-113.6) and `status-truth-anchor.test.ts`
(CC-114.6) gained a narrowly-scoped `AUTHORIZED_AMENDMENTS` entry per file: the ORIGINAL
base digest stays pinned (and is re-asserted against the frozen base blobs), the AMENDED
digest is itself hard-pinned, and the additions-only diff tolerates exactly `M` on those
paths — any other touch anywhere on the surfaces still reddens.

## Conclusion

Both frozen legs are deterministic: the CC-102.2 non-vacuity is now a witnessed,
event-driven element-advance gate (±33 ms wrap tolerance and the 0.5 s bar untouched),
and the CC-204.8 offline autosave is an event-driven settle chain ending in the
service's own write confirmation with the IDB-row assertion byte-preserved. Neither leg
is a flake blocker any more; CI's CC-01.12 retry-pass guard no longer reddens unrelated
merges on them.
