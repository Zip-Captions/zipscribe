---
status: in_progress
phase: mvp
discipline: dev
depends_on: [caption-studio-ui/unit-101-workbench-shell]
workflow: default
mode: AHOTL
---

# unit-115-ux-harness-tooling — make the UX-walk harness template correct + privacy-safe (#67)

## Description

Closes #67. `scripts/ux-walk.template.mjs` (the template every generated UX-review driver is stamped from) has 8 defects that each had to be hand-worked-around in the generated drivers (documented in the now-discarded `.night/ux-gen.mjs` substitutions). One of them (#2) **violates SECURITY-03** by writing caption/transcript `textContent` into the evidence artifacts. This unit fixes the template + the review brief `docs/ops/ux-review-agent-brief.md` so a generated driver runs unmodified and its evidence is privacy-clean. Scope is **`scripts/**` + `docs/ops/**` ONLY** (builder may edit `scripts/**`); no app `src/**`, no engine, no frozen e2e.

## Defects to fix (from #67)

1. **Unresolvable import** — `import { chromium } from 'playwright'` fails under pnpm strict deps (`ERR_MODULE_NOT_FOUND`); only `@playwright/test` (the pinned 1.64.1) resolves. → import from `@playwright/test`.
2. **SECURITY-03 leak** — `GEOMETRY_AUDIT` writes `text: el.textContent.trim().slice(0,30)` for clipped elements into `*-geometry.json` and `verdicts.json`, so caption/transcript text lands in committed evidence. → record **lengths/counts** (e.g. `textLen`), never text.
3. **Step notes overwritten** — when the geometry audit finds anything, `actual` is replaced by the geometry summary, discarding the step's own returned measurement. → **append** geometry as a separate field; never overwrite `actual`.
4. **UTC date folder** — `new Date().toISOString().slice(0,10)` splits one local evening across two folders. → derive the folder from **local** date.
5. **Downloads leave the repo** — no `downloadsPath` → OS temp (working-directory boundary violation). → set `downloadsPath` inside the repo evidence dir.
6. **False panel overlaps** — `panelOverlaps` counts a section and its own descendants as overlapping. → exclude descendants (only compare non-ancestor/descendant pairs).
7. **Sidecar export unverifiable headless** — `showSaveFilePicker` never emits a Playwright `download`. → the harness provides a `WritableStream`-backed picker stub so exported content is capturable (the template's helper, not app code).
8. **Brief vs repo drift** — the brief's model check `ls .cache/models/whisper-base-int8*` never matches (mirror dir is `whisper-base-timestamped`); and the transcript list is unmounted while the Media tab is active (drivers must switch to Subtitles before counting rows). → correct the brief's commands + note the Subtitles-tab prerequisite.

## Completion Criteria

- [ ] **CC-115.1** (L2) The template's generated driver imports browser automation from `@playwright/test` (not bare `playwright`) — assert the template source contains the `@playwright/test` import and no bare `from 'playwright'`. (non-vacuity: the bare-`playwright` import string must be absent)
- [ ] **CC-115.2** (L2) **SECURITY-03:** running the geometry-audit function over a stub DOM that contains a canary caption string records only lengths (the canary never appears in the emitted geometry/verdict JSON). Assert a canary placed as clipped `textContent` is absent from the serialized artifact and a `textLen`/count is present instead.
- [ ] **CC-115.3** (L2) Geometry results are **appended**, never overwrite the step's own `actual` (assert `actual` still equals the step's returned measurement after a non-empty geometry audit).
- [ ] **CC-115.4** (L2) The evidence folder name is derived from the **local** date (not `toISOString` UTC), and `downloadsPath` is set to a path **inside** the repo.
- [ ] **CC-115.5** (L2) `panelOverlaps` does NOT report a section vs its own descendant as an overlap (the `SECTION.ws-sidebar` vs `DIV.ws-transcript` false positive) — assert the fix excludes ancestor/descendant pairs, and a genuine sibling overlap is still reported (non-vacuity).
- [ ] **CC-115.6** (L2) The harness exposes a File-System-Access picker stub (a `WritableStream`-backed handle) so a sidecar save is capturable headless.
- [ ] **CC-115.7** `[MANUAL]` Reviewer: the template, stamped into a driver, runs against `vite preview` producing privacy-clean evidence (no canary/transcript text) on one journey; the brief's corrected model-path + Subtitles-tab note are verified.

## Functional Requirements

- **FR-115.1** All 8 defects fixed in `scripts/ux-walk.template.mjs`; the review brief `docs/ops/ux-review-agent-brief.md` corrected (model path `whisper-base-timestamped`; Subtitles-before-row-count note).
- **FR-115.2 (SECURITY-03, load-bearing)** No caption/transcript/audio-derived text may be written to any evidence artifact by the template; record lengths/counts/codes only. Canary-safe: the harness's evidence must never contain the standard SECURITY-03 canary tokens (named in `knowledge/domain.md`, not repeated here).
- **FR-115.3** A template smoke self-check lives under `tests/` (node L2, no browser) exercising the pure helpers (geometry serialization, `panelOverlaps`, date-folder, import string, picker-stub shape) so the 8 fixes are regression-locked without a full browser run.
- **FR-115.4 (frozen)** No `src/**`, no engine/worker, no frozen e2e, no `package.json`/pin change. Any such need → BLOCKED (ledger).

## Technical Specification

L2 node vitest (`tests/unit/tooling/ux-harness-template.test.ts`): import the template's exported pure helpers (refactor the template to export the geometry/overlap/date/picker helpers for testability without executing a browser run — keep the default CLI behavior intact), and assert CC-115.1–.6. Use jsdom/stub-DOM for the geometry/overlap helpers. No network, no models.

## Exit gate

`lint` · `typecheck` · `spec-lint` · `test` (new L2 suite green; unchanged elsewhere — no src touched) · `build && check-bundle` (unchanged — tooling only) · `verify:unit --from-branch` (CC-115.1–.6 credited; CC-115.7 `[MANUAL]` excluded) · `qualification-check` ACCEPT (no `src/**` → contentHash unchanged, no re-sign). No e2e needed (template is not app code).

## Out of scope / follow-ups

- Deeper harness ergonomics (screenshot diffing, journey DSL) — only the 8 filed defects here.
