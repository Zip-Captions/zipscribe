// CC-113.6 (L1, node): the unit-113 integrity doctrine (issues #57/#58/#59/
// #70). The unit RULING is that the frozen engine contract, the unit-106
// persistence suite, the unit-101 intake leg and the unit-102/104 playback/
// transcript suites are not edited — unit-113 lands as pure additions. This
// anchor makes that ruling FALSIFIABLE at the bytes the tests execute and the
// bytes as committed (tiered attestation per the unit-304 doctrine in
// language-plumbing-anchor.test.ts).
//
//   • ALWAYS: work-tree files match the authoring-pinned SHA-256 digests AND
//     the committed blobs at HEAD match those digests (work-tree tamper ⇒ red).
//   • Whenever the FROZEN diff base resolves: an additions-only `git diff
//     --name-status` over the frozen surface — ANY M/D/R/C entry reddens.
//   • When the base does not resolve (shallow CI): the diff leg is only
//     honest in a genuine CI checkout (shared Tier-B predicate).
//   • Positive anchor: the same diff WITHOUT the pathspec sees this unit's
//     own additions (the committed unit-113 spec file), so a vacuous diff
//     cannot pass.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { isCiCheckoutContext } from './anchor-attestation'

const repoRoot = new URL('../../../', import.meta.url)

/** The frozen surface, digests pinned at unit-113 authoring time (branch
 *  clean at the spec commit 1473157 — these are the bytes the ruling freezes:
 *  engine contract, unit-106 persistence suite, jobs protocol shape, the
 *  unit-101 intake leg and the unit-102/104 playback/transcript suites). */
const FROZEN: Readonly<Record<string, string>> = {
  'src/engine/protocol.ts': 'c18cbe32400326b541f9eecb00030486b73aa5170e46da91577694bfd1b24912',
  'src/engine/model.ts': 'd9b463a3c7e0d206a41832b2fb8185bfd8e1cd0ff2b564ddd45dad683b3fc5bf',
  'tests/unit/persistence/persistence.contract.test.ts': '01838e1f40a0d6c3a497507d3b24c62eb3623e5227695ec90314f277e7c831ac',
  'tests/unit/persistence/persistence.test.ts': '0d51e634adfe4fcde519caeb7a8d060fa4142abeb7cb8edf86fb65b5231c9ee9',
  'tests/unit/persistence/gates-anchor.test.ts': '0b13d12912a4a751a6a1415abafa3774b05c01ee8ecf3a12a7008de9aff0bacf',
  'tests/unit/editor/persistence-autosave.test.ts': 'ffc7d61e03c23de389682f92fd3422645e40ea05ed09c86274974e27ef39b13f',
  'tests/unit/editor/save-indicator.test.tsx': 'f74fec0130497e606af86e60ed89a6357ecd89b9fcc50b57569e5efe3dce9516',
  'tests/unit/editor/project-list.test.tsx': 'a4d3e0748b04ff31cb4e052400a3a86ac0cba3a4032caf271b3ac6506bc0ffe0',
  'e2e/persistence/relink-fsa.spec.ts': '60b0ed8b000f61bad0e19bf439a805300e2afeb578cf6ed3aca85275ee87c49d',
  'tests/unit/workbench/unit101-api-contract.d.ts': '5db1f3262d135ffec25d30f59f2aada16f31027bac27d49f3c7f3a14e90de8c3',
  'e2e/workbench/import.spec.ts': '3deb4e38b389c45566ff517a0d3ffd8885ac95df31e13e8d410d3c8774fbced1',
  'e2e/editor/playback-sync.spec.ts': 'd278cd608e4ff194ec9bc89eaac196852728aedce1f5b9c6b02851a7f5f97d22',
}

/** Orchestrator flake-determinism [RULING] (unit-11 spec, closes #93 — the
 *  same doctrine unit-10 registered via CLOSURE_ANCHOR_AUTHORIZED_MODS):
 *  measurement-only hardening of the frozen CC-102.2 element-clock leg. The
 *  ORIGINAL base bytes stay pinned (base) and the amended bytes are pinned
 *  (head) — the amendment is itself falsifiable, the base-equality leg proves
 *  nothing but the authorized change touched the file, and every other byte
 *  of the surface keeps the strict rule. ±33 ms wrap tolerance, the >0.5 s
 *  non-vacuity bar and every other assertion are byte-preserved (see
 *  docs/spikes/2026-12-02-frozen-e2e-flake-determinism-2.md). */
const AUTHORIZED_AMENDMENTS: Readonly<Record<string, { readonly base: string; readonly head: string }>> = {
  'e2e/editor/playback-sync.spec.ts': {
    base: 'd278cd608e4ff194ec9bc89eaac196852728aedce1f5b9c6b02851a7f5f97d22',
    head: '3f2a2a94c1ff7bb6759afe2128093115de1991cfb09a22f1ebe7f00adad5da39',
  },
}

/** FROZEN diff base — a permanent repo fact, never an ambient ref (see test 2). */
const BASE = 'bc9f4d30cb88ee2e56bec5f5eaf1b9a9d88560e4'

const FROZEN_PATHS = Object.keys(FROZEN)

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: fileURLToPath(repoRoot), encoding: 'utf8' }).trim()
}

/** Untrimmed `git show` — the committed blob must be hashed byte-exact. */
function gitBlob(rev: string, rel: string): string {
  return execFileSync('git', ['show', `${rev}:${rel}`], { cwd: fileURLToPath(repoRoot), encoding: 'utf8' })
}

function sha256Of(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function readWorkTree(rel: string): Buffer {
  return readFileSync(new URL(rel, repoRoot))
}

describe('CC-113.6: the frozen engine contract, persistence suite and intake/playback suites are byte-identical to the authored digests', () => {
  test('CC-113.6: every frozen surface file matches its pinned SHA-256 in the work tree AND as committed at HEAD (the ruling is mechanically enforced)', () => {
    const lsTree = new Map(git(['ls-tree', 'HEAD', '--', ...FROZEN_PATHS]).split('\n').filter((line) => line !== '').map((line) => {
      const [meta, path] = [line.slice(0, line.lastIndexOf('\t')), line.slice(line.lastIndexOf('\t') + 1)] as const
      const sha = meta.split(/\s+/u)[2] ?? ''
      return [path ?? '', sha] as const
    }))
    let baseResolves = true
    try {
      git(['cat-file', '-e', `${BASE}^{commit}`])
    } catch {
      baseResolves = false
    }
    for (const [rel, pinned] of Object.entries(FROZEN)) {
      const amendment = AUTHORIZED_AMENDMENTS[rel]
      expect(amendment?.base ?? pinned, `${rel}: the amendment entry (unit-11 [RULING]) keeps the authored base digest`).toBe(pinned)
      const expected = amendment?.head ?? pinned
      expect(sha256Of(readWorkTree(rel)), `${rel} in the WORK TREE is byte-identical to the ${amendment === undefined ? 'authored' : 'unit-11 AUTHORIZED-AMENDED'} digest (the tests execute the work tree)`).toBe(expected)
      const committed = lsTree.get(rel)
      expect(committed, `${rel} is committed at HEAD`).toBeTruthy()
      expect(git(['hash-object', '--', rel]), `${rel} in the work tree matches its committed blob`).toBe(committed)
      expect(sha256Of(gitBlob('HEAD', rel)), `${rel} as COMMITTED at HEAD is byte-identical to the ${amendment === undefined ? 'authored' : 'unit-11 AUTHORIZED-AMENDED'} digest (the model reads HEAD)`).toBe(expected)
      if (amendment !== undefined && baseResolves) {
        expect(sha256Of(gitBlob(BASE, rel)), `${rel} as committed at the ${BASE.slice(0, 7)} base is byte-identical to the AUTHORED digest — only the authorized amendment distinguishes HEAD (falsifiable, unit-11 [RULING])`).toBe(amendment.base)
      }
    }
  })

  test('CC-113.6: the frozen surface is additions-only against the frozen base whenever its objects resolve; otherwise a genuine CI checkout is attested (never vacuous)', () => {
    // FROZEN diff base — see the module BASE (pre-unit-113 develop tip
    // bc9f4d30, the parent of the unit-113 spec commit 1473157; ambient
    // develop resolution is NOT consulted — PR #4 hermetic-probe doctrine).
    const base = BASE
    let baseResolves = true
    try {
      git(['cat-file', '-e', `${base}^{commit}`])
    } catch {
      baseResolves = false
    }
    if (!baseResolves) {
      expect(isCiCheckoutContext(), 'frozen base objects missing: the additions-only leg is only honest in a genuine CI checkout (shared Tier-B predicate — no branch-grammar gate)').toBe(true)
      return
    }
    const nameStatus = git(['diff', '--name-status', base, 'HEAD', '--', ...FROZEN_PATHS])
    const offenders = nameStatus
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .filter((line) => {
        if (line.startsWith('A\t')) return false
        const tab = line.indexOf('\t')
        const status = tab < 0 ? line : line.slice(0, tab)
        const path = tab < 0 ? '' : (line.slice(tab + 1).split('\t')[0] ?? '')
        // The ONLY tolerated non-addition entry: the unit-11 [RULING]
        // authorized amendment (M for that exact path, whose HEAD blob is
        // digest-pinned by AUTHORIZED_AMENDMENTS above; any other M/D/R/C —
        // or an amended path touched beyond its pinned head bytes — reddens).
        return !(status.startsWith('M') && AUTHORIZED_AMENDMENTS[path] !== undefined)
      })
    expect(offenders, `unit-113 must not modify/delete/rename any frozen file (ruling: engine contract, unit-106 persistence suite and unit-101/102/104 suites are untouched; sole exception: the unit-11 [RULING] digest-pinned amendment):\n${offenders.join('\n')}`).toEqual([])
    // Positive anchor: the diff machinery is live on this checkout — the same
    // query WITHOUT the frozen pathspec sees this unit's own additions (the
    // committed unit-113 spec file / suite paths).
    expect(git(['diff', '--name-only', base, 'HEAD']), 'the branch adds unit-113 files (the diff leg is live, not vacuous)').toMatch(/unit-113-project-integrity|reload-restores|new-project-integrity|interrupted-asr|project-integrity/u)
  })
})
