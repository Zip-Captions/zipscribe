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

// unit-114 (CC-114.4, review F-2 production fix): vite's build-time preload
// helper injects a modulepreload <link> for a lazy chunk ahead of its
// import() AND TOLERATES the link error — so the request that actually fails
// can be invisible to every in-app catch (the import then retries against a
// stale/unrecoverable server, or the helper's own import is poisoned while
// the link succeeds). The capture-phase `error` witness below is the
// standard production hook for chunk-load failure (vite deploy guidance): a
// failed same-origin request for a hashed app chunk reports on the bus, so
// the user-confirmed unregister+reload prompt always arrives. Codes only —
// the failing URL never crosses onto the bus (SECURITY-03).
let watchInstalled = false

export function installChunkLoadFailureWatch(): void {
  if (watchInstalled || typeof window === 'undefined') return
  watchInstalled = true
  window.addEventListener(
    'error',
    (event: Event) => {
      const target = event.target as HTMLLinkElement | HTMLScriptElement | null
      if (target === null || typeof target !== 'object') return
      const url = typeof (target as HTMLLinkElement).href === 'string' && (target as HTMLLinkElement).href !== '' ? (target as HTMLLinkElement).href : (target as HTMLScriptElement).src
      if (typeof url !== 'string' || url === '' || !/\/assets\/[^/]+\.js$/u.test(url)) return
      try {
        if (new URL(url).origin !== window.location.origin) return
      } catch {
        return
      }
      reportChunkLoadFailure('CHUNK_LOAD_FAILED')
    },
    true,
  )
}
