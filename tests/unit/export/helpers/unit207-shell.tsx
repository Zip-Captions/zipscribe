// unit-207 (L2, #61) mount: the frozen unit-101 doubles from
// tests/unit/workbench/helpers/{mount.tsx,fake-engine.ts} wired around the
// Workbench's OPTIONAL `exportDeps` seam (FR-202.1, src/ui/shell/Workbench).
// The 101 mount helper deliberately keeps the Export button inert (frozen
// suites), so this sibling adds ONLY the export seam while reusing every
// shared double — no src/** edit, no shared-helper edit. The burn-in path is
// driven through the REAL createExportService over the scripted fake port
// (tests/unit/editor/helpers/fake-export-port.ts, export-service.test.ts
// doctrine) plus a scripted `getSourceBlob` (resolve null / resolve Blob /
// reject with the coded source failures of context.ts).
import { render } from '@testing-library/react'
import { Workbench } from '@ui/shell/Workbench'
import { createJobsStore } from '@state/jobs'
import { createSettingsStore } from '@state/settings'
import { createProjectStore } from '@state/project'
import { createIntakeService } from '@state/services/intake'
import { createExportService } from '@state/services/export'
import type { ExportService } from '@state/services/export'
import type { MediaAsset } from '@engine/model'
import { createFakeClock } from '../../../../src/test-support/fake-clock'
import { CANNED_REPORT, createFakeImportService, createFakeModelCache, createFakeSettingsStorage, createProbingEngine } from '../../workbench/helpers/fake-engine'
import { createFakeExportPort } from '../../editor/helpers/fake-export-port'
import { sidecarProject } from './sidecar-fixture'

type FakeExportPort = ReturnType<typeof createFakeExportPort>

/** The scripted job the suites correlate on (newJobId echo). */
export const UNIT207_JOB_ID = 'job-207'

/** Deterministic video project: the CC0 sidecar fixture's asset (40 s,
 *  1920×1080@30 — timecodes/counts only, SECURITY-03 safe) + its blocks. */
export const UNIT207_VIDEO: MediaAsset = sidecarProject().asset

export const UNIT207_AUDIO: MediaAsset = { ...sidecarProject().asset, kind: 'audio', videoCodec: null, width: 0, height: 0, fps: 0 }

/** Opaque bytes — never media/transcript content (SECURITY-03). */
export const SOURCE_BLOB = new Blob([new Uint8Array([0, 1, 2, 3])], { type: 'video/mp4' })

export interface Unit207Shell {
  readonly port: FakeExportPort
  readonly jobs: ReturnType<typeof createJobsStore>
  readonly project: ReturnType<typeof createProjectStore>
}

export interface Unit207MountOptions {
  readonly asset?: MediaAsset
  /** Scripted source resolve: null (cached-null), Blob (cache hit) or reject
   *  with the coded `NO_MEDIA_SOURCE` / `MEDIA_FETCH_FAILED` failures. */
  readonly source?: (projectId: string) => Promise<Blob | null>
  /** Override the service (e.g. a synchronous start()-throw, CC-207.3). */
  readonly exportService?: ExportService
}

/** Render the Workbench with a wired exportDeps seam and the sidecar-fixture
 *  project (video by default, ≥1 block ⇒ Export enabled). */
export async function mountExportShell(options: Unit207MountOptions = {}): Promise<Unit207Shell> {
  const asset = options.asset ?? UNIT207_VIDEO
  const engine = createProbingEngine(asset)
  const modelCache = createFakeModelCache([])
  const jobs = createJobsStore({ engine, modelCache })
  const { storage } = createFakeSettingsStorage()
  const settings = await createSettingsStore({ storage })
  const project = createProjectStore({ clock: createFakeClock(1_730_000_000_000) })
  const { service } = createFakeImportService()
  const intake = createIntakeService({ engine, jobs, project, importService: service })
  const port = createFakeExportPort()
  const exportService = options.exportService ?? createExportService({ engine: port, newJobId: () => UNIT207_JOB_ID })
  const getSourceBlob = options.source ?? (async (): Promise<Blob | null> => SOURCE_BLOB)
  project.createProject(asset, { report: CANNED_REPORT, blocks: sidecarProject().blocks })
  render(<Workbench jobs={jobs} settings={settings} project={project} intake={intake} exportDeps={{ exportService, getSourceBlob }} />)
  return { port, jobs, project }
}
