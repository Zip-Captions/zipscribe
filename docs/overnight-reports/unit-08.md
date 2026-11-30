# Unit report: unit-08-align-to-audio (M5 silent features — #68)

Status: complete (PR #86). Orchestrator; test-author → builder → reviewer(×) → CI.
Branch `ai-dlc/local-transcribe-engine/unit-08-align-to-audio`. Closes #68.

## Completion criteria (`verify:unit --from-branch`, exit 0 — "all untagged criteria of unit-08-align-to-audio.md covered (7 total)")

| ID      | tag        | tests                                             | result                                                                                                                                |
| ------- | ---------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| CC-08.1 | untagged   | 1 (L5 real-worker e2e)                            | pass — toolbar Align → matched words `estimated→aligned`, aligned 235/280 (ratio 0.84 > 0), text + cue count unchanged, one undo step |
| CC-08.2 | untagged   | 1 (L5)                                            | pass — clean cache → Transcribe download-confirm + progress, no instant fail, completes                                               |
| CC-08.3 | untagged   | 5 (L2 + L5 load-failure + model-unsupported legs) | pass — human "Align failed" primary + secondary code line; status bar carries no raw engine code for align kind                       |
| CC-08.4 | untagged   | 8 (L2/L1 model resolution)                        | pass — T1/T2/T3 resolve worker-loadable; non-whisper default never reaches the whisper-only loader                                    |
| CC-08.5 | untagged   | 1 (L5)                                            | pass — app-path align MAE 1636 ms ≤ 1.5× direct-ASR 1666 ms (env 2499) and ≤ 1.5× spike 1619.9 ms (env 2430)                          |
| CC-08.6 | untagged   | 1 (L5 regression pin)                             | pass — failed align applies nothing (no undo, zero aligned, text invariant)                                                           |
| CC-08.7 | `[MANUAL]` | —                                                 | outside PR pipeline (mutation-truth, verified in review — see checklist)                                                              |

### `[MANUAL]` checklist — CC-08.7 mutation-truth (kill-checks)

Performed by the independent reviewer subagent (round 1, detached worktree `.night/review-pr86-r1` @ b5dcd96, 2026-11-29); all mutations reverted, tree verified clean.

| Mutation                                                          | Reddened                               | Result                     |
| ----------------------------------------------------------------- | -------------------------------------- | -------------------------- |
| Status path re-appends raw `error.code` for the align kind        | CC-08.3 legs                           | RED (raw-code leak caught) |
| `resolveAlignModel` forced to `defaultModelForTier` (non-whisper) | CC-08.4 legs (T2/T3)                   | RED (phantom model caught) |
| Remove the `captions-align-apply` dispatch on the done transition | CC-08.1 (aligned count / undo / toast) | RED (aligned 0/280)        |

## Gates

lint ✓ · typecheck ✓ · spec-lint ✓ · `pnpm test` **305 files / 2281 passed** (frozen `CC-I1.8` engine-coverage-gate self-healed green) · `e2e/transcript` chromium **6/6 ×2 consecutive** + frozen `e2e/captions/align-mae.spec.ts` green · `build && check-bundle` **176.9 KB gzip / 350 KB** (precache 4.91 / 15 MiB, largest 0.85) · `verify:unit --from-branch` exit 0 (all untagged CC-08.x credited) · qualification re-signed (`chore(qualification)` commit; `qualification-check` ACCEPT both with and without `public/samples`).

## Deviations from spec

- **Corpus re-pin (orchestrator ruling, CC-07.3 / CC-113 precedent, NOT a threshold loosen).** Spec originally pinned the app e2e to `speech-2min.mp4` + `en-clean-ref.srt`; builder measured that clip is the **sine-formant determinism** fixture (whisper hears `(electronic music)…`, LCS(ASR,SRT)=0 → `alignedRatio>0` / MAE unreachable). Re-pinned the e2e to the ASR-intelligible real-speech corpus the frozen `align-mae.spec.ts` already proves aligns: `senate-veterans-2min.mp4` + `senate-veterans-2min-blocked.vtt` + ground-truth + spike row `A-tiny-wasm-senate-veterans` (1619.9 ms), with the 1.5× envelope and non-vacuity intact. `speech-2min.mp4` stays the determinism fixture elsewhere (untouched).
- **CC-08.7 tagged `[MANUAL]`.** Declared a mutation-truth/kill-check, which is reviewer/adversary verification (documented above), not a shipped test; `[MANUAL]` excludes it from the automated-coverage gate per `verify-criteria.ts:325`. Reviewer executed all three mutations.

## Contract changes

none (engine `model.ts` / `protocol.ts` / `captions/align.ts` byte-identical; `MODEL_REGISTRY` / `DIAR_MODEL_REGISTRY` / `register.ts` untouched).

## Dependencies

none (no new deps; route (a) — worker-loadable model resolution — chosen; no worker engine dispatch added).

## Measurements

- Align (app path, `senate-veterans-2min`, whisper-tiny T2 wasm): aligned 235 / 280 tokens (ratio 0.84); word-timing MAE 1636 ms vs direct-ASR same-run 1666 ms (1.5× envelope 2499) and spike baseline 1619.9 ms (1.5× envelope 2430).
- Bundle: initial JS 176.9 KB gzip / 350 KB budget.

## Follow-ups (seeds)

- **Selectable-but-unloadable non-whisper ASR rows on the Start path** (worker engine dispatch for sherpa/cactus, or gate the picker rows to worker-loadable engines). This unit fixed the align surface only; the same root reaches Start (#50 trigger-A adjacent). Recorded in spec Risks/Boundaries.
- The `transcribe_commit` `'transcribed'` captionOrigin distinction (unit-108 seed) — untouched here.
- #68's sibling silent features: "no speech detected" (0-segment) on **#50** req 4; diarization activation on **unit-09**; burn-in export visibility on **styling-and-export/unit-207**.
