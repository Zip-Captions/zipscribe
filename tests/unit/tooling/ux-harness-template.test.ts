// unit-115-ux-harness-tooling (#67) — L2 node suite for the UX-walk harness
// template (scripts/ux-walk.template.mjs). No browser, no network, no models:
// the template exports its pure helpers (geometry collector/serializer,
// panelOverlaps, evidence-folder date, downloadsPath, picker-stub factory) and
// only launches the CLI (preview server + browser) when executed directly.
//
// SECURITY-03: this suite proves the evidence artifacts carry lengths/counts
// only. The sentinel below is a fake canary — never the real fixture canaries.
import { beforeAll, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REPO_ROOT } from '../../helpers/repo'

const SENTINEL = 'SENTINEL_PRIVACY_TOKEN'
const templatePath = join(REPO_ROOT, 'scripts', 'ux-walk.template.mjs')
const templateSource = readFileSync(templatePath, 'utf8')

interface Rect {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

interface OverlapRow {
  a: string
  b: string
  ox: number
  oy: number
}

interface PanelNode {
  el: { contains(other: unknown): boolean }
  rect: Rect
  label: string
}

interface SerializedGeometry {
  counts: { clipped: number; occluded: number; panelOverlaps: number }
  clipped: Record<string, unknown>[]
  occluded: Record<string, unknown>[]
  panelOverlaps: Record<string, unknown>[]
}

interface PickerRecord {
  suggestedName: string
  content: string
}

interface TemplateApi {
  localDateKey(now?: Date): string
  evidenceDirFor(story: string, now?: Date): string
  downloadsPathFor(evidenceDir: string, repoRoot?: string): string
  panelOverlaps(nodes: PanelNode[], threshold?: number): OverlapRow[]
  collectGeometry(doc: unknown, view: unknown): {
    clipped: Record<string, unknown>[]
    occluded: Record<string, unknown>[]
    panelOverlaps: Record<string, unknown>[]
  }
  serializeGeometry(raw: unknown): SerializedGeometry | null
  applyGeometry<T extends Record<string, unknown> & { actual: string }>(
    entry: T,
    geometry: SerializedGeometry | null,
  ): T & { geometry: SerializedGeometry | null; geometryIssues?: string }
  makePickerStub(onSave?: (record: PickerRecord) => void): {
    install(target: { showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<PickerHandle> }): () => void
  }
  main(): Promise<void>
}

interface PickerHandle {
  kind: string
  name: string
  createWritable(): Promise<WritableStream<unknown>>
}

// Dynamic import via a VARIABLE specifier: the template is untyped ESM (a CLI
// script), and the entrypoint guard keeps this import side-effect-free — no
// preview server spawns, no browser launches, when the test imports it.
const templateUrl = new URL('../../../scripts/ux-walk.template.mjs', import.meta.url).href
let mod: TemplateApi

beforeAll(async () => {
  mod = (await import(/* @vite-ignore */ templateUrl)) as unknown as TemplateApi
})

function rect(left: number, top: number, width: number, height: number): Rect {
  return { left, top, right: left + width, bottom: top + height, width, height }
}

interface StubElOptions {
  tag?: string
  cls?: string
  text?: string
  box?: Rect
  scrollHeight?: number
  clientHeight?: number
  childCount?: number
  style?: Record<string, string>
  contains?: (other: unknown) => boolean
  ariaLabel?: string | null
}

function stubEl(options: StubElOptions): Record<string, unknown> {
  const box = options.box ?? rect(0, 0, 100, 40)
  return {
    tagName: (options.tag ?? 'div').toUpperCase(),
    className: options.cls ?? '',
    textContent: options.text ?? '',
    scrollHeight: options.scrollHeight ?? box.height,
    clientHeight: options.clientHeight ?? box.height,
    children: { length: options.childCount ?? 0 },
    __style: options.style,
    getBoundingClientRect: () => box,
    contains: options.contains ?? (() => false),
    getAttribute: (name: string) => (name === 'aria-label' ? (options.ariaLabel ?? null) : null),
  }
}

interface StubDoc {
  textElements: Record<string, unknown>[]
  interactiveElements: Record<string, unknown>[]
  panelElements: Record<string, unknown>[]
  hitAtPoint?: Record<string, unknown> | null
  innerHeight?: number
}

function stubDoc(config: StubDoc): { doc: unknown; view: unknown } {
  const view = {
    innerHeight: config.innerHeight ?? 900,
    getComputedStyle: (el: Record<string, unknown>) => (el.__style ?? { visibility: 'visible', display: 'block', opacity: '1', overflow: 'visible' }) as Record<string, string>,
  }
  const doc = {
    querySelectorAll(selector: string): Record<string, unknown>[] {
      if (selector.includes('[role=tabpanel]')) return config.panelElements
      if (selector.includes('button')) return config.interactiveElements
      return config.textElements
    },
    elementFromPoint: () => config.hitAtPoint ?? null,
  }
  return { doc, view }
}

function visibleStyle(extra: Record<string, string> = {}): Record<string, string> {
  return { visibility: 'visible', display: 'block', opacity: '1', overflow: 'visible', ...extra }
}

test('CC-115.1: generated driver imports browser automation from @playwright/test, never bare playwright', () => {
  expect(templateSource, 'template must import from @playwright/test (the pinned 1.64.1)').toContain("@playwright/test")
  expect(templateSource).toMatch(/from\s+['"]@playwright\/test['"]/)
  // Non-vacuity: the bare-playwright import string that ERR_MODULE_NOT_FOUNDs
  // under pnpm strict deps (defect 1) must be absent.
  expect(templateSource).not.toMatch(/from\s+['"]playwright['"]/)
  expect(templateSource).not.toMatch(/require\(\s*['"]playwright['"]\s*\)/)
  // Importing the module in this very suite must not launch a browser.
  expect(typeof mod.main, 'CLI behavior preserved: the module exports a main() entrypoint').toBe('function')
})

test('CC-115.2: SECURITY-03 — clipped element text never reaches the geometry artifact; only textLen is recorded', () => {
  const clippedCaption = stubEl({
    tag: 'div',
    cls: 'ws-transcript-row',
    text: `${SENTINEL} and more caption content that must never be serialized into evidence`,
    box: rect(10, 20, 300, 20),
    scrollHeight: 240,
    clientHeight: 20,
    style: visibleStyle({ overflow: 'hidden' }),
  })
  const { doc, view } = stubDoc({ textElements: [clippedCaption], interactiveElements: [], panelElements: [] })

  const raw = mod.collectGeometry(doc, view)
  const artifact = JSON.stringify(mod.serializeGeometry(raw))
  expect(artifact, 'SECURITY-03: sentinel caption text must not appear in *-geometry.json').not.toContain(SENTINEL)
  const first = raw.clipped[0]
  expect(first, 'the clipped element must still be detected').toBeDefined()
  expect(Number(first?.textLen), 'a textLen count must replace the old text field').toBeGreaterThan(0)
  expect(first).not.toHaveProperty('text')

  // Belt-and-braces: even a collector regression emitting `text` is scrubbed
  // by the serializer, so neither artifact can carry content.
  const legacy = {
    clipped: [{ tag: 'p', cls: 'row', overflowPx: 40, text: SENTINEL }],
    occluded: [{ blocked: SENTINEL, by: 'div.overlay' }],
    panelOverlaps: [],
  }
  const serialized = mod.serializeGeometry(legacy)
  const verdictEntry = mod.applyGeometry({ step: 1, name: 'x', actual: 'pass', verdict: 'pass' }, serialized)
  const verdictJson = JSON.stringify(verdictEntry)
  expect(verdictJson, 'SECURITY-03: verdicts.json must not carry element text either').not.toContain(SENTINEL)
  expect(Number(verdictEntry.geometry?.clipped[0]?.textLen ?? 0)).toBe(0)
  expect(serialized?.counts.clipped).toBe(1)
  // The old leaky field must be gone from the template source too.
  expect(templateSource, 'defect 2: no textContent slice in the geometry collector').not.toMatch(/text:\s*el\.textContent/)
})

test('CC-115.3: geometry results are appended — the step own actual measurement is never overwritten', () => {
  const geometry: SerializedGeometry = {
    counts: { clipped: 2, occluded: 1, panelOverlaps: 3 },
    clipped: [],
    occluded: [],
    panelOverlaps: [],
  }
  const entry = { step: 4, name: 'count rows', expected: '42 rows', actual: 'rows=42', verdict: 'pass' }
  const applied = mod.applyGeometry(entry, geometry)
  expect(applied.actual, 'defect 3: actual must stay the step measurement after a non-empty geometry audit').toBe('rows=42')
  expect(applied.geometry, 'geometry is APPENDED as a separate field').not.toBeNull()
  expect(applied.geometryIssues, 'a separate geometryIssues field carries the counts').toContain('clipped')

  const empty = mod.applyGeometry(entry, null)
  expect(empty.actual).toBe('rows=42')
  expect(empty.geometry).toBeNull()
  expect(empty.geometryIssues).toBeUndefined()
  // Non-vacuity: the old overwrite statement must be gone.
  expect(templateSource, 'defect 3: no geometry-issues overwrite of actual').not.toMatch(/actual\s*=\s*`geometry issues/)
})

test('CC-115.4: evidence folder derives from the LOCAL date and downloadsPath stays inside the repo', () => {
  const previousTz = process.env.TZ
  process.env.TZ = 'Pacific/Kiritimati' // UTC+14, no DST: one evening spans two UTC dates
  try {
    const evening = new Date(Date.UTC(2026, 10, 30, 11, 0)) // 2026-11-30 11:00 UTC = 2026-12-01 01:00 local
    expect(evening.toISOString().slice(0, 10), 'the UTC-stringified date is the WRONG folder (non-vacuity)').toBe('2026-11-30')
    expect(mod.localDateKey(evening), 'defect 4: folder key must be the LOCAL calendar date').toBe('2026-12-01')
    expect(mod.evidenceDirFor('J-05', evening)).toBe('docs/ux-review-evidence/2026-12-01/J-05')
  } finally {
    if (previousTz === undefined) delete process.env.TZ
    else process.env.TZ = previousTz
  }
  expect(templateSource, 'defect 4: the folder must not come from toISOString').not.toMatch(/toISOString\(\)\.slice\(0,\s*10\)/)

  const repo = join(REPO_ROOT)
  const downloads = mod.downloadsPathFor('docs/ux-review-evidence/2026-12-01/J-05', repo)
  expect(downloads.startsWith(repo), 'defect 5: downloadsPath must be inside the repo').toBe(true)
  expect(downloads).toBe(join(repo, 'docs', 'ux-review-evidence', '2026-12-01', 'J-05', 'downloads'))
  expect(downloads.startsWith(tmpdir()), 'defect 5: downloads must NOT go to the OS temp dir').toBe(false)
  expect(templateSource, 'defect 5: the persistent context receives downloadsPath').toMatch(/downloadsPath/)
})

test('CC-115.5: panelOverlaps excludes ancestor/descendant pairs yet still reports genuine sibling overlaps', () => {
  const sidebarEl = { contains: (other: unknown) => other === transcriptEl }
  const transcriptEl = { contains: (other: unknown) => other === sidebarEl && false }
  const sidebar: PanelNode = { el: sidebarEl, rect: rect(0, 0, 300, 600), label: 'SECTION.ws-sidebar' }
  const transcript: PanelNode = { el: transcriptEl, rect: rect(0, 100, 300, 400), label: 'DIV.ws-transcript' }

  // The filed false positive: a section fully overlapping its OWN descendant.
  const nested = mod.panelOverlaps([sidebar, transcript])
  expect(nested, 'defect 6: SECTION.ws-sidebar vs its descendant DIV.ws-transcript is not an overlap').toEqual([])

  // Non-vacuity: genuine overlapping siblings (neither contains the other) still report.
  const overlayEl = { contains: () => false }
  const cardEl = { contains: () => false }
  const card: PanelNode = { el: cardEl, rect: rect(0, 100, 300, 400), label: 'DIV.ws-card' }
  const overlay: PanelNode = { el: overlayEl, rect: rect(40, 200, 300, 400), label: 'DIV.ws-toast' }
  const siblings = mod.panelOverlaps([card, overlay])
  expect(siblings.length, 'defect 6: genuine sibling overlap must still be reported').toBe(1)
  expect(siblings[0]?.a).toBe('DIV.ws-card')
  expect(siblings[0]?.b).toBe('DIV.ws-toast')
  expect(siblings[0]?.ox).toBe(260)
  expect(siblings[0]?.oy).toBe(300)

  // End-to-end through the collector: the panels query path must use the
  // ancestor/descendant-excluding comparison too.
  const div: Record<string, unknown> = { ...stubEl({ tag: 'div', cls: 'ws-transcript', box: rect(0, 100, 300, 400), style: visibleStyle() }), contains: () => false }
  const section: Record<string, unknown> = { ...stubEl({ tag: 'section', cls: 'ws-sidebar', box: rect(0, 0, 300, 600), style: visibleStyle() }), contains: (o: unknown) => o === div }
  const { doc, view } = stubDoc({ textElements: [], interactiveElements: [], panelElements: [section, div] })
  const geometry = mod.collectGeometry(doc, view)
  expect(geometry.panelOverlaps, 'defect 6 via collector: section vs its descendant is not an overlap').toEqual([])
})

test('CC-115.6: File-System-Access picker stub captures a headless sidecar save via a WritableStream-backed handle', async () => {
  const records: PickerRecord[] = []
  const stub = mod.makePickerStub((record) => records.push(record))
  const target: { showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<PickerHandle> } = {}
  const uninstall = stub.install(target)
  expect(typeof target.showSaveFilePicker, 'defect 7: showSaveFilePicker stub installed').toBe('function')

  const handle = await target.showSaveFilePicker!({ suggestedName: 'captions.srt' })
  expect(handle.kind).toBe('file')
  expect(typeof handle.createWritable, 'defect 7: handle exposes createWritable').toBe('function')

  const writable = await handle.createWritable()
  expect(writable, 'defect 7: the handle is WritableStream-backed').toBeInstanceOf(WritableStream)
  const writer = writable.getWriter()
  await writer.write('SAVED-BYTEST-SIDECAR')
  await writer.close()

  expect(records.length).toBe(1)
  expect(records[0]?.suggestedName).toBe('captions.srt')
  expect(records[0]?.content, 'the exported sidecar content is capturable headless').toBe('SAVED-BYTEST-SIDECAR')

  // Blob-shaped writes (what the app passes in-page) are captured too.
  const writer2 = (await handle.createWritable()).getWriter()
  await writer2.write({ text: async () => 'blob-sidecar' } as unknown as string)
  await writer2.close()
  expect(records[1]?.content).toBe('blob-sidecar')

  uninstall()
  expect(target.showSaveFilePicker).toBeUndefined()
  expect(templateSource, 'defect 7: the page bootstrap installs the picker stub via addInitScript').toContain('__uxPickerRecords')
})
