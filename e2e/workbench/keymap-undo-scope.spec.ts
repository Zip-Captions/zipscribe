// unit-118 (issue #66) L5 (chromium, production build): the three keymap/
// undo-scope fixes exercised through REAL trusted input on the built bundle —
// ⌘A selects the FULL ordered list (verified against a windowed mount:
// renderedRows < totalRows, every mounted row selected, scroll-to-end lands
// selected), Esc closes find through the unit-116 overlay path (selection
// survives — deselect never double-fires), and the undo scope: a real
// caption-import (chooser → dialog → confirm) is NOT an undo step (⌘Z after
// it reverts the prior genuine edit only), and the two explicit NON-keyboard
// removals (remove-media / remove-imported-captions) are themselves
// non-undoable. Plus the CC-118.6 ⌘⇧L re-verification (post-#51 view cycle,
// observable through the bridge) and the CC-118.7 no-regression spot set
// (#66 "Works" bindings + unit-116 dismissal).
// Every in-page function is SELF-CONTAINED (Playwright serialization).
// SECURITY-03: synthetic block words only; the SRT fixture prose never
// enters an assertion, log or message (counts/testids/codes only).
import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../tests/helpers/repo'
import { MEDIA_ASSET } from '../../tests/unit/workbench/helpers/fake-engine'
import { SAMPLE_SPEAKERS } from '../../tests/unit/editor/helpers/fixture-project'
import { bulkBlocks } from '../../tests/unit/transcript/helpers/transcript-fixture'

const SRC = '/fixtures/speech-2min.mp4'
const SRT = join(REPO_ROOT, 'fixtures', 'captions', 'en-clean-ref.srt')

interface EditorBridge {
  openProjectWithMedia(asset: unknown, srcUrl: string): void
  seedTranslation(language: string, entries: Record<string, unknown>): void
  command(id: string, payload?: unknown): { code: string } | null
  getEditorState(): { blockCount: number; videoReady: boolean; playing: boolean; viewMode: 'source' | 'translation' | 'split'; activeLanguage: string | null; selection: { anchorBlockId: string | null; focusBlockId: string | null } }
}
interface TranscriptBridge {
  getTranscriptState(): { renderedRows: number; totalRows: number; searchOpen: boolean }
}
interface Bridges {
  __zipEditorBridge?: EditorBridge
  __zipTranscriptBridge?: TranscriptBridge
}

async function bootSeeded(page: Page, blocks: unknown[]): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => Boolean((window as unknown as Bridges).__zipEditorBridge && (window as unknown as Bridges).__zipTranscriptBridge), undefined, { timeout: 20_000 })
  await page.evaluate(([asset, src]) => (window as unknown as Bridges).__zipEditorBridge?.openProjectWithMedia(asset, src), [MEDIA_ASSET, SRC] as const)
  await page.waitForFunction(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().videoReady === true, undefined, { timeout: 20_000 })
  await page.evaluate(
    ([b, speakers]) => {
      const reject = (window as unknown as Bridges).__zipEditorBridge?.command('captions-import', { blocks: b, speakers, replace: true })
      if (reject !== null && reject !== undefined) throw new Error(`seed rejected: ${reject.code}`)
    },
    [blocks, SAMPLE_SPEAKERS] as const,
  )
  await page.waitForFunction((n: number) => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().blockCount === n, blocks.length, { timeout: 10_000 })
}

test.describe('unit-118 (issue #66): keymap deviations + undo scope', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

  test('CC-118.1: ⌘A on a WINDOWED transcript selects the full ordered list — every mounted row, and the last row after scroll', async ({ page }) => {
    test.setTimeout(120_000)
    await bootSeeded(page, bulkBlocks(12))
    // Window the virtualizer: short viewport ⇒ FEWER rows mounted than the
    // 12 seeded (the non-vacuity of "full list ≠ mounted subset").
    await page.setViewportSize({ width: 1000, height: 220 })
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Bridges).__zipTranscriptBridge?.getTranscriptState().renderedRows ?? -1), { timeout: 10_000, message: 'the transcript must be WINDOWED (fewer rows mounted than total)' })
      .toBeLessThan(12)
    const before = await page.evaluate(() => Array.from(document.querySelectorAll('[data-testid="transcript-row"]')).filter((row) => row.classList.contains('ts-row-selected')).length)
    expect(before, 'nothing selected before the chord').toBe(0)

    await page.keyboard.press('Meta+a')
    await page.waitForFunction(() => {
      const s = (window as unknown as Bridges).__zipEditorBridge?.getEditorState().selection
      return s !== undefined && s.anchorBlockId === 'blk_p0' && s.focusBlockId === 'blk_p11'
    }, undefined, { timeout: 15_000 })
    await expect
      .poll(() =>
        page.evaluate(() => {
          const rows = Array.from(document.querySelectorAll('[data-testid="transcript-row"]'))
          const selected = rows.filter((row) => row.classList.contains('ts-row-selected')).length
          const rendered = (window as unknown as Bridges).__zipTranscriptBridge?.getTranscriptState().renderedRows ?? -1
          return selected === rendered && selected > 1
        }),
        { timeout: 15_000, message: 'EVERY mounted row carries the selected state (range, not endpoints)' },
      )
      .toBe(true)

    // Converge the scroll: the dynamic virtualizer grows `scrollHeight` as it
    // mounts rows, so a ONE-SHOT `scrollTop = scrollHeight` (the old code) is
    // overtaken under CPU contention and blk_p11 never mounts. Re-drive the
    // scroll to the CURRENT bottom on EVERY poll tick until the last row of the
    // full list is mounted AND selected. Final predicate unchanged.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const first = document.querySelector('[data-testid="transcript-row"]')
          let node: HTMLElement | null = first !== null ? first.parentElement : null
          while (node !== null && !(node.scrollHeight > node.clientHeight && /(auto|scroll)/u.test(getComputedStyle(node).overflowY))) node = node.parentElement
          if (node !== null) node.scrollTop = node.scrollHeight
          const lastSelected = document.querySelector('[data-testid="transcript-row"][data-block-id="blk_p11"]')?.classList.contains('ts-row-selected') ?? false
          const rows = Array.from(document.querySelectorAll('[data-testid="transcript-row"]'))
          const selected = rows.filter((row) => row.classList.contains('ts-row-selected')).length
          const rendered = (window as unknown as Bridges).__zipTranscriptBridge?.getTranscriptState().renderedRows ?? -1
          return lastSelected && selected === rendered
        }),
        { timeout: 15_000, message: 'after scroll, the LAST block of the full list is mounted AND selected' },
      )
      .toBe(true)
  })

  test('CC-118.2: Esc closes find (real Escape); the selection survives (deselect never double-fires)', async ({ page }) => {
    test.setTimeout(120_000)
    await bootSeeded(page, bulkBlocks(6))
    await page.locator('[data-testid="transcript-row"][data-block-id="blk_p2"]').click()
    await page.waitForFunction(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().selection.anchorBlockId === 'blk_p2', undefined, { timeout: 5_000 })

    await page.keyboard.press('Meta+f')
    await expect(page.getByTestId('transcript-search')).toBeVisible({ timeout: 5_000 })
    await expect.poll(() => page.evaluate(() => (window as unknown as Bridges).__zipTranscriptBridge?.getTranscriptState().searchOpen ?? false), { timeout: 5_000 }).toBe(true)

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('transcript-search')).toBeHidden({ timeout: 5_000 })
    await expect.poll(() => page.evaluate(() => (window as unknown as Bridges).__zipTranscriptBridge?.getTranscriptState().searchOpen ?? true), { timeout: 5_000 }).toBe(false)
    const selection = await page.evaluate(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().selection)
    expect(selection, 'the SINGLE-Escape outcome is close-find — transcript.deselect did NOT also run').toEqual({ anchorBlockId: 'blk_p2', focusBlockId: 'blk_p2' })
  })

  test('CC-118.3: real caption import is no undo step (prior edit undoes, import survives); removals are non-undoable menu actions', async ({ page }) => {
    test.setTimeout(180_000)
    await installBuiltInApis(page)
    await page.goto('/?ziptest=1')
    await page.waitForFunction(() => Boolean((window as unknown as Bridges).__zipEditorBridge), undefined, { timeout: 20_000 })
    await page.evaluate(async (payload) => {
      const zone = document.querySelector('[data-testid=drop-zone]')
      if (!zone) throw new Error('drop-zone missing')
      const dataTransfer = new DataTransfer()
      for (const file of payload) {
        const binary = Uint8Array.from(atob(file.base64), (character) => character.charCodeAt(0))
        dataTransfer.items.add(new File([binary], file.name, { type: file.type }))
      }
      zone.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }))
      zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
    }, [{ name: 'speech-2min.mp4', type: 'video/mp4', base64: readFileSync(join(REPO_ROOT, 'fixtures', 'speech-2min.mp4')).toString('base64') }])
    await page.waitForFunction(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().videoReady === true, undefined, { timeout: 30_000 })

    // Real chooser → dialog → confirm (the unit-112 click path) — the import
    // commits through the undo-scope service (transport.removal).
    await page.getByRole('tab', { name: 'Media' }).click()
    await page.setInputFiles('[data-testid="media-caption-add"] input', SRT)
    await expect(page.getByTestId('caption-import-dialog')).toBeVisible({ timeout: 15_000 })
    await page.getByTestId('caption-import-confirm').click()
    await expect(page.getByTestId('caption-import-dialog')).toBeHidden({ timeout: 15_000 })
    const importedCount = await page.evaluate(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().blockCount ?? 0)
    expect(importedCount, 'the import wrote rows').toBeGreaterThan(0)

    // A genuine edit after the import (undoable, frozen command surface)…
    const firstBlock = await page.evaluate(() => {
      const row = document.querySelector('[data-testid="transcript-row"]')
      const id = row?.getAttribute('data-block-id') ?? ''
      const reject = (window as unknown as Bridges).__zipEditorBridge?.command('block-edit-text', { blockId: id, text: 'zz edited zz' })
      if (reject !== null && reject !== undefined) throw new Error(`edit rejected: ${reject.code}`)
      return id
    })
    expect(firstBlock, 'the edit command accepted').not.toBe('')
    await expect(page.locator(`[data-testid="transcript-row"][data-block-id="${firstBlock}"]`)).toContainText('zz edited', { timeout: 5_000 })

    // …⌘Z reverts the EDIT; the imported rows are untouched (non-undoable).
    await page.keyboard.press('Meta+z')
    await expect(page.locator(`[data-testid="transcript-row"][data-block-id="${firstBlock}"]`), 'the edit is what ⌘Z reverted').not.toContainText('zz edited', { timeout: 5_000 })
    await expect.poll(() => page.evaluate(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().blockCount ?? -1), { timeout: 5_000, message: '⌘Z never un-imports' }).toBe(importedCount)

    // remove-imported-captions: clears EXACTLY the imported rows, non-undoable.
    await page.getByRole('tab', { name: 'Media' }).click()
    await expect(page.getByTestId('remove-imported-captions')).toBeVisible({ timeout: 5_000 })
    await page.getByTestId('remove-imported-captions').click()
    await expect.poll(() => page.evaluate(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().blockCount ?? -1), { timeout: 5_000 }).toBe(0)
    await page.keyboard.press('Meta+z')
    await expect.poll(() => page.evaluate(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().blockCount ?? -1), { timeout: 5_000, message: 'a removal is not undoable' }).toBe(0)

    // remove-media: blanks the media, non-undoable.
    await expect(page.getByTestId('remove-media')).toBeVisible({ timeout: 5_000 })
    await page.getByTestId('remove-media').click()
    await expect.poll(() => page.evaluate(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().videoReady ?? true), { timeout: 10_000, message: 'the stage media is gone' }).toBe(false)
    await page.keyboard.press('Meta+z')
    await expect.poll(() => page.evaluate(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().videoReady ?? true), { timeout: 5_000, message: '⌘Z never restores the media' }).toBe(false)
    await expect.poll(() => page.evaluate(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().blockCount ?? -1), { timeout: 5_000 }).toBe(0)
  })
})

test.describe('CC-118.6: ⌘⇧L cycles the transcript view (observable change, post-#51)', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

  test('CC-118.6: ⌘⇧L cycles the transcript view (observable change, post-#51)', async ({ page }) => {
    test.setTimeout(120_000)
    await bootSeeded(page, bulkBlocks(4))
    await page.evaluate(() => (window as unknown as Bridges).__zipEditorBridge?.seedTranslation('es', { blk_p0: { text: 'uno', status: 'translated', sourceHash: 'h' }, blk_p1: { text: 'dos', status: 'translated', sourceHash: 'h' } }))
    const readViewMode = (): Promise<string | undefined> => page.evaluate(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().viewMode)
    // viewMode is applied on a rAF cycle; a bare post-press `evaluate` read can
    // catch it mid-transition (the credit-phase contention flake that collapsed
    // the distinct-state set). Wait for the press to CHANGE the value (generous
    // budget), then SETTLE: re-read across consecutive rAF ticks until stable
    // before capturing. The assertions below are byte-unchanged.
    const settleViewMode = async (): Promise<string | undefined> => {
      await expect
        .poll(
          () =>
            page.evaluate(async () => {
              const cur = (): string | undefined => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().viewMode
              const raf = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))
              let v = cur()
              if (v === undefined) return false
              for (let i = 0; i < 2; i += 1) {
                await raf()
                const n = cur()
                if (n === undefined) return false
                if (n !== v) {
                  v = n
                  i = -1
                }
              }
              return true
            }),
          { timeout: 15_000, message: 'viewMode settles to a stable value across rAF ticks' },
        )
        .toBe(true)
      return readViewMode()
    }
    const initial = await readViewMode()
    expect(initial, 'non-vacuity: the source view first').toBe('source')

    await page.keyboard.press('Meta+Shift+l')
    await page.waitForFunction(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().viewMode !== 'source', undefined, { timeout: 15_000 })
    const second = await settleViewMode()
    await page.keyboard.press('Meta+Shift+l')
    await page.waitForFunction((prev: string) => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().viewMode !== prev, second ?? 'source', { timeout: 15_000 })
    const third = await settleViewMode()
    const seen = new Set([initial, second, third])
    expect(seen.size, 'the chord CYCLES (≥ 3 distinct observed states over two presses)').toBeGreaterThanOrEqual(3)
  })
})

test.describe('CC-118.7: no-regression — Space, ⌘Z/⌘⇧Z, ⌘F, ⌘/, popover Esc + outside-click still work', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

  test('CC-118.7: no-regression — Space, ⌘Z/⌘⇧Z, ⌘F, ⌘/, popover Esc + outside-click still work', async ({ page }) => {
    test.setTimeout(120_000)
    await bootSeeded(page, bulkBlocks(6))

    // Space play/pause (the #66 "Works" spot).
    await page.keyboard.press('Space')
    await page.waitForFunction(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().playing === true, undefined, { timeout: 15_000 })
    await page.keyboard.press('Space')
    await page.waitForFunction(() => (window as unknown as Bridges).__zipEditorBridge?.getEditorState().playing === false, undefined, { timeout: 15_000 })

    // ⌘Z / ⌘⇧Z on a real edit (frozen undoable surface).
    await page.evaluate(() => {
      const reject = (window as unknown as Bridges).__zipEditorBridge?.command('block-edit-text', { blockId: 'blk_p3', text: 'undo probe' })
      if (reject !== null && reject !== undefined) throw new Error(`edit rejected: ${reject.code}`)
    })
    await expect(page.locator('[data-testid="transcript-row"][data-block-id="blk_p3"]')).toContainText('undo probe', { timeout: 15_000 })
    await page.keyboard.press('Meta+z')
    await expect(page.locator('[data-testid="transcript-row"][data-block-id="blk_p3"]')).not.toContainText('undo probe', { timeout: 15_000 })
    await page.keyboard.press('Meta+Shift+z')
    await expect(page.locator('[data-testid="transcript-row"][data-block-id="blk_p3"]')).toContainText('undo probe', { timeout: 15_000 })

    // ⌘F opens, Escape closes (single-fire again).
    await page.keyboard.press('Meta+f')
    await expect(page.getByTestId('transcript-search')).toBeVisible({ timeout: 15_000 })
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('transcript-search')).toBeHidden({ timeout: 15_000 })

    // ⌘/ shortcuts overlay, Esc closes (unit-116/105 surface intact).
    await page.keyboard.press('Meta+/')
    await expect(page.getByTestId('shortcuts-overlay')).toBeVisible({ timeout: 15_000 })
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('shortcuts-overlay')).toBeHidden({ timeout: 15_000 })

    // unit-116: Transcribe popover — Esc closes; outside pointerdown closes.
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 15_000 })
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('transcribe-popover')).toBeHidden({ timeout: 15_000 })
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 15_000 })
    await page.mouse.click(4, 4)
    await expect(page.getByTestId('transcribe-popover')).toBeHidden({ timeout: 15_000 })

    // unit-116 ⋯-MENU literal half: the ⋯ (accessible name "More") role=menu
    // opens and the registry-routed Escape dismisses it (unit-116 e2e/status
    // covers the behaviour; this is the criterion's literal "menu" leg).
    await page.getByRole('button', { name: 'More' }).click()
    await expect(page.getByRole('menu', { name: 'More' }), 'the ⋯ menu opens').toBeVisible({ timeout: 15_000 })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu', { name: 'More' }), 'Escape dismisses the ⋯ menu').toHaveCount(0)
  })
})

/** Scripted built-ins (unit-301/302 doctrine — the Chrome APIs are not the
 *  thing under test): every detection answers `en` so the dialog's language
 *  field needs no live Translator. */
async function installBuiltInApis(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = globalThis as unknown as Record<string, unknown>
    const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
    w.Translator = {
      availability: async () => 'available',
      create: async (init: { targetLanguage: string }) => {
        await delay(8)
        const target = init.targetLanguage
        return { translate: async (text: string) => { await delay(20); return `${target}:${text}` }, destroy() { /* scripted */ } }
      },
    }
    w.LanguageDetector = {
      availability: async () => 'available',
      create: async () => {
        await delay(8)
        return { detect: async () => 'en', destroy() { /* scripted */ } }
      },
    }
  })
}
