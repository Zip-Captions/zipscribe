// @vitest-environment jsdom
// ADVERSARY unit-119 — the export version line's number safety and surface
// consistency. The builder's export-version-line.test.tsx pins fixture version
// 9 on both surfaces (toContain('9') + no `snapshot v<digits>` stamp). These
// legs attack the edges that fixture does not reach:
//   - VERSION-NUMBER SAFETY: 0, negative and the real 13-digit epoch the chip
//     actually carries (project.updatedAt) — the line must keep EVERY number
//     exactly (a String()-conversion or truncation mutant reddens the exact-
//     sentence assertion), still with no internal stamp,
//   - FOOTER/CHIP CONSISTENCY: both surfaces must carry the SAME human line
//     for the same run (a footer-only-fix mutant reddens the equality leg),
//   - both data-testids preserved (frozen US-3.2.3 + FR-119.3).
// SECURITY-03: assertions are numbers/testids only.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ExportDialog } from '@ui/export/ExportDialog'
import type { Capabilities } from '@engine/model/capability'
import type { ProjectSnapshot } from '@engine/model'
import { sidecarProject } from './helpers/sidecar-fixture'
import { mountExportShell, SOURCE_BLOB } from './helpers/unit207-shell'

// The dialog's burn-in gate reads probeFullCapability() on the Export click —
// stub the seam (unit207-burnin-surfacing.test.tsx doctrine, mirrored from the
// builder's export-version-line.test.tsx).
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

function snapWith(snapshotVersion: number): ProjectSnapshot {
  return { ...structuredClone(sidecarProject()), snapshotVersion }
}

/** jsdom has no object-URL support: stub the download fallback so a settling
 *  export never throws (numbers/testids only ever asserted). */
function stubObjectUrls(): void {
  const urlNamespace = URL as unknown as { createObjectURL: (blob: Blob) => string; revokeObjectURL: (url: string) => void }
  urlNamespace.createObjectURL = () => 'blob:unit119-adv-stub'
  urlNamespace.revokeObjectURL = () => undefined
}

beforeEach(stubObjectUrls)
afterEach(() => {
  cleanup()
  probeCaps.current = null
})

describe('ADVERSE 119.16: footer version-number safety — 0, negative and the 13-digit epoch all survive exactly', () => {
  test('ADVERSE 119.16: snapshotVersion 0 / -5 / 1730000000000 each render the full human sentence with the number — no stamp, testid preserved', () => {
    for (const version of [0, -5, 1_730_000_000_000]) {
      render(<ExportDialog snapshot={snapWith(version)} capabilities={caps()} onClose={vi.fn()} onSidecar={vi.fn()} onBurnIn={vi.fn()} />)
      const footer = screen.getByTestId('snapshot-version')
      expect(footer.textContent ?? '', `version ${version} is kept EXACTLY (String-conversion safety)`).toBe(`Built from project snapshot version ${String(version)}`)
      expect(footer.textContent ?? '', `no internal snapshot v<digits> stamp for ${version}`).not.toMatch(SNAPSHOT_STAMP)
      cleanup()
    }
  })
})

describe('ADVERSE 119.17: footer and chip consistency — the same run carries the SAME human line on both surfaces', () => {
  test('ADVERSE 119.17: the dialog footer (captured while open) and the run chip (stamped from the SAME snapshot state) are byte-identical, keep the version number, and never stamp', async () => {
    const shell = await mountExportShell({ source: async () => SOURCE_BLOB })
    probeCaps.current = CAPS_T1
    fireEvent.click(screen.getByTestId('export-button'))
    await waitFor(() => expect(screen.getByTestId('export-dialog')).toBeTruthy(), { timeout: 4_000 })

    // The footer while the dialog is open (the burn-in click closes it — the
    // two surfaces are never simultaneously mounted by design).
    const footerText = screen.getByTestId('snapshot-version').textContent ?? ''

    fireEvent.click(screen.getByTestId('burnin-start'))
    await screen.findByTestId('export-progress', undefined, { timeout: 3_000 })
    const chip = screen.getByTestId('export-snapshot-version')

    const version = String(shell.project.getState().project?.updatedAt)
    expect(version, 'the fixture version is the real 13-digit epoch').toMatch(/^\d{13}$/)
    expect(chip.textContent ?? '', 'the chip keeps the version number (testid preserved)').toContain(version)
    expect(footerText, 'the footer keeps the version number (testid preserved)').toContain(version)
    // onBurnIn stamps the run from buildSnapshot() — the SAME project state
    // the open dialog's footer rendered — so the two human lines must agree
    // byte-for-byte; a footer-only-fix (or a drifted chip) reddens this.
    expect(chip.textContent ?? '', 'footer and chip carry the SAME human line for the same run').toBe(footerText)
    expect(chip.textContent ?? '', 'no internal stamp on the chip').not.toMatch(SNAPSHOT_STAMP)
    expect(footerText, 'no internal stamp on the footer').not.toMatch(SNAPSHOT_STAMP)
  })
})