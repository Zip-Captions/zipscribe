// CC-102.2 (L5, chromium): the SyncArbitrator over a REAL <video> element
// (fixtures media served by the preview server — the app itself never
// fetches fixtures; US-2.1.5 single playhead truth). Measured: after a seek
// the playhead lands ≤ 1 frame from the target; the loop region wraps within
// ± 33 ms of its start; a scrub-and-release resumes at the scrub position
// with a SINGLE seek (no double-seek). Non-vacuity guards on every assertion
// (101 CLS-spec doctrine): the video really decodes, the seek counter really
// moves, the playhead really advances. Generous CI timing; no absolute
// wall-clock floors (conventions § Performance).
import { expect, test } from '@playwright/test'
import { MEDIA_ASSET } from '../../tests/unit/workbench/helpers/fake-engine'

const SRC = '/fixtures/speech-2min.mp4'
const LOOP_TOLERANCE_MS = 33

interface EditorBridge {
  openProjectWithMedia(asset: unknown, srcUrl: string, blocks?: unknown): void
  command(id: string, payload?: unknown): { code: string } | null
  getEditorState(): { playhead: number; playing: boolean; loop: [number, number] | null; rate: number; blockCount: number; clockTime: number; seekCount: number; videoReady: boolean }
  scrubTo(time: number): void
  releaseScrub(): void
}

async function openStage(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => Boolean(window.__zipEditorBridge), undefined, { timeout: 20_000 })
  await page.evaluate(
    ([asset, src]) => (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge?.openProjectWithMedia(asset, src),
    [MEDIA_ASSET, SRC] as const,
  )
  await page.waitForFunction(() => (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge?.getEditorState().videoReady === true, undefined, { timeout: 20_000 })
}

test.describe('CC-102.2 CC-11.1: real-element playback sync', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

  test('CC-102.2 CC-I2.7: after a seek the playhead updates within ≤ 1 frame', async ({ page }) => {
    test.setTimeout(90_000)
    await openStage(page)

    const settle = await page.evaluate(async (target) => {
      const bridge = (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge
      if (!bridge) throw new Error('bridge gone')
      const seeksBefore = bridge.getEditorState().seekCount
      bridge.command('transport-seek', { time: target })
      // Poll on rAF: how many frames until the playhead reaches the target?
      const frames = await new Promise<number>((resolve, reject) => {
        let count = 0
        const tick = (): void => {
          count += 1
          if (Math.abs(bridge.getEditorState().playhead - target) <= 0.05) {
            resolve(count)
            return
          }
          if (count > 30) {
            reject(new Error(`playhead never settled at ${target}`))
            return
          }
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      return { frames, seeks: bridge.getEditorState().seekCount - seeksBefore }
    }, 30)

    expect(settle.frames, 'seek applied within ≤ 1 frame of the request').toBeLessThanOrEqual(1)
    expect(settle.seeks, 'the request issued exactly ONE media-element seek').toBe(1)
  })

  test('CC-102.2 CC-11.1: the loop region wraps b → a within ± 33 ms', async ({ page }) => {
    test.setTimeout(90_000)
    await openStage(page)

    const wrap = await page.evaluate(async ({ a, b }) => {
      const bridge = (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge
      if (!bridge) throw new Error('bridge gone')
      bridge.command('transport-seek', { time: a })
      bridge.command('transport-loop-set', { start: a, end: b })
      bridge.command('transport-play', undefined)

      // unit-11 (FR-11.1), measurement-only load tolerance: the timing
      // window starts only once the element is GENUINELY PLAYING (readyState
      // ≥ 3 = HAVE_FUTURE_DATA, play() took effect → not paused) and its
      // clock has WITNESSED a real advance of ≥ the non-vacuity bar —
      // event-driven (timeupdate witness with a rAF fallback) under generous,
      // load-tolerant ceilings instead of assuming it under a fixed window.
      // The advance is the MAX observed element-clock delta (wrap-tolerant;
      // the clockTime read stays on the sanctioned bridge reader, CC-102.5) —
      // a genuinely frozen element still witnesses 0 and still fails. The
      // wrap detection below and the ±33 ms tolerance are unchanged.
      const PLAY_CEILING_MS = 15_000
      const ADVANCE_BAR = 0.5 // the non-vacuity bar asserted below, unchanged
      const ADVANCE_CEILING_MS = 15_000
      const element = document.querySelector<HTMLMediaElement>('[data-testid="stage-video"]') ?? document.querySelector('video')
      if (element === null) throw new Error('no stage media element')

      const nextTick = (): Promise<void> =>
        new Promise((resolve) => {
          const done = (): void => {
            element.removeEventListener('timeupdate', done)
            resolve()
          }
          element.addEventListener('timeupdate', done, { once: true })
          requestAnimationFrame(() => done())
        })

      const playStart = performance.now()
      let startedPlaying = false
      while (performance.now() - playStart < PLAY_CEILING_MS) {
        startedPlaying = !element.paused && element.readyState >= 3 && bridge.getEditorState().playing
        if (startedPlaying) break
        await nextTick()
      }

      const startClock = bridge.getEditorState().clockTime
      let advanced = 0
      const witnessStart = performance.now()
      while (performance.now() - witnessStart < ADVANCE_CEILING_MS) {
        advanced = Math.max(advanced, bridge.getEditorState().clockTime - startClock)
        if (advanced >= ADVANCE_BAR) break
        await nextTick()
      }
      if (!startedPlaying || advanced < ADVANCE_BAR) {
        return { startedPlaying, advanced, wrapped: false, minDistanceMs: Number.POSITIVE_INFINITY }
      }

      return await new Promise<{ startedPlaying: boolean; advanced: number; wrapped: boolean; minDistanceMs: number }>((resolve) => {
        let last = bridge.getEditorState().playhead
        let detected = false
        let minDistance = Number.POSITIVE_INFINITY
        const start = performance.now()
        const tick = (): void => {
          const s = bridge.getEditorState()
          advanced = Math.max(advanced, s.clockTime - startClock)
          if (s.playhead < last - 0.05) detected = true
          if (detected) minDistance = Math.min(minDistance, Math.abs(s.playhead - a))
          last = s.playhead
          if (performance.now() - start > 4000) {
            resolve({ startedPlaying, advanced, wrapped: detected, minDistanceMs: detected ? minDistance * 1000 : Number.POSITIVE_INFINITY })
            return
          }
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
    }, { a: 20, b: 21 })

    expect(wrap.startedPlaying, 'the element reached HAVE_FUTURE_DATA and play() took effect (non-vacuity)').toBe(true)
    expect(wrap.advanced, 'the element clock genuinely advanced (non-vacuity)').toBeGreaterThan(0.5)
    expect(wrap.wrapped, 'the playhead wrapped at the loop end').toBe(true)
    expect(wrap.minDistanceMs, `wrap lands within ±${LOOP_TOLERANCE_MS} ms of the loop start`).toBeLessThanOrEqual(LOOP_TOLERANCE_MS)
  })

  test('US-2.1.5: scrub-while-playing releases a single seek and resumes at the scrub position', async ({ page }) => {
    test.setTimeout(90_000)
    await openStage(page)

    const scrub = await page.evaluate(async () => {
      const bridge = (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge
      if (!bridge) throw new Error('bridge gone')
      bridge.command('transport-seek', { time: 10 })
      bridge.command('transport-play', undefined)
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))

      const before = bridge.getEditorState()
      bridge.scrubTo(40)
      bridge.scrubTo(41)
      const during = bridge.getEditorState()
      bridge.releaseScrub()
      const after = bridge.getEditorState()
      return {
        beforeSeeks: before.seekCount,
        duringSeeks: during.seekCount,
        afterSeeks: after.seekCount,
        playing: after.playing,
        playhead: after.playhead,
      }
    })

    expect(scrub.duringSeeks - scrub.beforeSeeks, 'two scrub seeks').toBe(2)
    expect(scrub.afterSeeks - scrub.duringSeeks, 'the RELEASE adds no further seek (no double-seek)').toBe(0)
    expect(scrub.playing, 'playback resumes at the scrub position').toBe(true)
    expect(Math.abs(scrub.playhead - 41), 'resumed at the final scrub position').toBeLessThanOrEqual(0.15)
  })
})
