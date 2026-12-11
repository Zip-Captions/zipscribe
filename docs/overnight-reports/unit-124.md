# Unit report: unit-124-video-audible-playback

Status: complete — merged as develop `4ba8a7c` (PR #122, squash). No linked issue (the defect
was owner-reported during unit testing on the 4181 preview; owner defect issues #124–#128 cover
other findings).

## Completion criteria

| CC       | Level      | Tests                                                                                            | Result                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------- | ---------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CC-124.1 | L5         | `e2e/editor/video-audibility.spec.ts` (initial-attach audibility + source-swap degradation legs) | green on the CI runner — `verify:unit` credited ×2 passing tests (run `48812783387`, criteria-traceability step; artifact `.night/ci-reports-122/`). Local caveat: the full local chromium sweep reddens on the UNRELATED CC-110.4 `perf-1k-expand` (macOS-specific, #129 — deterministic here, 3.0 s green on CI, pure-develop baseline proves no branch regression), so local `verify:unit` e2e credit is zero-credited; CI owns the sweep per-PR. |
| CC-124.2 | `[MANUAL]` | —                                                                                                | Owner-confirmed 2026-12-11 on the 4181 preview (build `fb8d5bf`): the initial attach carries sound ("confirmed, proceed"). Browser+version not recorded (confirmation via owner test session chat). Never self-ticked. Source-swap silence is documented degradation, not a defect (D1).                                                                                                                                                             |

## Gates

lint ✓ · typecheck ✓ · format ✓ (all proven by CI run `48812783387` quality, 1h15m16s) ·
test ✓ (solo vitest green on the amended tree — the earlier 5 persistent solo CC-02.5
rejections were the qualification anti-fabrication correctly REJECTing the recorded hash against
the then-dirty tree; all resolved on the clean amended tree) · build+bundle ✓ (re-sign tree
`fb8d5bf`: contentHash `d798751206c0…`, qualify 8/8 RQ, `qualification-check` ACCEPT both ways
— with and without `public/samples`) · e2e ✓ on CI (full chromium phase green — step 18;
regression set 15/15 green solo locally: the 5 previously-red specs + video-audibility 2 +
frozen clocks/playback-sync 6) · criteria ✓ on CI (CC-124.1 ×2) · CI ✓.

## Deviations from spec

- **D1 — source-swap degradation (spec amended at `09e0bb5`, +14/−1: Risks clause + exit-gate
  regression legs)**: `createMediaElementSource` binds a media element to ONE AudioContext for
  the element's lifetime; on source swaps the video branch's synchronous `connectElement`
  re-bound the surviving element and threw `InvalidStateError` through the stage subscriber —
  an app crash (the 5 CI-failing specs of `2f384db`, reproduced RED locally 5/5, genuine
  regression from `d66d700`, NOT flake). The fix wraps the video-branch graph connect in
  try/catch and degrades to the element clock the router already owns (the audio path's
  `decide().catch` doctrine). Video stays silent across such swaps until a per-element
  persistent-graph unit lands; the initial attach (fresh boot — the owner-reported defect)
  binds once and is audible.
- **D2 — CI-caught regression round**: `d66d700` → `2f384db` CI failure diagnosed (stage-graph
  re-bind), fixed in `09e0bb5`, PR body amended with the failure/fix/evidence section, re-signed
  LAST per standing rule (`fb8d5bf`).

## Contract changes

none.

## Dependencies

none (beyond `settings.yml` approved set).

## Measurements

- contentHash `d798751206c0…` (`fb8d5bf` re-sign); qualify 8/8 RQ; `qualification-check`
  ACCEPT both ways (samples present/absent).
- Regression set 15/15 green solo (5 previously-failing specs + video-audibility 2 + frozen
  clocks/playback-sync 6).
- CI quality 1h15m16s; `verify:unit` CC-124.1 ×2 pass (artifact captured).
- Full local chromium sweep: 323 passed / 1 failed (#129, macOS-specific) / 80 skipped, 9.5 min.
- Local `verify:unit` zero-credit runs (×2) root-caused to #129 — not port races, not
  webServer timeouts (full repro isolated the single failing spec).

## Follow-ups

- **Per-element persistent audio graph unit**: restore video audio across source swaps (today:
  documented degradation — silent video after a swap until the graph unit lands).
- **#129** (filed 2026-12-11, `bug` + `test-reliability`): CC-110.4 `perf-1k-expand` times out
  deterministically on macOS (`blk_k501` never mounts); passes on the Linux CI runner in 3.0 s;
  relevant code byte-identical between the last CI-green run and develop. Blocks LOCAL
  `verify:unit` e2e credit only. Suspects: ResizeObserver delivery ordering / scroll behaviour /
  font-metric clamp heights vs the measure/re-measure path.
- Owner-reported defects **#124–#128** queued as fix units, owner priority: #127 (resize-handle
  inverted sign — smallest) first, then #126 (ruler labels), then the rest.
- Lesson recorded: serial heavy gates only — three concurrent heavy suites at load 23 produced
  self-inflicted flakes (12 vitest / ~30 e2e) that masked the one genuine failure.
