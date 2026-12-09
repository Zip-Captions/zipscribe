// CC-208.4 (L2): frozen surfaces for unit-208 (FR-208.4, issue #56). The fix
// lives in the trigger/visibility layer — this suite pins what must NOT move:
//
//  1. the shared-renderer import-graph rule (mirror of CC-201.5, one-renderer
//     .test.ts): only `src/engine/export/overlay.ts` paints caption text with
//     canvas text primitives — the builder may not fork a second renderer in
//     the UI; drawCaptions consumers stay the shared-renderer seams only.
//  2. `src/engine/export/overlay.ts` BYTE-FROZEN — the "assert where feasible"
//     leg of the spec's byte-identical check: a SHA-256 pin of the current
//     content. If the builder modified the frozen renderer this goes red — the
//     honest failure mode (FR-208.4: "the fix lives in the trigger/visibility
//     layer, never in the renderer's draw path"). The git-diff leg
//     (`git diff origin/develop..HEAD -- src/engine/export/overlay.ts
//     e2e/export tests/unit/commands/registry.test.ts` EMPTY) stays the
//     reviewer's check.
//
// NOT pinned here (runner/reviewer legs, per the spec's Technical
// Specification): the five golden export suites green WITHOUT edits
// (e2e/export/burn-in.spec.ts, gating.spec.ts, sidecars.spec.ts,
// unit207-burnin-surfacing.spec.ts, webkit-export.spec.ts — the test-author's
// frozen-subset run + CI), and the registry rows/labels (pinned by the
// CC-208.2 registry-pin leg in captions-toggle.test.tsx + the existing
// registry-snapshot suite).
import { describe, expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../helpers/repo'

const ALLOWED_TEXT_DRAWS = new Set([
  'src/engine/export/overlay.ts', // the single caption renderer (shared preview/burn-in)
  'src/ui/timeline/renderer.ts', // timeline clip LABELS — not captions (different surface)
  'src/ui/timeline/Timeline.tsx', // ditto (labels)
])

/** SHA-256 of src/engine/export/overlay.ts at TESTS_RED authoring (2026-12-08,
 *  develop pre-builder). Byte-frozen per FR-208.4 — a future unit that
 *  legitimately changes the shared renderer updates this pin IN THAT UNIT
 *  (registry-snapshot freeze-pin doctrine). */
const OVERLAY_SHA256 = 'f2036856942a50767f08ff2e34e78b571a65f975acd4ae94a21060757c945f30'

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(e)) out.push(p)
  }
  return out
}

describe('CC-208.4: frozen surfaces (shared renderer + export frozen)', () => {
  test('CC-208.4: only overlay.ts paints caption text with canvas text primitives — no second renderer forked in the UI', () => {
    const offenders: string[] = []
    for (const file of walk(join(REPO_ROOT, 'src'))) {
      const rel = file.startsWith(REPO_ROOT) ? file.slice(REPO_ROOT.length).replace(/^[\/]/, '') : file
      const src = readFileSync(file, 'utf8')
      if (/fillText\(|strokeText\(/.test(src) && !ALLOWED_TEXT_DRAWS.has(rel)) offenders.push(rel)
    }
    expect(offenders, 'the builder may not fork a second caption text renderer (US-3.1.4 parity)').toEqual([])
  })

  test('CC-208.4: drawCaptions consumers are the shared-renderer seams only', () => {
    const consumers: string[] = []
    for (const file of walk(join(REPO_ROOT, 'src'))) {
      const rel = file.startsWith(REPO_ROOT) ? file.slice(REPO_ROOT.length).replace(/^[\/]/, '') : file
      if (rel === 'src/engine/export/overlay.ts') continue
      if (/drawCaptions\s*\(/.test(readFileSync(file, 'utf8'))) consumers.push(rel)
    }
    // canvas adapter (preview), preset thumbnails (shared renderer), export worker (burn-in), probe frame
    for (const c of consumers) {
      expect(['src/ui/canvas/caption-renderer.ts', 'src/ui/style/presets.ts', 'src/workers/export.worker.ts', 'src/engine/export/probe-frame.ts']).toContain(c)
    }
    expect(consumers).toContain('src/ui/canvas/caption-renderer.ts') // preview wired
  })

  test('CC-208.4: src/engine/export/overlay.ts is byte-frozen (SHA-256 pin)', () => {
    const bytes = readFileSync(join(REPO_ROOT, 'src/engine/export/overlay.ts'))
    const hash = createHash('sha256').update(bytes).digest('hex')
    expect(hash, 'overlay.ts is BYTE-FROZEN for unit-208 (FR-208.4) — the fix lives in the trigger/visibility layer, never in the renderer draw path').toBe(OVERLAY_SHA256)
  })
})