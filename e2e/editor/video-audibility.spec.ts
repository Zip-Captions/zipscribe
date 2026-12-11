// FR-102.3 (L5, chromium): video preview playback is AUDIBLE. Owner-reported
// defect (2026-12-10 local test session, develop 0830eba): the stage <video>
// mounts `muted` and the stage audio graph was wired for `kind: 'audio'`
// assets only, so video played in silence. The graph now connects EVERY
// stage element — connectElement unmutes it exactly once (gain authority)
// and routes source → gain → destination — while the deferred element clock
// stays the playhead source. Non-vacuity on every leg (101 doctrine): the
// element genuinely advances while unmuted, and the AudioContext reaches
// running from the bridge-driven play (the FR-107.6 gesture-parity probe
// precedent, e2e/audio-preview/clocks.spec.ts — Playwright launches chromium
// with --autoplay-policy=no-user-gesture-required).
import { expect, test } from '@playwright/test'
import { MEDIA_ASSET } from '../../tests/unit/workbench/helpers/fake-engine'

const SRC = '/fixtures/speech-2min.mp4'
const ADVANCE_BAR_S = 0.25
const PLAY_CEILING_MS = 15_000

interface EditorBridge {
  openProjectWithMedia(asset: unknown, srcUrl: string, blocks?: unknown): void
  command(id: string, payload?: unknown): { code: string } | null
  getEditorState(): { playhead: number; playing: boolean; clockTime: number; videoReady: boolean }
}

interface VisualizerBridge {
  getVisualizerState(): { playing: boolean; contextState: string; graphPath: string; muted: boolean }
}

async function openStage(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => Boolean((window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge), undefined, { timeout: 20_000 })
  await page.evaluate(
    ([asset, src]) => (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge?.openProjectWithMedia(asset, src),
    [MEDIA_ASSET, SRC] as const,
  )
  await page.waitForFunction(() => (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge?.getEditorState().videoReady === true, undefined, { timeout: 20_000 })
  await page.waitForFunction(() => Boolean((window as unknown as { __zipVisualizerBridge?: VisualizerBridge }).__zipVisualizerBridge), undefined, { timeout: 20_000 })
}

test.describe('CC-124.1: video preview audibility', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

  test('CC-124.1: the stage <video> enters the audio graph at attach — unmuted at volume 1 (gain authority)', async ({ page }) => {
    test.setTimeout(60_000)
    await openStage(page)
    // connectElement runs at element attach; wait for the contract, then pin it.
    await page.waitForFunction(
      () => {
        const v = document.querySelector('video[data-testid=stage-video]') as HTMLVideoElement | null
        if (v === null) return false
        const state = (window as unknown as { __zipVisualizerBridge?: VisualizerBridge }).__zipVisualizerBridge?.getVisualizerState()
        return v.muted === false && v.volume === 1 && state?.graphPath === 'element'
      },
      undefined,
      { timeout: 10_000 },
    )
    const el = await page.evaluate(() => {
      const v = document.querySelector('video[data-testid=stage-video]') as HTMLVideoElement | null
      return v === null ? null : { muted: v.muted, volume: v.volume }
    })
    expect(el, 'stage <video> exists').not.toBeNull()
    expect(el!.muted, 'the graph connected the element — unmute-once (FR-102.3 audibility)').toBe(false)
    expect(el!.volume, 'volume stays 1 — mute authority is the GainNode (Risks clause)').toBe(1)
  })

  test('CC-124.1: playback advances with the element unmuted and the AudioContext running (non-vacuity)', async ({ page }) => {
    test.setTimeout(90_000)
    await openStage(page)
    const advance = await page.evaluate(async ({ barS, ceilingMs }) => {
      const bridge = (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge
      if (bridge === undefined) throw new Error('bridge gone')
      bridge.command('transport-seek', { time: 1 })
      bridge.command('transport-play', undefined)
      const start = bridge.getEditorState().clockTime
      const deadline = performance.now() + ceilingMs
      let advanced = 0
      let playing = false
      while (performance.now() < deadline) {
        const state = bridge.getEditorState()
        playing = state.playing
        advanced = Math.max(advanced, state.clockTime - start)
        if (playing && advanced >= barS) break
        await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)))
      }
      return { playing, advanced }
    }, { barS: ADVANCE_BAR_S, ceilingMs: PLAY_CEILING_MS })

    expect(advance.playing, 'transport-play took effect').toBe(true)
    expect(advance.advanced, 'the element clock genuinely advanced (non-vacuity)').toBeGreaterThanOrEqual(ADVANCE_BAR_S)

    // FR-107.6 parity: the routed play resumes the stage AudioContext — a
    // suspended context would mean silence even with the element unmuted.
    await page
      .waitForFunction(
        () => {
          const vb = (window as unknown as { __zipVisualizerBridge?: VisualizerBridge }).__zipVisualizerBridge
          return vb?.getVisualizerState().contextState === 'running'
        },
        undefined,
        { timeout: 10_000 },
      )
      .catch(() => {
        throw new Error('AudioContext never reached running from a bridge-driven video play — chromium autoplay policy changed; adjudicate (trusted-click transport interaction) per the clocks.spec.ts FR-107.6 probe precedent')
      })

    const state = await page.evaluate(() => {
      const v = document.querySelector('video[data-testid=stage-video]') as HTMLVideoElement | null
      const vb = (window as unknown as { __zipVisualizerBridge?: VisualizerBridge }).__zipVisualizerBridge
      const vs = vb?.getVisualizerState() ?? null
      return {
        elementFound: v !== null,
        muted: v?.muted ?? null,
        volume: v?.volume ?? null,
        graphPath: vs?.graphPath ?? null,
        bridgeMuted: vs?.muted ?? null,
      }
    })
    expect(state.elementFound, 'stage <video> exists').toBe(true)
    expect(state.muted, 'the element stays unmuted through playback (never re-muted)').toBe(false)
    expect(state.volume, 'volume stays 1 — mute authority is the GainNode').toBe(1)
    expect(state.graphPath, 'the audio routes through the element graph path').toBe('element')
    expect(state.bridgeMuted, 'bridge reports unmuted').toBe(false)
  })
})
