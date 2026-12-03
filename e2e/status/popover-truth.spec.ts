// CC-114.5 (L5, chromium, production build): the Transcribe popover lists
// ONLY engines with a real adapter (#50-A ruling, BINDING: "Remove or gate
// unimplemented registry rows — no selectable phantom models"; unit-114
// [RULING]: the filter lives at src/ui/shell/TranscribePopover.tsx, the
// MODEL_REGISTRY rows stay — the L1 digest anchor proves that half).
// The truth it is asserted against is the registry itself, read from
// `src/engine/model/registry.ts`: phantom rows = engine kinds WITHOUT an ASR
// adapter (sherpa-wasm / cactus-whistle — src/workers/asr.worker.ts:236
// builds the whisper loader for EVERY id, so selecting them today means a
// 404 silent hang), real rows = transformers-whisper.
//
// One-size truth (the #60 125-vs-156.9 MB triangle, resolved by unit-206's
// registry-file-bytes source): every popover row's MB figure must agree with
// the Offline models panel row for the SAME model within rounding, and with
// the registry `approxBytes` within rounding.
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../tests/helpers/repo'
import { CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'
import { assertFixture, boot, intakeMedia } from './helpers/truth-harness'

interface RegistryRow {
  id: string
  engine: string
  approxBytes: number
}

/** Parse MODEL_REGISTRY rows (id/engine/approxBytes) straight from the
 *  frozen source — the popover is asserted against REGISTRY truth, not a
 *  hand-maintained list that could drift with it. */
function modelRegistryRows(): RegistryRow[] {
  const source = readFileSync(join(REPO_ROOT, 'src/engine/model/registry.ts'), 'utf8')
  const start = source.indexOf('export const MODEL_REGISTRY')
  const end = source.indexOf('export const DIAR_MODEL_REGISTRY')
  if (start < 0 || end < 0) throw new Error('MODEL_REGISTRY / DIAR_MODEL_REGISTRY markers not found — registry.ts structure drifted')
  const body = source.slice(start, end)
  const keyRe = /\n  '([^']+)': \{/gu
  const keys: { id: string; at: number }[] = []
  for (const match of body.matchAll(keyRe)) keys.push({ id: match[1]!, at: match.index! })
  return keys.map((entry, index) => {
    const slice = body.slice(entry.at, keys[index + 1]?.at ?? body.length)
    const engine = /engine:\s*'([^']+)'/u.exec(slice)?.[1]
    const bytesText = /approxBytes:\s*([\d_]+)/u.exec(slice)?.[1]
    if (engine === undefined || bytesText === undefined) throw new Error(`registry row ${entry.id} missing engine/approxBytes`)
    return { id: entry.id, engine, approxBytes: Number(bytesText.replace(/_/gu, '')) }
  })
}

function parseMb(text: string): number | null {
  const match = /(\d+(?:\.\d+)?)\s*(MB|GB)/iu.exec(text)
  if (match === null) return null
  const value = Number(match[1])
  return match[2]!.toUpperCase() === 'GB' ? value * 1000 : value
}

test.describe('CC-114.5 (L5): the popover lists no phantom engines and its sizes agree with the panel single-source', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-114.5: no sherpa/cactus rows selectable; every listed row is a real adapter-backed engine', async ({ page }) => {
    test.setTimeout(120_000)
    assertFixture()
    const rows = modelRegistryRows()
    const real = rows.filter((row) => row.engine === 'transformers-whisper')
    const phantom = rows.filter((row) => row.engine !== 'transformers-whisper')
    // Truth sanity (L1 side of the leg): the registry really carries both
    // classes (if the registry drifted to whisper-only this leg is vacuous).
    expect(real.length, 'registry truth: adapter-backed whisper rows exist').toBeGreaterThanOrEqual(3)
    expect(phantom.length, 'registry truth: non-adapter engine rows exist to filter out (if this ever changes, re-scope the leg — do not delete it)').toBeGreaterThanOrEqual(2)

    await boot(page)
    await intakeMedia(page)
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 10_000 })

    const options = page.getByTestId('transcribe-model-option')
    await expect(options.first(), 'the popover lists model rows').toBeVisible({ timeout: 10_000 })
    const ids = (await options.evaluateAll((elements: Element[]) => elements.map((element) => element.getAttribute('data-model-id') ?? ''))) as string[]

    // Non-vacuity + real rows present.
    for (const row of real) expect(ids, `adapter-backed row ${row.id} must remain selectable`).toContain(row.id)
    // The ruling: NO phantom row.
    for (const row of phantom) expect(ids, `#50-A phantom row ${row.id} (engine ${row.engine}, no ASR adapter — asr.worker builds the whisper loader for every id) must not be selectable`).not.toContain(row.id)
    expect(ids.filter((id) => /sherpa|cactus/iu.test(id)), 'no phantom option may render').toEqual([])
    expect(ids.length, 'the popover lists exactly the implemented rows').toBe(real.length)
  })

  test('CC-114.5: popover MB figures agree with the Offline models panel within rounding (one size per model, #60/#71 triangle)', async ({ page }) => {
    test.setTimeout(120_000)
    assertFixture()
    const rows = modelRegistryRows()
    const real = rows.filter((row) => row.engine === 'transformers-whisper')

    await boot(page)
    await intakeMedia(page)
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 10_000 })

    const popoverSizes = new Map<string, string>()
    for (const row of real) {
      const size = await page.locator(`[data-testid=transcribe-model-option][data-model-id="${row.id}"] .ws-model-size`).textContent().catch(() => null)
      expect(size, `popover row ${row.id} renders a size`).not.toBeNull()
      popoverSizes.set(row.id, (size ?? '').trim())
    }

    // Open the Offline models panel (same ⋯ route the frozen CC-204.6 uses).
    await page.getByRole('button', { name: 'More' }).click()
    await page.getByRole('menuitem', { name: /offline models/iu }).click()
    await expect(page.getByTestId('offline-cache-panel')).toBeVisible({ timeout: 15_000 })

    for (const row of real) {
      const panelRow = page.getByTestId(`offline-model-row-${row.id}`)
      await expect(panelRow, 'the panel carries the same model (unit-206 single-source rows)').toBeVisible({ timeout: 15_000 })
      const panelText = (await panelRow.locator('.ws-offline-model-size').textContent()) ?? ''
      const popoverMb = parseMb(popoverSizes.get(row.id) ?? '')
      const panelMb = parseMb(panelText)
      expect(popoverMb, `popover size for ${row.id} parses as MB`).not.toBeNull()
      expect(panelMb, `panel size for ${row.id} parses as MB`).not.toBeNull()
      // Same MB figure within rounding (both derive from registry bytes:
      // approxBytes vs file-byte sum — the unit-206 single-source family).
      expect(Math.abs((popoverMb ?? 0) - (panelMb ?? 0)), `${row.id}: popover says "${popoverSizes.get(row.id)}" but the panel says "${panelText.trim()}" — two sizes for one model is the #60/#71 triangle`).toBeLessThanOrEqual(1)
      // And each individually tracks the registry approxBytes.
      expect(Math.abs((popoverMb ?? 0) - row.approxBytes / 1_000_000), `${row.id}: popover size drifted from the registry approxBytes`).toBeLessThanOrEqual(1)
    }
  })
})
