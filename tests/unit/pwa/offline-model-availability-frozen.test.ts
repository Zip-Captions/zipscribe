// CC-206.5 (L1, static): the unit-206 frozen-surface attestation + precache
// budget guard (FR-206.5 — "frozen surfaces unchanged", spec § Technical
// Specification L1: static digest attestation, unit-303/304 pattern +
// hermetic frozen-base diff).
//
// Tiered doctrine copied from the unit-112 anchor
// (tests/unit/app/frozen-anchor.test.ts, itself the unit-304 precedent):
//   • ALWAYS: work-tree bytes AND the committed HEAD blobs match the
//     authoring-pinned SHA-256 (work-tree tamper ⇒ red; committed drift ⇒ red).
//   • Whenever the FROZEN diff base resolves: an additions-only `git diff
//     --name-status` over the frozen paths — any M/D/R/C entry reddens. The
//     base is a FROZEN permanent repo fact: 499162df180e3baf864a18157d92952438255b0c,
//     the develop HEAD unit-206's branch was cut from (verified at authoring:
//     `git merge-base --is-ancestor` green, HEAD f36e946 on top of it). It is
//     NEVER ambient (the unit-304 ambient-branch defect).
//   • When the base objects are absent (shallow CI): the diff leg is honest
//     only in a genuine CI checkout — attested via the shared Tier-B predicate.
//     Neither ⇒ RED, never vacuous.
//
// What the pin list freezes (FR-206.5):
//   - `src/engine/protocol.ts` + `src/engine/model.ts` — engine digests,
//     byte-identical (spec: "Any required edit → BLOCKED (ledger)").
//   - `src/engine/model/manager.ts` — unit-06 suite territory: NO defect was
//     proven at authoring (the panel stall is OfflineModelsPanel.tsx dropping
//     the manager's `model:progress`/state events — the panel never renders
//     them — and the offline ENGINE_INTERNAL is the ASR worker's silero-vad
//     read path, `src/workers/asr.worker.ts`, not the manager). Per the brief
//     the CURRENT contract is pinned; if the builder PROVES a manager defect
//     (spec § Boundaries: "changes need proof + separate commits"), update
//     the pin WITH that proof in the PR description — never silently.
//   - the FR-204.2 SW-denylist / cache-policy e2e legs + the unit-204
//     installability spec (frozen behaviour this unit must not regress).
//   - the `src/app/ports.ts` cache section — the ONE presence query
//     (createProductionModelCache → modelSpecPresence) whose answer the panel,
//     the jobs slice and this unit's CC-206.4 agreement legs all read.
//
// The precache-budget leg mirrors `scripts/check-bundle.mjs` § FR-204.3
// verbatim (parse the REAL generated dist/sw.js `self.__WB_MANIFEST`, measure
// against dist on disk): total ≤ 15 MiB — a 156.9 MB model CANNOT be
// precached (FR-206.3: runtime cache-first with the model cache as the
// offline source is the honest architecture; currently measured 4.90 MiB),
// and no precached URL may be /wasm/ or *.onnx (models/wasm never precached).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { isCiCheckoutContext } from '../intent/anchor-attestation'
import { isChildRun, runPnpm } from '../../helpers/repo'

const repoRoot = new URL('../../../', import.meta.url)

/** The frozen base — permanent repo fact: develop HEAD this branch was cut
 *  from (unit report: HEAD f36e946 = 499162d + the unit-206 spec commit). */
const FROZEN_BASE = '499162df180e3baf864a18157d92952438255b0c'

/** Digests pinned at unit-206 test-authoring time (branch clean at the spec
 *  commit — these are the bytes FR-206.5 freezes). */
const FROZEN: Readonly<Record<string, string>> = {
  'src/engine/protocol.ts': 'c18cbe32400326b541f9eecb00030486b73aa5170e46da91577694bfd1b24912',
  'src/engine/model.ts': 'd9b463a3c7e0d206a41832b2fb8185bfd8e1cd0ff2b564ddd45dad683b3fc5bf',
  'src/engine/model/manager.ts': 'c2d7ce0ac15ff65eaedb3add9bde491a2180c95e57ce112a823c1142994f2ef1',
  'e2e/pwa/adversarial-sw-routes.spec.ts': 'd245b8e375aab5a82980d09433140eeeca42ef87ad2ba4253db0bfc2923a3ee0',
  'e2e/pwa/cache-policy.spec.ts': '21faf11be30705ab1761a33aca3b62708e690bff94f0c82ae4b42187a416aa47',
  'e2e/pwa/installability.spec.ts': 'aa3e7e77a33ac5aa40edff8dbf909f45e0bb3dbd98b02fdb3eb46aa32b79b406',
}

const FROZEN_PATHS = Object.keys(FROZEN)

/** The `src/app/ports.ts` cache section (FR-206.1 "single source of truth" —
 *  the composition both the panel and the jobs slice read). Extracted by its
 *  exact source span so unrelated ports.ts edits (other units' seams) do not
 *  false-red this leg; the SECTION is byte-pinned. */
function portsCacheSection(source: string): string {
  const match = /export function createProductionModelCache\(\): ModelCachePort \{[\s\S]*?\n\}/u.exec(source)
  if (match?.[0] === undefined) throw new Error('src/app/ports.ts no longer exposes createProductionModelCache in the pinned shape')
  return match[0]
}
const PORTS_CACHE_SECTION_DIGEST = '6424d6a473b0b15ac12f93e5d57c25956259f55ba503d41f3fc29b30a58994a6'

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: fileURLToPath(repoRoot), encoding: 'utf8' }).trim()
}

/** Untrimmed `git show` — the committed blob must be hashed byte-exact. */
function gitBlob(rel: string): string {
  return execFileSync('git', ['show', `HEAD:${rel}`], { cwd: fileURLToPath(repoRoot), encoding: 'utf8' })
}

function sha256Of(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function readWorkTree(rel: string): Buffer {
  return readFileSync(new URL(rel, repoRoot))
}

describe('CC-206.5: the frozen engine/panel-truth surfaces are byte-identical to the authored digests', () => {
  test('CC-206.5: every frozen surface file matches its pinned SHA-256 in the work tree AND as committed at HEAD (FR-206.5 is mechanically enforced)', () => {
    const lsTree = new Map(
      git(['ls-tree', 'HEAD', '--', ...FROZEN_PATHS])
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => {
          const meta = line.slice(0, line.lastIndexOf('\t'))
          const path = line.slice(line.lastIndexOf('\t') + 1)
          const sha = meta.split(/\s+/u)[2] ?? ''
          return [path ?? '', sha] as const
        }),
    )
    for (const [rel, pinned] of Object.entries(FROZEN)) {
      expect(sha256Of(readWorkTree(rel)), `${rel} in the WORK TREE is byte-identical to the authored digest (the tests execute the work tree)`).toBe(pinned)
      const committed = lsTree.get(rel)
      expect(committed, `${rel} is committed at HEAD`).toBeTruthy()
      expect(git(['hash-object', '--', rel]), `${rel} in the work tree matches its committed blob`).toBe(committed)
      expect(sha256Of(gitBlob(rel)), `${rel} as COMMITTED at HEAD is byte-identical to the authored digest (the model reads HEAD)`).toBe(pinned)
    }
    const portsWorkTree = readWorkTree('src/app/ports.ts').toString('utf8')
    expect(sha256Of(portsCacheSection(portsWorkTree)), 'src/app/ports.ts cache section (the ONE presence query) matches its pinned digest in the work tree').toBe(PORTS_CACHE_SECTION_DIGEST)
    expect(sha256Of(portsCacheSection(gitBlob('src/app/ports.ts'))), 'src/app/ports.ts cache section matches its pinned digest as committed at HEAD').toBe(PORTS_CACHE_SECTION_DIGEST)
  })

  test('CC-206.5: the frozen surface is additions-only against 499162d whenever its objects resolve; otherwise a genuine CI checkout is attested (never vacuous)', () => {
    let baseResolves = true
    try {
      git(['cat-file', '-e', `${FROZEN_BASE}^{commit}`])
    } catch {
      baseResolves = false
    }
    if (baseResolves) {
      let baseIsAncestor = true
      try {
        execFileSync('git', ['merge-base', '--is-ancestor', FROZEN_BASE, 'HEAD'], { cwd: fileURLToPath(repoRoot), stdio: 'pipe' })
      } catch {
        baseIsAncestor = false
      }
      expect(baseIsAncestor, `${FROZEN_BASE} must be an ancestor of HEAD (the frozen base is this branch's develop ancestor — 499162d…)`).toBe(true)
    }
    if (!baseResolves) {
      expect(isCiCheckoutContext(), 'frozen base objects missing: the additions-only leg is only honest in a genuine CI checkout (shared Tier-B predicate)').toBe(true)
      return
    }
    const nameStatus = git(['diff', '--name-status', FROZEN_BASE, 'HEAD', '--', ...FROZEN_PATHS])
    const offenders = nameStatus
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .filter((line) => !line.startsWith('A\t'))
    expect(offenders, `unit-206 must not modify/delete/rename any frozen file (FR-206.5: engine digests, FR-204.2 denylist + cache-policy legs, installability, the manager + ports cache section stay byte-identical; required edits ⇒ BLOCKED/ledger):\n${offenders.join('\n')}`).toEqual([])
    // Positive anchor: the diff machinery is live on this checkout — the same
    // query WITHOUT the frozen pathspec sees this unit's own additions.
    expect(git(['diff', '--name-only', FROZEN_BASE, 'HEAD']), 'the branch adds unit-206 files (the diff leg is live, not vacuous)').toMatch(/unit-206|unit206|offline-model-availability|offline-models-panel/u)
  })
})

describe('CC-206.5: the precache budget guard (FR-204.3/FR-206.3 — models/wasm are never precached)', () => {
  // Gate-spawning doctrine (child safety): the budget probe may spawn a
  // `pnpm build`; the gate-child's frozen 30 s budget cannot host that. The
  // authoritative parent `pnpm test` and `verify:unit` execute the leg
  // (same doctrine as the unit-112 anchor's dist leg / bundle-budget.test).
  function distDir(): string {
    return resolve(fileURLToPath(repoRoot), 'dist')
  }

  function buildOnce(): void {
    if (existsSync(join(distDir(), 'index.html'))) return
    const result = runPnpm('build', [], 600_000)
    expect(result.status, `pnpm build prerequisite failed\n${result.output.slice(-4000)}`).toBe(0)
  }

  test.skipIf(isChildRun())('CC-206.5: the generated sw.js precache manifest stays ≤ 15 MiB and precaches NO wasm/model bytes (scripts/check-bundle doctrine, re-read from the real dist)', () => {
    buildOnce()
    const dist = distDir()
    const swPath = join(dist, 'sw.js')
    expect(existsSync(swPath), 'dist/sw.js exists (vite-plugin-pwa generateSW)').toBe(true)
    const swSource = readFileSync(swPath, 'utf8')
    const manifestMatch = /self\.__WB_MANIFEST\s*=\s*(\[[\s\S]*?\])/u.exec(swSource)
    const manifestJson = manifestMatch?.[1]
    expect(manifestJson, 'dist/sw.js embeds the self.__WB_MANIFEST precache manifest').toBeTruthy()
    const entries = JSON.parse(manifestJson ?? '[]') as { url?: unknown }[]
    expect(entries.length, 'the precache manifest is non-empty (FR-204.2 shell precache)').toBeGreaterThan(0)
    let total = 0
    for (const entry of entries) {
      const url = String(entry.url ?? '')
      expect(url, 'every precache entry carries a url').not.toBe('')
      expect(url.startsWith('/wasm/') || url.endsWith('.onnx'), `precache entry ${url} — /wasm/ and model bytes are NEVER precached (FR-206.3 honest architecture: runtime cache-first + the model cache as the offline source)`).toBe(false)
      const file = join(dist, url.replace(/^\//u, ''))
      expect(file.startsWith(dist) && existsSync(file) && statSync(file).isFile(), `precache entry ${url} is present in dist/`).toBe(true)
      total += statSync(file).size
    }
    // 15 MiB TOTAL budget (FR-204.3, scripts/check-bundle.mjs § FR-204.3 —
    // currently measured 4.90 MiB; a 156.9 MB model CANNOT ride the shell).
    expect(total, `precache total ${total} B exceeds the 15 MiB budget (FR-204.3)`).toBeLessThanOrEqual(15 * 1024 * 1024)
    expect(total, 'the budget leg is live: a non-empty manifest measured a nonzero total').toBeGreaterThan(0)
  })
})
