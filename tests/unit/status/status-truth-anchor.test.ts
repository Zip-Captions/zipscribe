// CC-114.6 (L1, node): the unit-114 frozen doctrine (FR-114.7 / #50-A
// [RULING]): the MODEL_REGISTRY rows (registry.ts — phantom rows STAY, the
// filter belongs at the popover), the frozen engine contract
// (protocol.ts / model.ts), the PWA registration surface (src/ui/pwa/
// register.ts — the builder EXTENDS self-heal WIRING through its own surfaces
// without rewriting this file's registration contract), the whole `e2e/pwa`
// suite set, and the unit-304 friendly-label legs (#63 — popover filtering
// must not regress them) are byte-identical to the frozen base 499162d (the
// develop tip unit-114 branches from). The branch itself is additions-only
// over that surface (tiered attestation per the unit-304/unit-113 doctrine in
// tests/unit/intent/project-integrity-anchor.test.ts):
//
//   • ALWAYS: work-tree bytes, committed blobs at HEAD, AND the blobs at the
//     frozen base commit 499162df180e3baf864a18157d92952438255b0c all match
//     the pinned digests — a stronger than HEAD-only check: it proves the
//     surface was untouched SINCE the base, not merely self-consistent.
//   • Whenever the frozen base objects resolve: an additions-only `git diff
//     --name-status` over the frozen surface — ANY M/D/R/C entry reddens.
//   • When the base does not resolve (shallow CI): the diff leg is only
//     honest in a genuine CI checkout (shared Tier-B predicate).
//   • Positive anchor: the same diff WITHOUT the pathspec sees unit-114's own
//     additions, so a vacuous diff cannot pass.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { isCiCheckoutContext } from '../intent/anchor-attestation'

const repoRoot = new URL('../../../', import.meta.url)

/** The frozen base: develop tip 499162d (permanent repo object, the tip
 *  unit-114's spec commits sit on — NOT an ambient ref). */
const FROZEN_BASE = '499162df180e3baf864a18157d92952438255b0c'

/** The frozen surface, digests pinned at unit-114 authoring — verified equal
 *  to the blobs at FROZEN_BASE (`git show <base>:<path> | sha256sum`, re-run
 *  at authoring for every row). */
const FROZEN: Readonly<Record<string, string>> = {
  // MODEL_REGISTRY rows — FROZEN (#50-A ruling: filter at the popover, never
  // here; the phantom rows stay as pinned registry truth).
  'src/engine/model/registry.ts': 'fc696514956039d3c239300e4232c147144177eaa8758e20b431522bccf67e98',
  // The frozen engine contract.
  'src/engine/protocol.ts': 'c18cbe32400326b541f9eecb00030486b73aa5170e46da91577694bfd1b24912',
  'src/engine/model.ts': 'd9b463a3c7e0d206a41832b2fb8185bfd8e1cd0ff2b564ddd45dad683b3fc5bf',
  // The PWA registration surface (the stale-chunk self-heal wires THROUGH it;
  // the file itself stays as authored).
  'src/ui/pwa/register.ts': '5dfed7a15aaae00cd88b51c9bc51102a9af41446853331428474512a9cdebaff',
  // unit-304 #63 friendly-label legs — the popover filtering must not
  // regress the labels or the leg that pins them.
  'src/ui/language-labels.ts': '9a53a4eb16ea51a2b96d2332cc18ab0e99e258213334388a65eda64de8226076',
  'tests/unit/workbench/transcribe-popover-labels.test.tsx': '566aa3cee12ef5b62c39f53ca5d3d84084585fd22196fd80bb2bbab68f2670cb',
  // The e2e/pwa suite (unit-204/206 territory — untouched by unit-114).
  'e2e/pwa/adversarial-headers.spec.ts': 'fd7e305508b019707fc72b646219a6bf95b28059793a14d1bb4916eb9e7bddab',
  'e2e/pwa/adversarial-launch-queue.spec.ts': 'd628390a40d03dd48d2d601d7b09b86af5dbffe04f899eae7433ddb89d7a95c0',
  'e2e/pwa/adversarial-persist-confirm.spec.ts': '53d749b09a63db539094b1fdcc5f4d04cc0d1f88cab7426603ec8d3fdbbc7c61',
  'e2e/pwa/adversarial-sw-routes.spec.ts': 'd245b8e375aab5a82980d09433140eeeca42ef87ad2ba4253db0bfc2923a3ee0',
  'e2e/pwa/cache-policy.spec.ts': '21faf11be30705ab1761a33aca3b62708e690bff94f0c82ae4b42187a416aa47',
  'e2e/pwa/installability.spec.ts': 'aa3e7e77a33ac5aa40edff8dbf909f45e0bb3dbd98b02fdb3eb46aa32b79b406',
  'e2e/pwa/integrated.spec.ts': '3f816ec4945b00dae27111649ad2e87f7fea8e25c688c5aad2e8310a03f670d3',
  'e2e/pwa/launch-queue.spec.ts': 'fb73113f0fd0285db1ac6b6415f2b194c0cf40e5fecd79154407e63fb124b32e',
  'e2e/pwa/models-panel.spec.ts': 'fdcc4123aa99269021c6b6b35716aaa1f2d2927893fd30153d0f85a5a627427c',
  'e2e/pwa/offline.spec.ts': 'cabc59c8869d6c1d72c4938e2c622d21ee456c237671a2b5899f78e8ea62fbd1',
  'e2e/pwa/update.spec.ts': 'e64ba9667c9bf1923d1af96f054b797e2b008623ffd8de152bccbd7d567ceba9',
}

/** Orchestrator flake-determinism [RULING] (unit-11 spec, closes #93 — the
 *  same doctrine unit-10 registered via CLOSURE_ANCHOR_AUTHORIZED_MODS):
 *  measurement-only hardening of the frozen CC-204.8 offline-autosave leg —
 *  open-completed wait + pending-work witness + debounce flush + the
 *  service's own write-confirmation replaced the fixed-sleep race; the
 *  IDB-row persistence assertion (updatedAt advance, 30 s ceiling) is
 *  byte-preserved. The ORIGINAL base bytes stay pinned (base) and the
 *  amended bytes are pinned (head) — falsifiable, everything else stays
 *  byte-strict (docs/spikes/2026-12-02-frozen-e2e-flake-determinism-2.md).
 *
 *  unit-117 [RULING] additions (unit-117 spec, closes #64 — Baseline-2023
 *  native-`<dialog>` doctrine): the ⋯ menu button now exposes the accessible
 *  name "More" (unit-117 CC-117.1 criterion; the glyph stays as the visible
 *  text). The e2e/pwa legs that selected the opener by `getByRole('button',
 *  { name: '⋯' })` mechanically required the selector rename — assertion-for-
 *  assertion byte-preserved otherwise (only the name string of that selector
 *  differs; the same round of edits also updated the two sibling e2e/pwa
 *  specs' identical `⋯` selector). Amendment `base` digests stay the AUTHORED
 *  pins (falsifiable), `head` pins the renamed bytes. */
const AUTHORIZED_AMENDMENTS: Readonly<Record<string, { readonly base: string; readonly head: string }>> = {
  'e2e/pwa/integrated.spec.ts': {
    base: '3f816ec4945b00dae27111649ad2e87f7fea8e25c688c5aad2e8310a03f670d3',
    head: '12e7b1a91da481b8caca5bce5ceb68a9aea334bc6344fd4f2c4b1a6411ca29bf',
  },
  'e2e/pwa/adversarial-persist-confirm.spec.ts': {
    base: '53d749b09a63db539094b1fdcc5f4d04cc0d1f88cab7426603ec8d3fdbbc7c61',
    head: '4ccdc5320c163229d0ac539e56ad03be0260e1db9e7e21ddf89767823e260a92',
  },
  'e2e/pwa/models-panel.spec.ts': {
    base: 'fdcc4123aa99269021c6b6b35716aaa1f2d2927893fd30153d0f85a5a627427c',
    head: '3909ab8596dbf1952d6a4af8ced758eb0dacab8efc1719279f09978b1b50f5f1',
  },
}

const FROZEN_PATHS = Object.keys(FROZEN)

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: fileURLToPath(repoRoot), encoding: 'utf8' }).trim()
}

/** Untrimmed `git show` — committed blobs are hashed byte-exact. */
function gitBlob(rev: string, rel: string): string {
  return execFileSync('git', ['show', `${rev}:${rel}`], { cwd: fileURLToPath(repoRoot), encoding: 'utf8' })
}

function sha256Of(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

describe('CC-114.6: the frozen registry/engine/PWA-registration/e2e-pwa/unit-304-label surface is byte-identical to the 499162d base and the branch is additions-only over it', () => {
  test('CC-114.6: every frozen file matches its pinned SHA-256 in the work tree, as committed at HEAD, AND as committed at the 499162d frozen base (untouched since the base — not merely self-consistent)', () => {
    let baseResolves = true
    try {
      git(['cat-file', '-e', `${FROZEN_BASE}^{commit}`])
    } catch {
      baseResolves = false
    }
    const lsTree = new Map(
      git(['ls-tree', 'HEAD', '--', ...FROZEN_PATHS])
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => {
          const meta = line.slice(0, line.lastIndexOf('\t'))
          const path = line.slice(line.lastIndexOf('\t') + 1) ?? ''
          const sha = meta.split(/\s+/u)[2] ?? ''
          return [path, sha] as const
        }),
    )
    for (const [rel, pinned] of Object.entries(FROZEN)) {
      const amendment = AUTHORIZED_AMENDMENTS[rel]
      expect(amendment?.base ?? pinned, `${rel}: the amendment entry (unit-11 [RULING]) keeps the authored base digest`).toBe(pinned)
      const expected = amendment?.head ?? pinned
      expect(sha256Of(readFileSync(new URL(rel, repoRoot))), `${rel} in the WORK TREE is byte-identical to the ${amendment === undefined ? 'authored' : 'unit-11 AUTHORIZED-AMENDED'} digest (the tests execute the work tree)`).toBe(expected)
      const committed = lsTree.get(rel)
      expect(committed, `${rel} is committed at HEAD`).toBeTruthy()
      expect(git(['hash-object', '--', rel]), `${rel} in the work tree matches its committed blob`).toBe(committed)
      expect(sha256Of(gitBlob('HEAD', rel)), `${rel} as COMMITTED at HEAD is byte-identical to the ${amendment === undefined ? 'authored' : 'unit-11 AUTHORIZED-AMENDED'} digest`).toBe(expected)
      if (baseResolves) {
        expect(sha256Of(gitBlob(FROZEN_BASE, rel)), `${rel} as committed at the ${FROZEN_BASE.slice(0, 7)} frozen base is byte-identical to the AUTHORED digest — ${amendment === undefined ? 'the surface was never touched since the base' : 'only the authorized amendment distinguishes HEAD (falsifiable, unit-11 [RULING])'}`).toBe(amendment?.base ?? pinned)
      }
    }
  })

  test('CC-114.6: the frozen surface is additions-only against the 499162d base whenever its objects resolve; otherwise a genuine CI checkout is attested (never vacuous)', () => {
    let baseResolves = true
    try {
      git(['cat-file', '-e', `${FROZEN_BASE}^{commit}`])
    } catch {
      baseResolves = false
    }
    if (!baseResolves) {
      expect(isCiCheckoutContext(), 'frozen base objects missing: the additions-only leg is only honest in a genuine CI checkout (shared Tier-B predicate — no branch-grammar gate)').toBe(true)
      return
    }
    const nameStatus = git(['diff', '--name-status', FROZEN_BASE, 'HEAD', '--', ...FROZEN_PATHS])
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
    expect(offenders, `unit-114 must not modify/delete/rename any frozen file (#50-A ruling + FR-114.7: MODEL_REGISTRY, protocol/model, register.ts, e2e/pwa/** and the unit-304 label legs stay as authored; sole exception: the unit-11 [RULING] digest-pinned amendment):\n${offenders.join('\n')}`).toEqual([])
    // Positive anchor: the diff machinery is live on this checkout — the same
    // query WITHOUT the frozen pathspec sees this unit's own additions.
    expect(git(['diff', '--name-only', FROZEN_BASE, 'HEAD']), 'the branch adds unit-114 files (the diff leg is live, not vacuous)').toMatch(/unit-114-status-truth|e2e\/status\/|tests\/unit\/status\//u)
  })
})
