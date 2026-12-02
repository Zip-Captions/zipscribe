// CC-101.5 (L1, jsdom): dispatch semantics behind the frozen registry seam —
// unknown ids throw, known ids without a handler are a safe no-op, registered
// handlers run, and the `not-editing` guard suppresses shell bindings while a
// text-editing path (the project-name input) has focus (conventions § UI
// conventions). Chord presence itself is asserted by the frozen
// tests/unit/workbench/command-registry.test.ts.
// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest'
import { dispatchCommand, getCommandBindings, getCommandCatalog, registerCommandHandler, registerOverlayOpenReader } from './registry'

// unit-116 (CC-116.6): the FROZEN binding table captured from the committed
// registry BEFORE the unit-116 EXTENDS — `id|keys|when` (empty when = no
// gate). Every row below must survive byte-identically; the only allowed
// delta in getCommandBindings() is the additive `overlay.close` row.
const FROZEN_BINDINGS: readonly string[] = [
  'edit.redo|Ctrl+Shift+Z|',
  'edit.redo|Ctrl+Y|',
  'edit.redo|Meta+Shift+Z|',
  'edit.redo|Meta+Y|',
  'edit.undo|Ctrl+Z|',
  'edit.undo|Meta+Z|',
  'focus.sidebar|Alt+1|not-editing',
  'focus.stage|Alt+2|not-editing',
  'focus.timeline|Alt+3|not-editing',
  'panels.collapse.sidebar|Ctrl+Alt+2|not-editing',
  'panels.collapse.timeline|Ctrl+Alt+3|not-editing',
  'qc.next-issue|Ctrl+\'|not-editing',
  'qc.next-issue|Meta+\'|not-editing',
  'qc.previous-issue|Ctrl+Shift+\'|not-editing',
  'qc.previous-issue|Meta+Shift+\'|not-editing',
  'search.next|Ctrl+G|search-open',
  'search.next|F3|search-open',
  'search.next|Meta+G|search-open',
  'search.previous|Ctrl+Shift+G|search-open',
  'search.previous|Meta+Shift+G|search-open',
  'search.previous|Shift+F3|search-open',
  'timeline.delete-close-gap|Shift+Delete|not-editing',
  'timeline.delete|Backspace|not-editing',
  'timeline.delete|Delete|not-editing',
  'timeline.focus-next|ArrowRight|timeline-focused',
  'timeline.focus-prev|ArrowLeft|timeline-focused',
  'timeline.merge-ctrl|Ctrl+Shift+M|not-editing',
  'timeline.merge|Meta+Shift+M|not-editing',
  'timeline.select|Enter|timeline-focused',
  'timeline.split|S|not-editing',
  'timeline.trim-end|C+ArrowLeft|',
  'timeline.trim-end|C+ArrowRight|',
  'timeline.trim-start|Z+ArrowLeft|',
  'timeline.trim-start|Z+ArrowRight|',
  'timeline.zoom-fit|Ctrl+0|not-editing',
  'timeline.zoom-fit|Meta+0|not-editing',
  'timeline.zoom-in|Ctrl+=|not-editing',
  'timeline.zoom-in|Meta+=|not-editing',
  'timeline.zoom-out|Ctrl+-|not-editing',
  'timeline.zoom-out|Meta+-|not-editing',
  'transcript.deselect|Escape|not-editing',
  'transcript.search-open|Ctrl+F|not-editing',
  'transcript.search-open|Meta+F|not-editing',
  'transcript.select-all|Ctrl+A|not-editing',
  'transcript.select-all|Meta+A|not-editing',
  'translate.cycle-view|Ctrl+Shift+L|not-editing',
  'translate.cycle-view|Meta+Shift+L|not-editing',
  'transport.loop-clear|Shift+I|not-editing',
  'transport.loop-clear|Shift+O|not-editing',
  'transport.loop-in|I|not-editing',
  'transport.loop-out|O|not-editing',
  'transport.loop-toggle|Y|not-editing',
  'transport.play-pause|Space|not-editing',
  'transport.seek-end|Ctrl+ArrowRight|not-editing',
  'transport.seek-end|End|not-editing',
  'transport.seek-end|Meta+ArrowRight|not-editing',
  'transport.seek-start|Ctrl+ArrowLeft|not-editing',
  'transport.seek-start|Home|not-editing',
  'transport.seek-start|Meta+ArrowLeft|not-editing',
  'transport.skip-backward-large|Shift+J|not-editing',
  'transport.skip-backward|J|not-editing',
  'transport.skip-forward-large|Shift+L|not-editing',
  'transport.skip-forward|L|not-editing',
  'transport.step-backward|ArrowLeft|not-editing',
  'transport.step-forward|ArrowRight|not-editing',
  'transport.step-second-backward|Shift+ArrowLeft|not-editing',
  'transport.step-second-forward|Shift+ArrowRight|not-editing',
  'view.captions-toggle|Ctrl+\\|not-editing',
  'view.captions-toggle|Meta+\\|not-editing',
  'view.save-snapshot|Ctrl+S|',
  'view.save-snapshot|Meta+S|',
  'view.shortcuts-overlay|Ctrl+/|',
  'view.shortcuts-overlay|Meta+/|',
]

function focusTextInput(): HTMLInputElement {
  const input = document.createElement('input')
  input.type = 'text'
  document.body.append(input)
  input.focus()
  return input
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('CC-101.5: command dispatch semantics (registry seam)', () => {
  test('CC-101.5: an unknown command id throws — typos never pass silently', () => {
    expect(() => dispatchCommand('no.such.command')).toThrow(/unknown command id/u)
  })

  test('CC-101.5: a known binding without a registered handler is a no-op', () => {
    expect(getCommandBindings().some((binding) => binding.id === 'focus.stage')).toBe(true)
    expect(() => dispatchCommand('focus.stage')).not.toThrow()
  })

  test('CC-101.5: registered handlers run on dispatch and stop on unsubscribe', () => {
    let calls = 0
    const unsubscribe = registerCommandHandler('panels.collapse.timeline', () => {
      calls += 1
    })
    dispatchCommand('panels.collapse.timeline')
    expect(calls).toBe(1)
    unsubscribe()
    dispatchCommand('panels.collapse.timeline')
    expect(calls).toBe(1)
  })

  test('CC-101.5: not-editing guard — shell commands are skipped while the project-name input is edited', () => {
    let calls = 0
    const unsubscribe = registerCommandHandler('focus.stage', () => {
      calls += 1
    })
    const input = focusTextInput()
    dispatchCommand('focus.stage')
    expect(calls, 'Alt+2 must not steal focus from the inline edit').toBe(0)

    input.remove()
    dispatchCommand('focus.stage')
    expect(calls, 'outside the editing path the binding fires').toBe(1)
    unsubscribe()
  })
})

describe('CC-116.6: unit-116 additive EXTENDS — overlay.close row, frozen rows byte-identical', () => {
  const rowKey = (binding: { id: string; keys: string; when?: string }): string => `${binding.id}|${binding.keys}|${binding.when ?? ''}`

  test('CC-116.6: every pre-existing frozen binding row survives byte-identical (only the additive overlay.close row may differ)', () => {
    const rows = getCommandBindings().map(rowKey)
    expect(rows, 'no duplicate row keys in the live table').toEqual([...new Set(rows)])
    const withoutNew = rows.filter((key) => !key.startsWith('overlay.close|')).sort()
    expect(withoutNew, 'the frozen table is byte-identical to the committed set (unit-116 adds NOTHING but overlay.close)').toEqual([...FROZEN_BINDINGS].sort())
  })

  test('CC-116.6: overlay.close (Escape, when: overlay-open) is registered and cataloged (label "Close popover/menu", category View)', () => {
    const binding = getCommandBindings().find((candidate) => candidate.id === 'overlay.close')
    expect(binding, 'overlay.close binding row exists').toBeDefined()
    expect(binding?.keys, 'Escape chord').toBe('Escape')
    expect(binding?.when, 'gated on the unit-116 overlay-open value').toBe('overlay-open')
    const entry = getCommandCatalog().find((candidate) => candidate.id === 'overlay.close')
    expect(entry, 'catalog entry exists').toBeDefined()
    expect(entry?.label, 'human label').toBe('Close popover/menu')
    expect(entry?.category, 'View category').toBe('View')
    expect([...(entry?.keys ?? [])], 'catalog lists the Escape chord').toEqual(['Escape'])
  })

  test('CC-116.6: the overlay-open gate governs dispatch — no reader ⇒ no-op, reader open ⇒ handler runs', () => {
    let calls = 0
    const unsubscribeHandler = registerCommandHandler('overlay.close', () => {
      calls += 1
    })
    const unsubscribeReader = registerOverlayOpenReader(() => false)
    dispatchCommand('overlay.close')
    expect(calls, 'gate closed (reader says no overlay) ⇒ the row is inert').toBe(0)

    unsubscribeReader()
    const unsubscribeOpen = registerOverlayOpenReader(() => true)
    dispatchCommand('overlay.close')
    expect(calls, 'gate open ⇒ the registered handler runs (Escape closes the overlay)').toBe(1)

    unsubscribeOpen()
    dispatchCommand('overlay.close')
    expect(calls, 'reader unmounted ⇒ gate closed again (search-open precedent)').toBe(1)
    unsubscribeHandler()
  })
})
