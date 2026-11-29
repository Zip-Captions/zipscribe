// unit-114 (CC-114.4 / FR-114.5, #50-C): the stale-chunk self-heal bus.
// After a deploy, a still-open tab holds the OLD precached shell whose lazy
// chunk names no longer resolve — the dynamic import rejects and the app
// silently rots as a half-loaded zombie. UI boundaries that load a lazy
// chunk report the failure here (codes only — SECURITY-03); the PWA layer
// (useSwUpdate) turns it into the SAME user-confirmed unregister+reload
// prompt as the update flow. Nothing here ever reloads by itself.
type ChunkFailureListener = (code: string) => void

const listeners = new Set<ChunkFailureListener>()

export function reportChunkLoadFailure(code: string): void {
  for (const listener of [...listeners]) listener(code)
}

export function subscribeChunkLoadFailure(listener: ChunkFailureListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
