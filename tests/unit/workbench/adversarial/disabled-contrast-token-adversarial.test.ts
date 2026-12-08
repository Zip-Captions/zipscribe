// ADVERSARY unit-121 — the --text-disabled re-pin under hostile change
// (issue #102, [RULING] 1-4, FR-121.1-.4). The builder's surface is ONE line
// (workbench.css:27) plus two new test surfaces: the L2 contract-pin suite
// (tests/unit/workbench/disabled-contrast-token.test.ts) and the additive L5
// computed-contrast legs (e2e/workbench/accessibility.spec.ts). These legs
// attack the TEST SURFACES themselves — the pins that are supposed to keep
// the token frozen — and pin every attack that HELD:
//
//   PINS (green, mutation-detecting):
//   - P-1: falsifiability — the dark-agreement regex rejects the old token
//     (#5c6470) and the suite carries its WCAG falsification half. Attack 1:
//     reverting workbench.css:27 reddened exactly the agreement leg (L2,
//     measured 2026-12-08); the L5 RED-before evidence (2.98/2.73/2.73) was
//     the test-author's.
//   - P-2: vacuity — the EMPTY leg carries its mandated non-vacuity gate;
//     absent controls are skipped, never phantom-measured. Attack 2 probe:
//     EMPTY presents 3 disabled controls; LOADED + ERROR present
//     export-button disabled (measured live 2026-12-08, probe).
//   - P-3: background resolution — the walk-up-while-transparent exists and
//     an unresolved background reddens. Attack 3 probe: the disabled
//     project-name input resolves via header.ws-header (#15181d → 6.90:1),
//     the buttons self-draw #1c2027 (6.34:1); a page-bg measurement would
//     read 8.15:1 — inflated, the false-green direction.
//   - P-4..P-7: the declaration-count, design-agreement, light byte-pin and
//     consumer pins each redden on their dedicated tamper (attacks 4-7,
//     measured: exactly one leg red per tamper, tree restored).
//   - P-8: the enabled-button invariant pins exact colors (attack 8:
//     --text-primary tamper reddened the LOADED leg at the project-name pin).
//   - P-9: the closure-anchor registration — frozen CC-101.5 body
//     byte-identical to develop, and an UNAUTHORIZED M entry still reddens
//     the additions-only predicate (scratch-committed tests/helpers/repo.ts
//     red it: "expected [ 'M tests/helpers/repo.ts' ] to deeply equal []").
//   - P-10: one formula, two layers — both surfaces import the shared
//     tests/helpers/wcag-contrast.ts; canonical 21:1 + reference values.
//
//   FINDINGS (test.fails — the leg asserts the CONTRACT; it fails against the
//   current implementation, which is the finding; when the fixer lands a fix
//   the leg flips red and must be re-pointed at the contract):
//   - F-1: the LOADED leg has no absence-recording branch. FR-121.2: "if a
//     state presents no disabled header control, the leg records that
//     observation in its assertion message rather than passing vacuously
//     across the board" — the ERROR leg implements it (the
//     `disabled.length === 0` annotation), the LOADED leg cannot: a future
//     all-enabled LOADED state (blocks seeded, nothing running) passes its
//     disabled loop with ZERO measurements and records nothing. Latent today
//     (export-button is disabled in the seeded flow) — textual violation of
//     the § Risks mitigation "each state's leg ... records absence
//     explicitly".
//   - F-2: an alpha-suffixed token (#9aa2ad4d, 30% alpha) false-greens BOTH
//     layers: the L2 dark-agreement regex is a bare prefix with no terminator
//     (matches #9aa2ad4d), and the shared parseRgb silently drops foreground
//     alpha. Measured live 2026-12-08: the disabled label renders at 1.75:1
//     (blended over #1c2027) while every gate reads 6.34:1 — a token 2.6×
//     below the AA mandate passes the whole contract surface. US-121.3's
//     "the contract-pin suite and the computed-contrast leg reddened it" is
//     false for this attack.
//   - F-3: a per-surface color override inserted INSIDE a consumer rule
//     (later declaration wins the cascade) evades the contract-pin suite for
//     the two tail consumers (.ws-style-note workbench.css:740,
//     .ts-toolbar-button:disabled transcript.css:586): the single-line pins
//     still read their frozen coordinates, the declaration count is
//     unchanged (no new --text-disabled declaration), and neither surface is
//     a header control the L5 legs measure. Demonstrated: the insertion
//     leaves the whole L2 suite green while the control renders 2.73:1.
//     [RULING] 3 forbids per-surface overrides; the suite cannot see one.
//
// Red tests here are FINDINGS; green tests are honest passes. Every leg is
// additive — no existing file is touched. SECURITY-03: every asserted string
// is a color, selector or code — no content text anywhere.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { REPO_ROOT, walkFiles } from '../../../helpers/repo'
import { contrastRatio } from '../../../helpers/wcag-contrast'
import { CLOSURE_ANCHOR_AUTHORIZED_MODS } from '../../intent/anchor-attestation'

const SPEC = 'e2e/workbench/accessibility.spec.ts'
const SUITE = 'tests/unit/workbench/disabled-contrast-token.test.ts'
const DESIGN_MD = '.ai-dlc/knowledge/design.md'
const WORKBENCH_CSS = 'src/ui/shell/workbench.css'
const TRANSCRIPT_CSS = 'src/ui/transcript/transcript.css'

function readText(rel: string): string {
  return readFileSync(REPO_ROOT + '/' + rel, 'utf8')
}

function readLines(rel: string): string[] {
  return readText(rel).split('\n')
}

/** Whether origin/develop objects resolve in this checkout (Tier-A analogue
 *  of the closure anchor's base resolution). */
const DEVELOP_AVAILABLE = (() => {
  try {
    execFileSync('git', ['rev-parse', '--verify', 'origin/develop'], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    return true
  } catch {
    return false
  }
})()

/** Slice the committed spec from one test title to the next marker (or EOF). */
function specSlice(from: string, to: string | null): string {
  const source = readText(SPEC)
  const start = source.indexOf(from)
  expect(start, `the spec carries the ${from.slice(0, 40)}… leg (extraction sanity)`).toBeGreaterThan(-1)
  const end = to === null ? source.length : source.indexOf(to, start + from.length)
  expect(end, 'the slice terminator exists').toBeGreaterThan(-1)
  return source.slice(start, end)
}

/** Extract the committed dark-agreement regex literal from the L2 suite. */
function committedDarkAgreementRegex(): RegExp {
  const source = readText(SUITE)
  const literal = /toMatch\((\/--text-disabled:[^/]*\/i)\)/.exec(source)
  expect(literal, 'the suite carries its dark-agreement toMatch regex (extraction sanity)').not.toBeNull()
  const body = literal![1]!.slice(1, -3)
  return new RegExp(body, 'i')
}

describe('ADVERSARY unit-121 PINS — the contract-pin suite reddens every held attack', () => {
  test('P-1: falsifiability — the committed dark-agreement regex rejects the old token #5c6470 and the suite carries its WCAG falsification half (attack 1: reverting workbench.css:27 reddened exactly this leg)', () => {
    const re = committedDarkAgreementRegex()
    expect(re.test('--text-disabled: #9aa2ad;'), 'control: the honest re-pinned declaration matches').toBe(true)
    expect(re.test('--text-disabled: #5c6470;'), 'the OLD token must NOT match — the agreement leg is what reddens on a token regression (FR-121.3)').toBe(false)
    const suite = readText(SUITE)
    expect(suite, 'the falsification half ships: the suite pins the old token below the mandate').toContain('toBeLessThan(4.5)')
    expect(suite, 'the suite references the old token in its math leg').toContain('#5c6470')
  })

  test('P-2: vacuity — the EMPTY leg carries its mandated non-vacuity gate and absent controls are skipped, never phantom-measured (attack 2 probe: EMPTY presents 3 disabled controls; LOADED/ERROR present export-button)', () => {
    const emptyBody = specSlice("test('CC-121.2: EMPTY", "test('CC-121.2: LOADED")
    expect(emptyBody, 'the EMPTY leg asserts ≥1 disabled control — non-vacuity is mandated (the 2.73:1 measurement lives there)').toContain('toBeGreaterThanOrEqual(1)')
    expect(emptyBody, 'the gate counts the disabled samples').toContain('disabled.length')
    expect(emptyBody, 'the empirical map is recorded BEFORE asserting — the observation survives a RED run').toContain('sampleMap(samples)')
    expect(readText(SPEC), 'absent controls are skipped, never phantom-measured').toContain('if (element === null) return []')
  })

  test('P-3: background resolution — the walk-up-while-transparent exists and an unresolved effective background reddens the leg (attack 3 probe: input climbs to header #15181d → 6.90:1; buttons self-draw #1c2027 → 6.34:1; page-bg would read 8.15:1)', () => {
    const spec = readText(SPEC)
    expect(spec, 'the walk climbs while the background is transparent (the .ws-project-name case)').toContain('while (alphaOf(background) === 0')
    expect(spec, 'an unresolved background reddens the leg — the spec\'s failure case, asserted not.toBeNull').toContain('.not.toBeNull()')
    expect(spec, 'the ancestor-climb is recorded per sample (resolvedFromAncestor)').toContain('resolvedFromAncestor')
    expect(spec, 'the walk stops at the first OPAQUE background — semi-transparent mid-walk is out of scope by audit').toContain('alphaOf(background) === 0 ? null : background')
  })

  test('P-4: declaration count — an independent re-walk of src/**/*.css finds exactly the two frozen :root declarations (attack 4: a third declaration reddened the count leg)', () => {
    const declarations = walkFiles('src')
      .filter((rel) => rel.endsWith('.css'))
      .flatMap((rel) => readLines(rel).map((text, index) => ({ where: `${rel}:${String(index + 1)}`, text })))
      .filter((hit) => /--text-disabled\s*:/.test(hit.text))
    expect(declarations.map((hit) => hit.where), 'exactly two declarations — the two :root theme blocks; anything else is a per-surface override ([RULING] 3)').toEqual([`${WORKBENCH_CSS}:27`, `${WORKBENCH_CSS}:53`])
  })

  test('P-5: design agreement — design.md:15 and workbench.css:27 both carry the re-pinned token (attack 5: reverting design.md:15 reddened the agreement leg)', () => {
    expect(readLines(DESIGN_MD)[14], 'design.md:15 is the frozen token line ([RULING] 1)').toContain('--text-disabled: #9aa2ad')
    expect(readLines(WORKBENCH_CSS)[26], 'workbench.css:27 is the dark :root declaration').toMatch(/--text-disabled:\s*#9aa2ad/i)
  })

  test('P-6: light-theme byte-pin — workbench.css:53 is byte-identical (attack 6: tampering :53 reddened the light leg)', () => {
    expect(readLines(WORKBENCH_CSS)[52]!.trim(), 'the light-theme block is frozen ([RULING] 2)').toBe('--text-disabled: #9aa2ad;')
  })

  test('P-7: consumer pins — all five frozen consumer coordinates read their exact frozen lines (attack 7: renaming a consumer reddened the consumer leg)', () => {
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
      expect(lines[consumer.colorLine - 1]?.trim(), `${consumer.selector} consumes the token at ${consumer.rel}:${consumer.colorLine}`).toBe('color: var(--text-disabled);')
    }
  })

  test('P-8: enabled-button invariant — the LOADED leg pins the exact frozen colors (attack 8: a --text-primary tamper reddened it at the project-name pin)', () => {
    const loadedBody = specSlice("test('CC-121.2: LOADED", "test('CC-121.2: ERROR")
    const primaryPins = loadedBody.match(/toBe\('rgb\(232, 234, 237\)'\)/g) ?? []
    expect(primaryPins.length, 'project-name AND ⋯ menu both pin --text-primary #e8eaed').toBeGreaterThanOrEqual(2)
    expect(loadedBody, 'Transcribe pins .ws-button-primary #fff').toContain("toBe('rgb(255, 255, 255)')")
  })

  test.skipIf(!DEVELOP_AVAILABLE)('P-9: the closure-anchor registration is honest — the frozen CC-101.5 body is byte-identical to develop, and an UNAUTHORIZED M entry still reddens the additions-only predicate (attack 9, scratch-committed)', () => {
    const dev = execFileSync('git', ['show', `origin/develop:${SPEC}`], { cwd: REPO_ROOT, encoding: 'utf8' })
    const head = readText(SPEC)
    const frozenBlock = (source: string): string => {
      const start = source.indexOf("test.describe('CC-I2.8")
      expect(start, 'the frozen describe exists').toBeGreaterThan(-1)
      const end = source.indexOf('\n})', start)
      expect(end, 'the frozen describe closes').toBeGreaterThan(-1)
      return source.slice(start, end + 3)
    }
    expect(frozenBlock(head), 'the two CC-101.5 test bodies are byte-identical to develop — additive-only ([RULING] 4)').toBe(frozenBlock(dev))
    // The predicate's line-parse (caption-translation-anchor.test.ts:115-127)
    // against SYNTHETIC name-status entries — the registered M is tolerated,
    // every other M/D/R still violates (falsifiable registration).
    const violationsOf = (nameStatus: string): string[] => {
      const violations: string[] = []
      for (const line of nameStatus.split('\n').filter((entry) => entry !== '')) {
        const tab = line.indexOf('\t')
        const status = tab < 0 ? line : line.slice(0, tab)
        const path = tab < 0 ? '' : line.slice(tab + 1).split('\t')[0] ?? ''
        if (!status.startsWith('A') && !(status.startsWith('M') && CLOSURE_ANCHOR_AUTHORIZED_MODS.includes(path))) violations.push(`${status} ${path}`)
      }
      return violations
    }
    expect(violationsOf('M\te2e/workbench/accessibility.spec.ts'), 'the orchestrator-registered unit-121 M is tolerated').toEqual([])
    expect(violationsOf('A\ttests/unit/workbench/adversarial/disabled-contrast-token-adversarial.test.ts'), 'additions are always allowed').toEqual([])
    expect(violationsOf('M\ttests/helpers/repo.ts'), 'an UNAUTHORIZED M entry reddens (scratch-proven: the anchor red on exactly this)').toEqual(['M tests/helpers/repo.ts'])
    expect(violationsOf('D\ttests/unit/workbench/disabled-contrast-token.test.ts'), 'a deletion reddens').toHaveLength(1)
    expect(violationsOf('R100\told.ts\tnew.ts'), 'a rename reddens').toHaveLength(1)
  })

  test('P-10: one formula, two layers — both surfaces import the shared wcag-contrast helper, and the formula reproduces the canonical + reference values against an independent inline implementation (attack 10)', () => {
    expect(readText(SUITE), 'the L2 suite imports the shared helper').toContain("from '../../helpers/wcag-contrast'")
    expect(readText(SPEC), 'the L5 legs import the SAME shared helper').toContain("from '../../tests/helpers/wcag-contrast'")
    // Independent inline WCAG implementation — drift detection on the helper.
    const lin = (channel: number): number => {
      const s = channel / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    const lum = (hex: string): number => {
      const r = Number.parseInt(hex.slice(1, 3), 16)
      const g = Number.parseInt(hex.slice(3, 5), 16)
      const b = Number.parseInt(hex.slice(5, 7), 16)
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    }
    const independent = (fg: string, bg: string): number => {
      const a = lum(fg)
      const b = lum(bg)
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    }
    expect(contrastRatio('#000000', '#ffffff'), 'canonical WCAG reference: black/white = 21:1').toBeCloseTo(21, 6)
    expect(contrastRatio('#9aa2ad', '#1c2027'), 'the re-pinned token vs the button surface — matches the independent implementation').toBeCloseTo(independent('#9aa2ad', '#1c2027'), 10)
    expect(contrastRatio('#5c6470', '#1c2027'), 'the old token — matches the independent implementation').toBeCloseTo(independent('#5c6470', '#1c2027'), 10)
    expect(contrastRatio('rgb(154, 162, 173)', 'rgb(28, 32, 39)'), 'the computed-style form the L5 legs feed in').toBeCloseTo(contrastRatio('#9aa2ad', '#1c2027'), 10)
  })
})

describe('ADVERSARY unit-121 FINDINGS — the pin suite cannot see these attacks', () => {
  test.fails('F-1: the LOADED leg has no absence-recording branch — FR-121.2 mandates "if a state presents no disabled header control, the leg records that observation"; the ERROR leg implements it, LOADED cannot (a future all-enabled LOADED state passes its disabled loop with zero measurements, silently)', () => {
    const errorBody = specSlice("test('CC-121.2: ERROR", null)
    // Control: the FR-121.2 absence pattern EXISTS in this file (the ERROR
    // leg) — the extraction is sane and the contract is not invented here.
    expect(errorBody, 'control: the ERROR leg records the absence observation').toMatch(/disabled\.length === 0/)
    const loadedBody = specSlice("test('CC-121.2: LOADED", "test('CC-121.2: ERROR")
    // CONTRACT (FR-121.2 + § Risks mitigation): every state's leg records
    // absence explicitly. OBSERVED (the finding): the LOADED leg has no
    // absence branch — its disabled loop can run over ZERO samples and the
    // leg stays green with nothing recorded about the disabled side.
    expect(loadedBody, 'F-1: the LOADED leg must record the absence of disabled header controls, mirroring the ERROR leg').toMatch(/disabled\.length === 0/)
  })

  test.fails('F-2: an alpha-suffixed token (#9aa2ad4d, 30% alpha) false-greens both layers — the dark-agreement regex is a bare prefix and parseRgb drops foreground alpha: measured live, the label renders 1.75:1 while every gate reads 6.34:1', () => {
    const re = committedDarkAgreementRegex()
    expect(re.test('--text-disabled: #9aa2ad;'), 'control: the honest declaration matches').toBe(true)
    // CONTRACT: the agreement pin must reject an alpha-suffixed variant — a
    // token change that dilutes the rendered contrast must redden the suite
    // (US-121.3). OBSERVED: the regex has no terminator, #9aa2ad4d matches.
    expect(re.test('--text-disabled: #9aa2ad4d'), 'F-2 half 1: the dark-agreement regex must not accept an alpha-suffixed token variant').toBe(false)
    // CONTRACT (L5 half): the shared math must not measure an alpha'd
    // foreground as opaque — silently treating rgba(...,0.3) as #9aa2ad is
    // the false green (rendered 1.75:1, gate-visible 6.34:1). Any fix that
    // rejects or blends passes; only silent opacity fails.
    let alphaRatio: number | null
    try {
      alphaRatio = contrastRatio('rgba(154, 162, 173, 0.3)', '#1c2027')
    } catch {
      alphaRatio = null
    }
    expect(alphaRatio, 'F-2 half 2: an alpha\'d foreground must not measure as the opaque token (silent alpha-drop = false green)').not.toBeCloseTo(6.34, 1)
  })

  test.fails('F-3: a per-surface color override inserted INSIDE a consumer rule evades the contract-pin suite for the two tail consumers (.ws-style-note, .ts-toolbar-button:disabled) — the single-line pins still read their coordinates, the declaration count is unchanged, and neither surface is measured by the header-only L5 legs (demonstrated: suite fully green while the control renders 2.73:1)', () => {
    const consumers = [
      { rel: WORKBENCH_CSS, selector: '.ws-project-name:disabled', selectorLine: 113, colorLine: 114 },
      { rel: WORKBENCH_CSS, selector: '.ws-button:disabled', selectorLine: 158, colorLine: 159 },
      { rel: WORKBENCH_CSS, selector: '.ws-button-primary:disabled', selectorLine: 170, colorLine: 172 },
      { rel: WORKBENCH_CSS, selector: '.ws-style-note', selectorLine: 738, colorLine: 740 },
      { rel: TRANSCRIPT_CSS, selector: '.ts-toolbar-button:disabled', selectorLine: 585, colorLine: 586 },
    ]
    let evasions = 0
    const evaded: string[] = []
    for (const consumer of consumers) {
      const files = new Map<string, string[]>()
      for (const other of consumers) if (!files.has(other.rel)) files.set(other.rel, readLines(other.rel))
      const base = files.get(consumer.rel)!
      const at = consumer.colorLine - 1
      // The attack: a later declaration inside the SAME rule wins the
      // cascade — the control renders #5c6470 (2.73:1) while the token line
      // is untouched.
      files.set(consumer.rel, [...base.slice(0, at + 1), '  color: #5c6470;', ...base.slice(at + 1)])
      let redden = false
      for (const other of consumers) {
        const lines = files.get(other.rel)!
        const selector = lines[other.selectorLine - 1]?.trim()
        const color = lines[other.colorLine - 1]?.trim()
        if (selector !== `${other.selector} {` || color !== 'color: var(--text-disabled);') {
          redden = true
          break
        }
      }
      if (!redden) {
        evasions += 1
        evaded.push(consumer.selector)
      }
    }
    // CONTRACT ([RULING] 3 + US-121.3): an in-rule override reddens the pin
    // suite for EVERY consumer. OBSERVED: the two tail consumers of each
    // file shift no subsequent pinned coordinate, so the insertion is
    // invisible to the suite — and to the L5 legs (neither is a header
    // control). The three earlier consumers are caught only by accident of
    // line-cascade shifting their successors' pins.
    expect(evaded, 'F-3: no consumer may evade the contract-pin suite under an in-rule color override').toEqual([])
    expect(evasions).toBe(0)
  })
})