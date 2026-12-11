// Preview stage media layer (FR-102.3/FR-102.6, design.md § Layout preview
// stage): mounts the stage element the SyncArbitrator's element clock owns
// (`stage-video`, `object-fit: contain`, muted+playsInline at mount — the
// stage audio graph unmutes the element exactly once at connect, so video
// AND audio playback carry sound, FR-102.3), the transparent canvas overlay
// layer (101's reserved
// `preview-canvas-layer` host, sized by `letterboxGeometry` — object-fit
// parity; audio projects fit the 16:9 stage hosting unit-107's visualizer
// slot beneath), the FR-102.3 coded stage notice, and the transport bar.
//
// Rules pinned here: components NEVER read the element's `currentTime`
// (CC-102.5 — the clock layer is the only reader); the overlay renders on the
// arbitrator's SINGLE rAF subscription (no second loop); pointer-events pass
// through the overlay; all additions are absolutely positioned (the 101 CLS
// budget stays owned by the streaming rows). SECURITY-03: the notice renders
// CODES only.

import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { MediaAsset } from '../../engine/model'
import type { EditorApp } from '../../state/history'
import type { StageController, StageNoticeCode } from '../../app/stage'
import type { VisualizerRuntime } from '../../app/visualizer-runtime'
import { VISUALIZER_CSS_SIZE } from '../../app/visualizer-runtime'
import { createCaptionOverlayRenderer } from '../canvas/caption-renderer'
import { getCaptionVisibility } from '../canvas/caption-visibility'
import { speakerPalette } from '../transcript/palette'
import { createOverlayLayer } from '../canvas/overlay'
import type { OverlayRenderer } from '../canvas/overlay'
import { TransportBar } from './TransportBar'
import { cycleRate } from '../commands/useTransportCommands'
import './stage.css'

export interface StageMediaProps {
  app: EditorApp
  stage: StageController
  asset: MediaAsset
  /** The reserved canvas host (unit-101's `[data-testid=preview-canvas-layer]`). */
  canvasHostRef: { current: HTMLDivElement | null }
  /** FR-102.6 pluggable renderer (default no-op; Intent 3 supplies the caption renderer). */
  overlayRenderer?: OverlayRenderer
  /** unit-107 (FR-107.4/CC-107.6): visualizer runtime (audio stage canvas mount). */
  visualizer?: VisualizerRuntime
}

const NOTICE_COPY: Record<StageNoticeCode, string> = {
  PREVIEW_UNSUPPORTED: 'This media cannot be previewed — editing and transcription still work.',
  PLAYBACK_STALL: 'Preview playback stalled — transcription continues in the background.',
}

function useStageValue<T>(stage: StageController, select: () => T): T {
  const [value, setValue] = useState<T>(select)
  useEffect(() => {
    const sync = (): void => {
      const next = select()
      setValue((current) => (Object.is(current, next) ? current : next))
    }
    sync()
    return stage.subscribe(sync)
  }, [stage])
  return value
}

function mediaTypeOf(asset: MediaAsset): string {
  return `${asset.kind}/${asset.container}`
}

export function StageMedia({ app, stage, asset, canvasHostRef, overlayRenderer, visualizer }: StageMediaProps): ReactNode {
  const mediaUrl = useStageValue(stage, () => stage.getMediaSource())
  const notice = useStageValue(stage, () => stage.getNotice())
  const elementRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null)
  const visualizerCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const boxRef = useRef<HTMLDivElement | null>(null)
  const isAudio = asset.kind === 'audio' || asset.width <= 0 || asset.height <= 0

  // Bind the stage element to the deferred element clock + probe playability
  // (FR-102.3: `canPlayType` empty → coded notice; editing/transcription stay
  // functional while shown). Re-runs when the SOURCE changes too: the element
  // remounts with the new src.
  useEffect(() => {
    if (mediaUrl === null) return
    const element = elementRef.current
    if (element === null) return
    stage.attachElement(element)
    if (element.canPlayType(mediaTypeOf(asset)) === '') stage.markError('PREVIEW_UNSUPPORTED')
    return () => {
      stage.attachElement(null)
    }
  }, [mediaUrl, stage, asset])

  // Overlay layer: ONE subscription (the arbitrator's single rAF loop) feeds
  // the pluggable renderer; geometry keeps object-fit: contain parity.
  // FR-208.1/FR-208.2 (issue #56): two UI-layer triggers re-render the SAME
  // layer WITHOUT touching the arbitrator's emission semantics — a
  // style-slice change (no sample is emitted for style dispatches) and the
  // ⌘\ caption-visibility flip both call `layer.redraw()` at the current
  // playhead with the project re-read fresh.
  useEffect(() => {
    if (mediaUrl === null) return
    const host = canvasHostRef.current
    if (host === null) return
    const visibility = getCaptionVisibility(app)
    const layer = createOverlayLayer({
      host,
      getProject: () => app.project.getState().project,
      subscribe: (cb) => (app.arbitrator === null ? () => undefined : app.arbitrator.subscribe(cb)),
      renderer:
        overlayRenderer ??
        createCaptionOverlayRenderer({
          host,
          speakerPalette,
          boxEdgeColor: () => getComputedStyle(document.documentElement).getPropertyValue('--border-subtle').trim() || 'rgba(42,47,56,0.9)',
          isVisible: () => visibility.visible(),
        }),
    })
    const content = isAudio ? null : { width: asset.width, height: asset.height }
    const fit = (): void => {
      const box = boxRef.current?.getBoundingClientRect()
      if (box === undefined) return
      layer.fitTo({ width: box.width, height: box.height }, content)
    }
    fit()
    let observer: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined' && boxRef.current !== null) {
      observer = new ResizeObserver(fit)
      observer.observe(boxRef.current)
    }
    layer.start()
    // FR-208.1: the project store notifies on EVERY commit (playhead
    // included); immer keeps the style slice reference for untouched
    // mutations, so the reference comparison fires EXACTLY on style changes
    // (style-preset / style-patch / undo of either) — never on seeks/edits.
    let lastStyle = app.project.getState().project?.style ?? null
    const unsubscribeStyle = app.project.subscribe(() => {
      const next = app.project.getState().project?.style ?? null
      if (Object.is(next, lastStyle)) return
      lastStyle = next
      layer.redraw()
    })
    // FR-208.2: the ⌘\ flip re-renders immediately — hidden clears to the
    // no-visible-cues frame, showing redraws the current cue + style. The
    // hidden state survives style changes (orthogonality: the redraw above
    // renders through the same visibility gate).
    const unsubscribeVisibility = visibility.subscribe(() => layer.redraw())
    return () => {
      unsubscribeStyle()
      unsubscribeVisibility()
      observer?.disconnect()
      layer.dispose()
    }
    // `mediaUrl` re-mounts the layer with the stage element (the early return
    // below keeps this effect inert while no source is set).
  }, [mediaUrl, app, asset, canvasHostRef, overlayRenderer, isAudio])

  // unit-107: the visualizer canvas mounts INSIDE the slot (paint order:
  // below the caption overlay, which lives in the 101 preview-canvas-layer
  // host). The layer owns aria-hidden/pointer-events styling (frozen
  // visualizer-layer contract).
  useEffect(() => {
    if (!isAudio || visualizer === undefined) return
    visualizer.mountCanvas(visualizerCanvasRef.current)
    return () => {
      visualizer.mountCanvas(null)
    }
  }, [isAudio, visualizer, mediaUrl])

  if (mediaUrl === null) return null

  const sharedProps = {
    ref: (element: HTMLMediaElement | null): void => {
      elementRef.current = element
    },
    src: mediaUrl,
    muted: true,
    playsInline: true,
    preload: 'auto' as const,
    'aria-hidden': true,
    onCanPlay: () => {
      stage.markReady()
    },
    onError: () => {
      stage.markError('PREVIEW_UNSUPPORTED')
    },
    onPlaying: () => {
      stage.markReady()
    },
  }

  return (
    <div ref={boxRef} className="ws-stage-media" data-testid="stage-media">
      {isAudio ? (
        <div data-testid="stage-visualizer-slot" className="ws-visualizer-slot" aria-hidden="true">
          <canvas ref={visualizerCanvasRef} data-testid="visualizer-canvas" className="ws-visualizer-canvas" style={{ width: VISUALIZER_CSS_SIZE.width, height: VISUALIZER_CSS_SIZE.height }} />
          <audio data-testid="stage-video" {...sharedProps} />
        </div>
      ) : (
        <video data-testid="stage-video" {...sharedProps} className="ws-stage-video" />
      )}
      {notice !== null && (
        <div data-testid="stage-notice" role="status" className="ws-stage-notice">
          <span className="ws-stage-notice-code">{notice}</span> {NOTICE_COPY[notice]}
        </div>
      )}
      <div className="ws-transport-wrap">
        <TransportBar editor={app.editor} duration={asset.duration} onCycleRate={() => cycleRate(app)} />
      </div>
    </div>
  )
}
