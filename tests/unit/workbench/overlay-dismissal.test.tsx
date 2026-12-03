// CC-116.1–CC-116.5 (L2, jsdom): Transcribe-popover and ⋯-menu dismissal —
// the #62 UX findings replayed at the lowest level that can prove them.
// Escape flows through the REAL keyboard surface (window keydown →
// useCommands → registry dispatch — no component ever binds a key, per the
// [RULING]); outside dismissal is a document POINTERDOWN added on open and
// removed on close; the two overlays are mutually exclusive (single-overlay
// discipline, coordinated in the Workbench).
//
// Failure cases are pinned, not decorative: with NO overlay open Escape must
// still dispatch transcript.deselect (the frozen behavior), and a pointerdown
// INSIDE the popover must NOT dismiss it. Listener leak: every document
// pointerdown listener added by an open must be removed by its close
// (open→close→reopen→close balances).
// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { mountWorkbench } from './helpers/mount'
import { registerCommandHandler } from '@ui/commands/registry'
import type { ModelId } from '@engine/protocol@101'

const CACHED_MODEL: ModelId = 'whisper-base_timestamped@608c49e6'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function openPopover(): Promise<void> {
  const user = userEvent.setup()
  await user.click(screen.getByTestId('transcribe-button'))
  await screen.findByTestId('transcribe-popover')
}

function popover(): HTMLElement | null {
  return document.querySelector('[data-testid="transcribe-popover"]')
}

function menu(): HTMLElement | null {
  return document.querySelector('[role="menu"][aria-label="More"]')
}

function menuButton(): HTMLButtonElement {
  return document.querySelector('.shell-pwa-menu-button') as HTMLButtonElement
}

function activeTestId(): string | null {
  const active = document.activeElement as HTMLElement | null
  return active instanceof HTMLElement ? active.getAttribute('data-testid') : null
}

function activeText(): string {
  return document.activeElement?.textContent?.trim() ?? ''
}

/** Counts document-level pointerdown add/remove churn (the leak witness). */
function trackPointerListeners(): { added: number; removed: number } {
  const counter = { added: 0, removed: 0 }
  const originalAdd = document.addEventListener.bind(document)
  const originalRemove = document.removeEventListener.bind(document)
  vi.spyOn(document, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject | null, options?: AddEventListenerOptions | boolean) => {
    if (type === 'pointerdown') counter.added += 1
    return originalAdd(type as string, listener, options)
  })
  vi.spyOn(document, 'removeEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject | null, options?: EventListenerOptions | boolean) => {
    if (type === 'pointerdown') counter.removed += 1
    return originalRemove(type as string, listener, options)
  })
  return counter
}

describe('CC-116.1: Escape closes the Transcribe popover (via the command registry)', () => {
  test('CC-116.1: Escape unmounts the popover and returns focus to the trigger; with no overlay open Escape still deselects', async () => {
    const deselectSpy = vi.fn()
    const unsubscribe = registerCommandHandler('transcript.deselect', deselectSpy)
    try {
      await mountWorkbench({ project: {}, cachedModels: [CACHED_MODEL] })
      const user = userEvent.setup()

      // Failure case (US-116.4): no overlay open ⇒ Escape keeps deselecting.
      await user.keyboard('{Escape}')
      expect(deselectSpy, 'no overlay ⇒ transcript.deselect still fires (frozen behavior)').toHaveBeenCalledTimes(1)

      await openPopover()
      deselectSpy.mockClear()
      await user.keyboard('{Escape}')

      expect(popover(), 'Escape unmounts the Transcribe options dialog').toBeNull()
      expect(activeTestId(), 'focus returns to the popover trigger').toBe('transcribe-button')
      expect(deselectSpy, 'while an overlay is open Escape resolves to overlay.close, NOT transcript.deselect').not.toHaveBeenCalled()
    } finally {
      unsubscribe()
    }
  })
})

describe('CC-116.2: outside pointer-down and the sidebar tab close the Transcribe popover', () => {
  test('CC-116.2: a pointerdown outside the popover and trigger closes it and focuses the trigger; a click inside does not', async () => {
    await mountWorkbench({ project: {}, cachedModels: [CACHED_MODEL] })
    await openPopover()

    // Inside click: the popover hosts its own controls — no dismissal.
    const inside = (await screen.findByTestId('transcribe-language-select')) as HTMLElement
    fireEvent.pointerDown(inside)
    expect(popover(), 'a pointerdown INSIDE the popover must not dismiss it').not.toBeNull()

    // Outside pointerdown (the stage): dismiss + focus the trigger.
    const stage = document.querySelector('[data-testid="panel-stage"]') ?? document.body
    fireEvent.pointerDown(stage)
    expect(popover(), 'outside pointerdown dismisses the popover').toBeNull()
    expect(activeTestId(), 'focus returns to the trigger').toBe('transcribe-button')
  })

  test('CC-116.2: switching the sidebar tab closes the popover', async () => {
    await mountWorkbench({ project: {}, cachedModels: [CACHED_MODEL] })
    await openPopover()

    const user = userEvent.setup()
    await user.click(screen.getByTestId('tab-media'))
    expect(popover(), 'the tab switch dismisses the popover (the #62 step-5 finding)').toBeNull()
    expect(screen.getByTestId('tab-media').getAttribute('aria-selected'), 'the tab did switch').toBe('true')
  })

  test('CC-116.2: the document pointerdown listener is added on open and removed on close (no leak across two cycles)', async () => {
    const counter = trackPointerListeners()
    await mountWorkbench({ project: {}, cachedModels: [CACHED_MODEL] })
    const stage = document.querySelector('[data-testid="panel-stage"]') ?? document.body

    await openPopover()
    expect(counter.added, 'open adds the outside-pointerdown listener').toBeGreaterThanOrEqual(1)
    fireEvent.pointerDown(stage)
    expect(counter.removed, 'close removes it').toBe(counter.added)

    await openPopover()
    fireEvent.pointerDown(stage)
    expect(popover()).toBeNull()
    expect(counter.removed, 'open→close→reopen→close balances (no listener leak)').toBe(counter.added)
    expect(counter.added, 'non-vacuity: two opens happened').toBeGreaterThanOrEqual(2)
  })
})

describe('CC-116.3/CC-116.4: the ⋯ menu dismisses on Escape and outside click', () => {
  async function openMenu(): Promise<void> {
    const user = userEvent.setup()
    await user.click(menuButton())
    await screen.findByRole('menu', { name: 'More' })
  }

  test('CC-116.3: Escape unmounts the role=menu, flips aria-expanded to false, and returns focus to the ⋯ button', async () => {
    await mountWorkbench({ project: {}, cachedModels: [CACHED_MODEL], pwa: true })
    await openMenu()
    expect(menuButton().getAttribute('aria-expanded'), 'open menu reports expanded').toBe('true')

    const user = userEvent.setup()
    await user.keyboard('{Escape}')

    expect(menu(), 'Escape unmounts the ⋯ menu').toBeNull()
    expect(menuButton().getAttribute('aria-expanded'), 'aria-expanded tracks menuOpen').toBe('false')
    expect(activeText(), 'focus returns to the ⋯ trigger').toBe('⋯')
  })

  test('CC-116.4: an outside mouse click closes the ⋯ menu (aria-expanded true→false — the #62 finding)', async () => {
    await mountWorkbench({ project: {}, cachedModels: [CACHED_MODEL], pwa: true })
    await openMenu()

    const stage = document.querySelector('[data-testid="panel-stage"]') ?? document.body
    fireEvent.pointerDown(stage)
    expect(menu(), 'outside pointerdown dismisses the menu').toBeNull()
    expect(menuButton().getAttribute('aria-expanded'), 'aria-expanded flips true → false').toBe('false')
    expect(activeText(), 'focus returns to the ⋯ trigger').toBe('⋯')
  })

  test('CC-116.4: a pointerdown inside the menu does NOT dismiss it; and the listener does not leak', async () => {
    const counter = trackPointerListeners()
    await mountWorkbench({ project: {}, cachedModels: [CACHED_MODEL], pwa: true })
    await openMenu()

    const item = screen.getByTestId('pwa-menu-about')
    fireEvent.pointerDown(item)
    expect(menu(), 'a pointerdown inside the menu keeps it open').not.toBeNull()

    const stage = document.querySelector('[data-testid="panel-stage"]') ?? document.body
    fireEvent.pointerDown(stage)
    expect(menu()).toBeNull()
    const afterFirstClose = counter.removed
    expect(afterFirstClose, 'close removed the listener').toBeGreaterThanOrEqual(1)

    await openMenu()
    fireEvent.pointerDown(stage)
    expect(menu()).toBeNull()
    expect(counter.removed, 'menu listener add/remove balances across cycles').toBe(counter.added)
  })
})

describe('CC-116.5: single-overlay discipline — the popover and the ⋯ menu never stack', () => {
  test('CC-116.5: opening one overlay closes the other; both are never mounted simultaneously', async () => {
    await mountWorkbench({ project: {}, cachedModels: [CACHED_MODEL], pwa: true })
    const user = userEvent.setup()

    // Popover open → open ⋯: the popover must close.
    await user.click(screen.getByTestId('transcribe-button'))
    await screen.findByTestId('transcribe-popover')
    expect(popover()).not.toBeNull()
    expect(menu()).toBeNull()

    await user.click(menuButton())
    expect(menu(), 'the menu opened').not.toBeNull()
    expect(popover(), 'opening the ⋯ menu closed the popover (no stacking)').toBeNull()
    expect(menuButton().getAttribute('aria-expanded'), 'trigger state flipped').toBe('true')

    // Menu open → open popover: the menu must close.
    await user.click(screen.getByTestId('transcribe-button'))
    await screen.findByTestId('transcribe-popover')
    expect(popover(), 'the popover opened').not.toBeNull()
    expect(menu(), 'opening the popover closed the ⋯ menu').toBeNull()
    expect(menuButton().getAttribute('aria-expanded'), 'menu trigger state flipped back').toBe('false')

    // Invariant after every step: never both.
    expect(popover() !== null && menu() !== null, 'two overlays are never mounted simultaneously').toBe(false)
  })

  test('CC-116.5: KEYBOARD-opened overlays are mutually exclusive too (no pointerdown exists to do the closing)', async () => {
    await mountWorkbench({ project: {}, cachedModels: [CACHED_MODEL], pwa: true })
    const user = userEvent.setup()

    // Menu open (mouse), then the popover opened by KEYBOARD-activating its
    // trigger — no pointer event fires, so ONLY the single-overlay wiring can
    // close the menu (a mouse-only suite stays green with the wiring removed).
    await user.click(menuButton())
    await screen.findByRole('menu', { name: 'More' })
    expect(menu(), 'precondition: the menu is open').not.toBeNull()
    ;(screen.getByTestId('transcribe-button') as HTMLButtonElement).focus()
    await user.keyboard('{Enter}')
    await screen.findByTestId('transcribe-popover')
    expect(popover(), 'the keyboard-opened popover mounted').not.toBeNull()
    expect(menu(), 'the menu closed via the exclusivity wiring — no mouse involved').toBeNull()
    expect(menuButton().getAttribute('aria-expanded'), 'menu trigger state flipped back').toBe('false')

    // Mirror: popover open (mouse), then KEYBOARD-activate ⋯ → only the menu
    // mounts. Again nothing but the wiring closes the popover.
    const transcribeOpen = popover()
    expect(transcribeOpen, 'precondition: the popover is open').not.toBeNull()
    menuButton().focus()
    await user.keyboard('{Enter}')
    await screen.findByRole('menu', { name: 'More' })
    expect(menu(), 'the keyboard-opened menu mounted').not.toBeNull()
    expect(popover(), 'the popover closed via the exclusivity wiring — no mouse involved').toBeNull()
    expect(menuButton().getAttribute('aria-expanded'), 'menu trigger reports expanded').toBe('true')
    expect(popover() !== null && menu() !== null, 'never both mounted').toBe(false)
  })
})
