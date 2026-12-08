// unit-121 (CC-121.1 / FR-121.3, issue #102): the contract-pin suite for the
// --text-disabled re-pin. File-content reads (node fs) pin the DESIGN
// CONTRACT, not the DOM — knowledge/design.md:15 (the frozen token line,
// re-pinned at unit start per [RULING] 1) against src/ui/shell/workbench.css:27
// (the dark :root the builder lands), the light-theme byte-pin, the repo-wide
// declaration count, the five consumer selectors ([RULING] 3), and the WCAG
// math itself (shared tests/helpers/wcag-contrast.ts — the same formula the
// L5 legs measure with).
//
// RED-before (test-author, 2026-12-08): the dark-agreement leg fails while
// workbench.css:27 still carries #5c6470 — every other leg here is GREEN by
// design (the byte/declaration/consumer pins + the falsifiability half).
// After the builder lands, the whole suite is green; it reddens again only if
// someone re-darkens the token or adds a per-surface override (US-121.3).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { REPO_ROOT, walkFiles } from '../../helpers/repo'
import { contrastRatio } from '../../helpers/wcag-contrast'

const DESIGN_MD = '.ai-dlc/knowledge/design.md'
const WORKBENCH_CSS = 'src/ui/shell/workbench.css'
const TRANSCRIPT_CSS = 'src/ui/transcript/transcript.css'

/** The re-pinned token — frozen at #9aa2ad after this unit ([RULING] 1). */
const RE_PINNED_TOKEN = '--text-disabled: #9aa2ad'
/** --bg-raised: the disabled buttons' own background — where the L5
 *  effective-background walk stops (the transparent .ws-project-name input
 *  climbs one level to the header's --bg-panel instead). */
const DARK_SURFACE = '#1c2027'
/** The pre-ruling dark value — measured 2.73:1 on #1c2027 (issue #102). */
const OLD_TOKEN = '#5c6470'

function readLines(rel: string): string[] {
  return readFileSync(join(REPO_ROOT, rel), 'utf8').split('\n')
}

function lineAt(rel: string, oneBased: number): string {
  return readLines(rel)[oneBased - 1] ?? ''
}

describe('CC-121.1: --text-disabled contract pins (design.md ↔ workbench.css, declarations, consumers, WCAG math)', () => {
  test('CC-121.1: design.md:15 (dark token block) declares --text-disabled: #9aa2ad — the [RULING] re-pin lands first', () => {
    expect(lineAt(DESIGN_MD, 15), 'design.md:15 carries the owner-authorized re-pin (frozen at #9aa2ad afterwards — any later change needs a new ruling)').toContain(RE_PINNED_TOKEN)
  })

  test('CC-121.1: workbench.css:27 (dark :root) declares --text-disabled: #9aa2ad — the builder lands the re-pin', () => {
    expect(lineAt(WORKBENCH_CSS, 27), `workbench.css:27 must carry the re-pinned dark token (current: "${lineAt(WORKBENCH_CSS, 27).trim()}") — [RULING] 1/2: dark theme ONLY`).toMatch(/--text-disabled:\s*#9aa2ad/i)
  })

  test('CC-121.1: workbench.css:53 (light :root) still declares --text-disabled: #9aa2ad byte-identical — the light theme is untouched', () => {
    expect(lineAt(WORKBENCH_CSS, 53).trim(), 'the light-theme block is frozen byte-identical ([RULING] 2 — the themes converge by design, not by fork)').toBe(`${RE_PINNED_TOKEN};`)
  })

  test('CC-121.1: exactly two --text-disabled declarations exist repo-wide across src/**/*.css — the two :root theme blocks, no per-surface override', () => {
    const declarations = walkFiles('src')
      .filter((rel) => rel.endsWith('.css'))
      .flatMap((rel) => readLines(rel).map((text, index) => ({ where: `${rel}:${String(index + 1)}`, text }))
      )
      .filter((hit) => /--text-disabled\s*:/.test(hit.text))
    expect(declarations.map((hit) => hit.where), 'a third declaration is a per-surface override ([RULING] 3 forbids it); the only declarations are the two :root theme blocks').toEqual(['src/ui/shell/workbench.css:27', 'src/ui/shell/workbench.css:53'])
  })

  test('CC-121.1: the five --text-disabled consumer selectors are intact — not re-darkened, not removed, not overridden', () => {
    const consumers = [
      { rel: WORKBENCH_CSS, selector: '.ws-project-name:disabled', selectorLine: 113, colorLine: 114 },
      { rel: WORKBENCH_CSS, selector: '.ws-button:disabled', selectorLine: 158, colorLine: 159 },
      { rel: WORKBENCH_CSS, selector: '.ws-button-primary:disabled', selectorLine: 170, colorLine: 172 },
      { rel: WORKBENCH_CSS, selector: '.ws-style-note', selectorLine: 738, colorLine: 740 },
      { rel: TRANSCRIPT_CSS, selector: '.ts-toolbar-button:disabled', selectorLine: 585, colorLine: 586 },
    ]
    for (const consumer of consumers) {
      const lines = readLines(consumer.rel)
      expect(lines[consumer.selectorLine - 1]?.trim(), `${consumer.selector} opens at ${consumer.rel}:${consumer.selectorLine}`).toBe(`${consumer.selector} {`)
      expect(lines[consumer.colorLine - 1]?.trim(), `${consumer.selector} consumes the token at ${consumer.rel}:${consumer.colorLine} — it inherits the improved value; no special-casing ([RULING] 3)`).toBe('color: var(--text-disabled);')
    }
  })

  test('CC-121.1: WCAG math — #9aa2ad on #1c2027 clears AA (≥ 4.5:1, ≈6.34) AND #5c6470 fails it (< 4.5:1, ≈2.73 — the falsifiability pin)', () => {
    const rePinned = contrastRatio('#9aa2ad', DARK_SURFACE)
    const oldToken = contrastRatio(OLD_TOKEN, DARK_SURFACE)
    expect(rePinned, 'the re-pinned token must clear the AA 4.5:1 mandate (design.md § Focus/a11y)').toBeGreaterThanOrEqual(4.5)
    expect(rePinned, 'spec-verified arithmetic (2026-12-08): #9aa2ad on #1c2027 ≈ 6.34').toBeCloseTo(6.34, 1)
    expect(oldToken, 'the OLD token must FAIL the mandate — the suite must redden on it (FR-121.3: a pin that cannot redden is a defect)').toBeLessThan(4.5)
    expect(oldToken, 'spec-verified arithmetic (2026-12-08): #5c6470 on #1c2027 ≈ 2.73 — issue #102').toBeCloseTo(2.73, 1)
  })
})