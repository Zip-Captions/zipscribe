import { ensureDefaultFonts } from './ui/style/fonts'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Workbench } from './ui/shell/Workbench'
import { createAppContext } from './app/context'
import type { AppContext } from './app/context'
import { registerLaunchQueue } from './app/launch-queue'
import { isBlankMediaAsset } from './state/services/persistence'
import { registerPwaRuntime } from './ui/pwa/register'
import type { RelinkField } from './state/services/persistence'

export function App(): ReactNode {
  const [context, setContext] = useState<AppContext | null>(null)
  // CC-106.4 / US-2.4.2 (slice D): the relink decision is APP-owned — the
  // mismatch appears when the post-open relink reports a fingerprint drift,
  // and only the keep/replace handlers below clear it. Nothing here swaps
  // media by itself.
  const [relink, setRelink] = useState<{ projectId: string; differs: readonly RelinkField[] } | null>(null)
  // FR-113.2 (unit-113, #57): project id whose media bytes are gone with no
  // handle to relink from — the Workbench renders the honest locate-media
  // prompt (relink-* family) instead of a silently blank stage.
  const [unattached, setUnattached] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    // The STRICT ziptest gate, read once: the same flag that installs the
    // e2e bridges also keeps the composition root's ASR/diarize lanes inert
    // (FR-108 [108-ADJ] — the mocked-worker e2e doctrine).
    const ziptest = new URLSearchParams(window.location.search).get('ziptest') === '1'
    void ensureDefaultFonts()
    void createAppContext({ ziptest })
      .then(async (created) => {
        // E2E-only bridges (unit-101/unit-102 frozen contracts): STRICT
        // `ziptest=1` query check + lazy imports, so neither bridge reaches
        // the initial bundle and production users (who never set the flag)
        // never load them. No bridge module self-installs on import.
        if (ziptest) {
          const [{ installWorkbenchBridge }, { installEditorBridge }, { installTimelineBridge }, { installTranscriptBridge }, { installPersistenceBridge }, { installVisualizerBridge }, { installStyleBridge }] =
            await Promise.all([
              import('./ui/testing/workbench-bridge'),
              import('./ui/testing/editor-bridge'),
              import('./ui/testing/timeline-bridge'),
              import('./ui/testing/transcript-bridge'),
              import('./ui/testing/persistence-bridge'),
              import('./ui/testing/visualizer-bridge'),
              import('./ui/testing/style-bridge'),
            ])
          installWorkbenchBridge()
          installEditorBridge()
          installTimelineBridge()
          installTranscriptBridge()
          installPersistenceBridge()
          installVisualizerBridge()
          installStyleBridge()
        }
        if (mounted) setContext(created)
        // FR-204.1 / CC-204.7: the PWA runtime (SW registration behind a
        // PROD guard + install-prompt capture) and the File-Handling launch
        // queue both tolerate missing APIs — never a boot failure (the
        // launch-queue boot-leg asserts zero page errors).
        registerPwaRuntime()
        registerLaunchQueue(created)
      })
      .catch(() => {
        // Boot failure keeps the empty root; diagnostics are codes-only in
        // the qualification run (SECURITY-03 — nothing user-derived here).
      })
    return () => {
      mounted = false
    }
  }, [])

  // FR-113.1 (unit-113): boot restore of the last-opened project (production
  // only — `restoreLastOpened` is inert under `?ziptest=1`; the bridge
  // suites own their project state). A media row whose bytes are gone lands
  // on the honest locate-media prompt, never a silent blank stage. The shell
  // is gated on the restore settling: an observable shell must never be
  // followed by a header/Projects-list flip-flop (the reopen-route specs
  // branch on the post-reload first read).
  const [restoreSettled, setRestoreSettled] = useState(false)
  useEffect(() => {
    if (context === null) return
    void context
      .restoreLastOpened()
      .then((restored) => {
        if (restored !== null && !restored.mediaAttached) {
          const current = context.project.getState().project
          if (current !== null && current.id === restored.projectId && !isBlankMediaAsset(current.asset)) setUnattached(restored.projectId)
        }
      })
      .catch(() => undefined)
      .finally(() => setRestoreSettled(true))
  }, [context])

  if (context === null || !restoreSettled) return null
  return (
    <Workbench
      jobs={context.jobs}
      settings={context.settings}
      project={context.project}
      intake={context.intake}
      transport={{ app: context.editorApp, stage: context.stage, rafs: context.rafs, captionImport: context.captionImport, visualizer: context.visualizer, removal: context.importScope }}
      persistence={context.persistence}
      exportDeps={{ exportService: context.exportService, getSourceBlob: (projectId) => context.getSourceBlob(projectId) }}
      onTabChange={(tab) => {
        context.setActiveTab(tab)
      }}
      interceptProjectFile={(file) => context.detectAndOpenProjectFile(file)}
      onOpenProject={(projectId, loaded) => {
        // FR-106.5: the loaded reopen context lands through the
        // composition-root seam; FR-106.4: opening triggers the silent
        // relink attempt — a mismatch hands the decision to the user.
        if (loaded !== null) context.applyLoadedProject(loaded)
        setRelink(null)
        setUnattached(null)
        void context
          .relinkAfterOpen(projectId)
          .then((outcome) => {
            if (outcome.kind === 'mismatch') setRelink({ projectId, differs: outcome.differs })
            else if (outcome.kind === 'no-handle') {
              // FR-113.2 (#57): no stored handle AND no cached bytes — the
              // prompt branch (a blank project never asks; bytes present =
              // the auto-attach already landed).
              const current = context.project.getState().project
              if (current === null || current.id !== projectId || isBlankMediaAsset(current.asset)) return
              void context
                .getSourceBlob(projectId)
                .then((blob) => {
                  if (blob === null) setUnattached(projectId)
                })
                .catch(() => undefined)
            }
          })
          .catch(() => undefined)
      }}
      mediaUnattached={unattached}
      onLocateMedia={() => {
        if (unattached === null) return
        const projectId = unattached
        void context
          .replaceRelinkedMedia(projectId)
          .then((replaced) => {
            if (replaced) setUnattached(null)
          })
          .catch(() => undefined)
      }}
      onNewProjectActivated={(id) => {
        context.settleNewProjectClaim(id)
        void context.persistence.rememberLastOpened?.(id).catch(() => undefined)
      }}
      onNewProjectPending={() => {
        context.beginNewProjectClaim()
      }}
      relinkMismatch={relink?.differs ?? null}
      onRelinkKeep={() => {
        setRelink(null)
      }}
      onRelinkReplace={() => {
        if (relink === null) return
        void context.replaceRelinkedMedia(relink.projectId).then((replaced) => {
          if (replaced) setRelink(null)
        })
      }}
      pwa={{ modelCache: context.modelCache, persistenceDeps: context.persistenceDeps }}
    />
  )
}
