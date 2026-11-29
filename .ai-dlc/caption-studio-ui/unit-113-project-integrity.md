---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [caption-studio-ui/unit-102-editor-core-playback, caption-studio-ui/unit-106-persistence, caption-studio-ui/unit-112-caption-importer-production]
workflow: default
mode: AHOTL
---

# unit-113-project-integrity — reload returns to the last project; new-project state honesty; per-project media isolation; interrupted ASR keeps rows (M3)

## Description

Closes #57, #58, #59, #70 (the J-07/J-108 persistence cluster). Measured (2026-11-26/27
reviews):

1. **#57** reload lands on an EMPTY workbench (last-open project not restored — a spec gap:
   FR-106.5 only covers Open-from-list); after Open, transcript/edits/selection restore but
   the stage is a blank region — no `<video>`, no transport, **no relink prompt** although
   `relinkAfterOpen`/`relinkMismatch` (FR-106.4, `src/app/context.ts:489`,
   `Workbench.tsx:104-108, 641, 1064-1089`) exists; playhead/scroll context lost.
2. **#58** New project: Projects list gains "Untitled project" but the header keeps the
   PREVIOUS name (`project-name` value stale); NO intake controls (Choose file… count 0,
   no drop-zone); placeholder asset card "Duration 00:00.0 · Container —…" instead of an
   empty state; drops land in the header-named project, not the new one.
3. **#59** (PLAUSIBLE — Puppeteer-only, needs harness repro FIRST): after new-project drop
   of project B's m4a and reopening A, A's stage `<video>` plays B's audio blob
   (`videoWidth 0×0`, duration of B) under A's captions. Root suspicion: stage/blob
   ownership keyed to session-last-drop rather than project.
4. **#70** reload mid-ASR (5 rows streamed, `unsaved changes`): after reopen **0 rows**, no
   interrupted/resume affordance, status `Idle · no model` — silent loss contradicting
   US-108.2. The ASR job commits blocks only at completion (`src/state/jobs.ts`);
   autosave (`src/state/services/persistence.ts` FR-106.2 2 s debounce) persists project
   state, not in-flight rows.

**[RULING — orchestrator, plan § M3]:** #57 spec gap — record the proposed requirement
("reload/relaunch returns to the last open project"; restore selection/playhead/scroll
context on reopen) in the unit report as a proposed `architecture.md`/requirements edit
(orchestrator lands it); never fake restoration. #59: harness repro before fixing — if the
harness cannot reproduce the bleed, record the honest non-repro plus isolation regression
legs. #70: rows survive via the EXISTING persistence contract (CC-106.3 transaction
atomicity, no new history entries mid-job); if no frozen-legal path can persist
in-flight rows, leave the leg red + Contract-changes proposal.

## User Stories

**US-113.1 (US-2.4.1)** Reload the tab and I'm back in my project with my work and context.
- *Given* project A with media + imported captions + one edited row + row 6 selected +
  playhead at a known time + transcript scrolled > 0 → saved state, *when* I reload,
  *then* the workbench opens showing A (name, rows, edit) without visiting the Projects
  list; selection/playhead/scroll context restored per FR-106.5 doctrine (honest restore
  — values present, not defaults).

**US-113.2 (US-2.4.1)** After reopen I either get my media back or an honest way to re-attach it.
- *Given* A reopened with persisted bytes → stage has A's `<video>` (own fingerprint:
  duration/size match) + transport works; *or* bytes unavailable → a visible relink prompt
  wired to the existing FR-106.4 keep/replace flow — never a silent blank stage.

**US-113.3 (#58)** New project means new, clearly-named, empty, with intake.
- *Given* A open, *when* I press New project, *then* header shows the new project's name,
  Media tab shows the EMPTY state (no zero-placeholder asset card), Choose file…/drop-zone
  are present, and a file dropped now lands in the NEW project (rows/asset of A unaffected).

**US-113.4 (#59)** Each project shows only its own media.
- Harness repro attempt per issue #59 steps (now click-reachable thanks to unit-112/FR-113):
  A(mp4 320×180) → New → drop m4a (audio-only, ~119.9 s) → Open A: stage `<video>` reports
  A's dimensions/duration, never the m4a blob; reverse direction (B then A then B) too.
  If unreproducible: record honest non-repro; legs still pin isolation.

**US-113.5 (US-108.2)** A crash mid-transcription costs me nothing already transcribed.
- *Given* ASR running (real whisper-tiny via local model cache) and ≥ 5 rows streamed
  (poll, no sleep-as-assertion), *when* I reload and open the project, *then* the rows
  streamed at reload time are present (count ≥ the poll-recorded floor), a coded
  interrupted-job status is shown (no transcript content in it), and a resume/restart
  affordance exists (restart may re-run from scratch — honesty: never claim resume of
  partial audio if the engine can't; label accordingly).

## Functional Requirements

- **FR-113.1** Boot sequence restores the last-open project (persistence already knows the
  open id — `src/state/services/persistence.ts`; context boot currently ignores it).
  Empty-project/first-run behavior unchanged (drop-zone still shows with no project).
- **FR-113.2** Reopen surfaces media state honestly: auto-attach from persisted bytes when
  available; else surface the existing `relinkMismatch` prompt path (component wiring
  exists — find why it stays null after Open; fix in `context.ts`/`Workbench.tsx`).
- **FR-113.3** New-project action resets ALL project-bound UI state: header name, asset
  card (empty state), stage (no stale video), selection/playhead, transcript scroll; intake
  controls mount for the empty project; drops bind to the CURRENT project id at drop time.
- **FR-113.4** Stage media ownership: the `<video>`/blob clock source is resolved per open
  project (source swap already re-decides clock path, `context.ts:369`); blob cache keyed
  by project id (audit `setSourceBlob`/`previewUrlByProbeJobId` lifetimes — swap leaks
  across opens/new).
- **FR-113.5** In-flight ASR rows persist: periodic (debounced) commit of streamed rows
  through the existing autosave/persistence contract without polluting undo history;
  reopen with an unfinished job shows interrupted status (code) + affordance. Engine/job
  protocol (`src/engine/protocol.ts`/`model.ts`) is FROZEN — adapt at service level.
- **FR-113.6** Frozen surfaces unchanged: CC-106.x persistence suite, engine digests,
  unit-101 intake legs, unit-102/104 playback/transcript suites. Any required edit →
  BLOCKED (ledger).

## Technical Specification

L5 (chromium, built bundle, fresh profile per test, real file choosers/DnD, real
whisper-tiny from `.cache/models` for #70 legs; no bridge `command()` seam on restore/
intake legs; polling waits, fixed viewport; reload via `page.reload()`): restore-on-reload
journey (name/rows/edit/selection/playhead/scroll floors); relink-prompt OR own-media leg
(both branches asserted honestly — whichever branch the environment yields, the OTHER is
documented); new-project state audit (header value, asset-card absence, control presence,
drop-target correctness); isolation matrix A/B/A + B/A/B (video dimensions/duration per
project); crash-mid-ASR (≥5-row poll floor → reload → row count ≥ floor + interrupted
code + affordance; SECURITY-03: counts/timecodes/codes only). L2: new-project state reset
(component level); asset-card empty-state branch; interrupted-status rendering. L1: static
attestation leg (lead-cite `CC-113.6`, digest pattern of unit-303/304 + hermetic
frozen-base diff) pinning `src/engine/**`, persistence contract suite files, jobs protocol.

## Completion Criteria

- [ ] **CC-113.1** reload returns to last-open project with work + context restored (L5)
- [ ] **CC-113.2** reopen yields own-media or a visible wired relink prompt — never silent
  blank stage (L5)
- [ ] **CC-113.3** new project: header/name/asset-card/controls/drop-target all honest (L5 + L2)
- [ ] **CC-113.4** per-project media isolation matrix green; #59 repro outcome recorded
  (reproduced→fixed, or honest non-repro) (L5)
- [ ] **CC-113.5** mid-ASR reload keeps streamed rows + interrupted status + affordance (L5)
- [ ] **CC-113.6** frozen attestation green (persistence suite, engine digests, intake/playback
  suites unchanged); spec-gap requirement recorded in unit report (L1/static)

## Risks

- #59 may not reproduce under harness (PLAUSIBLE verdict) — spec requires the attempt +
  honest recording either way; isolation legs must still pass.
- Crash-mid-ASR timing on CI: poll rows ≥ 5 then reload; flake budget managed via
  deterministic waits; if whisper-tiny startup makes the leg unstable, note and keep
  (never skip).
- Restoring playhead/scroll may touch virtualizer internals (unit-110 row model) — stay
  within public props/refs; if a frozen suite fights scroll restore → honest partial +
  report (media + rows + selection are the non-negotiable floor).
- In-flight row persistence without history pollution: `applyWithoutHistory`
  (`src/state/history.ts:94`) precedent; must not create undo steps (frozen undo-count
  legs).
- Reload restores last project — PWA/offline specs (unit-204) may assume empty landing;
  check before flipping the boot default; frozen-suite conflicts → BLOCKED per FR-113.6.

## Boundaries

Owns: `src/app/context.ts` boot/restore + blob-cache keying, `src/state/services/persistence.ts`
(additive last-open + in-flight commit hook), `src/state/jobs.ts` (additive interrupted
state), `src/ui/shell/Workbench.tsx` header/asset-card/stage wiring, `e2e/persistence/**` +
unit-level additions. Doesn't own: `src/engine/**` (frozen), persistence contract suites,
import/language (unit-112), merge (unit-111), export (#65 remainder), PWA service worker.

## Docs to consult

GitHub #57/#58/#59/#70 (measured repros + evidence dirs `docs/ux-review-evidence/2026-11-27/J-07|J-108`);
`knowledge/domain.md` persistence invariants; `src/state/services/persistence.ts` header;
`src/app/context.ts` relink/blob sections; conventions § Testing strategy; unit-304/112
anchor-test pattern.
