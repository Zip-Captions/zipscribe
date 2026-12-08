# QA verdict — PR #111 (unit-120-transcribe-start-feedback, issue #50)

**Verdict: QA_PASSED** — 2026-12-08, orchestrator-run Playwright harnesses.
(The `qa` subagent is not permitted to attempt browsers; the harnesses mirror
the e2e doctrine: production preview build on 4181, REAL whisper-tiny through
the sanctioned local-model route, real picker intake, fresh profile per
script, run sequentially so timing floors face no contention.)

## Observed evidence (screenshots + verdict JSON in `.night/qa/`)

| CC                        | Criterion                                                                                                                                                           | Observed                                                                                                                                                                                                                                                                                      | Verdict                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| CC-120.1 / 120.6(a)(b)(e) | An accepted Start closes the popover while the status bar carries the run; the >100 MB gate is raised and SURVIVES it (gate ≠ acceptance); primary copy stays human | `.night/qa-120-a.mjs` → gateRaised=true, gateSurvived=true, accepted at 460 ms with status "100% · downloading · …" (compound predicate: popover gone + progressbar present + active phase + printed percent); status-bar primary copy carries no raw code; console clean; zero blocked hosts | **PASS** — `cc-120.1.png` + `cc-120.1-verdict.json` |
| CC-120.2 / 120.6(c)       | A failed Start (offline + uncached model) keeps the popover open with the coded reason ≤ 2 s, codes-only                                                            | `.night/qa-120-c.mjs` (ran solo) → measured **90 ms** against the 2 000 ms floor; code slot `NETWORK` (CODE_ONLY), never the detail string, never content; popover stays open ([RULING] 2)                                                                                                    | **PASS** — `cc-120.2.png` + `cc-120.2-verdict.json` |
| CC-120.3 / 120.6(d)       | Zero-speech completion → "No speech detected", never a blank pane                                                                                                   | `.night/qa-120-d.mjs` → `transcript-no-speech` visible with the exact canned copy; rows 0→0; gate answered when raised; no canary on the status bar; console clean                                                                                                                            | **PASS** — `cc-120.3.png` + `cc-120.3-verdict.json` |

CC-120.4/.5 are gate-proven (L2 + reviewer), not browser-observable:
verify:unit exit 0 + reviewer APPROVE (frozen surfaces byte-identical,
SECURITY-03 clean across every new surface).

## Gate chain at QA time

- REVIEW_PASSED ✓ — reviewer APPROVE on 4fa77d4 (zero HIGH/MEDIUM/LOW
  findings; isolated worktree `.night/review-120`).
- CI_GREEN — pending at QA time (fixtures-verify passed; quality job running).
- QA_PASSED ✓ — this report.
- Merge precondition: all three green → squash-merge → close #50 with this
  summary as the close comment.

## Harness hygiene

- SECURITY-03: harnesses capture codes/numbers/canned copy only; fixture names
  and the canary marker are asserted absent from the console in every script.
- Network: every request routed by the replicated `routeAsrNetwork` policy —
  origin passthrough, `/fixtures` + `/wasm` from disk, huggingface resolve URLs
  from the local SHA-verified cache, everything else aborted; `blocked` was
  empty in all three runs (modelHost counters recorded in the verdict JSONs).
- Profiles `.night/qa-profile-4181-w2{,-c,-d}` — fresh per script; the failure
  script requires an uncached model for the FR-204.2 preflight fast-fail.
