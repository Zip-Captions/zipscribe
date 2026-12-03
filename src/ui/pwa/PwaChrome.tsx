// FR-204.4 / FR-204.1 — the app's PWA chrome, mounted by the Workbench via
// the optional `pwa` slot (frozen mount paths render it as null):
// the Offline chip (useOnlineStatus), the ⋯ menu (Offline models panel +
// honest Install entry + About/licensing panel, CC-I3.10), and the update
// toast (useSwUpdate). Hooks live
// HERE so the frozen Workbench renders byte-identically when the slot is
// absent.

import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ModelCache } from '../../engine/model/cache'
import type { PersistenceDeps, PersistenceService } from '../../state/services/persistence'
import type { JobsStore } from '../../state/jobs'
import { AboutLicensingPanel } from './AboutLicensingPanel'
import { OfflineChip } from './OfflineChip'
import { OfflineModelsPanel } from './OfflineModelsPanel'
import { UpdateToast } from './UpdateToast'
import { useInstallPrompt } from './use-install-prompt'
import { useOnlineStatus } from './use-online-status'
import { useSwUpdate } from './use-sw-update'

export interface PwaChromeProps {
  jobs: JobsStore
  persistence: PersistenceService | undefined
  modelCache: ModelCache
  persistenceDeps: PersistenceDeps
  /** Controlled by the Workbench so the TranscribePopover fast-fail
   *  suggestion ("Make available offline") can open the same panel. */
  panelOpen: boolean
  onPanelOpen: (open: boolean) => void
  /** unit-116 (FR-116.3/.4, #62): single-overlay coordination — when
   *  `menuOpen` is provided the menu is controlled by the Workbench (opening
   *  the Transcribe popover closes it); `onMenuOpenChange` reports every menu
   *  toggle upward (opening the menu closes the popover). Absent both,
   *  PwaChrome owns the menu state exactly as before (frozen mounts
   *  byte-identical). */
  menuOpen?: boolean
  onMenuOpenChange?: (open: boolean) => void
}

export function PwaChrome({ jobs, persistence, modelCache, persistenceDeps, panelOpen, onPanelOpen, menuOpen: menuOpenProp, onMenuOpenChange }: PwaChromeProps): ReactNode {
  const status = useOnlineStatus(jobs)
  const update = useSwUpdate(persistence)
  const install = useInstallPrompt()
  const [internalMenuOpen, setInternalMenuOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const menuOpen = menuOpenProp ?? internalMenuOpen
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const setMenuOpen = useCallback(
    (open: boolean): void => {
      if (menuOpenProp === undefined) setInternalMenuOpen(open)
      onMenuOpenChange?.(open)
    },
    [menuOpenProp, onMenuOpenChange],
  )

  // FR-116.3 (#62): outside POINTERDOWN dismisses the menu (never a keyboard
  // handler — Escape flows through the command registry, [RULING]). Added on
  // open, removed on close; focus returns to the ⋯ trigger.
  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (target === null) return
      if (menuRef.current?.contains(target) === true) return
      if (menuButtonRef.current?.contains(target) === true) return
      setMenuOpen(false)
      menuButtonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [menuOpen, setMenuOpen])

  // unit-117 (#64 defect 1/2): the menu items open NATIVE <dialog> panels
  // (showModal in their mount effect). Focusing the ⋯ trigger BEFORE the
  // state flip makes it the modal's invoker, so the BROWSER's native
  // focus-return lands there on close (the menu item itself unmounts in the
  // same commit). No focus code runs on the close path — that is the
  // browser's job (MWG dialog guide).
  const openPanel = (): void => {
    menuButtonRef.current?.focus()
    setMenuOpen(false)
    onPanelOpen(true)
  }
  const openAbout = (): void => {
    menuButtonRef.current?.focus()
    setMenuOpen(false)
    setAboutOpen(true)
  }
  const closePanel = (): void => {
    onPanelOpen(false)
  }

  return (
    <>
      <div className="shell-pwa-chrome">
        <OfflineChip status={status} />
        {/* unit-117 (#64 defect 1): the glyph alone was the accessible name
            ("⋯" read as… nothing useful). aria-label names the trigger
            "More"; haspopup/expanded and the open/close logic are unchanged
            (unit-116 dismissal contract intact). */}
        <button ref={menuButtonRef} type="button" className="shell-pwa-menu-button" aria-label="More" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>
          ⋯
        </button>
        {menuOpen && (
          <div ref={menuRef} role="menu" aria-label="More" className="shell-pwa-menu">
            <button role="menuitem" type="button" data-testid="pwa-menu-offline-models" onClick={openPanel}>
              Offline models
            </button>
            {install.entry.kind === 'prompt' && (
              <button
                role="menuitem"
                type="button"
                data-testid="pwa-menu-install"
                onClick={() => {
                  setMenuOpen(false)
                  void install.install()
                }}
              >
                Install app
              </button>
            )}
            {install.entry.kind === 'instructions' && (
              <button role="menuitem" type="button" onClick={() => setMenuOpen(false)}>
                Install app — use your browser's Add to Home Screen
              </button>
            )}
            <button role="menuitem" type="button" data-testid="pwa-menu-about" onClick={openAbout}>
              About &amp; licensing
            </button>
          </div>
        )}
      </div>
      {panelOpen && <OfflineModelsPanel modelCache={modelCache} persistenceDeps={persistenceDeps} onClose={closePanel} />}
      {aboutOpen && <AboutLicensingPanel onClose={() => setAboutOpen(false)} />}
      <UpdateToast update={update} />
    </>
  )
}
