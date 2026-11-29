# Unit report: unit-113-project-integrity (PR #80)

Status: complete (pending CI + merge) — M3, closes #57 #58 #59 #70.

## Completion criteria (verify:unit --from-branch)

| ID       | level · proof                                                                                                                                                                                                                                                              | result |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| CC-113.1 | L5 `e2e/persistence/reload-restores.spec.ts` — reload lands in last-open project: name, 59-cue content-height round-trip (±20 px) + window ≥15 rows, edit provenance, row-6 selection, playhead text, wheel-scrolled ≥40 px restored ±2 px (`panelState.transcriptScroll`) | pass   |
| CC-113.2 | L5 — reopen is never silently blank: own-media (OPFS auto-attach) OR wired relink prompt (both branches; reviewer forced bytes-gone branch to prove the guard)                                                                                                             | pass   |
| CC-113.3 | L5+L2 — New project: header honest, empty-state asset card, intake controls mounted, drop binds to current project                                                                                                                                                         | pass   |
| CC-113.4 | L5 — per-project stage isolation both directions (own duration/dimensions, never sibling fingerprint)                                                                                                                                                                      | pass   |
| CC-113.5 | L5 (real whisper-tiny, 9.6 s warm) + L2 — mid-ASR reload keeps streamed rows; `interrupted-transcription` count-only banner + resume affordance                                                                                                                            | pass   |
| CC-113.6 | L1 static — engine digests + persistence contract suite + intake/playback suites unchanged; additions-only vs bc9f4d3                                                                                                                                                      | pass   |

## #59 repro verdict (recorded per [RULING])

**Non-repro** — the cross-project media bleed did NOT reproduce standalone pre-fix: it was
masked by #58 (the post-New drop never became a sibling project; both matrix directions
red at the seed preconditions). Post-#58-fix, the reviewer re-ran A→New→drop(m4a)→A and
B→New→A→B: **no bleed**. Isolation legs are load-bearing: mutating per-project blob keying
back to session-last reddens the A→New→B→A leg ("video 0×0 wearing a sibling's media").

## Scroll-floor ruling (orchestrator, 2026-11-28)

CC-113.1's original `scrollTop > 0` floor was physically unreachable at fixture scale
(builder measurements: 12 clamped rows = 259 px content in a 471 px box → scrollable range
deterministically 0 px; pre-reload 24–25 px existed only under transient chrome). Test-
author amendment (commit 412b65e) ORCHESTRATOR-APPROVED as strictly strengthening: 59-cue
`senate-veterans-2min.srt`, fonts-ready + content ≥ 59×18 px + scrollable margin ≥ 60 px
preconditions, quiescent offsets (unit-110 F1 pattern), trusted `mouse.wheel` ≥ 40 px,
post-reload `> 0` AND ±2 px of recorded offset, rows floor via content-height round-trip.
Reviewer proven: no-op scroll restore reddens the leg at the `>0` assertion; swapping back
to the 12-cue fixture fails loudly at the content precondition — the content-fit escape
cannot silently return.

## Contract changes (landed by orchestrator)

- FR-106.5a amendment in `.ai-dlc/caption-studio-ui/unit-106-persistence.md` — reload
  returns to last-open project; reopen restores context; never-silent media state.
- `PanelState.transcriptScroll?: number` — additive/optional (implementation as the spec
  anticipated).

## Gates

lint / typecheck / spec-lint / format ✓ · `pnpm test` 2232 passed (env-bound CC-01.2
tolerated) · build + check-bundle **174.0 KB** gzip / 350 KB (reviewer worktree 173.8 KB) ·
`e2e/persistence` 11/11 chromium (CC-113.1 ×2 consecutive) · reviewer: `e2e/pwa` +
`e2e/workbench` 42/42 (boot-restore `?ziptest=1`-inert; no empty-landing assumptions
broke) · verify:unit CC-113.1–.6 credited (2/2/3/3/1/2) · qualification re-signed (see #79
samples-hash caveat — release-gate-only).

## Reviewer kill-checks (round 1, all mutated→RED→reverted)

(a) last-open restore off → CC-113.1 RED · (b) progress-frontier persistence off → CC-113.5
RED · (c) blob keying → session-last → CC-113.4 RED · (d) New-project activation off →
CC-113.3 RED · (e) relink mapping neutralized in bytes-gone branch → CC-113.2 RED ·
(f) scroll no-op → RED at >0; content-fit escape → precondition RED. Undo: unit-113 adds
**zero** undo steps (`applyWithoutHistory` / `saveNow` / `notePanelActivity` — no
dispatches); CC-106.x frozen suite green.

## Findings disposition

- F1 LOW (stale "12 rows" in test title — kept byte-identical by ruling for criteria
  credit; documented). F2 LOW (this canonical report — now written). F3 LOW (whitelist
  widening on `qc-engine-frozen-anchor` M — mitigated by non-whitelisted CC-113.6 digests;
  backlog). F4 LOW (pre-existing per-batch ASR `captions-import` undo steps, unit-108
  frozen — backlog probe, not a blocker).

## Follow-ups

- `.night/` GC (owner) — copyTree bloat drives the CC-01.2 flake (see #75/ledger).
- Permanent reopen-context affordance (restored banner/status) → stable chrome height.
- #79: `qualification-hash.ts` `GENERATED_PUBLIC_DIRS` += `'samples'` + re-sign.

## Measurements

e2e full chromium sweep 11.2 min; CC-113.5 warm ASR 9.6 s; bundle 174.0 KB;
persistence targeted runs 16.7 s / 14.6 s (CC-113.1 leg 5.7 s).
