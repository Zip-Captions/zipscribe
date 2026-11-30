// FR-204.4 — the update toast (US-204.4 / design.md § Offline & install).
// Copy is the spec contract: text matching /new version ready/iu with
// "Reload" and "Later" buttons. Rendered by the Workbench (optional pwa
// slot) once per session; Later parks the waiting worker (the SW stays in
// `waiting` — the old version keeps controlling until the tab closes).

import type { SwUpdateState } from './use-sw-update'

export interface UpdateToastProps {
  update: SwUpdateState
}

export function UpdateToast({ update }: UpdateToastProps) {
  if (!update.visible) return null
  // unit-114 (CC-114.4, #50-C): chunk-recovery mode — the same
  // unregister+reload recovery, user-confirmed, rendered as a blocking
  // `alertdialog` (the update toast below keeps its frozen `alert` role).
  if (update.chunkRecovery) {
    return (
      <div data-testid="chunk-recovery-toast" className="shell-update-toast" role="alertdialog" aria-modal="false" aria-label="Recover the app">
        <span className="shell-update-toast-text">A part of the app failed to load — reload to recover</span>
        <div className="shell-update-toast-actions">
          <button type="button" onClick={() => update.applyUpdate()}>
            Reload now
          </button>
          <button type="button" onClick={() => update.dismiss()}>
            Later
          </button>
        </div>
      </div>
    )
  }
  return (
    <div data-testid="update-toast" className="shell-update-toast" role="alert">
      <span className="shell-update-toast-text">New version ready — reload to update</span>
      <div className="shell-update-toast-actions">
        <button type="button" onClick={() => update.applyUpdate()}>
          Reload now
        </button>
        <button type="button" onClick={() => update.dismiss()}>
          Later
        </button>
      </div>
    </div>
  )
}
