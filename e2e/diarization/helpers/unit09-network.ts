// unit-09 (CC-09.3/.4) — the app-path network policy for the diarize e2e.
//
// Merges the two frozen per-suite policies (e2e/asr/helpers/asr.ts
// routeAsrNetwork + e2e/diarization/helpers/diarization.ts routeDiarNetwork,
// both frozen additions-only) because neither alone covers the APP run: the
// ASR row (whisper-tiny) AND the two pinned diar rows must be answerable
// from the local `pnpm models:fetch` cache in one route (the app fetches all
// three on a diarize run). Tests never touch the network (settings.yml
// testing.determinism); EVERYTHING ELSE aborts and lands in `blocked` (the
// unit-01 request-audit contract: `blocked` must stay empty).
//
// SECURITY-03: `modelPaths` records repo/file PATHS only — never content.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { REPO_ROOT } from '../../../tests/helpers/repo'

const HF_HOSTS = (host: string): boolean => host === 'huggingface.co' || host.endsWith('.hf.co') || host.endsWith('.huggingface.co')

/** Every repo the APP path fetches on a diarize transcribe run. */
const CACHE_DIR_BY_REPO: Record<string, string> = {
  'onnx-community/whisper-tiny_timestamped': 'whisper-tiny-timestamped',
  'onnx-community/whisper-base_timestamped': 'whisper-base-timestamped',
  'onnx-community/pyannote-segmentation-3.0': 'pyannote-segmentation-3-0',
  'onemira/eres2net-base-3dspeaker-onnx': 'eres2net-base-3dspeaker',
}

const DIAR_REPO_MARKER = /pyannote|segmentation-3|eres2net|3dspeaker/i

export interface Unit09Counters {
  /** every served/aborted model-host request count. */
  modelHost: number
  /** every served model artifact as `<repo>/<file>` (paths only, SECURITY-03). */
  modelPaths: string[]
  /** hosts aborted (must stay empty for a green run). */
  blocked: string[]
  /** model-host requests ABORTED (the forced-unavailable legs). */
  diarBlocked: string[]
}

export async function routeUnit09Network(page: Page, base: string, counters: Unit09Counters, options: { blockDiarBytes?: boolean } = {}): Promise<void> {
  const origin = base.endsWith('/') ? base.slice(0, -1) : base
  await page.route('**/*', async (route) => {
    const url = route.request().url()
    if (url.startsWith(`${origin}/`)) {
      if (url.startsWith(`${origin}/fixtures/`)) {
        const rel = decodeURIComponent(url.slice(origin.length + '/fixtures/'.length).split('?')[0] ?? '')
        const path = join(REPO_ROOT, 'fixtures', rel)
        if (!path.startsWith(join(REPO_ROOT, 'fixtures')) || !existsSync(path)) return route.fulfill({ status: 404, body: `fixture not found: ${rel}` })
        return route.fulfill({ status: 200, body: readFileSync(path), headers: { 'content-type': 'application/octet-stream' } })
      }
      if (url.startsWith(`${origin}/wasm/`)) {
        const rel = decodeURIComponent(url.slice(origin.length + '/wasm/'.length).split('?')[0] ?? '')
        const path = join(REPO_ROOT, 'public/wasm', rel)
        if (!path.startsWith(join(REPO_ROOT, 'public/wasm')) || !existsSync(path)) return route.fulfill({ status: 404, body: 'wasm not found' })
        return route.fulfill({ status: 200, body: readFileSync(path), headers: { 'content-type': 'application/wasm' } })
      }
      await route.continue()
      return
    }
    const host = new URL(url).host
    if (HF_HOSTS(host)) {
      counters.modelHost += 1
      const match = url.match(/huggingface\.co\/([^/]+\/[^/]+)\/resolve\/[^/]+\/(.+)$/)
      const repo = match?.[1]
      const file = match?.[2]
      if (repo !== undefined && file !== undefined) {
        counters.modelPaths.push(`${repo}/${file}`)
        // Forced models-unavailable leg (CC-09.4): every diar artifact dies.
        if (options.blockDiarBytes === true && DIAR_REPO_MARKER.test(repo)) {
          counters.diarBlocked.push(`${repo}/${file}`)
          return route.abort('failed')
        }
      }
      const dir = repo !== undefined ? CACHE_DIR_BY_REPO[repo] : undefined
      const cached = dir !== undefined && file !== undefined ? join(REPO_ROOT, '.cache/models', dir, file) : undefined
      if (cached !== undefined && cached.startsWith(join(REPO_ROOT, '.cache/models')) && existsSync(cached)) {
        return route.fulfill({
          status: 200,
          body: readFileSync(cached),
          headers: { 'content-type': 'application/octet-stream', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Access-Control-Allow-Origin': '*' },
        })
      }
      return route.abort('blockedbyclient')
    }
    counters.blocked.push(host)
    return route.abort('blockedbyclient')
  })
}
