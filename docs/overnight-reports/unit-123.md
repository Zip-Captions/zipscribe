# Unit report: unit-123-user-guide-discoverability

Status: complete — merged as develop `0dba949` (PR #119, squash); #49 closed with the QA verdict summary.

## Completion criteria

| CC       | Level           | Tests                                                                                                             | Result                                                                                                                                                                               |
| -------- | --------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CC-123.1 | L5 + `[MANUAL]` | `e2e/docs/user-guide.spec.ts` (guide-existence gate + 3 journeys)                                                 | green in CI; QA executed the guide's controls top-to-bottom vs the preview build (harness 13/13 + visual 8/8). Owner first-run read = morning item, not self-ticked                  |
| CC-123.2 | L1+L5           | `tests/unit/docs/user-guide-parser.test.ts` (6) + adversary (12) + `e2e/docs/user-guide.spec.ts`                  | green; falsifiable (adversary M1–M12 mutation-proved; reviewer re-proved containment flip)                                                                                           |
| CC-123.3 | L1+L5           | `tests/unit/translate/languages-empty-cta.test.tsx` (4) + adversary (2) + `e2e/docs/discoverability.spec.ts`      | green; CTA renders only in the empty branch; click opens the popover; `transcribe-language-select` reachable                                                                         |
| CC-123.4 | L1+L5           | `tests/unit/transcript/transcript-empty-states.test.tsx` (4) + adversary (4) + `e2e/docs/discoverability.spec.ts` | green; three-way discrimination (no-speech frozen precedence / language-stamped → `transcript-lost` / never-run → `transcript-no-transcript` + CTA); `project === null` renders none |
| CC-123.5 | `[MANUAL]`      | — (doc review at QA)                                                                                              | brief carries the live-DOM rule; diff append-only (+26/−0, byte-level verified by reviewer + QA)                                                                                     |

`pnpm verify:unit` credits CC-123.1–.4 via leading test titles (CI criteria-traceability
step; the builder did not run the hours-long chromium sweep locally — CI owns it per-PR).

## Gates

lint ✓ · typecheck ✓ · format:check ✓ · test ✓ (357 files / 2572 pass, 1 skip, 1 todo —
post adversary cherry-picks; coverage thresholds enforced) · build+bundle ✓ (183.1 KB gzip
/ 350 KB; precache 4.93 MiB / 15 MiB) · e2e ✓ (unit legs 4/4 ×3 runs; frozen CLS/axe/
row-layout/accessibility gates green after the two fix rounds) · criteria ✓ · qualify ✓
(re-sign `ad66ef3`: contentHash `06a59e4c2b64…`, 8/8 RQ, ACCEPT both ways; qualify-chain
suites green individually 6+7+1) · CI ✓ (run on `ad66ef3`).

## Deviations from spec

- **D1 (spec error, corrected at `385dd9c`)**: the spec's anchor list claimed
  `data-testid="tabpanel-*"` existed — the panels carried only `id=` (the tab BUTTONS
  carry `data-testid="tab-*"` via template literal `Workbench.tsx:1780`). The doc-lint
  leg waits on `tabpanel-*`, so the builder added the testids additively; `id`/aria/
  `getElementById` pins frozen + green. Spec anchor + frozen lists corrected.
- **D2**: `transcript.css` rules appended at EOF — the frozen CC-121.1 contract pins exact
  line coordinates (`.ts-toolbar-button:disabled` :585); a mid-file insert reddened them
  on the first full run; append-at-end restored.
- **D3**: the builder's mid-branch qualify re-sign (`c31716c`) was superseded twice by
  orchestrator re-signs (`047674b`, then `ad66ef3` on the final tree) — each src-changing
  commit moved the contentHash; the last re-sign is authoritative.
- **D4**: the lost-state copy is a disjunction ("didn't produce any, **or** existing rows
  were removed afterwards") — honest for both readings of the language-stamped signal
  (never-completed run; deliberate deletion); L1 pins the re-run offer + no
  irreversible-loss claim; SECURITY-03 canned-only.
- **Regression round 1 (CI-caught, frozen CC-101.1)**: the new state mounted/unmounted
  in-flow around the scroll root during the CLS test's path (openProject → job:progress)
  → 0.0212/0.0207 vs the 0.02 budget. Fix `9d30e25`: both states moved INSIDE the scroll
  root (flow-neutral mount/unmount). Post-fix probe: 0.0060–0.0066 (~3.3× margin).
- **Regression round 2 (review round 2, frozen CC-101.5)**: the in-root placement put the
  CTA button inside `role="list"` → axe `aria-required-children` critical on the shell
  gate. Fix `e151185`: `role="listitem"` on both state divs (matches the existing row
  pattern :1196/:1257). Gate 5/5 green; CLS unaffected.
- **Adversary LOW-1 (accepted as documented behavior)**: `parseUserGuide` scans prose
  outside fences only — a guide could hide a testid mention inside a non-controls fence
  and evade the prose scan; the characterization test pins this deliberately (a fenced
  snippet is not a prose mention); the falsification direction that matters
  (controls-block ↔ live DOM) is unaffected. Future unit may extend the scan.

## Contract changes

None (additive optional props `onOpenTranscribe` on `TranscriptProps` /
`LanguagesSectionProps`; additive `tabpanel-*` testids; no engine/state/persistence
edits — `recordProjectLanguage` call sites :915/:1196 untouched).

## Dependencies

None.

## Measurements

- Bundle: initial JS 183.1 KB gzip (budget 350); precache 4.93 MiB (budget 15).
- CLS (frozen CC-101.1): post-fix cumulative 0.0060–0.0066 vs 0.02 budget (baseline
  streaming shift only; state mount/unmount contributed zero entries).
- Full suite: 357 files / 2572 tests (1 skip, 1 todo); unit-123 surface: 17 files
  +1749/−8 (`develop...ad66ef3`).
- e2e legs: 4/4 in ~9–10 s per run (3 runs: builder ×2, post-fix ×1); accessibility 5/5.
- Qualify: 8/8 RQ criteria; ACCEPT with and without `public/samples` on the final tree.

## Follow-ups

- **Owner morning item**: first-run read of `docs/user-guide.md` (never self-ticked).
- Backlog seed: the parser's prose-scan fence gap (adversary LOW-1) — extend the scan to
  non-controls fences in a future unit if guide authors start hiding testids there.
- Backlog seed (carried): `scripts/make-screenshots.ts:21` stale `#5c6470` token snapshot;
  docs-CI formatting gap; frozen-harness SSIM race (`caption-translation.spec.ts:466`);
  `history.ts` duplicate `setProjectName` consolidation.
- The doc-lint leg's traversal merge (M11): a testid present in ANY traversal state passes
  — documented + mutation-proofed; acceptable for the guide's purpose (existence, not
  state-exclusivity).
