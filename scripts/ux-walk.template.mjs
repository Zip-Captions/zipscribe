#!/usr/bin/env node
// UX walkthrough harness — copy to .night/ux-<story>.mjs and fill STORY (docs/ops/ux-review-plan.md).
// Rules: live-DOM locators only (no src/ui/testing bridges), fixture content only, evidence per step.
//
// SECURITY-03: evidence artifacts carry lengths/counts/codes ONLY — never
// transcript/caption/translation text. The geometry collector records
// `textLen`/`blockedLen`, never `textContent` (unit-115, #67 defect 2).
//
// The pure helpers below are exported for the L2 regression suite
// (tests/unit/tooling/ux-harness-template.test.ts); the CLI (preview server +
// browser) only runs when this file is executed directly, never on `import`.
import { chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const PORT = Number(process.env.UX_PORT ?? 4181)
const STORY = process.env.UX_STORY ?? 'J-00'

// Keys that must NEVER survive into an evidence artifact: any of these on a
// geometry entry means a text payload tried to leak (SECURITY-03).
const FORBIDDEN_ARTIFACT_KEYS = new Set(['text', 'innerText', 'innerHTML', 'html', 'content', 'blocked'])

// --- Defect 4: local date (toISOString is UTC and split one local evening
// across two evidence folders). -------------------------------------------------
export function localDateKey(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function evidenceDirFor(story, now = new Date()) {
  return `docs/ux-review-evidence/${localDateKey(now)}/${story}`
}

// --- Defect 5: downloads stay INSIDE the repo (working-directory boundary);
// without downloadsPath Playwright writes to the OS temp dir. -------------------
export function downloadsPathFor(evidenceDir, repoRoot = process.cwd()) {
  return resolve(repoRoot, evidenceDir, 'downloads')
}

// --- Defect 6: a panel and its own descendants are not an "overlap"; only
// non-ancestor/descendant pairs are compared. Entries are
// { el, rect: {left,top,right,bottom}, label } (label = tag.class identity). ---
export function panelOverlaps(nodes, threshold = 8) {
  const overlaps = []
  const contains = (a, b) => a?.el?.contains?.(b?.el) ?? false
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]
      const b = nodes[j]
      if (contains(a, b) || contains(b, a)) continue
      const ox = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left)
      const oy = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top)
      if (ox > threshold && oy > threshold) overlaps.push({ a: a.label, b: b.label, ox: Math.round(ox), oy: Math.round(oy) })
    }
  }
  return overlaps
}

// --- Defect 2 (SECURITY-03): in-page collector. Records lengths/counts and
// class/tag identity ONLY — `textContent` is measured, never copied. Runs in
// the page (installed via addInitScript, see pageBootstrap) and in node tests
// against a stub document. -------------------------------------------------------
export function collectGeometry(doc, view) {
  const vis = (el) => {
    const r = el.getBoundingClientRect()
    const cs = view.getComputedStyle(el)
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05
  }
  const clipped = []
  for (const el of doc.querySelectorAll('section, [class*=row], [class*=panel], [class*=tab], li, p, span')) {
    const textLen = (el.textContent ?? '').trim().length
    if (textLen === 0 || !vis(el)) continue
    if (el.scrollHeight > el.clientHeight + 2 && view.getComputedStyle(el).overflow !== 'visible' && el.children.length <= 3)
      clipped.push({ tag: el.tagName.toLowerCase(), cls: String(el.className).slice(0, 40), overflowPx: el.scrollHeight - el.clientHeight, textLen })
    const r = el.getBoundingClientRect()
    if (r.bottom > view.innerHeight + 4 && r.height > 0) clipped.push({ tag: 'off-viewport', cls: String(el.className).slice(0, 40), overflowPx: Math.round(r.bottom - view.innerHeight), textLen })
  }
  const interactive = [...doc.querySelectorAll('button, [role=button], [role=tab], a, select, input')].filter(vis)
  const occluded = []
  for (const el of interactive) {
    const r = el.getBoundingClientRect()
    const hit = doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    if (hit && hit !== el && !el.contains(hit) && !hit.contains(el))
      occluded.push({ blockedLen: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().length, by: `${hit.tagName.toLowerCase()}.${String(hit.className).slice(0, 30)}` })
  }
  const panels = [...doc.querySelectorAll('[role=tabpanel] > *, section')].filter(vis)
  const panelNodes = panels.map((el) => ({ el, rect: el.getBoundingClientRect(), label: `${el.tagName}.${String(el.className).slice(0, 25)}` }))
  return { clipped, occluded, panelOverlaps: panelOverlaps(panelNodes) }
}

// Belt-and-braces SECURITY-03 gate: even if a collector version produced text
// fields, serialization strips them and keeps only counts alongside the safe
// structural fields.
export function serializeGeometry(raw) {
  if (!raw) return null
  const scrub = (entries, limit) =>
    (Array.isArray(entries) ? entries : [])
      .map((entry) => {
        const out = {}
        for (const [key, value] of Object.entries(entry ?? {})) {
          if (FORBIDDEN_ARTIFACT_KEYS.has(key)) continue
          out[key] = value
        }
        return out
      })
      .slice(0, limit)
  const clipped = scrub(raw.clipped, 15)
  const occluded = scrub(raw.occluded, 15)
  const overlaps = scrub(raw.panelOverlaps, 10)
  const counts = { clipped: clipped.length, occluded: occluded.length, panelOverlaps: overlaps.length }
  return { counts, clipped, occluded, panelOverlaps: overlaps }
}

// --- Defect 3: geometry is APPENDED to a step verdict as separate fields;
// the step's own `actual` measurement is never overwritten. --------------------
export function applyGeometry(entry, geometry) {
  const counts = geometry?.counts
  if (!counts || counts.clipped + counts.occluded + counts.panelOverlaps === 0) return { ...entry, geometry: geometry ?? null }
  return { ...entry, geometry, geometryIssues: `${counts.clipped} clipped, ${counts.occluded} occluded, ${counts.panelOverlaps} overlaps` }
}

// --- Defect 7: headless-verifiable File System Access save. The stub backs
// showSaveFilePicker with a real WritableStream; every closed save is handed
// to onSave({ suggestedName, content }) so a driver can assert sidecar output.
// Pure JS (no node globals) — the same factory is injected into the page. -----
export function makePickerStub(onSave) {
  const save = typeof onSave === 'function' ? onSave : () => {}
  return {
    install(target) {
      target.showSaveFilePicker = async (opts = {}) => {
        const name = typeof opts.suggestedName === 'string' ? opts.suggestedName : 'ux-sidecar'
        const decode = (chunk) => {
          if (typeof chunk === 'string') return chunk
          if (chunk instanceof ArrayBuffer) return new TextDecoder().decode(chunk)
          if (ArrayBuffer.isView(chunk)) return new TextDecoder().decode(chunk)
          return String(chunk)
        }
        const state = { content: '' }
        return {
          kind: 'file',
          name,
          createWritable: async () => {
            const chunks = []
            return new WritableStream({
              async write(chunk) {
                chunks.push(chunk && typeof chunk.text === 'function' ? await chunk.text() : decode(chunk))
              },
              close() {
                state.content = chunks.join('')
                save({ suggestedName: name, content: state.content })
              },
            })
          },
          async getFile() {
            return {
              name,
              size: state.content.length,
              async text() {
                return state.content
              },
            }
          },
        }
      }
      return () => {
        target.showSaveFilePicker = undefined
      }
    },
  }
}

// Page-context bootstrap: expose the pure helpers as page globals (the
// collector calls `panelOverlaps`, which is why it is installed first).
function pageBootstrap() {
  return [
    `window.panelOverlaps = ${panelOverlaps.toString()};`,
    `window.__uxCollectGeometry = ${collectGeometry.toString()};`,
    `window.__uxMakePickerStub = ${makePickerStub.toString()};`,
    `window.__uxPickerRecords = [];`,
    `window.__uxPickerStub = window.__uxMakePickerStub((r) => window.__uxPickerRecords.push(r));`,
    `window.__uxPickerStub.install(window);`,
  ].join('\n')
}

export async function main() {
  const evidence = evidenceDirFor(STORY)
  mkdirSync(evidence, { recursive: true })
  const downloadsPath = downloadsPathFor(evidence)
  mkdirSync(downloadsPath, { recursive: true })

  const consoleLines = []
  const networkFails = []
  const verdicts = []
  let stepNo = 0

  const server = spawn('corepack', ['pnpm', 'preview', '--port', String(PORT)], { stdio: 'ignore' })
  const stop = () => server.kill()
  process.on('exit', stop)

  const ctx = await chromium.launchPersistentContext(`.night/ux-profile-${PORT}`, {
    headless: process.env.UX_HEADED !== '1',
    viewport: { width: 1440, height: 900 },
    args: ['--use-fake-ui-for-media-stream'],
    downloadsPath,
  })
  await ctx.addInitScript({ content: pageBootstrap() })
  const page = await ctx.newPage()
  page.on('console', (m) => consoleLines.push(`${m.type()}: ${m.text()}`.slice(0, 300)))
  page.on('requestfailed', (r) => networkFails.push(`${r.failure()?.errorText} ${r.url().slice(0, 140)}`))

  async function boot() {
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}/`)
        if (res.ok) break
      } catch {
        /* retry */
      }
      await new Promise((r) => setTimeout(r, 500))
    }
    await page.goto(`http://127.0.0.1:${PORT}/`)
    await page.waitForLoadState('networkidle')
  }

  async function step(name, fn, expected) {
    stepNo += 1
    const tag = `step-${String(stepNo).padStart(2, '0')}-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`
    let actual = 'pass'
    let verdict = 'pass'
    try {
      const note = await fn()
      if (typeof note === 'string' && note.length > 0) actual = note
    } catch (err) {
      verdict = 'fail'
      actual = String(err).slice(0, 300)
    }
    const shot = `${evidence}/${tag}.png`
    await page.screenshot({ path: shot, fullPage: false })
    const geometry = serializeGeometry(await page.evaluate(() => window.__uxCollectGeometry(document, window)).catch(() => null))
    if (geometry && geometry.counts.clipped + geometry.counts.occluded + geometry.counts.panelOverlaps > 0) {
      writeFileSync(`${evidence}/${tag}-geometry.json`, JSON.stringify(geometry, null, 2))
    }
    // applyGeometry APPENDS geometry/geometryIssues; `actual` stays the step's own measurement.
    verdicts.push(applyGeometry({ story: STORY, step: stepNo, name, expected: expected ?? '', actual, verdict, evidence: shot }, geometry))
    console.log(`[${STORY}] ${stepNo.toString().padStart(2)} ${verdict.toUpperCase().padEnd(4)} ${name}`)
    return verdict === 'pass'
  }

  console.log(`[ux-walk] story=${STORY} port=${PORT} evidence=${evidence}`)
  await boot()

  // --- FILL IN (agent): DOM-derived locators only. Example pattern:
  // await step('open Transcribe popover', async () => {
  //   await page.getByRole('button', { name: /Transcribe/ }).click()
  //   const popover = page.getByRole('dialog')
  //   if (!(await popover.isVisible())) return 'popover did not open'
  // }, 'popover opens with model list')
  //
  // NOTE (unit-115, #67 defect 8): the transcript list is UNMOUNTED while the
  // Media tab is active — switch to the Subtitles tab before counting rows:
  // await page.getByRole('tab', { name: /Subtitles/ }).click()
  // const rows = await page.locator('[role="row"], [data-testid^="transcript-row"]').count()
  //
  // Sidecar saves are capturable headless via the picker stub (defect 7):
  // const saves = await page.evaluate(() => window.__uxPickerRecords)

  // --- FILL END ---

  writeFileSync(`${evidence}/verdicts.json`, JSON.stringify(verdicts, null, 2))
  writeFileSync(`${evidence}/console.txt`, consoleLines.join('\n'))
  writeFileSync(`${evidence}/network-failed.txt`, networkFails.join('\n'))
  console.log(`[ux-walk] ${verdicts.filter((v) => v.verdict === 'fail').length} failing of ${verdicts.length} → ${evidence}`)
  if (process.env.UX_KEEP !== '1') await ctx.close()
  stop()
  process.exit(0)
}

// CLI entrypoint guard: importing this module (the L2 test) never spawns the
// preview server or launches a browser; direct execution does.
const invokedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) {
  await main()
}
