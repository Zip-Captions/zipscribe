---
status: in_progress
phase: mvp
discipline: frontend
depends_on: [caption-studio-ui/unit-102-editor-core-playback, caption-studio-ui/unit-107-audio-preview]
workflow: default
mode: AHOTL
---

# unit-124-video-audible-playback — video preview playback carries sound (owner-reported 2026-12-10)

## Description

Owner-reported defect during the 2026-12-10 local test session (real Chrome, preview build of
develop `0830eba`, port 4181): **no audio when playing back video.** Root cause (code read,
confirmed): the stage media element mounts `muted: true` (`src/ui/shell/StageMedia.tsx` —
"muted+playsInline for headless autoplay"), and the ONLY unmute path in the app is
`StageAudioGraph.connectElement` (`src/state/services/playback/audio-graph.ts` — unmute-once,
gain authority, `source → gain → destination`). The graph was wired for audio assets ONLY:

- `src/app/context.ts` `onAttachElement` forwarded the stage element to the visualizer runtime
  only when `asset.kind === 'audio'` (video took the `router.attachActive(mediaClock)` branch
  with no graph connect);
- `src/app/context.ts` source-swap subscriber gated the same way;
- `src/app/visualizer-runtime.ts` `onStageElement`/`decide` early-returned on
  `asset.kind !== 'audio'`.

So a `kind: 'video'` project never connected its element to the graph: the `<video>` stayed
`muted: true` forever and playback was silent. Audio projects were unaffected (the unit-107
graph path). FR-102.3 promises an element clock over `<video>`/`<audio>` for preview; nothing
in the specs mandates silent video — the mute was a headless-autoplay accommodation that the
audio path already resolves via connect, and video simply never got the same treatment.

The same session's second observation (timeline playhead scrolls offscreen during playback)
is a SEPARATE gap — filed as issue #121, explicitly NOT this unit's scope.

## User Stories

**US-124.1 (owner test session)** — Given a video project, *when* I press play, *then* the
video's audio track is audible (the element entered the stage audio graph, unmuted once,
gain authority intact).
**US-124.2 (regression guard)** — Given the fix, *when* the audio-project suites run
(element clock contract, gain-authority Risks legs) and the frozen video playback-sync legs
run, *then* they stay green WITHOUT edits — the fix is additive wiring, not a contract change.

## Functional Requirements

- **FR-124.1 (graph connect for every kind)** `StageController.onAttachElement`
  (`src/app/context.ts`) routes the stage element through the visualizer runtime for EVERY
  asset kind; the runtime's `onStageElement` connects non-audio elements to the stage graph
  (`buildGraph()` + `connectElement` — unmute-once + `source → gain → destination`) WITHOUT
  touching the router clock (video keeps the deferred element clock the composition root
  attaches) and WITHOUT probe/decode path selection (video decode playback stays a unit-107
  seed). The source-swap subscriber re-routes the surviving element for every kind.
- **FR-124.2 (no visualizer side effects)** Video projects mount no visualizer canvas
  (`isAudio` gate in `StageMedia.tsx` stays), draw no visualizer layer (`pumpFrame` no-ops
  with `layer === null`), and the diagnostics stay honest: `graphPath: 'element'`,
  `playbackPath: 'deferred'` (the deferred element clock owns the playhead).
- **FR-124.3 (frozen surfaces untouched)** No edits to any existing test; `audio-graph.ts`,
  `router-clock.ts`, `media-clock.ts`, the element/decoded clock implementations, and
  `StageMedia.tsx`'s render contract (`muted` mount prop, testids, props) are byte-identical
  apart from the header comment. `decide()`'s audio-only gate stays (defense in depth).

## Technical Specification

Levels per `knowledge/conventions.md` § Testing strategy. **L5** — Playwright chromium
(`e2e/editor/video-audibility.spec.ts`, additive new file next to the frozen
`playback-sync.spec.ts`): open a video project via the ziptest bridges
(`MEDIA_ASSET` + `/fixtures/speech-2min.mp4`), assert (1) at attach the stage `<video>` is
unmuted at volume 1 with `graphPath === 'element'` (gain-authority contract), (2) after a
bridge-driven play the element clock genuinely advances (non-vacuity bar 0.25 s, 15 s ceiling —
the playback-sync measurement doctrine), the element stays unmuted, and the AudioContext
reaches `running` (the FR-107.6 gesture-parity probe precedent — a suspended context would
mean silence even unmuted; Playwright launches chromium with
`--autoplay-policy=no-user-gesture-required`). **No-regression legs** (frozen, green WITHOUT
edits): `e2e/audio-preview/clocks.spec.ts` (CC-107.2 contract + FR-107.6 probe +
gain-authority Risks) and `e2e/editor/playback-sync.spec.ts` (CC-102.2/CC-11.1/US-2.1.5).
`verify:unit` credits CC-124.1 via leading titles (`test('CC-124.1: …')` — the unit-116/117
lesson). Qualify: `src/**` changes → re-sign LAST (`corepack pnpm qualify` on the committed
tree, AFTER all `src/**` edits) and prove ACCEPT both with and without `public/samples`
(`opencode.json` stash dance if the tree is dirty).

**Test status (2026-12-10, spec authored):** the fix + the L5 spec landed together in this
session (owner-directed hotfix); the RED-before state is the defect itself — on develop
`0830eba` the stage `<video>` reads `muted === true` with `graphPath === 'none'` forever,
which is exactly what CC-124.1 leg 1 reddens.

## Completion Criteria

- [ ] **CC-124.1** (L5) On the video project: the stage `<video>` enters the stage audio
  graph at attach — `muted === false`, `volume === 1`, `graphPath === 'element'` — and a
  bridge-driven play genuinely advances the element clock while unmuted, with the
  AudioContext reaching `running` (non-vacuity + FR-107.6 parity). (RED-before: on develop
  `0830eba` the element stays muted with `graphPath === 'none'`.)
- [ ] **CC-124.2** `[MANUAL]` The owner hears video audio in real Chrome during the
  2026-12-10 test session (preview build, port 4181): play a video project, audio audible;
  recorded in the PR/session notes. Never self-ticked.

**Failure cases:** a future gate re-excluding non-audio kinds from the graph reddens CC-124.1
leg 1; a re-mute path (element property writes outside connectElement) reddens the
gain-authority contract (frozen clocks.spec Risks legs); a visualizer canvas leaking into
video projects reddens the frozen visualizer suites; a suspended-context regression reddens
leg 2's FR-107.6 parity wait.

## Risks

- **Autoplay policy drift.** Headless runs rely on Playwright's
  `--autoplay-policy=no-user-gesture-required` (the frozen clocks.spec FR-107.6 probe fails
  FIRST if that ever changes — adjudicate via the trusted-click transport pattern, never
  loosen). Real browsers gate unmuted playback on user activation; every play path
  (transport button, Space, bridge) is gesture-initiated or test-driven.
- **AudioContext lifecycle.** The graph is built at element attach (context suspended until
  the first routed play resumes it — `resumeOnPlay` → `resumeForGesture` via
  `RouterMediaClock.onActivePlay`, which fires for EVERY routed play regardless of clock
  kind). Source swaps tear down + rebuild exactly as the audio path already does.
- **Double source node on source swap.** `connectElement` guards `elementSource === null`
  per graph instance; a swap resets the graph first (`visualizer.reset()`), matching the
  existing audio-path re-decide semantics. **Carried-124 amendment (CI 2026-12-11):**
  `createMediaElementSource` binds an element to ONE context for the element's LIFETIME —
  a disposed graph does not unbind it, and a re-bind throws `InvalidStateError`. The
  un-catched video branch crashed the frozen persistence suites (source-swap flows with a
  surviving video element: CC-113.1/2/3/5, CC-114.4 — RED locally, all 5). The video
  branch now catches the bind failure and keeps the element clock (the audio path's
  `decide().catch` doctrine): the app survives the swap; the video is SILENT across such
  swaps (the element's audio stays routed to the dead context) until a per-element
  persistent-graph unit lands — the initial attach (fresh boot, the owner-reported
  defect) binds once and is audible.

## Boundaries

- **In scope:** `src/app/visualizer-runtime.ts` (onStageElement video branch),
  `src/app/context.ts` (onAttachElement + source-swap subscriber),
  `src/ui/shell/StageMedia.tsx` (header comment only),
  `e2e/editor/video-audibility.spec.ts` (new), this unit file.
- **Out of scope:** issue #121 (timeline playhead auto-follow — separate issue); audio-graph
  internals; the decoded clock; any existing test; mute/volume UI controls (no user-facing
  control exists today for either kind — a future unit); burn-in/export; `src/engine/**`.

## Docs to consult

`knowledge/architecture.md` § Playback & preview; `knowledge/design.md` § Layout preview
stage; `unit-102-editor-core-playback.md` (FR-102.3 element clock); `unit-107-audio-preview.md`
(FR-107.x graph + clock choice); `e2e/audio-preview/clocks.spec.ts` (gain-authority +
FR-107.6 probe precedent); `e2e/editor/playback-sync.spec.ts` (measurement doctrine).

## Exit gate (`knowledge/conventions.md` § Exit gates)

**Builders MUST run `corepack pnpm exec prettier --check` (write to fix) on ALL changed files +
`corepack pnpm typecheck` + `corepack pnpm test` locally BEFORE "READY TO PUSH" — `pnpm lint`
(eslint) does NOT cover prettier; the CI L0 formatting step does.**
`verify:unit --from-branch` exit 0 (CC-124.1 credited; CC-124.2 `[MANUAL]` excluded) ·
`lint` · `typecheck` · `spec-lint` · `pnpm test` (composition + audio-preview suites green) ·
`build && check-bundle` (≤ 350 KB) ·
`corepack pnpm exec playwright test e2e/editor/video-audibility.spec.ts
e2e/audio-preview/clocks.spec.ts e2e/editor/playback-sync.spec.ts --project=chromium` green ·
**source-swap regression legs (carried-124 amendment):** `e2e/persistence/reload-restores.spec.ts
e2e/persistence/new-project-integrity.spec.ts e2e/persistence/interrupted-asr.spec.ts
e2e/status/stale-chunk-self-heal.spec.ts` green (the 5 CI failures this amendment fixes — RED
before on this branch, proven locally 2026-12-11) ·
frozen byte-checks per § Boundaries (`audio-graph.ts`, `router-clock.ts`, clock
implementations, `StageMedia.tsx` render contract byte-identical) ·
`node scripts/qualification-check.ts` ACCEPT — **`src/**` changed → re-sign LAST with
`corepack pnpm qualify` on the committed tree AFTER all `src/**` edits, then prove ACCEPT
both with and without `public/samples`**.
