// CC-114.2 (L2, jsdom, unit-114): the save indicator's polite live region
// must stop being AT spam. #60 measured the indicator flipping `unsaved
// changes`/`saved` **every 1–3 s** during transcription — every persistence
// push flushes straight into the `aria-live=polite` span
// (`SaveStateIndicator`, src/ui/shell/Workbench.tsx, flushing each
// subscription push with flushSync), while the autosave engine runs a 2 s
// debounce (src/state/services/persistence.ts AUTOSAVE_DEBOUNCE_MS) that the
// continuous stream-commit flow re-arms every 1–3 s: dirty→saving→saved,
// over and over. FR-114.3 pins the fix's shape (min-dwell / trailing
// debounce ≥ 1.5 s). This leg drives the frozen `SaveStateSource` seam with
// the MEASURED flap cadence under fake timers and asserts the honest
// transition floor. Designed RED today: the component has no display-side
// hysteresis, so every push is a live-region announcement.
//
// The floor: FR-114.3's minimum dwell is 1.5 s, so a compliant indicator can
// change its announced text at most every 1.5 s → at most ⌊10 / 1.5⌋ + 1 = 7
// transitions inside any 10 s window. The measured defect produces ~3
// changes per 1–3 s cycle (unsaved changes → saving… → saved), i.e. 9–15 per
// 10 s — strictly above the floor. The L5 leg (e2e/status/save-indicator-
// flap.spec.ts) re-derives the same bound against a real job.
//
// Persistence TRUTH is display-side only (spec § Risks): this leg counts
// ANNOUNCED text changes of the live region; it never asserts on, or
// requires changes to, the persistence service's own state machine.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { SaveStateIndicator } from '@ui/shell/Workbench'
import type { SaveStateSource } from '@ui/shell/Workbench'
import type { SaveState, SaveStateName } from '@state/services/persistence'

function makeSource(initial: SaveState): { source: SaveStateSource; set: (state: SaveStateName) => void } {
  let state = { ...initial }
  const listeners = new Set<() => void>()
  return {
    source: {
      getSaveState: () => state,
      subscribeSaveState: (cb: () => void) => {
        listeners.add(cb)
        return () => listeners.delete(cb)
      },
    },
    set: (next: SaveStateName) => {
      state = { ...state, state: next }
      for (const listener of [...listeners]) listener()
    },
  }
}

function indicatorText(): string {
  return screen.getByTestId('save-state').textContent ?? ''
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('CC-114.2: the save indicator does not spam the polite live region (transition floor under the measured flap cadence)', () => {
  test('CC-114.2: the #60 flap cadence (one dirty→saving→saved cycle per second) announces ≤ 7 text transitions per 10 s (FR-114.3 dwell ≥ 1.5 s)', async () => {
    const { source, set } = makeSource({ state: 'idle', lastSavedAt: null, errorCode: null })
    await act(async () => {
      render(<SaveStateIndicator persistence={source} />)
    })
    const observed: string[] = [indicatorText()]
    // The measured cadence: a full save cycle every 1 s (worst end of the
    // 1–3 s flap band) for 10 s — exactly what the stream-commit flow did to
    // the autosave debounce during the J-01 run.
    const cycle: SaveStateName[] = ['dirty', 'saving', 'saved']
    for (let second = 0; second < 10; second += 1) {
      for (const step of cycle) {
        await act(async () => {
          set(step)
          vi.advanceTimersByTime(340)
        })
        observed.push(indicatorText())
      }
      vi.advanceTimersByTime(10)
    }
    let transitions = 0
    for (let i = 1; i < observed.length; i += 1) {
      if (observed[i] !== observed[i - 1]) transitions += 1
    }
    // Non-vacuity: the component is live — the pushes genuinely moved the
    // announced text at least once (a dead render would vacuously satisfy
    // the floor).
    expect(transitions, 'the indicator observed the push sequence at all (a frozen render would make the floor vacuous)').toBeGreaterThanOrEqual(1)
    // The floor: 30 raw pushes, but AT announcements are display-side and
    // must obey the FR-114.3 dwell bound. Today every push announces — this
    // is the designed RED (measured ≈ 3 per second of the driven cadence).
    expect(transitions, `#60 live-region spam: ${transitions} announced text changes in 10 s of the measured flap cadence — at most 7 (⌊10/1.5⌋+1) may be announced under the FR-114.3 dwell floor`).toBeLessThanOrEqual(7)
  })

  test('CC-114.2: a settle still announces (hysteresis must not mute the truth — the last state wins within the dwell bound)', async () => {
    const { source, set } = makeSource({ state: 'idle', lastSavedAt: null, errorCode: null })
    await act(async () => {
      render(<SaveStateIndicator persistence={source} />)
    })
    await act(async () => {
      set('dirty')
    })
    await act(async () => {
      set('saved')
      vi.advanceTimersByTime(10_000) // well past any honest dwell/debounce window
    })
    expect(indicatorText(), 'after a long settle the indicator must show the pinned saved copy — hysteresis delays, it never mutes').toBe('saved')
  })
})
