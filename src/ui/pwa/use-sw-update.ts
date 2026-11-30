// FR-204.4 / US-204.4 — the SW update flow (toast-driven, never auto).
//
// workbox-window events (https://developer.chrome.com/docs/workbox/modules/workbox-window/):
// - `waiting` with `isUpdate === true` → a NEW deployment's worker is parked
//   (first installs are `isUpdate: false` — no toast for the first visit).
// - The Reload click activates the parked worker via unregister +
//   re-register (see applyUpdate — `messageSkipWaiting` is deliberately NOT
//   used: the generated workbox worker never completes activation from a
//   SKIP_WAITING message in Chromium, measured unit-204).
// - The click FIRST flushes autosave through the persistence service (the
//   e2e witness: the edited row's updatedAt lands before the reload).
//
// Quiet-window rule (design.md: updates never lose work): the toast waits
// for a settle (idle | saved | not-saved — nothing in flight); it never
// interrupts a `saving…` moment, and ignoring it parks the worker until the
// tab closes (the `waiting` state persists — Later only hides the toast).

import { useCallback, useEffect, useState } from 'react'
import { expectServiceWorkerRegistration, markServiceWorkerInstallBroken } from '../../state/jobs'
import type { PersistenceService } from '../../state/services/persistence'
import { getPwaWorkbox } from './register'
import { installChunkLoadFailureWatch, subscribeChunkLoadFailure } from './self-heal'

export interface SwUpdateState {
  /** Toast visible: a waiting update the user has not dismissed. */
  visible: boolean
  /** Click "Reload": flush autosave → unregister+re-register → reload. */
  applyUpdate(): void
  /** Click "Later": park the waiting worker (design.md: it stays parked). */
  dismiss(): void
  /**
   * unit-114 (CC-114.4, #50-C): the toast is in CHUNK-RECOVERY mode — a
   * failed lazy chunk (stale shell post-deploy) asks the same
   * unregister+reload question. The settle gate is bypassed (a zombie has
   * nothing to settle) and the prompt renders as an `alertdialog`; still
   * 100 % user-confirmed — a chunk failure never reloads by itself.
   * Optional so frozen doubles that predate unit-111…114 keep compiling
   * (absent = normal update mode).
   */
  chunkRecovery?: boolean
}

export function useSwUpdate(persistence: PersistenceService | undefined): SwUpdateState {
  const [waiting, setWaiting] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [skipRequested, setSkipRequested] = useState(false)
  const [settled, setSettled] = useState(persistence === undefined || isSettled(persistence))
  const [chunkCode, setChunkCode] = useState<string | null>(null)

  // unit-114 (CC-114.4): a failed lazy chunk arms the SAME prompt, even
  // without a waiting worker and even mid-save (the settle gate only
  // protects a WORKING app from losing work — a zombie app is the loss).
  useEffect(() => {
    // unit-114 (review F-2): the window-level witness reports hashed app
    // chunks whose request failed outside any in-app catch (the vite
    // preload helper tolerates modulepreload <link> errors). Idempotent.
    installChunkLoadFailureWatch()
    return subscribeChunkLoadFailure((code) => {
      setChunkCode((current) => current ?? code)
      setWaiting(true)
      setDismissed(false)
    })
  }, [])

  // unit-114 (FR-114.3/FR-114.5, #50-C broken shell): second observer beside
  // the `redundant` listener — workbox-window only re-dispatches events for
  // workers it attached to, so a precache install that fails BEFORE the
  // tracker subscribes (fast localhost 404, measured flaky) never fires the
  // listener. A 100 ms poll of the registration during boot witnesses the
  // transition installing → (no worker anywhere) as the broken shell. A
  // registration that never appears (dev, or PROD before the register
  // commits and stays absent) is a no-op; a healthy install exits on
  // `active` immediately.
  useEffect(() => {
    if (typeof navigator === 'undefined' || navigator.serviceWorker?.getRegistration === undefined) return
    let cancelled = false
    let sawWorker = false
    let allNullStreak = 0
    let polls = 0
    const tick = async (): Promise<void> => {
      if (cancelled) return
      try {
        const registration = await navigator.serviceWorker.getRegistration()
        if (registration !== null && registration !== undefined) {
          if (registration.active !== null) return
          if (registration.installing !== null || registration.waiting !== null) {
            sawWorker = true
            allNullStreak = 0
          } else if (sawWorker) {
            // A registration that held a worker and now holds none — the
            // failed-install residue. A transient all-null observation right
            // after register() commits (installing not yet set) never has a
            // witnessed worker, and a residue survives long enough to
            // streak; three consecutive sightings make it definitive.
            allNullStreak += 1
            if (allNullStreak >= 3) {
              markServiceWorkerInstallBroken()
              return
            }
          }
        } else if (sawWorker) {
          // the registration itself is gone after a worker was seen —
          // Chromium deletes failed installs; definitive on first sighting.
          markServiceWorkerInstallBroken()
          return
        }
      } catch {
        // probe failure is honest absence — never a boot failure.
      }
      polls += 1
      if (!cancelled && polls < 60) window.setTimeout(() => void tick(), 100)
    }
    void tick()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const workbox = getPwaWorkbox()
    if (workbox === undefined) return
    // The PROD runtime registered an SW (dev never gets here) — arms the
    // Start-time `ready` probe in the jobs slice.
    expectServiceWorkerRegistration()
    const onWaiting = (event: { isUpdate?: boolean }): void => {
      // workbox-window fires `waiting` (isUpdate true) PER newly waiting
      // worker (https://developer.chrome.com/docs/workbox/modules/workbox-window/):
      // a "Later" dismissal belongs to the PREVIOUS worker — a new
      // deployment's waiting worker must toast again (US-204.4 line 32).
      if (event.isUpdate === true) {
        setDismissed(false)
        setWaiting(true)
      }
    }
    const onControlling = (): void => {
      // The only reload path (US-204.4 "never auto-reloads"): we asked, it
      // took control — hot-swap the document.
      if (skipRequested) window.location.reload()
    }
    const onRedundant = (): void => {
      // unit-114 (FR-114.3/FR-114.5, #50-C broken shell): a worker that goes
      // redundant WITHOUT ever controlling is a failed precache install —
      // the stale/chunk-poisoned shell. An update swap redundants the OLD
      // worker AFTER the new one controls (controller non-null) — that is
      // healthy and must not mark. Only "nothing ever controlled" is broken.
      void navigator.serviceWorker
        ?.getRegistration?.()
        .then((registration) => {
          if (registration !== null && registration !== undefined && registration.active !== null) return
          if (navigator.serviceWorker.controller !== null) return
          markServiceWorkerInstallBroken()
        })
        .catch(() => undefined)
    }
    workbox.addEventListener('waiting', onWaiting)
    workbox.addEventListener('controlling', onControlling)
    workbox.addEventListener('redundant', onRedundant)
    return () => {
      workbox.removeEventListener('waiting', onWaiting)
      workbox.removeEventListener('controlling', onControlling)
      workbox.removeEventListener('redundant', onRedundant)
    }
  }, [skipRequested])

  useEffect(() => {
    if (persistence === undefined) return
    const sync = (): void => setSettled(isSettled(persistence))
    sync()
    return persistence.subscribeSaveState(sync)
  }, [persistence])

  const applyUpdate = useCallback((): void => {
    const workbox = getPwaWorkbox()
    if (workbox === undefined || skipRequested) return
    // Measured (unit-204, Chromium): the generated workbox worker NEVER
    // completes the installed→activating transition after a SKIP_WAITING
    // message (CDP shows the version parked forever). Drop the registration
    // and let the app's boot-time register() create the fresh one — the new
    // worker installs ALONE (no parked peer) and activates normally; the
    // precache survives unregister(). An immediate register() here is
    // deliberately avoided: racing the uncommitted unregister() hands back
    // the OLD registration and the swap never happens (measured).
    const activate = async (): Promise<void> => {
      setSkipRequested(true)
      try {
        const registration = await navigator.serviceWorker.getRegistration()
        await registration?.unregister()
        await new Promise((resolve) => window.setTimeout(resolve, 300))
      } catch {
        // proceed anyway — the reload at least returns the served build
      }
      window.location.reload()
    }
    // FR-204.4: flush the autosave BEFORE the swap. Any settle proceeds
    // (a failed flush must still not strand the user on a stale version).
    if (persistence === undefined) {
      void activate()
      return
    }
    void persistence.saveNow('manual').then(activate, activate)
  }, [persistence, skipRequested])

  const dismiss = useCallback((): void => {
    setDismissed(true)
  }, [])

  return { visible: waiting && !dismissed && (settled || chunkCode !== null), applyUpdate, dismiss, chunkRecovery: chunkCode !== null }
}

function isSettled(persistence: PersistenceService): boolean {
  const state = persistence.getSaveState().state
  return state === 'idle' || state === 'saved' || state === 'not-saved'
}
