// Shared Tier-B legality predicate for the closure-suite anchors
// (tests/unit/intent/styling-and-export-anchor.test.ts CC-205.4 and
// tests/unit/intent/caption-translation-anchor.test.ts CC-303.4 — the
// tiered CI-robust attestation, unit-205 doctrine).
//
// From first principles: the committed-blob attestation is IDENTITY-FREE —
// it proves the closure surface exists as committed blobs at HEAD and that
// the work tree the tests execute matches them byte-for-byte. Tier A (the
// additions-only diff vs the develop merge-base) is the deep tampering
// check, but it PHYSICALLY requires develop objects, which a shallow
// PR-merge-ref CI checkout does not have. Tier-B therefore attests exactly
// one thing: THIS IS A GENUINE CI CHECKOUT — the context in which the
// blob attestation is the honest, complete proof. It is not a branch-
// grammar gate: the anchors SHIP ON DEVELOP and run in every PR's CI
// (docs, fix, chore, anything), so any grammar requirement false-reds
// legitimate PRs while blocking nothing real — forging the source-branch
// ref on a genuine PR mislabels the job but cannot weaken the blob
// attestation (branch protection owns PR identity; the committed-M/D/R
// check is Tier A's, and it needs develop objects). (History: round 3
// required the ai-dlc/<intent>/<unit-stem> grammar — docs PR #47 reddened
// both anchors' Tier-B guard and was reverted here in round 4.)
//
// The never-vacuous property is preserved: with no CI context at all
// (GITHUB_ACTIONS unset, or set alone with no branch/pull ref) Tier-B is
// RED — Tier-B exists solely for the shallow CI checkout, never as a local
// escape hatch when develop objects are simply missing.
//
// "All existing suites still green" stays verifier-owned via junit-trust
// (nonzero spawn ⇒ zero credit).

/** The GitHub CI branch context: GITHUB_HEAD_REF (PR jobs) wins, else the
 *  GITHUB_REF head name (branch-push jobs); '' when neither is set. */
export function ciBranchFromEnv(env: Record<string, string | undefined> = process.env): string {
  const headRef = (env.GITHUB_HEAD_REF ?? '').trim()
  if (headRef !== '') return headRef
  return (env.GITHUB_REF ?? '').trim().replace(/^refs\/heads\//u, '')
}

/** True only for a genuine GitHub Actions checkout: GITHUB_ACTIONS=true
 *  (runner-injected) AND some branch/pull context (a non-empty
 *  GITHUB_HEAD_REF, or GITHUB_REF under refs/heads/). NO branch-grammar
 *  requirement — the anchors run on every PR. */
export function isCiCheckoutContext(env: Record<string, string | undefined> = process.env): boolean {
  if ((env.GITHUB_ACTIONS ?? '').trim() !== 'true') return false
  if ((env.GITHUB_HEAD_REF ?? '').trim() !== '') return true
  return /^refs\/heads\/.+$/u.test((env.GITHUB_REF ?? '').trim())
}

/** The committed TEST-SURFACE files the two closure anchors are allowed to
 *  see as `M` (modify) entries in the Tier-A additions-only diff. Every
 *  entry is a documented, orchestrator-authorized exception riding the
 *  merged branch (PR #43); any other M/D/R/C entry still reddens, so
 *  tampering with any other committed test file stays falsifiable. */
export const CLOSURE_ANCHOR_AUTHORIZED_MODS: readonly string[] = [
  // unit-303 FR-303.1 (orchestrator authorization 2026-11-24, reviewer F-1):
  // the identical-id split L1 cases + the corrected stub pin that had
  // encoded the onBlockSplit bug (strictly-strengthening, domain.md inv. 10).
  'tests/unit/translate/track-rules.test.ts',
  'tests/unit/editor/translations-stub.test.ts',
  // unit-303 CI round 3 (orchestrator instruction): Tier-B must attest CI
  // context, not PR identity — both units' anchors + this shared helper are
  // legitimately touched on either unit's branch.
  'tests/unit/intent/styling-and-export-anchor.test.ts',
  'tests/unit/intent/caption-translation-anchor.test.ts',
  'tests/unit/intent/anchor-attestation.ts',
  // unit-113 (brief adjudicate-or-disclose authorization): the unit-110
  // positive anchor resolve-gated with the sibling pattern (24d4342) —
  // branches cut after unit-110 landed carry its additions BELOW the merge
  // base, making the unconditioned unit-110-regex leg guaranteed-red there.
  // Digest and offender legs untouched; liveness attested by the branch's
  // own non-empty diff or the shared Tier-B predicate (never vacuous).
  'tests/unit/transcript/qc-engine-frozen-anchor.test.ts',
  // unit-09 FR-09.1 (#69): the diar lane now also carries the protocol's
  // `{ t: 'loadModels' }` post (jobs.ts, #69 root-cause fix — the same ruling
  // as the pre-authorized src/state/jobs.test.ts ofTag amendment, 412b65e
  // precedent). The committed popover pin was amended strictly-strengthening:
  // it counts the DIARIZE-tagged posts (exact original intent) and only ADDS a
  // pin that loadModels was posted — no existing assertion removed.
  'tests/unit/workbench/transcribe-popover.test.tsx',
  // unit-10 FR-10.1/FR-10.2 (orchestrator flake-determinism [RULING] 2026-12-01):
  // the frozen CC-09.2 diarization split pin was hardened to a permutation-safe
  // per-word accuracy (wordSpeakerAccuracy ≥0.85) and the frozen CC-103.4 zoomKey
  // p95 to warmup+median-of-rounds — budgets (16 ms / 0.85) and every non-vacuity
  // guard byte-identical, non-vacuity re-proven by reviewer mutation kill-check.
  // Strictly measurement-robustness, no assertion removed.
  'e2e/diarization/app-diarization.spec.ts',
  'e2e/timeline/perf-10k-latency.spec.ts',
  // unit-115 (orchestrator-authorized scope, #67, PR #92): the UX-walk
  // harness template is scripts/** tooling (never app src/**) — this branch
  // legitimately fixes its 8 filed defects, incl. the SECURITY-03
  // evidence-artifact text leak (import resolves via @playwright/test,
  // local-date evidence folder, in-repo downloadsPath, ancestor-aware
  // panelOverlaps, WritableStream picker stub; 9ac0cd2).
  'scripts/ux-walk.template.mjs',
  // unit-11 FR-11.1/FR-11.2 (orchestrator flake-determinism [RULING], unit file
  // closes #93): the frozen CC-102.2 element-clock non-vacuity became an
  // event-driven play-ready + witnessed-max-advance gate (±33 ms wrap tolerance
  // and the >0.5 s advance bar byte-identical) and the frozen CC-204.8 offline
  // autosave wait became event-driven (open-completed + pending-work witness +
  // debounce flush + service write-confirmation) with the IDB-row persistence
  // assertion byte-preserved. No budget or assertion removed; non-vacuity
  // re-proven by mutation kill-check (docs/spikes/2026-12-02-…). The two
  // digest anchors carry the matching base-pinned amendment entries.
  'e2e/editor/playback-sync.spec.ts',
  'e2e/pwa/integrated.spec.ts',
  // The two digest anchors that carry the matching base-pinned
  // AUTHORIZED_AMENDMENTS entries above are themselves legitimately modified
  // by this registration (the amendment machinery lives in-file — same
  // round-3 pattern as both closure anchors + this helper).
  'tests/unit/intent/project-integrity-anchor.test.ts',
  'tests/unit/status/status-truth-anchor.test.ts',
  // unit-116 (orchestrator [RULING] 2026-12-02, unit-116-popover-menu-dismissal
  // #62): the ADDITIVE registry EXTENDS — the `overlay.close` (Escape, when:
  // overlay-open) row + `overlay-open` gate + registerOverlayOpenReader —
  // requires these five committed test-surface files to be EXTENDED, each
  // additively (no frozen row/field/assertion removed; byte-identity of the
  // frozen table re-proven by the CC-116.6 digest set in
  // src/ui/commands/registry.test.ts and by merge-frozen-anchor's own
  // no-binding-row-removed leg): the two unit-105 contract d.ts sidecars gain
  // the overlayOpen context field / resolve-context field; the design-table
  // oracle gains the orchestrator-added design.md "Close topmost overlay"
  // contract row (registry-snapshot doctrine: new binding = new row first);
  // the dispatch sweep gains the overlay-open gate arm (mirroring its own
  // search-open arm); merge-frozen-anchor re-pins the two EXTENDS digests
  // per the [RULING]; and the shared mount helper gains the optional `pwa`
  // slot the L2 dismissal suites mount (frozen mounts byte-identical — the
  // option defaults off).
  'tests/unit/commands/dispatch-suppression.test.tsx',
  'tests/unit/commands/helpers/design-table.ts',
  'tests/unit/commands/unit105-api-contract.d.ts',
  'tests/unit/commands/unit105-registry-augmentation.d.ts',
  'tests/unit/transcript/merge-frozen-anchor.test.ts',
  'tests/unit/workbench/helpers/mount.tsx',
  // unit-117 (spec [RULING] Baseline-2023 native `<dialog>`, closes #64): the
  // migrated overlays (About / Offline models + download confirm / Export)
  // became native modals and the ⋯ button exposes the accessible name "More"
  // (CC-117.1). These committed surfaces carry the mechanically-forced
  // adaptations — every one additive or selector-string-only: the six e2e
  // specs' `getByRole('button', { name: '⋯' })` selectors renamed to
  // { name: 'More' } (no assertion added, removed or weakened);
  // stale-chunk-self-heal gains the pre-confirm Esc step the native modal's
  // top-layer occlusion now requires (prompt-survival assertion added, none
  // removed); and vitest.config.ts registers the jsdom showModal/close/inert
  // shim (src/test-support/dialog-polyfill.ts) — jsdom 30.1.3 implements
  // neither dialog methods nor inert, so the L2 a11y suite would otherwise
  // mock away the unit under test. The three e2e/pwa specs' new bytes are
  // additionally digest-pinned by status-truth-anchor's AUTHORIZED_AMENDMENTS.
  'e2e/offline/offline-model-availability.spec.ts',
  'e2e/pwa/adversarial-persist-confirm.spec.ts',
  'e2e/pwa/integrated.spec.ts',
  'e2e/pwa/models-panel.spec.ts',
  'e2e/status/overlay-dismissal.spec.ts',
  'e2e/status/popover-truth.spec.ts',
  'e2e/status/stale-chunk-self-heal.spec.ts',
  'vitest.config.ts',
  // unit-118 (orchestrator adjudication Option A, unit-118 #66): the [RULING]
  // (undo = transcript edits only; the caption import is JOB OUTPUT recorded
  // via applyWithoutHistory, and media/captions removal is an EXPLICIT menu
  // action — not an undo step) SUPERSEDES the pre-#66 "import = one undo step"
  // assertion inside the frozen CC-104.7 flow. The amendment is SURGICAL (only
  // the import-undo assertions changed: `import = one undo step`→`ZERO` and the
  // five downstream offsets shifted −1, each genuine step still +1 over the
  // previous; every report/QC-jump/retime/align/word-timing assertion is
  // byte-preserved) and the flow ADDS a new deterministic CC-104.7 leg proving
  // a genuine edit made BEFORE the import still undoes while ⌘Z after the
  // import keeps the imported rows. falsifiable: base pinned to the true
  // original blob (d1c28a1), head pinned to the amended bytes — a tamper
  // reddens both the digest leg and the base-equality leg in
  // frozen-anchor.test.ts, whose AUTHORIZED_AMENDMENTS machinery is the other
  // M entry here (the round-3 in-file pattern: the anchor that carries the
  // amendment is itself legitimately touched).
  'e2e/transcript/import-qc-flow.spec.ts',
  'tests/unit/app/frozen-anchor.test.ts',
  // unit-119 (orchestrator [RULING] 2, unit-119-error-copy-integrity #65):
  // the frozen CC-107.8 degradation leg carries the ONE ruling-authorized
  // test-file edit of this unit — a FAITHFUL replacement asserting the
  // honest "Not reported by container" copy (strictly stronger: specific
  // copy instead of any em-dash; the leg still proves "no crash + degrades
  // honestly when the probe lacked them"). The 44100 Hz pin, the
  // no-resolution/fps rows, the video-card leg and the codec-row em-dashes
  // are byte-preserved; the reviewer verifies the diff is exactly this
  // replacement (recorded: ledger entry + unit report + PR body per the
  // [RULING]).
  'tests/unit/audio-preview/audio-ui.test.tsx',
  // unit-121 (orchestrator adjudication, unit-121-disabled-contrast-token
  // #102, plan § W3 REQUIRED regression leg): the computed-contrast legs are
  // ADDITIVE in e2e/workbench/accessibility.spec.ts — three new CC-121.2
  // tests in a new describe (same ZIPSCRIBE_CHILD skip guard); the two
  // frozen CC-101.5 test bodies are byte-identical (builder-verified: the
  // only deletion is the import-line extension). Falsifiable: any other
  // M/D/R/C entry still reddens both closure anchors.
  'e2e/workbench/accessibility.spec.ts',
]
