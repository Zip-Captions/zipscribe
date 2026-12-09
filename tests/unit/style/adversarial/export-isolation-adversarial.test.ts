// ADVERSARY unit-208 — export-path isolation + frozen-surface verification
// (FR-208.4 / US-3.1.4, issue #56). The ⌘\ visibility controller is UI-side
// view plumbing (src/ui/canvas/caption-visibility.ts); the export path must
// NEVER observe it — burn-in output is unchanged whether the preview is
// hidden or not (FR-208.4: "the fix lives in the trigger/visibility layer,
// never in the renderer's draw path"). These legs pin the static isolation
// (the golden export suites' green-without-edits run stays the runner's
// functional proof):
//
//   - no engine/worker module can reach the UI (or the visibility
//     controller) — the import direction is one-way;
//   - the visibility gate (`isVisible`) exists ONLY in the preview renderer
//     wiring, and the export worker's drawCaptions call carries no
//     visibility dependency;
//   - the frozen-surface git leg: the builder's diff touches exactly the
//     five claimed src files — the shared renderer, the registry rows,
//     StyleTab, the golden export suites, fixtures, pins and the playwright
//     config are untouched (skipIf: refs unavailable, e.g. shallow CI
//     clones — the durable SHA-256 pin lives in overlay-import-graph-208).
import { describe, expect, test } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../../helpers/repo'

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(e) && !/\.test\.tsx?$/.test(e)) out.push(p)
  }
  return out
}

function relOf(file: string): string {
  return file.startsWith(REPO_ROOT) ? file.slice(REPO_ROOT.length).replace(/^[\/]/, '') : file
}

/** Imports that reach from engine/workers into the UI layer (any depth). */
const UI_IMPORT = /['"]@ui\/|['"](?:\.\.?\/){1,4}ui\//

describe('ADVERSE-208.7: the export path cannot reach the UI visibility controller', () => {
  test('ADVERSE-208.7a: no engine/worker module imports src/ui or caption-visibility — the import direction is one-way', () => {
    const offenders: string[] = []
    for (const root of ['src/engine', 'src/workers']) {
      for (const file of walk(join(REPO_ROOT, root))) {
        const rel = relOf(file)
        const src = readFileSync(file, 'utf8')
        if (UI_IMPORT.test(src) || src.includes('caption-visibility') || src.includes('@ui/')) offenders.push(rel)
      }
    }
    expect(offenders, 'the visibility controller (and the whole UI layer) must be unreachable from engine/workers — US-3.1.4 preview/burn-in parity stands on the shared renderer only').toEqual([])
  })

  test('ADVERSE-208.7b: the visibility gate is UI-only — isVisible exists solely in the preview renderer wiring; the export worker\'s drawCaptions call carries no visibility dependency', () => {
    const gateFiles: string[] = []
    for (const file of walk(join(REPO_ROOT, 'src'))) {
      const rel = relOf(file)
      if (readFileSync(file, 'utf8').includes('isVisible')) gateFiles.push(rel)
    }
    expect(gateFiles.sort(), 'the ⌘\ gate lives ONLY in the preview renderer + its StageMedia wiring — the engine drawCaptions never sees it').toEqual(['src/ui/canvas/caption-renderer.ts', 'src/ui/shell/StageMedia.tsx'])

    const worker = readFileSync(join(REPO_ROOT, 'src/workers/export.worker.ts'), 'utf8')
    expect(worker, 'the export worker renders through the shared drawCaptions').toContain('drawCaptions(')
    expect(worker, 'the worker call carries NO visibility dependency — burn-in renders every cue regardless of preview state').not.toMatch(/isVisible|caption-visibility|hidden/)

    const engineOverlay = readFileSync(join(REPO_ROOT, 'src/engine/export/overlay.ts'), 'utf8')
    expect(engineOverlay, 'the shared renderer has no visibility notion — the gate is applied by the CALLER (UI), never by the draw path').not.toContain('isVisible')
  })
})

describe('ADVERSE-208.8: frozen surfaces — the builder touched exactly the claimed files', () => {
  const refsAvailable = ((): boolean => {
    try {
      execFileSync('git', ['rev-parse', '--verify', 'a6a72a1^{commit}'], { cwd: REPO_ROOT, stdio: 'pipe' })
      execFileSync('git', ['rev-parse', '--verify', 'fd6be6d^{commit}'], { cwd: REPO_ROOT, stdio: 'pipe' })
      return true
    } catch {
      return false
    }
  })()

  test.skipIf(!refsAvailable)('ADVERSE-208.8: the builder diff (TESTS_RED..spec-correction) touches exactly the five claimed src files — renderer, registry, StyleTab, golden export suites, fixtures, pins and playwright config untouched', () => {
    const out = execFileSync('git', ['diff', '--name-only', 'a6a72a1..fd6be6d'], { cwd: REPO_ROOT, encoding: 'utf8' })
    const files = out
      .split('\n')
      .filter((line) => line !== '')
      .sort()
    expect(files, 'the builder\'s claimed surface — five src files + the unit spec doc, nothing else').toEqual(
      [
        '.ai-dlc/styling-and-export/unit-208-overlay-preview-style-sync.md',
        'src/ui/canvas/caption-renderer.ts',
        'src/ui/canvas/caption-visibility.ts',
        'src/ui/canvas/overlay.ts',
        'src/ui/commands/useEditorCommands.ts',
        'src/ui/shell/StageMedia.tsx',
      ].sort(),
    )
    for (const frozen of ['src/engine/export/overlay.ts', 'src/ui/commands/registry.ts', 'src/ui/commands/registry.test.ts', 'src/ui/style/StyleTab.tsx', 'playwright.config.ts', 'package.json', 'pnpm-lock.yaml']) {
      expect(files, `${frozen} is frozen for unit-208 (FR-208.4/FR-208.5)`).not.toContain(frozen)
    }
    expect(files.filter((f) => f.startsWith('e2e/export/')), 'the golden export suites stay green WITHOUT edits').toEqual([])
    expect(files.filter((f) => f.startsWith('fixtures/')), 'fixtures untouched').toEqual([])
    expect(files.filter((f) => f.startsWith('tests/unit/commands/')), 'the registry snapshot suite untouched').toEqual([])
  })
})