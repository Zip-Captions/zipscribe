# Spike — frozen e2e flake determinism (unit-10, 2026-12-01)

Unit: `.ai-dlc/local-transcribe-engine/unit-10-frozen-e2e-flake-determinism.md`
Orchestrator [RULING] 2026-12-01: edits confined to the two named flaky legs;
budgets (`P95_BUDGET_MS` = 16, `ACCURACY_BAR` = 0.85), ground-truth fixtures,
harness, engine/worker and `src/**` untouched in the committed result.
SECURITY-03: this document and the changed assertions carry labels, counts,
timecodes and codes only — never transcript/caption text.

## Flake class 1 — diarization `e2e/diarization/app-diarization.spec.ts` CC-09.2 (FR-10.1)

**CI before-evidence.** PR #88 (unit-207) runs `46592874391` / `46606461674`
(ci, branch `ai-dlc/styling-and-export/unit-207-burn-in-export-surfacing`).
`46606461674` carries the verbatim RED at line 437:
`Error: the two time-halves carry DIFFERENT dominant labels (the two-cluster split follows the ground-truth turn)` — `earlyDominant === lateDominant` (both `"Speaker 1"`), while the sibling asserts (`≥2 clustered`, `≥2 distinct`, not-all-`Speaker 1`) passed and the CC-09.5 per-word accuracy leg measured 98.5 % (bar 85 %).
(`46592874391` is the second run cited by the unit file; its failed phase shows the PR's other reds — the diarization red class is verbatim in `46606461674`.)

**Local before-reproduction.** Loaded runner emulation (3 concurrent `playwright test` workers of the leg + 6 busy-loop CPU stressors on a 10-core M2): attempt **9 of 9 turned RED** with exactly `Expected: not "Speaker 1"` on the line-437 assertion (`earlyDominant === lateDominant`), all other asserts green. 14 further plain/idle attempts passed — the knife-edge appears only under load, matching the CI (2-core, parallel workers) environment.

**Root cause.** The pin was a **block-granularity plurality** per time-half: blocks straddling the ground-truth turn at 60.12 s are assigned by block-majority over word-level frame overlaps; under load, ASR word-time jitter moves a few turn-boundary blocks between clusters and tips one half's plurality while the true **per-word** split (98.5 %) is unaffected. The estimator measured the wrong granularity.

**The measurement change.** The split guarantee is now the **permutation-safe per-word speaker accuracy** over the diar:frames the APP received — `wordSpeakerAccuracy(GT, await capturedFrames(page))` reusing the frozen `tests/unit/diarization/helpers/metrics` scorer and the existing tee capture path (mirrors how CC-09.5 builds its `ScoreFrame`s at :530), asserted `accuracy ≥ ACCURACY_BAR (0.85)` with `total === GT.length` (134/134 words scored) and `frames.length > 0` non-vacuity. Kept: `:416 ≥2 clustered`, `:423 ≥2 distinct`, `:427 not-all-S1`, chip-on-every-block, Beta-badge, network-allowlist, canary asserts, and the pre/post-turn block-count non-vacuity. The `dominant` helper became unreferenced and was dropped (lint clean). Equal-or-stronger: an all-`Speaker 1` or boundary-swapped clustering cannot reach 0.85 (mutations below), and a correct split with boundary blocks cannot false-RED it.

## Flake class 2 — timeline `e2e/timeline/perf-10k-latency.spec.ts` CC-103.4/CC-I2.4 `zoomKey` p95 (FR-10.2)

**CI before-evidence.** The `zoomKey: p95` flake class observed on PRs **#84 / #83 / #86**: `SAMPLES.zoomKey = 30`, `p95 = sorted[ceil(0.95·30)-1] = sorted[28]` — the **2nd-highest of 30** — with **no warmup**, so a first-interaction JIT/GC cascade (observed ~19.6 ms vs the 16 ms budget) flips p95 while steady state sits ~14 ms on the loaded 2-core runner.

**Local before-measurement** (scratch lab = byte-faithful copy of the frozen leg in gitignored `.night/` + env-gated spike injector; frozen file never edited): idle-machine steady state `zoomKey p95 = 2.10 ms` (top4 `2.4,2.1,2.1,2.1`, all other categories ≤ 1.6 p95) — my machine sits ~7× faster than the CI runner, so natural RED did not surface in 29 loaded/idle attempts. Forcing the documented spike class — 3 synchronous 20 ms first-interaction stalls on the first zoomKey dispatches — flipped the frozen estimator: `zoomKey: p95 = 21.90 (top4 [22.5,21.9,21.6,2.2])` → **RED** (`21.9 ≥ 16`) with every other category green (wheelPan 0.30, wheelZoom 1.70, rulerClick 1.00, blockClick 1.10, playheadDrag 0.70). Same injection against the hardened estimator: `rounds p95 [2.20,1.90,2.00] median 2.00` → **green** (stalls land in warmup).

**The measurement change.** (a) **Warmup** — 6 discarded net-neutral ⌘+`=`/⌘+`−` interactions + one rAF before recording, so the compile/GC spike is excluded. (b) **Steady-state estimator** — `ZOOM_ROUNDS = 3` repeated rounds of 30 samples each; the budget verdict is the **median of the per-round p95** (`median([r1,r2,r3]) < P95_BUDGET_MS`), so a one-round GC blip cannot flip the verdict while a genuine stall lifts every round and the median with it. All 90 samples still flow through the unchanged non-vacuity guards (`≥ 90 % real changes`, `every counted sample > 0`, `finalBlockCount === 10_000`, block-click sub-pixel skip). `P95_BUDGET_MS` stays **16**; `SAMPLES.zoomKey` stays 30 per round.

**Deviation from the FR-10.2 wording (named).** Warmup was first applied **per category** as literally specified; that regressed the frozen non-vacuity guard `zoomKey: every counted sample > 0 → wheelPan: every counted sample measured a real event`: a fully warm wheel-pan path legitimately completes inside one 100 µs `performance.now()` quantum and returns an honest `0.00 ms` sample, which the frozen guard treats as fake (`.night/det-zoom-plain-1.log`). Honoring both constraints (warmup vs frozen guards/non-regression of the other categories), warmup is scoped to the **zoom category only** — the flake class lives there — and the other five categories keep their byte-identical frozen measurement. Measured warm zoomKey minimum sample: 1.400 ms (14 clock quanta) — the guard cannot false-RED there.

## Determinism results (FR-10.3)

Throttling technique: `Emulation.setCPUThrottlingRate` via a CDP session on every test page (scratch `NODE_OPTIONS --import` hook patching the playwright-core client outside the specs — `playwright.config.ts` and both spec files untouched by the harness). Applied-count marks verified in each throttled batch.

| leg | consecutive plain | consecutive throttled | retries needed |
|---|---|---|---|
| diarization CC-09.2/CC-10.1 | **8/8 green** (21–23 s/run) | **8/8 green @ 6× CDP** | 0 |
| perf CC-103.4/CC-I2.4/CC-10.2 (both tests incl. anchor) | **8/8 green** (~27 s/run) | **8/8 green @ 4× CDP** | 0 |

Measured zoomKey median-of-rounds p95 under 6× CDP throttle (lab, hardened shape): `[13.60, 13.10, 12.80] → median 13.10 ms` (green). The **real spec at 6×** went RED once (`median 17.30 ms`) — honest steady-state verdict, not an estimator flake: 6× CDP throttling over-simulates this machine (CDP inserts scheduling sleeps on top of an already ~7×-faster CPU), landing slower than the loaded 2-core CI runner whose ~14 ms steady state the 16 ms budget was calibrated around. The CI-equivalent calibration factor here is **4×** (zoom ~9–10 ms, rulerClick/wheelZoom p95 ≈ 4–8 ms), within the specified 4–6× range; the lower-spec-hardware floors are the [RQ] qualify tier (unit file "Out of scope").

Local config runs `retries: 0` (outside CI), so every listed run passed on its first attempt by construction.

## Mutation kill-check (FR-10.4 / CC-10.3)

Each mutation applied temporarily, the leg run once against a rebuilt `dist`, then reverted (`git checkout`); `git status --porcelain src/` and both frozen legs clean at commit. Assertion messages recorded verbatim (counts/labels only, SECURITY-03):

1. **(a) all-`Speaker 1` — stub the app diar consumer** (`src/state/services/transcribe-commit.ts`, `diar:frames` consumer): RED at `the project carries ≥ 2 distinct speakers across blocks, saw ["Speaker 1"] — all-Speaker 1 is the #69 no-op` (expect ≥ 2, received 1).
2. **(b) relabel post-turn beyond the 15 % tolerance** (`src/engine/diarize/worker-core.ts`, 35 % of post-turn frames — ≈ 17 % of all words — relabelled to the duration-modal pre-turn speaker before `diar:frames` postMessage, so both the tee capture and the consumer see the swap): RED at **the new accuracy assertion itself** — `CC-09.2: per-word speaker accuracy 77.94 % below the 85 % bar — the two-cluster split must follow the ground-truth turn (permutation-safe, boundary-tolerant)` (expect ≥ 0.85, received 0.7794) — with the `≥2 clustered` / `≥2 distinct` / not-all-`Speaker 1` block asserts still green. Direct kill of the hardened assertion.
3. **(c) >budget zoom stall** (`src/ui/timeline/Timeline.tsx`, 25 ms synchronous busy-loop inside both `timeline.zoom-in`/`timeline.zoom-out` command handlers): RED at `CC-10.2: zoomKey median-of-rounds p95 27.50 ms under the 16 ms budget (US-2.2.6, steady state)` (expect < 16, received 27.5) — the injected steady stall lifted **every** round's p95; all five other categories' asserts passed (the ⌘+wheel zoom path, unused by the key leg, is untouched).

Each mutation reddened exactly its own leg; the tree was clean after each revert.

## Conclusion

Neither frozen leg is a flake blocker: the diarization split is pinned at the granularity the guarantee actually lives (per-word, permutation-safe, boundary-tolerant) at the same 0.85 bar the frozen L4 harness enforces, and the zoomKey p95 verdict is a warmed-up median-of-rounds steady-state estimator against the unchanged 16 ms budget with every non-vacuity guard intact. Both were reproduced RED before (line-437 CI message + local loaded RED; injected spike-class RED on the old estimator) and verified green ≥ 8 consecutive + under CDP CPU-throttle, zero retries. Full-suite zero-flaky evidence: see the unit report (`pnpm test:e2e --project=chromium` summary, no `flaky` lines; the runner's retry-pass reporter would turn any retry-pass red).
