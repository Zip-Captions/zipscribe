# QA verdict — PR #113 (unit-121-disabled-contrast-token, issue #102)

**Verdict: QA_PASSED** — 2026-12-08, orchestrator-run Playwright harness (the
`qa` subagent is not permitted to attempt browsers — owner directive). The harness
re-measures the EXACT 2026-12-06 procedure from issue #102 on the PRODUCTION
preview build: empty state, disabled Transcribe/Export, `getComputedStyle` +
WCAG relative luminance, viewport 1200×757 (the procedure's viewport), fresh
profile `.night/qa-profile-4181-w3`, non-origin hosts aborted.

## Observed evidence (`.night/qa/cc-121.3.png` + `cc-121.3-verdict.json`)

| Control (EMPTY state)          | Color              | Effective background                            | Ratio                                     | 2026-12-06 baseline |
| ------------------------------ | ------------------ | ----------------------------------------------- | ----------------------------------------- | ------------------- |
| `transcribe-button` (disabled) | `rgb(154,162,173)` | `rgb(28,32,39)` (self-painted `--bg-raised`)    | **6.3376:1**                              | 2.73:1              |
| `export-button` (disabled)     | `rgb(154,162,173)` | `rgb(28,32,39)`                                 | **6.3376:1**                              | 2.73:1              |
| `project-name` (disabled)      | `rgb(154,162,173)` | `rgb(21,24,29)` (climbs to header `--bg-panel`) | **6.9014:1**                              | — (new subject)     |
| ⋯ menu ("More", ENABLED)       | `rgb(232,234,237)` | —                                               | invariant: `--text-primary`, not disabled | unchanged           |

Checks (8/8 true): EMPTY non-vacuous (3 disabled controls measured); every
measured disabled control ≥ 4.5:1; the 2026-12-06 subjects measured; disabled
label color is the re-pinned token; enabled ⋯ menu unchanged; console never sees
the canary; no uncaught page errors; zero non-allowlisted hosts.

CC-121.3's reviewer-confirmation items: the [RULING] authorization is recorded
(ledger STEP 3.1 + the unit spec's [RULING] block + both reports) and the token
is frozen at `#9aa2ad` (`design.md:15` = `workbench.css:27`/`:53`; the L2
agreement pins enforce it).

## Gate chain at QA time

- REVIEW_PASSED ✓ — reviewer APPROVE @ `1c5be6c` (zero HIGH/MEDIUM; LOW-1
  backlog seed: `scripts/make-screenshots.ts:21` stale embedded token snapshot).
  The post-approve `4f5eeb7` is a docs-only prettier fix (W2 closeout reports) —
  mechanical, no code/test surface, no re-review round (ledger STEP 3.4).
- CI_GREEN — re-running after the formatting fix at QA time.
- QA_PASSED ✓ — this report.
- Merge precondition: all three green → squash-merge → close #102 with this
  summary as the close comment.
