// unit-09 (CC-09.6, L2): auto-diarization output lands on the PROJECT —
// `speakerSource === 'auto-beta'` (the Beta badge, Transcript.tsx:863, becomes
// reachable), per-word `WordToken.speakerId` truth and block-majority
// speakers follow the `diar:frames` the (now-wired) diarize lane delivers —
// while the manual `speaker-assign` command keeps working (invariant 5:
// manual mutation ⇒ `speakerSource: 'manual'`, no regression).
//
// The ASR commit path is the FROZEN transcribe-commit service (every block
// starts `SPK_1`, transcribe-commit.ts:54); the diar frames arrive through
// the real port over a `globalThis.Worker` double — the diarize worker is the
// boundary double, nothing first-party is mocked. The assignment consumer
// itself (FR-09.2) does not exist yet: THAT is the RED. SECURITY-03: only
// ids/counts/timecodes are asserted.
import { describe, expect, test } from 'vitest'
import { createWorkerEnginePort } from '../../../src/state/services/engine-port'
import { createJobsStore, type ModelCachePort } from '../../../src/state/jobs'
import { createTranscribeCommitService } from '../../../src/state/services/transcribe-commit'
import { createEditorApp, type EditorApp } from '../../../src/state/history'
import { DEFAULT_COMMAND_DEPS } from '../../../src/state/commands'
import type { DiarFrames, ModelId, RawSegment } from '../../../src/engine/protocol'
import type { Project as ProjectModel } from '../../../src/engine/model'
import type { RafDriver } from '../../../src/state/services/playback/arbitrator'

const MODEL: ModelId = 'whisper-base_timestamped@608c49e6'
const rafs: RafDriver = { request: () => 0, cancel: () => undefined, frame: () => undefined }
const SWITCH_SEC = 30

function emptyProject(): ProjectModel {
  return {
    id: 'p-u09',
    name: 'unit09 seed',
    schemaVersion: 1,
    asset: {
      id: 'a-u09',
      name: 'a.mp4',
      kind: 'video',
      container: 'mp4',
      audioCodec: 'aac',
      videoCodec: 'avc1',
      duration: 60,
      width: 640,
      height: 360,
      fps: 30,
      fingerprint: { name: 'a.mp4', size: 1, durationMs: 60_000, sampleHashes: ['a', 'b', 'c'] },
    },
    blocks: [],
    captionOrigin: 'none',
    translations: [],
    speakers: [],
    speakerSource: 'none',
    language: null,
    modelId: null,
    style: {
      fontFamily: 'Inter',
      fontWeight: 400,
      fontSizePct: 4,
      textTransform: 'none',
      color: '#FFF',
      highlightColor: '#FFE45C',
      outlineColor: '#000',
      outlineWidth: 2,
      backgroundOpacity: 0,
      position: 'bottom',
      marginVPct: 8,
      alignment: 'center',
      maxLinesPerBlock: 2,
      highlightMode: 'karaoke',
      showSpeakerBar: false,
    },
    outputAspect: 'source',
    transcription: 'none',
    updatedAt: 0,
  }
}

function segment(start: number, end: number): RawSegment {
  const mid = (start + end) / 2
  return {
    start,
    end,
    text: 'one two',
    words: [
      { text: 'one', start, end: mid },
      { text: 'two', start: mid, end },
    ],
  }
}

/** Two-cluster frames: speaker cluster 0 covers [0, SWITCH), cluster 1 [SWITCH, 60]. */
function twoClusterFrames(): DiarFrames {
  return {
    speakers: 2,
    frames: [
      { start: 0, end: SWITCH_SEC, speaker: 0, prob: 0.92 },
      { start: SWITCH_SEC, end: 60, speaker: 1, prob: 0.95 },
    ],
  }
}

class FakeWorker {
  static readonly created: FakeWorker[] = []
  readonly posted: unknown[] = []
  private readonly handlers = new Map<string, ((event: { data: unknown }) => void)[]>()

  constructor() {
    FakeWorker.created.push(this)
  }

  addEventListener(type: string, handler: (event: { data: unknown }) => void): void {
    const list = this.handlers.get(type) ?? []
    list.push(handler)
    this.handlers.set(type, list)
  }

  removeEventListener(type: string, handler: (event: { data: unknown }) => void): void {
    const list = this.handlers.get(type)
    if (list === undefined) return
    const index = list.indexOf(handler)
    if (index >= 0) list.splice(index, 1)
  }

  postMessage(message: unknown): void {
    this.posted.push(message)
  }

  terminate(): void {
    // no-op
  }

  emit(data: unknown): void {
    for (const handler of [...(this.handlers.get('message') ?? [])]) handler({ data })
  }
}

interface Harness {
  start: () => string
  asr: FakeWorker
  diarize: FakeWorker
  project: () => ProjectModel
  blocks: () => ProjectModel['blocks']
  assignSeed: () => unknown
  assignTo: (blockId: string, speakerId: string) => unknown
  dispose: () => void
}

function harness(): Harness {
  FakeWorker.created.length = 0
  const previous = globalThis.Worker
  globalThis.Worker = FakeWorker as unknown as typeof Worker
  const port = createWorkerEnginePort()
  const modelCache: ModelCachePort = { listCached: () => Promise.resolve([]) }
  // Production seam (context.ts:369): the real `src/engine/diarize/assign.ts`
  // pure fns behind DEFAULT_COMMAND_DEPS.speakerEngine — NOT the
  // NOT_IMPLEMENTED_SPEAKER_ENGINE fallback.
  const app: EditorApp = createEditorApp({ clock: { now: () => 1_730_000_000_000 }, rafs, initialProject: emptyProject(), speakerEngine: DEFAULT_COMMAND_DEPS.speakerEngine })
  const jobs = createJobsStore({ engine: port, modelCache })
  const commit = createTranscribeCommitService({ jobs, editorApp: app })
  return {
    start: () => {
      jobs.startTranscribe({ language: 'en', modelId: MODEL, diarize: true, mode: 'replace' })
      const jobId = jobs.getState().running?.jobId
      if (jobId === null || jobId === undefined) throw new Error('job never started')
      return jobId
    },
    get asr() {
      return FakeWorker.created[0] as FakeWorker
    },
    get diarize() {
      return FakeWorker.created[1] as FakeWorker
    },
    project: () => app.project.getState().project as ProjectModel,
    blocks: () => (app.project.getState().project as ProjectModel).blocks,
    assignSeed: () =>
      app.dispatch('captions-import', {
        blocks: [
          { id: 'blk_u09_a', start: 0, end: 10, text: 'one two', words: [{ text: 'one', start: 0, end: 5 }, { text: 'two', start: 5, end: 10 }], speakerId: 'SPK_1' },
          { id: 'blk_u09_b', start: 30, end: 40, text: 'one two', words: [{ text: 'one', start: 30, end: 35 }, { text: 'two', start: 35, end: 40 }], speakerId: 'SPK_1' },
        ],
        speakers: [
          { id: 'SPK_1', label: 'Speaker 1', color: '#4c8dff' },
          { id: 'SPK_2', label: 'Speaker 2', color: '#ff8c00' },
        ],
        replace: true,
      }),
    assignTo: (blockId, speakerId) => app.dispatch('speaker-assign', { blockIds: [blockId], speakerId }),
    dispose: () => {
      commit.dispose()
      app.dispose()
      port.dispose()
      if (previous === undefined) delete (globalThis as { Worker?: typeof Worker }).Worker
      else globalThis.Worker = previous
    },
  }
}

describe('CC-09.6: auto-diarization sets speakerSource auto-beta and assigns per-word/block speakers', () => {
  test('CC-09.6: consumed diar:frames split the blocks across ≥ 2 speakers with word-level truth and set speakerSource auto-beta (Beta badge reachable) — never a silent all-Speaker 1', () => {
    const h = harness()
    try {
      const jobId = h.start()
      // The frozen ASR commit runs first: every block starts SPK_1.
      h.asr.emit({ t: 'job:segments', jobId, segments: [segment(0, 10), segment(10, 20), segment(30, 40), segment(40, 50)] })
      h.asr.emit({ t: 'job:progress', jobId, processedSec: 60, totalSec: 60 })
      expect(h.blocks().length, 'the ASR frontier committed the blocks').toBe(4)
      expect(h.blocks().every((b) => b.speakerId === 'SPK_1'), 'pre-diarization every block is the single ASR speaker').toBe(true)
      // The diarize lane (once wired) delivers two-cluster frames.
      h.diarize.emit({ t: 'diar:frames', jobId, frames: twoClusterFrames() })
      h.asr.emit({ t: 'job:done', jobId })

      const project = h.project()
      const distinct = [...new Set(h.blocks().map((b) => b.speakerId))]
      expect(distinct.length, `CC-09.6: after diar:frames the blocks must carry ≥ 2 distinct speakers (got ${JSON.stringify(distinct)} — every block still SPK_1 means the frames consumer of FR-09.2 never ran)`).toBeGreaterThanOrEqual(2)
      const early = h.blocks().filter((b) => b.end < SWITCH_SEC)
      const late = h.blocks().filter((b) => b.start > SWITCH_SEC)
      expect(early.length, 'non-vacuity: pre-switch blocks exist').toBeGreaterThan(0)
      expect(late.length, 'non-vacuity: post-switch blocks exist').toBeGreaterThan(0)
      const earlyLabels = [...new Set(early.map((b) => b.speakerId))]
      const lateLabels = [...new Set(late.map((b) => b.speakerId))]
      expect(earlyLabels.length, 'pre-switch blocks share one cluster label').toBe(1)
      expect(lateLabels.length, 'post-switch blocks share one cluster label').toBe(1)
      expect(earlyLabels[0], 'the two time-halves are DIFFERENT speakers').not.toBe(lateLabels[0])
      const registered = new Set(project.speakers.map((s) => s.id))
      for (const id of distinct) expect(registered.has(id), `block speaker ${JSON.stringify(id)} is registered on project.speakers`).toBe(true)
      expect(project.speakers.length, 'the project registers ≥ 2 speakers (chip gate speakers.length ≥ 2 opens)').toBeGreaterThanOrEqual(2)
      expect(project.speakerSource, "CC-09.6: auto-diarization applied ⇒ project.speakerSource === 'auto-beta' (the Beta badge is reachable)").toBe('auto-beta')
      // Word-level truth (model.ts:20): post-switch words carry the second
      // cluster's speakerId.
      for (const block of late) {
        for (const word of block.words) {
          expect(word.speakerId, `CC-09.6: per-word speakerId truth is assigned (word of block ${block.id} has none)`).toBeDefined()
          expect(word.speakerId).toBe(lateLabels[0])
        }
      }
    } finally {
      h.dispose()
    }
  })

  test('CC-09.6 (regression pin): manual speaker-assign still re-assigns words + block majority and marks speakerSource manual', () => {
    const h = harness()
    try {
      h.start()
      const seeded = h.assignSeed()
      expect(seeded, 'seed import accepted').toBeNull()
      const project = h.project()
      expect(project.speakerSource, 'a plain import does not claim auto-beta').not.toBe('auto-beta')
      const second = project.blocks[1]
      expect(second?.speakerId).toBe('SPK_1')
      const reject = h.assignTo('blk_u09_b', 'SPK_2')
      expect(reject, 'manual assign accepted').toBeNull()
      const updated = h.project()
      const assigned = updated.blocks.find((b) => b.id === 'blk_u09_b')
      expect(assigned?.speakerId, 'the block moved to SPK_2').toBe('SPK_2')
      expect(assigned?.words.every((w) => w.speakerId === 'SPK_2'), 'words followed (reassignWords + unlabelled-take-target)').toBe(true)
      expect(updated.speakerSource, 'any speaker mutation marks speakerSource manual (invariant 5)').toBe('manual')
      expect(updated.blocks.find((b) => b.id === 'blk_u09_a')?.speakerId, 'the untouched block keeps SPK_1').toBe('SPK_1')
    } finally {
      h.dispose()
    }
  })
})
