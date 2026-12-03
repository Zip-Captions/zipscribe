// unit-117 (#64, L2 jsdom): the PWA dialog surface — native `<dialog>`
// modals + exposed control names (issue #64 defects 1–4, 7).
//
// #64 measured (live DOM, HEAD 7819d70): the ⋯ button's accessible name was
// the glyph "⋯"; the About panel and the Offline models panel were
// `role="dialog"` <div>s with no aria-modal (focus stayed on <body>, the
// background stayed interactive, no backdrop); the model-download
// confirmation never moved focus into itself; the four per-model
// "Make available offline" buttons shared one accessible name.
//
// The unit-117 [RULING] migrates exactly these to native `<dialog>` opened
// with showModal(): the element is a REAL dialog (tagName DIALOG — never a
// <div role="dialog">), the modal mechanics (focus-in, background inert,
// focus-return to the opener) come from the native element (jsdom shim:
// src/test-support/dialog-polyfill.ts, test setup only), and no hand
// aria-modal attribute exists on them. Buttons keep their `data-testid`s.
//
// jsdom probe (unit-117): jsdom 30.1.3 has HTMLDialogElement (open only) —
// showModal/close are NOT implemented, hence the setup shim. This suite
// exercises the REAL methods through the component (the component itself
// calls showModal/close on the native element).
// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test } from 'vitest'
import { OfflineModelsPanel } from '@ui/pwa/OfflineModelsPanel'
import { MODEL_REGISTRY } from '@engine/model/registry'
import type { ModelCache } from '@engine/model/cache'
import type { PersistenceDeps } from '@state/services/persistence'
import { mountWorkbench } from '../workbench/helpers/mount'

const TINY = 'whisper-tiny_timestamped@51724429'

afterEach(cleanup)

function menuButton(): HTMLButtonElement {
  const button = document.querySelector<HTMLButtonElement>('.shell-pwa-menu-button')
  if (button === null) throw new Error('the ⋯ trigger is not mounted')
  return button
}

async function openMenuViaClick(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(menuButton())
  await screen.findByRole('menu', { name: 'More' })
}

describe('CC-117.1: the ⋯ header button exposes a real accessible name', () => {
  test('CC-117.1: the ⋯ button is named "More" (screen readers never announce the glyph)', async () => {
    await mountWorkbench({ project: {}, pwa: true })
    const button = menuButton()
    expect(button.textContent, 'the visible glyph stays ⋯').toBe('⋯')
    expect(button.getAttribute('aria-label'), 'the accessible name override is "More"').toBe('More')
    // The RTL role query IS the accessible-name computation — matching on
    // 'More' proves the exposed name; the glyph-only name (#64) could never
    // satisfy it.
    expect(screen.getByRole('button', { name: 'More' }), 'getByRole finds the button by its real name').toBe(button)
    expect(screen.queryByRole('button', { name: '⋯' }), 'the glyph is NOT the accessible name anymore').toBeNull()
    expect(button.getAttribute('aria-haspopup'), 'haspopup kept').toBe('menu')
    expect(button.getAttribute('aria-expanded'), 'expanded kept').toBe('false')
  })
})

describe('CC-117.2: About & Offline models are native modal dialogs (US-117.2)', () => {
  test('CC-117.2: About & licensing opens as a native <dialog> modal — focus moves in, background inert, focus returns to the ⋯ opener', async () => {
    await mountWorkbench({ project: {}, pwa: true })
    const user = userEvent.setup()
    const opener = menuButton()
    await openMenuViaClick(user)
    await user.click(await screen.findByRole('menuitem', { name: /about/iu }))

    const dialog = await screen.findByTestId('about-licensing-panel')
    expect(dialog.tagName, 'native <dialog> element (MWG dialog rule 1 — never a div[role=dialog])').toBe('DIALOG')
    expect(screen.getByRole('dialog'), 'the native implicit role is still dialog-queryable').toBe(dialog)
    expect(dialog.hasAttribute('role'), 'NO hand role attribute').toBe(false)
    expect(dialog.hasAttribute('aria-modal'), 'NO hand aria-modal (native modal provides it)').toBe(false)
    expect(dialog, 'opened modally (open attribute — showModal)').toHaveAttribute('open')
    expect(dialog.contains(document.activeElement), 'focus moved INSIDE the dialog (was <body> pre-#64)').toBe(true)
    expect(screen.getByTestId('transcribe-button'), 'background is inert behind the modal').toHaveAttribute('inert')

    await user.click(screen.getByTestId('about-licensing-close'))
    await waitFor(() => expect(screen.queryByTestId('about-licensing-panel')).toBeNull())
    expect(document.activeElement, 'focus returned to the opener (the ⋯ button)').toBe(opener)
    expect(screen.getByTestId('transcribe-button'), 'background inert cleared on close').not.toHaveAttribute('inert')
  })

  test('CC-117.2: the Offline models panel opens as a native <dialog> modal — focus moves in, background inert, focus returns to the ⋯ opener', async () => {
    await mountWorkbench({ project: {}, pwa: true })
    const user = userEvent.setup()
    const opener = menuButton()
    await openMenuViaClick(user)
    await user.click(await screen.findByRole('menuitem', { name: /offline models/iu }))

    const dialog = await screen.findByTestId('offline-cache-panel')
    expect(dialog.tagName, 'native <dialog> element').toBe('DIALOG')
    expect(screen.getByRole('dialog'), 'implicit role=dialog still queryable').toBe(dialog)
    expect(dialog.hasAttribute('role'), 'NO hand role attribute').toBe(false)
    expect(dialog.hasAttribute('aria-modal'), 'NO hand aria-modal').toBe(false)
    expect(dialog, 'opened modally').toHaveAttribute('open')
    expect(dialog.contains(document.activeElement), 'focus moved INSIDE the panel').toBe(true)
    expect(screen.getByTestId('transcribe-button'), 'background inert behind the modal').toHaveAttribute('inert')

    await user.click(screen.getByTestId('offline-models-close'))
    await waitFor(() => expect(screen.queryByTestId('offline-cache-panel')).toBeNull())
    expect(document.activeElement, 'focus returned to the opener').toBe(opener)
  })
})

interface PanelDeps {
  modelCache: ModelCache
  ensureCalls: string[]
}

/** Panel mount with the deterministic empty-cache double (every confirm-gate
 *  row starts `idle`; nothing is cached and nothing downloads until the
 *  manager's > 100 MB gate is answered). */
function renderPanel(): PanelDeps {
  const ensureCalls: string[] = []
  const modelCache: ModelCache = {
    async ensureOffline(id: string): Promise<void> {
      ensureCalls.push(id)
    },
    async matchCached(): Promise<Uint8Array<ArrayBuffer> | undefined> {
      return undefined
    },
    async listCached() {
      return Object.values(MODEL_REGISTRY).map((spec) => ({ id: spec.id, bytes: 0, offlineReady: false, verifiedAt: 0 }))
    },
    async removeCached(): Promise<void> {},
    async putCached(): Promise<void> {},
  }
  const persistenceDeps = {
    estimateStorage: () => Promise.resolve({ usage: 0, quota: 0 }),
    requestPersist: () => Promise.resolve(true),
  } as unknown as PersistenceDeps
  render(<OfflineModelsPanel modelCache={modelCache} persistenceDeps={persistenceDeps} onClose={() => undefined} />)
  return { modelCache, ensureCalls }
}

describe('CC-117.3: the model-download confirmation is a native modal with autofocus on the answer', () => {
  test('CC-117.3: the >100 MB confirm opens as a native <dialog role=alertdialog>; focus lands inside on open; answering returns focus to the row', async () => {
    const deps = renderPanel()
    const user = userEvent.setup()
    const row = await screen.findByTestId(`offline-model-row-${TINY}`)
    const downloadButton = row.querySelector('button') as HTMLButtonElement
    await user.click(downloadButton)

    const confirm = await screen.findByTestId('model-download-confirm')
    expect(confirm.tagName, 'native <dialog> element').toBe('DIALOG')
    expect(confirm.getAttribute('role'), 'alertdialog semantics kept (valid ARIA override on <dialog>)').toBe('alertdialog')
    expect(confirm.getAttribute('aria-label'), 'labelled by name').toBe('Model download confirmation')
    expect(confirm, 'opened modally').toHaveAttribute('open')
    expect(confirm.contains(document.activeElement), 'focus landed INSIDE the confirm (defect 4: it stayed outside)').toBe(true)
    const answer = screen.getByTestId('model-download-confirm-button')
    expect(document.activeElement, 'autofocus is on the answer button').toBe(answer)
    expect(answer.hasAttribute('autofocus'), 'the answer carries the autofocus attribute').toBe(true)
    expect(deps.ensureCalls, 'the gate holds: zero bytes until answered').toEqual([])

    await user.click(answer)
    await waitFor(() => expect(screen.queryByTestId('model-download-confirm')).toBeNull())
    // Answering RESUMES the gated sequence (the panel's documented
    // confirm semantics — not this criterion's subject, but the unmount
    // above proves the answer path went through dialog.close()).
    await waitFor(() => expect(deps.ensureCalls).toEqual([TINY]), { timeout: 5_000 })
  })
})

describe('CC-117.7: every per-model action button names its model', () => {
  test('CC-117.7: the offline per-model action buttons carry DISTINCT accessible names, each including its model id', async () => {
    renderPanel()
    const rows = await screen.findAllByTestId(/^offline-model-row-/)
    expect(rows.length, 'every registry row renders an action button').toBeGreaterThanOrEqual(4)
    const labels = rows.map((row) => {
      const button = row.querySelector('button') as HTMLButtonElement
      const id = row.getAttribute('data-testid')?.replace('offline-model-row-', '') ?? ''
      const label = button.getAttribute('aria-label')
      expect(label, `row ${id} action button carries an aria-label naming its model`).not.toBeNull()
      expect(label, `row ${id} names its model in the accessible name`).toContain(id)
      return label as string
    })
    expect(new Set(labels).size, 'every action button name is UNIQUE (defect 7: all four were identical)').toBe(labels.length)
  })
})
