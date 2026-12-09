# QA verdict — PR #119 (unit-123-user-guide-discoverability, closes #49)

**Verdict: QA_PASSED** · tree `ad66ef3` · 2026-12-09 · reviewer round 3 APPROVE (zero findings)

Method (owner directive: the `qa` subagent never attempts browsers): orchestrator-run
Playwright harness against the production preview build (`:4181`, dist rebuilt from the
PR head), fresh timestamped browser profiles, console hygiene + canary checks; independent
visual verification by the `visual-verifier` subagent (no browser; PNG inspection).

## Harness — `.night/qa-123.mjs`: 13/13 PASS

| Check                                                                                                              | Result |
| ------------------------------------------------------------------------------------------------------------------ | ------ |
| boot-canary (sidebar + 3 tabs + bridge)                                                                            | PASS   |
| guide-exists (3 journeys, 5 regexes)                                                                               | PASS   |
| controls-parse (19 entries; key entries)                                                                           | PASS   |
| controls-match (all 19 entries vs live DOM, 5-state merge — independent parser)                                    | PASS   |
| journey1-never-run ("No transcript yet — open Transcribe" + CTA)                                                   | PASS   |
| journey1-cta-popover (CTA → popover → language select reachable)                                                   | PASS   |
| languages-cta-visible (empty-branch CTA)                                                                           | PASS   |
| languages-cta-reaches-setting (CTA → popover → select)                                                             | PASS   |
| lost-state-distinct (language-stamped → `transcript-lost`; never-run gone; honest disjunction copy + re-run offer) | PASS   |
| journey2-translate (source row + Add language → picker, 20 items)                                                  | PASS   |
| journey3-style-export (4 presets; click → aria-pressed applied; Export visible + disabled-until-rows)              | PASS   |
| agent-rule-brief (live-DOM rule present; diff append-only, 0 deletions)                                            | PASS   |
| console-hygiene (zero page/console errors across the run)                                                          | PASS   |

Verdict JSON: `.night/qa/cc-123-verdict.json` (head `ad66ef3`).

## Visual verification (two passes + final spot-check)

- **Pass 1** (pre-fix shots): 5/7 — claims C/D/E/F flagged. Investigation: artifacts of
  viewport fold (the Languages section sits near the bottom edge) + file-mapping confusion
  in the verifier batch (claim D quoted the Languages empty copy inside `cc-123-lost.png`;
  claim F reported the style image "not visible in the batch"). DOM truth contradicted the
  quotes (the harness had waited on `transcript-lost` + `languages-source`).
- **Retake** (`.night/qa-123-shots2.mjs`): every shot preceded by its DOM assertions and
  the target scrolled into the viewport with boundingBox recorded (in-view proof).
- **Pass 2** (retakes): **8/8 PASS** — never-run state + CTA; Languages empty copy + CTA;
  popover (Auto-detect + Start); lost state distinct + honest; source row (English);
  picker (~20 options); Style tab 4 presets + applied marker; general layout clean.
- **Final-tree spot-check** (post a11y fix, `ad66ef3`): **3/3 PASS** — states render
  identically (the `role="listitem"` addition is visually invisible; lost-state copy
  quoted in full; never-run at top of pane).

## Per-criterion verdicts

- **CC-123.1** (guide exists, 3 journeys, controls verified): **PASS** — doc-lint leg
  green in CI; QA independently re-matched all 19 controls against the live DOM and
  executed the three journeys' controls (intake → transcribe states; Languages → picker;
  Style → presets → export). `[MANUAL]` first-run read of the guide = **owner morning
  item — not self-ticked**.
- **CC-123.2** (doc-lint leg, falsifiable): **PASS** — L1 falsification (adversary M1–M12
  mutation-proved) + the leg's green live run; QA's independent parser re-match agrees.
- **CC-123.3** (Languages CTA reaches the setting): **PASS** — harness: CTA visible in the
  empty branch only; click opens the popover; `transcribe-language-select` reachable.
- **CC-123.4** (transcript empty states distinct): **PASS** — never-run vs lost render
  distinctly (testid + copy), no-speech precedence frozen, CTA operable; the `running ===
null` gate load-bearing (adversary M13).
- **CC-123.5** `[MANUAL]` (agent rule in the brief): **PASS (QA observation)** — rule
  present ("live DOM" + data-testid wording); diff append-only (0 deletions; reviewer
  byte-level verified). Doc-review sign-off recorded here; owner morning item for the
  guide read remains separate.

## Regression rounds observed by QA

1. **CLS (CI-caught)**: the frozen CC-101.1 gate reddened (0.0212/0.0207 vs 0.02) —
   the new state mounted/unmounted in-flow around the scroll root during the test's
   path. Fix `9d30e25`: states moved inside the scroll root (flow-neutral); post-fix
   probe 0.0060–0.0066 (~3.3× margin).
2. **Axe (review round 2)**: the in-root placement put the CTA button inside `role="list"`
   → `aria-required-children` critical on the frozen CC-101.5 shell gate. Fix `e151185`:
   `role="listitem"` on both state divs. Gate 5/5 green after.

QA re-ran the full harness + retakes + visual spot-check on the final tree (`ad66ef3`):
all green. **QA_PASSED.**

Evidence: `.night/qa/cc-123-verdict.json`, `.night/qa/retake-*.png`,
`.night/qa/cc-123-*.png`, harness scripts `.night/qa-123.mjs` + `.night/qa-123-shots2.mjs`.
