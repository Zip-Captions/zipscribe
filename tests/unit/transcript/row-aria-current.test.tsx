// unit-117 (#64, L2 jsdom): transcript row selection must be EXPOSED, not
// only painted (#64 defect 6: "selection is visual only — ts-row-selected
// class + background; no aria-selected/aria-current").
//
// The rows carry role="listitem" (the frozen unit-104 list contract) — NOT a
// selectable role — so the exposure is `aria-current="true"` on the selected
// row (aria-selected would be invalid ARIA on a plain listitem). Non-vacuity
// per the spec: selection MOVES the attribute (flip rows, the old row loses
// it, the new row gains it); with no selection nothing carries it. The
// frozen `data-testid` + `ts-row-selected` class stay (class movement is
// asserted here as the frozen-visual guard).
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createTestApp } from '../editor/helpers/editor-app'
import { createRedactionSpy } from '../../../src/test-support/redaction'
import { transcriptBlocks, transcriptProject } from './helpers/transcript-fixture'
import { installDomStubs } from './helpers/dom-stubs'

async function mountRows(t: ReturnType<typeof createTestApp>): Promise<void> {
  const { Transcript } = (await import(/* @vite-ignore */ '@ui/transcript/Transcript')) as typeof import('@ui/transcript/Transcript')
  act(() => {
    render(<Transcript app={t.app} rafs={t.rafs} heightPx={480} />)
  })
}

function rowOf(blockId: string): HTMLElement {
  const row = screen.getAllByTestId('transcript-row').find((el) => el.getAttribute('data-block-id') === blockId)
  if (row === undefined) throw new Error(`row ${blockId} not mounted`)
  return row as HTMLElement
}

afterEach(cleanup)

describe('CC-117.5: the selected transcript row exposes aria-current (selection moves it)', () => {
  test('CC-117.5: the selected row carries aria-current="true"; moving selection moves the attribute; click-selection exposes it too', async () => {
    const spy = createRedactionSpy()
    const dom = installDomStubs()
    try {
      const t = createTestApp({ project: transcriptProject(transcriptBlocks()) })
      await mountRows(t)
      const [a, b] = ['blk_t1', 'blk_t2'] as const

      expect(rowOf(a).hasAttribute('aria-current'), 'no selection ⇒ nothing is current').toBe(false)
      expect(rowOf(b).hasAttribute('aria-current'), 'no selection ⇒ nothing is current').toBe(false)

      act(() => {
        t.app.editor.setSelection({ anchorBlockId: a, focusBlockId: a })
      })
      expect(rowOf(a).getAttribute('aria-current'), 'selected row is current').toBe('true')
      expect(rowOf(a).className, 'frozen selection class kept').toContain('ts-row-selected')
      expect(rowOf(b).hasAttribute('aria-current'), 'the neighbour is not current').toBe(false)

      // Non-vacuity: the attribute MOVES with the selection.
      act(() => {
        t.app.editor.setSelection({ anchorBlockId: b, focusBlockId: b })
      })
      expect(rowOf(a).hasAttribute('aria-current'), 'the old row lost aria-current').toBe(false)
      expect(rowOf(a).className, 'the old row lost the frozen selection class too').not.toContain('ts-row-selected')
      expect(rowOf(b).getAttribute('aria-current'), 'the new row is current').toBe('true')
      expect(rowOf(b).className).toContain('ts-row-selected')

      // Deselect → nothing current (never a stuck "true").
      act(() => {
        t.app.editor.setSelection({ anchorBlockId: null, focusBlockId: null })
      })
      expect(rowOf(b).hasAttribute('aria-current'), 'deselect clears aria-current').toBe(false)

      // The click path (the user's path) exposes it too.
      fireEvent.click(rowOf(a))
      expect(rowOf(a).getAttribute('aria-current'), 'click-to-select exposes aria-current').toBe('true')
      t.app.dispose()
    } finally {
      spy.restore()
      dom.restore()
    }
  })
})
