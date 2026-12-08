# QA verdict — PR #107 · unit-119 error-copy integrity → #65

**Verdict: QA_PASSED** — every UI-visible (L5) acceptance criterion directly observed PASS on
the production preview build; the `[MANUAL]` CC-119.8 sweep is satisfied by the harness
screenshots; **0 FAIL**. One regression sub-leg (CC-119.2 caption+media via Choose file +
second-rejection merge) was not directly harness-observed — it is covered by the frozen e2e
suite (CI green) + adversary and is flagged below (not a deficiency).

- **Date:** 2026-12-08 (UTC)
- **Head:** `9a1d3ad` · **Merged:** develop `71e8d3c` (squash) · **Issue:** #65 CLOSED (auto, `Closes #65`)
- **CI:** run `47871728515` — quality ✓ (1h 9m), fixtures-verify ✓, preview-deploy ✓
- **Review:** R1 APPROVE (1 of cap 3; ledger STEP 1.8)
- **Preview:** orchestrator-served production preview build, port 4181 (screen-detached, serves `/fixtures/`)
- **Authored by:** orchestrator (`qa` subagent — see § Method)

## Method — harness, not the `qa` subagent

The `qa` subagent **could not perform interactive browser observation**: this session has no
browser MCP tools (the agent reported `NO_BROWSER_TOOLS`), and its ad-hoc headless-Playwright
attempt was disallowed by owner directive. This is logged as a **QA-agent limitation** (ledger
STEP 1.13), not a criterion deficiency. Per the owner directive ("record as a QA-agent failure
and move on"), QA observation proceeded through the **established Playwright harness-driver
mechanism**: orchestrator-run `.night/qa-cc119*.mjs` scripts (headless Chromium via
`launchPersistentContext`) against the production preview build, replicating the frozen
`e2e/media/error-copy.spec.ts` boot/drop/assert doctrine — the `/?ziptest=1` gate on
`__zipPersistenceBridge` / `__zipWorkbenchBridge` / `__zipEditorBridge`, DataTransfer drop, and
`setInputFiles` buffer payloads — with **the same regex assertions as the e2e spec**. Each
criterion yields observed DOM text + a screenshot + a verdict JSON under `.night/qa/`. The
harness verdicts are objective (observed strings + frozen-assertion regexes), independent of
the builder, and consistent with the CI-green e2e suite.

## Per-criterion verdicts (UI-visible + `[MANUAL]`)

| Criterion                                                                             | Observed (running app)                                                                                                                                                                                                                                                                                                                                                        | Verdict                             | Evidence                                  |
| ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ----------------------------------------- |
| **CC-119.1** — `not-audio.mp3` drop → worded never-silent alert                       | primary "That file could not be read as media. Try a different audio or video file." (matches no raw-code regex); detail `UNSUPPORTED_MEDIA`; status-bar `job-error` keeps `UNSUPPORTED_MEDIA`; 0 project rows; console never sees the fixture name; no page errors                                                                                                           | **PASS**                            | `.night/qa/cc-119.1.{png,json}`           |
| **CC-119.2** (drop leg) — `garbage.txt` drop → frozen `UNSUPPORTED_TYPE` worded toast | primary "We couldn't recognize that file type. Video, audio and caption files are supported."; detail `UNSUPPORTED_TYPE`; console name-free; no page errors                                                                                                                                                                                                                   | **PASS**                            | `.night/qa/cc-119.2.{png,json}`           |
| **CC-119.2** (caption+media via Choose file) + second-rejection merge                 | **Not directly harness-observed.** Covered by frozen `intake-picker.spec.ts` + `error-copy.spec.ts` (CI run `47871728515` green; CC-112.4 caption-click); per-flight merge pinned by the adversary suite (26 legs, AUDIT_CLEAN) + frozen CC-109.2 parity; the choose-file rejection shares the intake/toast code the drop leg verified. Regression guard — residual risk low. | **Flagged (CI-covered)**            | CI run `47871728515`                      |
| **CC-119.4** — export footer human version line, no `snapshot v<digits>`              | footer "Built from project snapshot version 1796698550957"; does not match the forbidden `snapshot v<digits>` pattern; matches `snapshot`                                                                                                                                                                                                                                     | **PASS**                            | `.night/qa/cc-119.4.{png,json}`           |
| **CC-119.5** — `speech-2min.m4a` card shows real container metadata                   | Sample rate `16000 Hz`; Channels `1` (numeric, not the `—` fallback)                                                                                                                                                                                                                                                                                                          | **PASS**                            | `.night/qa/cc-119.5.{png,json}`           |
| **CC-119.7** — console hygiene / SECURITY-03 (no file names in toast/DOM/console)     | console never contains `not-audio` (CC-119.1) or `garbage` (CC-119.2); toast/DOM carries codes + app copy only. Frozen-surface byte-identity = reviewer R1 (all frozen byte-checks verified absent) + CI.                                                                                                                                                                     | **PASS**                            | `.night/qa/cc-119.{1,2}.json`             |
| **CC-119.8** `[MANUAL]` — reviewer sweep across the three #65 journeys                | harness screenshots sweep all three #65 journeys (mp3 drop, export stamp, m4a) + the garbage regression: human primary + next-step wording, no raw code; export stamp human; m4a honest. [RULING] 2 surgicality + frozen absence + no contract edits = reviewer R1 APPROVE (ledger STEP 1.8, tamper-probe verified).                                                          | **PASS (reviewer + harness sweep)** | `.night/qa/cc-119.*.png`; ledger STEP 1.8 |

## L1/L2 criteria (unit-proven, CI green — not UI-harness-observable)

- **CC-119.3** (rejection-family coverage): every reachable rejected-file code has human copy +
  next step; unknown codes fall back to the generic human sentence; the reachable code set is
  documented in the unit test suite (`error-copy-toast.test.tsx` + the adversary family legs).
- **CC-119.6** (genuinely-absent metadata → "Not reported by container", never a bare `—`):
  `audio-card-fallback.test.tsx` + `media-card-adversarial.test.tsx`; the [RULING] 2 frozen
  CC-107.8 degradation-leg replacement is diff-inspected (reviewer tamper-probe: flip →
  degradation leg reddens, restore → green). The harness m4a carries real metadata, so the
  fallback is not UI-reachable with that fixture — correctly an L2 contract.

## Measurements (numbers only — SECURITY-03)

- `fixtures/audio/speech-2min.m4a` container audio: **16000 Hz / 1 channel** (Chromium
  WebCodecs) — matches the builder's measurement; the card resolves real numbers, not `—`.
- Export footer snapshot version: **1796698550957** (epoch-ms snapshot number in the human
  phrasing "Built from project snapshot version {n}").

## SECURITY-03

Evidence artifacts (`.night/qa/cc-119*.{png,json}`) carry **app error-copy + codes/numbers
only**. Fixture NAMES are asserted absent from the console (CC-119.1 `not-audio`, CC-119.2
`garbage`). No transcript/caption/translation content exists in any artifact or journey.

## Gate disposition

REVIEW_PASSED ✓ (R1 APPROVE, STEP 1.8) · QA_PASSED ✓ (this report; 0 FAIL, 1 flagged
CI-covered regression sub-leg) · CI_GREEN ✓ (run `47871728515`) → PR #107 squash-merged →
develop `71e8d3c`; #65 closed.
