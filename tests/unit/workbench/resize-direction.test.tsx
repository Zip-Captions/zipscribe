// CC-127.1/CC-127.2 (L2, jsdom): resize-handle DIRECTION contract — the
// timeline handle follows the cursor (drag down shrinks, drag up grows), the
// sidebar handle keeps its sign (drag right widens), and the settings-slice
// clamps still apply. Issue #127: on develop the row handle's delta sign is
// inverted — dragging down GROWS the timeline, so the handle moves opposite
// the cursor (the owner-reported defect).
//
// Pointer capture: jsdom has no capture API; the timeline-component.test.tsx
// precedent stubs Element.prototype.setPointerCapture — extended here with
// hasPointerCapture → true (the component's move guard) and a no-op release.
// RED-before: the CC-127.1 legs fail on develop (down-drag grows 200 → 250).
// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { mountWorkbench } from './helpers/mount'
import { MIN_SIDEBAR_PX, MIN_TIMELINE_PX } from '@state/settings'

afterEach(cleanup)

Element.prototype.setPointerCapture = () => undefined
Element.prototype.releasePointerCapture = () => undefined
Element.prototype.hasPointerCapture = () => true

/** Synthetic pointer drag: down at (100, 100), one move by (dx, dy), up. */
function drag(handle: HTMLElement, dx: number, dy: number): void {
  fireEvent.pointerDown(handle, { pointerId: 1, clientX: 100, clientY: 100 })
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 100 + dx, clientY: 100 + dy })
  fireEvent.pointerUp(handle, { pointerId: 1, clientX: 100 + dx, clientY: 100 + dy })
}

// Each describe LEADS with its own full CC-ID token: the junit reporter's test
// name is `describe > test`, and verify-criteria credits a criterion only from
// a title whose LEADING token is a full `CC-word.number` (junit-trust.ts
// citationsOf). A bare `CC-127:` group prefix (no `.digit`) leads NEITHER the
// vitest nor the playwright name and silently zeroes the credit — the shape
// pinned by tests/unit/scaffold/verify-criteria-e2e-backing.test.ts. The e2e
// sibling spec keeps a PROSE describe on purpose so these criteria stay
// vitest-creditable (the L5 legs are genuine real-browser evidence, not the
// CI credit gate).
describe('CC-127.1: the timeline handle follows the cursor (issue #127)', () => {
  test('CC-127.1: drag down shrinks, drag up grows; the MIN_TIMELINE_PX clamp holds', async () => {
    const { settings } = await mountWorkbench({ project: {} })
    const handle = screen.getByTestId('resize-handle-timeline')
    const px = (): number => settings.getState().panels.timelinePx

    expect(px(), 'timeline starts at the default 200').toBe(200)
    drag(handle, 0, 50) // cursor DOWN → the boundary follows down → timeline SHRINKS
    expect(px(), 'drag down shrinks the timeline').toBe(150)
    expect(handle.getAttribute('aria-valuenow'), 'aria-valuenow tracks the shrunk size').toBe('150')
    drag(handle, 0, -30) // cursor UP → grows back
    expect(px(), 'drag up grows the timeline').toBe(180)
    drag(handle, 0, 200) // far below → clamped
    expect(px(), 'undersized drag clamps to MIN_TIMELINE_PX').toBe(MIN_TIMELINE_PX)
  })
})

describe('CC-127.2: the sidebar handle keeps its sign (issue #127)', () => {
  test('CC-127.2: drag right widens, drag left shrinks with the MIN_SIDEBAR_PX clamp', async () => {
    const { settings } = await mountWorkbench({ project: {} })
    const handle = screen.getByTestId('resize-handle-sidebar')
    const px = (): number => settings.getState().panels.sidebarPx

    expect(px(), 'sidebar starts at the default 320').toBe(320)
    drag(handle, 50, 0) // cursor RIGHT → sidebar widens (the unchanged, correct sign)
    expect(px(), 'drag right widens the sidebar').toBe(370)
    drag(handle, -200, 0) // far left → clamped
    expect(px(), 'undersized drag clamps to MIN_SIDEBAR_PX').toBe(MIN_SIDEBAR_PX)
  })
})