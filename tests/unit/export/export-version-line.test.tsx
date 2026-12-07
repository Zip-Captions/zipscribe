// @vitest-environment jsdom
// unit-119 (issue #65 residual 2 / FR-119.3 / [RULING] 3) — L2 (jsdom): the
// export version line is a HUMAN sentence that KEEPS the version number and
// never prints the internal `snapshot v<epoch>` stamp. Two surfaces share the
// doctrine: the dialog FOOTER (`ExportDialog.tsx` testid `snapshot-version`)
// and the export-progress CHIP (`Workbench.tsx` testid `export-snapshot-
// version`). Both testids are preserved and the frozen US-3.2.3 leg
// (`export-dialog.test.tsx` `toContain('9')`) stays green WITHOUT edits — the
// human line still contains the number.
// RED-before at 6561c1d: both surfaces print `snapshot v<digits>`
// (ExportDialog.tsx:231-233, Workbench.tsx:1550). SECURITY-03: assertions are
// numbers/testids only — never caption/transcript text.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ExportDialog } from '@ui/export/ExportDialog'
import type { Capabilities } from '@engine/model/capability'
import type { ProjectSnapshot } from '@engine/model'
import { sidecarProject } from './helpers/sidecar-fixture'
import { mountExportShell, SOURCE_BLOB } from './helpers/unit207-shell'

// The dialog's burn-in gate reads probeFullCapability() on the Export click
// (src/app/ports) — stub the seam so the dialog renders the full MP4 section in
// jsdom (no WebCodecs globals there); every other export stays real.
// (unit207-burnin-surfacing.test.tsx doctrine.)
const probeCaps: { current: Capabilities | null } = { current: null }
vi.mock('../../../src/app/ports', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>
  return { ...actual, probeFullCapability: async (): Promise<Capabilities> => (probeCaps.current === null ? Promise.reject(new Error('PROBE_STUB_MISSING')) : probeCaps.current) }
})

const CAPS_T1: Capabilities = { tier: 'T1', webgpuAdapter: true, wasmSimd: true, audioDecoder: true, audioEncoder: true, videoEncoder: true, deviceMemGB: 8, online: true, reasons: [] }

/** The internal stamp the fix must remove — `snapshot v<digits>` in any casing/spacing. */
const SNAPSHOT_STAMP = /snapshot\s*v\s*\d+/i

function caps(): Capabilities {
  return { ...CAPS_T1 }
}

/** The frozen US-3.2.3 fixture shape: the sidecar video project stamped version 9. */
function snap(): ProjectSnapshot {
  return { ...structuredClone(sidecarProject()), snapshotVersion: 9 }
}

/** jsdom has no object-URL support: stub the download fallback so a settling
 *  export never throws (numbers/testids only ever asserted). */
function stubObjectUrls(): void {
  const urlNamespace = URL as unknown as { createObjectURL: (blob: Blob) => string; revokeObjectURL: (url: string) => void }
  urlNamespace.createObjectURL = () => 'blob:unit119-stub'
  urlNamespace.revokeObjectURL = () => undefined
}

beforeEach(stubObjectUrls)
afterEach(() => {
  cleanup()
  probeCaps.current = null
})

describe('CC-119.4: the export-dialog footer version line is human and keeps the number', () => {
  test('CC-119.4: the footer (snapshot-version) contains the version number 9 and never the internal `snapshot v<digits>` stamp', () => {
    render(<ExportDialog snapshot={snap()} capabilities={caps()} onClose={vi.fn()} onSidecar={vi.fn()} onBurnIn={vi.fn()} />)
    const footer = screen.getByTestId('snapshot-version')
    expect(footer.textContent ?? '', 'the version number is kept (frozen US-3.2.3 provenance leg)').toContain('9')
    expect(footer.textContent ?? '', 'no internal snapshot v<digits> stamp in user-facing copy').not.toMatch(SNAPSHOT_STAMP)
  })
})

describe('CC-119.4: the export-progress chip version line is human and keeps the number', () => {
  test('CC-119.4: the running-export chip (export-snapshot-version) carries the project version number with no `snapshot v<digits>` stamp', async () => {
    const shell = await mountExportShell({ source: async () => SOURCE_BLOB })
    probeCaps.current = CAPS_T1
    fireEvent.click(screen.getByTestId('export-button'))
    await waitFor(() => expect(screen.getByTestId('export-dialog')).toBeTruthy(), { timeout: 4_000 })
    fireEvent.click(screen.getByTestId('burnin-start'))
    // FR-207.1: the run row mounts the instant the click lands (before any
    // await), so the chip is already in the DOM here.
    const row = await screen.findByTestId('export-progress', undefined, { timeout: 3_000 })
    expect(row, 'the run row mounted').toBeTruthy()
    const chip = screen.getByTestId('export-snapshot-version')
    const version = String(shell.project.getState().project?.updatedAt)
    expect(chip.textContent ?? '', 'the version number is kept (testid preserved)').toContain(version)
    expect(chip.textContent ?? '', 'no internal snapshot v<digits> stamp in user-facing copy').not.toMatch(SNAPSHOT_STAMP)
  })
})