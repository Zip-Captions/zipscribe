// unit-117 (#64, L2 jsdom): the Export dialog (#64 defect 5) — it rendered a
// `role="dialog" aria-modal="true"` <div> with NO accessible name
// (aria-label/aria-labelledby both null). The [RULING] migrates it to a
// native `<dialog>` opened with showModal(), named via aria-labelledby →
// its "Export" heading, with the native ::backdrop replacing the hand
// backdrop div. Every existing `data-testid` stays (export-dialog,
// export-close, sidecar-*/burnin-* presets).
//
// jsdom note (unit-117 probe): showModal/close are shimmed in test setup
// only (src/test-support/dialog-polyfill.ts); this suite drives the REAL
// methods the component calls on the native element.
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ExportDialog } from '@ui/export/ExportDialog'
import type { Capabilities } from '@engine/model/capability'
import type { ProjectSnapshot } from '@engine/model'
import { sidecarProject } from './helpers/sidecar-fixture'

afterEach(cleanup)

function caps(over: Partial<Capabilities>): Capabilities {
  return { tier: 'T1', webgpuAdapter: true, wasmSimd: true, audioDecoder: true, audioEncoder: true, videoEncoder: true, deviceMemGB: 8, online: true, ...over }
}

function snap(kind: 'audio' | 'video'): ProjectSnapshot {
  const p = sidecarProject()
  if (kind === 'audio') p.asset = { ...p.asset, kind: 'audio', videoCodec: null, width: 0, height: 0, fps: 0 }
  return { ...structuredClone(p), snapshotVersion: 9 }
}

function open(kind: 'audio' | 'video' = 'video', over: Partial<Capabilities> = {}) {
  const onSidecar = vi.fn()
  const onBurnIn = vi.fn()
  const onClose = vi.fn()
  render(<ExportDialog snapshot={snap(kind)} capabilities={caps(over)} onClose={onClose} onSidecar={onSidecar} onBurnIn={onBurnIn} />)
  return { onSidecar, onBurnIn, onClose }
}

describe('CC-117.4: the Export dialog is a named native modal', () => {
  test('CC-117.4: Export is a native <dialog> modal with an accessible name (aria-labelledby → its heading)', () => {
    open('video')
    const dialog = screen.getByTestId('export-dialog')
    expect(dialog.tagName, 'native <dialog> element (was a div[role=dialog] — #64 defect 5)').toBe('DIALOG')
    expect(dialog.hasAttribute('role'), 'NO hand role attribute').toBe(false)
    expect(dialog.hasAttribute('aria-modal'), 'NO hand aria-modal (native modal provides it)').toBe(false)
    expect(dialog, 'opened modally (open attribute — showModal)').toHaveAttribute('open')
    // The role query with a NAME runs the accessible-name computation:
    // pre-#64 both aria-label and aria-labelledby were null, so a named
    // query could never match.
    expect(screen.getByRole('dialog', { name: 'Export' }), 'accessible name via aria-labelledby → the heading').toBe(dialog)
    const heading = screen.getByRole('heading', { name: 'Export' })
    expect(dialog.getAttribute('aria-labelledby'), 'labelledby points at the heading').toBe(heading.id)
    expect(dialog.contains(document.activeElement), 'focus moved inside the modal').toBe(true)
  })

  test('CC-117.4: the close button keeps its wiring — closing the native dialog fires onClose', () => {
    const { onClose } = open('video')
    const dialog = screen.getByTestId('export-dialog')
    fireEvent.click(screen.getByTestId('export-close'))
    expect(onClose, 'export-close still routes to the caller onClose').toHaveBeenCalledTimes(1)
    expect(dialog.hasAttribute('open'), 'the native dialog closed').toBe(false)
  })

  test('CC-117.4: preset testids + the Esc-close contract stay intact (close via the native close event routes to onClose once)', () => {
    const { onClose, onSidecar } = open('video')
    fireEvent.click(screen.getByTestId('sidecar-format-vtt'))
    fireEvent.click(screen.getByTestId('sidecar-save'))
    expect(onSidecar, 'preset flows untouched by the migration').toHaveBeenCalledWith({ format: 'vtt', track: 'source', speakerLabels: 'off' })
    expect(onClose, 'sidecar saving does not close the dialog').not.toHaveBeenCalled()
    // The native close path (what Esc fires in the browser): dispatching
    // `close` on the element routes through the same onClose wiring — and
    // the close BUTTON route (previous test) proves no double-fire.
    dialogClose()
    expect(onClose, 'close event → onClose (Esc-closes-same-as-button)').toHaveBeenCalledTimes(1)
  })
})

function dialogClose(): void {
  const dialog = screen.getByTestId('export-dialog') as unknown as HTMLDialogElement
  dialog.close()
}
