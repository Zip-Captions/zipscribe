// @vitest-environment jsdom
// unit-207 (L2, #61) — burn-in "Export MP4" honest surfacing: the RED suite.
// Pins the SPEC contract of the Workbench.onBurnIn click path (CC-207.1–.4,
// CC-207.6): the run row + a real role=progressbar mount SYNCHRONOUSLY on the
// click (before the async source resolve settles, FR-207.1); every failure
// branch — source-null, source-throw (NO_MEDIA_SOURCE / MEDIA_FETCH_FAILED),
// start()-throw — surfaces a coded `export-toast` (role=status, human primary
// + coded secondary per the unit-08 align-failure-copy / unit-111/112
// toast-primary/toast-detail doctrine) and clears the row, never leaking an
// unhandled rejection out of the `void (async () => …)()` (FR-207.3); a
// bounded stall watchdog surfaces EXPORT_STALLED and is cleared by
// progress/success/cancel (FR-207.4); sidecar Save + the ExportDialog
// capability gate stay intact (FR-207.6).
// RED at 7e80248: `onBurnIn` closes the dialog, mounts the run row only AFTER
// `await getSourceBlob` + `start()`, the void-async has no `.catch`, there is
// no watchdog, and the percent is a plain <span> (no role=progressbar).
// Every test title leads with its CC-ID (citationsOf doctrine, unit-08
// lesson). SECURITY-03: assertions reference codes/counts/timecodes/
// filenames only — never caption/transcript text.
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { mountExportShell, SOURCE_BLOB, UNIT207_AUDIO, UNIT207_JOB_ID } from './helpers/unit207-shell'
import type { Unit207Shell } from './helpers/unit207-shell'
import { burnInGate } from '@ui/export/export-model'
import type { Capabilities } from '@engine/model/capability'
import { createRedactionSpy } from '../../../src/test-support/redaction'
import type { ExportEvent } from '@engine/protocol'

// The dialog's burn-in gate reads probeFullCapability() on the Export click
// (src/app/ports) — stub the seam so the dialog renders the full MP4 section
// in jsdom (no WebCodecs globals there); every other export from the module
// stays real.
const probeCaps: { current: Capabilities | null } = { current: null }
vi.mock('../../../src/app/ports', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>
  return { ...actual, probeFullCapability: async (): Promise<Capabilities> => (probeCaps.current === null ? Promise.reject(new Error('PROBE_STUB_MISSING')) : probeCaps.current) }
})

const CAPS_T1: Capabilities = { tier: 'T1', webgpuAdapter: true, wasmSimd: true, audioDecoder: true, audioEncoder: true, videoEncoder: true, deviceMemGB: 8, online: true, reasons: [] }
const CAPS_T3: Capabilities = { ...CAPS_T1, tier: 'T3', webgpuAdapter: false, audioEncoder: false }

// Coded-copy contract (align-failure-copy.test.tsx doctrine).
const CODE_SHAPE = /^[A-Z0-9_]+( · [A-Z0-9_]+)*$/
const RAW_CODE_TOKEN = /[A-Z][A-Z0-9_]{3,}/

interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
  reject(reason?: unknown): void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

/** Capture unhandled rejections for the test window (the #61 signature: the
 *  void-async leak). The ambient listeners are removed for the window (so
 *  vitest attributes nothing to an unrelated test) and restored after. */
interface RejectionTrap {
  readonly reasons: unknown[]
  restore(): void
}

function trapUnhandledRejections(): RejectionTrap {
  const reasons: unknown[] = []
  const saved = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection')
  const listener = (reason: unknown): void => {
    reasons.push(reason)
  }
  process.on('unhandledRejection', listener)
  return {
    reasons,
    restore(): void {
      process.off('unhandledRejection', listener)
      for (const l of saved) process.on('unhandledRejection', l)
    },
  }
}

const reasonText = (reason: unknown): string => (reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason))

/** Let microtasks + the unhandledRejection tick fire (real timers only). */
async function settle(ms = 10): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

/** unit-111/112 toast shape: child element lines; the coded reason must ride
 *  its own secondary line, the primary human copy carries no code token. */
function codedParts(toast: HTMLElement): { coded: string[]; human: string } {
  const parts = [...toast.querySelectorAll('span,div,p,small')].map((el) => (el.textContent ?? '').trim()).filter((t) => t !== '')
  const coded = parts.filter((t) => CODE_SHAPE.test(t))
  const human = parts.filter((t) => !CODE_SHAPE.test(t)).join(' ')
  return { coded, human }
}

async function openExportDialog(caps: Capabilities): Promise<void> {
  probeCaps.current = caps
  fireEvent.click(screen.getByTestId('export-button'))
  await waitFor(() => expect(screen.getByTestId('export-dialog')).toBeTruthy(), { timeout: 4_000 })
}

function clickBurnIn(): void {
  fireEvent.click(screen.getByTestId('burnin-start'))
}

function progressEvent(processedSec: number, totalSec: number): ExportEvent {
  return { t: 'job:progress', jobId: UNIT207_JOB_ID, processedSec, totalSec }
}

/** jsdom has no object-URL support: stub the download fallback of saveBlob so
 *  the success/sidecar paths settle (codes/counts only ever asserted). */
function stubObjectUrls(): void {
  const urlNamespace = URL as unknown as { createObjectURL: (blob: Blob) => string; revokeObjectURL: (url: string) => void }
  urlNamespace.createObjectURL = () => 'blob:unit207-stub'
  urlNamespace.revokeObjectURL = () => undefined
}

beforeEach(stubObjectUrls)
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  probeCaps.current = null
})

test('CC-207.1: Export MP4 click mounts the run row + role=progressbar synchronously, before the source resolve settles', async () => {
  const source = deferred<Blob | null>()
  await mountExportShell({ source: () => source.promise })
  await openExportDialog(CAPS_T1)
  clickBurnIn()
  // THE RED (#61): the dialog is gone and NOTHING mounted — the source
  // promise is still untouched; today the row only appears after
  // `await getSourceBlob` + `start()` (and never, if either fails).
  const row = screen.queryByTestId('export-progress')
  expect(row, 'the run row must mount on the click itself (FR-207.1) — never a dialog-closed → Idle window').not.toBeNull()
  const bar = (row as HTMLElement).querySelector('[role="progressbar"]')
  expect(bar, 'the run row exposes a real role=progressbar (FR-207.2), not the percent <span> (unit-114 doctrine)').not.toBeNull()
  expect((bar as Element).getAttribute('aria-valuenow'), 'determinate from the first paint (0 %)').not.toBeNull()
  expect((bar as Element).getAttribute('aria-valuemax'), 'progressbar declares aria-valuemax').not.toBeNull()
  source.resolve(null)
  await settle()
})

test('CC-207.1: job:progress advances the run-row progressbar aria-valuenow from processedSec/totalSec', async () => {
  const { port } = await mountExportShell({ source: async () => SOURCE_BLOB })
  await openExportDialog(CAPS_T1)
  clickBurnIn()
  // The row does mount eventually today (after the awaits) — the RED is the
  // missing progressbar role and its aria contract.
  const row = await screen.findByTestId('export-progress', undefined, { timeout: 3_000 })
  const bar = row.querySelector('[role="progressbar"]')
  expect(bar, 'role=progressbar[aria-valuenow][aria-valuemax] inside data-testid="export-progress" (FR-207.2)').not.toBeNull()
  expect((bar as Element).getAttribute('aria-valuenow'), 'start of the run is 0 %').toBe('0')
  act(() => {
    port.emit(progressEvent(10, 40))
  })
  expect((bar as Element).getAttribute('aria-valuenow'), '10 s / 40 s = 25 % (FR-207.2)').toBe('25')
  act(() => {
    port.emit(progressEvent(40, 40))
  })
  expect((bar as Element).getAttribute('aria-valuenow'), 'final tick reads 100 %').toBe('100')
})

test('CC-207.2: source resolving null surfaces coded MEDIA_UNAVAILABLE with no silent window, and the row clears', async () => {
  const spy = createRedactionSpy()
  const trap = trapUnhandledRejections()
  try {
    const source = deferred<Blob | null>()
    await mountExportShell({ source: () => source.promise })
    await openExportDialog(CAPS_T1)
    clickBurnIn()
    // The row is the handoff (FR-207.1): it must already be mounted while the
    // source is still unresolved — today this is the silent gap.
    expect(screen.queryByTestId('export-progress'), 'run row mounted before the source settle — the closed dialog never leaves Idle').not.toBeNull()
    source.resolve(null)
    await settle()
    const toast = screen.getByTestId('export-toast')
    expect(toast.getAttribute('role'), 'the export toast is a polite status region (FR-207.3)').toBe('status')
    expect(toast.textContent ?? '', 'the coded MEDIA_UNAVAILABLE is surfaced').toContain('MEDIA_UNAVAILABLE')
    const { coded, human } = codedParts(toast)
    expect(coded, 'the coded reason rides a visible secondary line of its own (toast-primary/toast-detail shape)').toContain('MEDIA_UNAVAILABLE')
    expect(human, 'human primary copy above the code').not.toBe('')
    expect(human, 'the primary human line carries no raw code token').not.toMatch(RAW_CODE_TOKEN)
    expect(screen.queryByTestId('export-progress'), 'no orphan row after the terminal failure').toBeNull()
    expect(trap.reasons.map(reasonText), 'the null branch is handled — no unhandled rejection').toEqual([])
    expect(spy.settle().clean, 'SECURITY-03: no content in console surfaces').toBe(true)
  } finally {
    spy.restore()
    trap.restore()
  }
})

test('CC-207.2: source rejecting with NO_MEDIA_SOURCE surfaces the coded error and clears the row — never an unhandled rejection', async () => {
  const spy = createRedactionSpy()
  const trap = trapUnhandledRejections()
  try {
    const source = deferred<Blob | null>()
    await mountExportShell({ source: () => source.promise })
    await openExportDialog(CAPS_T1)
    clickBurnIn()
    await act(async () => {
      source.reject(new Error('NO_MEDIA_SOURCE'))
    })
    await settle()
    expect(trap.reasons.map(reasonText), '#61 signature: the rejecting source must land on a .catch — the void-async today leaks it unobserved').toEqual([])
    const toast = screen.queryByTestId('export-toast')
    expect(toast, 'a rejecting source must surface a visible coded error (FR-207.3) — today the click dies in total silence').not.toBeNull()
    expect((toast as HTMLElement).getAttribute('role')).toBe('status')
    expect((toast as HTMLElement).textContent ?? '').toContain('NO_MEDIA_SOURCE')
    const { coded, human } = codedParts(toast as HTMLElement)
    expect(coded, 'coded secondary line of its own').toContain('NO_MEDIA_SOURCE')
    expect(human, 'human primary copy above the code').not.toBe('')
    expect(screen.queryByTestId('export-progress'), 'the row clears after the coded failure').toBeNull()
    expect(spy.settle().clean, 'SECURITY-03: no content in console surfaces').toBe(true)
  } finally {
    spy.restore()
    trap.restore()
  }
})

test('CC-207.2: source rejecting with MEDIA_FETCH_FAILED surfaces the coded error and clears the row — never an unhandled rejection', async () => {
  const spy = createRedactionSpy()
  const trap = trapUnhandledRejections()
  try {
    const source = deferred<Blob | null>()
    await mountExportShell({ source: () => source.promise })
    await openExportDialog(CAPS_T1)
    clickBurnIn()
    await act(async () => {
      source.reject(new Error('MEDIA_FETCH_FAILED'))
    })
    await settle()
    expect(trap.reasons.map(reasonText), 'the fetch failure must be caught and surfaced, not left unobserved').toEqual([])
    const toast = screen.queryByTestId('export-toast')
    expect(toast, 'MEDIA_FETCH_FAILED must reach the export-toast (FR-207.3) — today: silence').not.toBeNull()
    expect((toast as HTMLElement).getAttribute('role')).toBe('status')
    expect((toast as HTMLElement).textContent ?? '').toContain('MEDIA_FETCH_FAILED')
    const { coded, human } = codedParts(toast as HTMLElement)
    expect(coded, 'coded secondary line of its own').toContain('MEDIA_FETCH_FAILED')
    expect(human, 'human primary copy above the code').not.toBe('')
    expect(screen.queryByTestId('export-progress'), 'the row clears after the coded failure').toBeNull()
    expect(spy.settle().clean, 'SECURITY-03: no content in console surfaces').toBe(true)
  } finally {
    spy.restore()
    trap.restore()
  }
})

test('CC-207.3: exportService.start() throwing synchronously surfaces a coded WORKER_UNAVAILABLE-class error and clears the row', async () => {
  const trap = trapUnhandledRejections()
  try {
    const shell: Unit207Shell = await mountExportShell({
      source: async () => SOURCE_BLOB,
      exportService: {
        start: () => {
          throw new Error('WORKER_UNAVAILABLE')
        },
      },
    })
    expect(shell.port, 'mount helper wired').toBeDefined()
    await openExportDialog(CAPS_T1)
    clickBurnIn()
    await settle()
    expect(trap.reasons.map(reasonText), 'a start() throw inside the void-async must be caught and surfaced (FR-207.3), never left unhandled').toEqual([])
    const toast = screen.queryByTestId('export-toast')
    expect(toast, 'worker-unavailable at start must never die silently — visible coded error within the click (FR-207.3)').not.toBeNull()
    expect((toast as HTMLElement).getAttribute('role')).toBe('status')
    const { coded, human } = codedParts(toast as HTMLElement)
    expect(coded.some((line) => /^WORKER_UNAVAILABLE/.test(line)), `WORKER_UNAVAILABLE-class coded line (found: ${coded.join(' | ') || 'none'})`).toBe(true)
    expect(human, 'human primary copy above the code').not.toBe('')
    expect(screen.queryByTestId('export-progress'), 'no orphan row after a failed start').toBeNull()
  } finally {
    trap.restore()
  }
})

test('CC-207.4: a mounted run row with no job:progress or terminal event inside the watchdog window surfaces EXPORT_STALLED and clears', async () => {
  await mountExportShell({ source: async () => SOURCE_BLOB })
  await openExportDialog(CAPS_T1)
  // The clock is fake BEFORE the click so the watchdog fires under test
  // control wherever the implementation arms it (click path or row effect);
  // microtask-only source/start settles via the async advance below.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  clickBurnIn()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(screen.queryByTestId('export-progress'), 'precondition: the run row is mounted (today it does — once the fake source resolves and start() lands; the fake port then never answers)').not.toBeNull()
  // Cross every bounded default (≥ 1 Hz progress headroom ⇒ well under 150 s)
  // in 5 s steps, stopping the moment anything surfaces.
  for (let i = 0; i < 30 && screen.queryByTestId('export-toast') === null; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
  }
  const toast = screen.queryByTestId('export-toast')
  expect(toast, 'FR-207.4: a worker that emits no progress/terminal event must surface a coded EXPORT_STALLED — today the row hangs at its last value forever (the 95 s Idle signature)').not.toBeNull()
  expect((toast as HTMLElement).getAttribute('role'), 'the stall surfacing is a polite status region').toBe('status')
  expect((toast as HTMLElement).textContent ?? '').toContain('EXPORT_STALLED')
  const { coded } = codedParts(toast as HTMLElement)
  expect(coded, 'the stall code rides its own secondary line').toContain('EXPORT_STALLED')
  expect(screen.queryByTestId('export-progress'), 'the stalled row clears (no stuck row, no orphan)').toBeNull()
})

test('CC-207.4: healthy job:progress ticks keep the stall watchdog disarmed (no spurious EXPORT_STALLED while progress flows)', async () => {
  const { port } = await mountExportShell({ source: async () => SOURCE_BLOB })
  await openExportDialog(CAPS_T1)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  clickBurnIn()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(screen.queryByTestId('export-progress'), 'precondition: the run row is mounted').not.toBeNull()
  // 90 s of healthy 5 s ticks — every bounded default window is crossed and
  // RE-CROSSED: the watchdog must reset on each job:progress, not expire on a
  // fixed deadline from mount (FR-207.4).
  for (let i = 0; i < 18; i += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
      port.emit(progressEvent(10 + i, 120))
    })
  }
  expect(screen.queryByTestId('export-toast'), 'a run emitting ≥ 1 Hz progress must never be declared stalled').toBeNull()
  expect(screen.queryByTestId('export-progress'), 'the healthy run row stays mounted').not.toBeNull()
})

test('CC-207.4: a completed export (export:result → save settled) never surfaces a spurious EXPORT_STALLED afterwards', async () => {
  const { port } = await mountExportShell({ source: async () => SOURCE_BLOB })
  await openExportDialog(CAPS_T1)
  // THE HARDENING (PR #88 review): the fake clock is installed BEFORE the
  // click so the stall watchdog ARMS under test control. Advancing past the
  // bounded window then genuinely exercises the success clear — with the
  // export:result clearExportWatchdog removed, the still-armed timer fires
  // on the mounted row and this leg reddens (spurious EXPORT_STALLED).
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  clickBurnIn()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(screen.queryByTestId('export-progress'), 'precondition: the run row is mounted (watchdog armed on the fake clock)').not.toBeNull()
  act(() => {
    port.emit({ t: 'export:result', jobId: UNIT207_JOB_ID, blob: SOURCE_BLOB })
  })
  // Drain the save path: dynamic import of save-file + the saveBlob promise
  // settle on the REAL event loop (setImmediate is NOT in the toFake list),
  // interleaved with fake-clock advances — the fake-timer equivalent of the
  // real-timer settle() the leg used before (bounded, terminates on the
  // toast; a stuck save stays red, never hangs).
  await act(async () => {
    for (let i = 0; i < 100 && screen.queryByTestId('export-toast') === null; i += 1) {
      await new Promise((resolve) => {
        setImmediate(resolve)
      })
      await vi.advanceTimersByTimeAsync(0)
    }
  })
  const terminal = screen.queryByTestId('export-toast')
  expect(terminal, 'the save outcome is reported').not.toBeNull()
  expect((terminal as HTMLElement).textContent ?? '', 'download-fallback outcome (saveBlob via=download)').toContain('Download')
  // Cross the stall window (~60 s default) well past its edge: the success
  // clear must have cancelled the armed watchdog at export:result.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(150_000)
  })
  const toast = screen.queryByTestId('export-toast')
  expect(toast, 'the save outcome is reported').not.toBeNull()
  expect((toast as HTMLElement).textContent ?? '', 'the terminal toast survives the stall window intact').toContain('Download')
  expect((toast as HTMLElement).textContent ?? '', 'no spurious stall after success (FR-207.4)').not.toContain('EXPORT_STALLED')
})

test('CC-207.4: a cancelled run never surfaces a spurious EXPORT_STALLED after the cancel settles', async () => {
  await mountExportShell({ source: async () => SOURCE_BLOB })
  await openExportDialog(CAPS_T1)
  // THE HARDENING (PR #88 review): arm UNDER the fake clock (before the
  // click) so the advance across the stall window actually exercises the
  // cancel clear + the FR-207.4 mounted/not-cancelling predicate. With the
  // cancel's clear AND the fire-time guard neutered, this leg reddens with
  // a spurious EXPORT_STALLED (the guard alone keeps the coded predicate
  // honest; the clear is the belt-and-braces hygiene the guard protects).
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  clickBurnIn()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0)
  })
  expect(screen.queryByTestId('export-progress'), 'precondition: the run row is mounted (watchdog armed on the fake clock)').not.toBeNull()
  act(() => {
    fireEvent.click(screen.getByTestId('export-cancel'))
  })
  // The scripted worker's flush-ack arrives via the service's 4 s last-resort
  // watchdog (created under the fake clock now); then advance well past any
  // bounded stall window. The async advance drains the cancel-promise
  // microtasks so the row-clear finally-setState renders.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(160_000)
  })
  expect(screen.queryByTestId('export-progress'), 'the row clears once the cancel settles (CC-202.6 contract)').toBeNull()
  const toast = screen.queryByTestId('export-toast')
  expect(toast, 'the cancel is reported (CANCELLED)').not.toBeNull()
  expect((toast as HTMLElement).textContent ?? '').toContain('CANCELLED')
  expect((toast as HTMLElement).textContent ?? '', 'no spurious stall after cancel (FR-207.4)').not.toContain('EXPORT_STALLED')
})

test('CC-207.6: the sidecar Save path is unchanged — Save SRT runs the save seam and reports the download outcome without touching the burn-in row', async () => {
  await mountExportShell({})
  await openExportDialog(CAPS_T1)
  fireEvent.click(screen.getByTestId('sidecar-save'))
  await waitFor(() => expect(screen.getByTestId('export-toast')).toBeTruthy(), { timeout: 4_000 })
  expect(screen.getByTestId('export-toast').textContent ?? '', 'download-fallback outcome (saveBlob via=download)').toBe('Download')
  expect(screen.queryByTestId('export-progress'), 'a sidecar save must never mount the burn-in run row').toBeNull()
})

test('CC-207.6: the capability gate stays honest — an audio project offers no MP4 section at full T1 capability', async () => {
  await mountExportShell({ asset: UNIT207_AUDIO })
  await openExportDialog(CAPS_T1)
  expect(screen.queryByTestId('burnin-start'), 'audio → no Export MP4 control (CC-I3.5/CC-202.4)').toBeNull()
  expect(screen.queryByTestId('burnin-resolution')).toBeNull()
  expect(screen.queryByTestId('burnin-fps')).toBeNull()
  expect(screen.queryByTestId('burnin-absent-reason'), 'audio renders NOTHING for burn-in — not even a reason line').toBeNull()
  expect(screen.queryByTestId('requirements-copy')).toBeNull()
  expect(screen.getByTestId('sidecar-save'), 'sidecars always offered').toBeTruthy()
  expect(burnInGate(CAPS_T1, 'audio').mode, 'the export-model gate agrees with the DOM').toBe('none')
})

test('CC-207.6: the capability gate stays honest — a T3 video project is never offered Export MP4', async () => {
  await mountExportShell({})
  await openExportDialog(CAPS_T3)
  await waitFor(() => expect(screen.getByTestId('burnin-absent-reason')).toBeTruthy(), { timeout: 4_000 })
  expect(screen.queryByTestId('burnin-start'), 'T3 → MP4 never offered (CC-I3.4)').toBeNull()
  expect(screen.queryByTestId('burnin-resolution')).toBeNull()
  expect(screen.getByTestId('burnin-absent-reason').textContent ?? '', 'one honest reason line names the missing encoder').toContain('AudioEncoder')
  const gate = burnInGate(CAPS_T3, 'video')
  expect(gate.mode, 'the export-model gate agrees with the DOM').toBe('absent-reason')
  expect((gate as { reason: string }).reason).toContain('AudioEncoder')
})
