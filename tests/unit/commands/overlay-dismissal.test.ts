// CC-116.6 (L1, node): the unit-116 additive EXTENDS of the command registry —
// the `overlay-open` gate + `overlay.close` (Escape) row, proven at the pure
// resolver level (createRegistry, no globals): while an overlay is open the
// `overlay-open` row (rank 0, above `not-editing`) WINS the Escape chord;
// with no overlay open the gate is closed and `transcript.deselect` keeps
// Escape byte-identically (CC-116.1's failure case, resolver half). The
// context-model EXTENDS (`overlayOpen` on ContextInput/CommandContext,
// resolveContext thread-through) is asserted here too (FR-105.3 precedent,
// context.test.ts style — pure, DOM-free).
import { describe, expect, test } from 'vitest'
import { loadSeamModule, requireSeamApi } from './helpers/seams'
import type { CommandContext } from '@ui/commands/context'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

interface BindingRecord {
  id: string
  keys: string
  when?: string
}

type RegistryModule = {
  createRegistry: (options?: { dev?: boolean }) => {
    register: (binding: BindingRecord, options?: { scope?: 'global' | 'panel' }) => void
    bindings: () => readonly BindingRecord[]
    resolve: (keys: string, ctx?: { timelineFocused?: boolean; searchOpen?: boolean; editing?: boolean; overlayOpen?: boolean }) => BindingRecord | undefined
  }
}

type ContextModule = {
  resolveContext: (input: {
    activeElementTag: string | null
    isContentEditable: boolean
    inTimelineRegion: boolean
    inTranscriptRegion: boolean
    searchOpen: boolean
    overlayOpen: boolean
    hasSelection: boolean
    selection?: { anchorBlockId: string | null; focusBlockId: string | null } | null
  }) => CommandContext
}

const FROZEN_ESCAPE_ROW: BindingRecord = { id: 'transcript.deselect', keys: 'Escape', when: 'not-editing' }
const UNIT_116_ROW: BindingRecord = { id: 'overlay.close', keys: 'Escape', when: 'overlay-open' }

describe('CC-116.6: the overlay-open gate + overlay.close row (pure resolver, node env)', () => {
  test('CC-116.6: with an overlay open, Escape resolves to overlay.close (rank above not-editing)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { createRegistry } = await loadSeamModule<RegistryModule>('@ui/commands/registry')
    const registry = createRegistry({ dev: false })
    registry.register(FROZEN_ESCAPE_ROW)
    registry.register(UNIT_116_ROW)
    expect(registry.bindings().length, 'non-vacuity: both Escape candidates registered').toBe(2)
    const hit = registry.resolve('Escape', { overlayOpen: true })
    expect(hit?.id, 'while an overlay is open Escape must close the overlay, not deselect').toBe('overlay.close')
    expect(hit?.when, 'the resolved row carries the overlay-open gate').toBe('overlay-open')
  })

  test('CC-116.6: with no overlay open, the gate is CLOSED and Escape stays transcript.deselect (frozen behavior)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { createRegistry } = await loadSeamModule<RegistryModule>('@ui/commands/registry')
    const registry = createRegistry({ dev: false })
    registry.register(FROZEN_ESCAPE_ROW)
    registry.register(UNIT_116_ROW)
    const closed = registry.resolve('Escape', { overlayOpen: false })
    expect(closed, 'no overlay ⇒ the overlay-open row is inert (gate closed)').toBeDefined()
    expect(closed?.id, 'Escape keeps deselecting exactly as before unit-116').toBe('transcript.deselect')
    expect(closed?.when, 'the frozen row is byte-identical').toBe('not-editing')
    // Non-vacuity against the FIRST test: the only difference is the gate input.
    expect(registry.resolve('Escape', { overlayOpen: true })?.id).toBe('overlay.close')
  })

  test('CC-116.6: overlay-open ranks with the panel gates (beats not-editing AND ungated rows)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { createRegistry } = await loadSeamModule<RegistryModule>('@ui/commands/registry')
    const registry = createRegistry({ dev: false })
    registry.register({ id: 'edit.undo', keys: 'Escape' })
    registry.register(FROZEN_ESCAPE_ROW)
    registry.register(UNIT_116_ROW)
    expect(registry.resolve('Escape', { overlayOpen: true })?.id, 'overlay-open gate wins (precedenceRank 0)').toBe('overlay.close')
    // While EDITING the not-editing row is gated out — the overlay row still wins
    // (an overlay hosts focusable controls; Escape must reach the dismissal).
    expect(registry.resolve('Escape', { overlayOpen: true, editing: true })?.id).toBe('overlay.close')
  })

  test('CC-116.6: resolveContext threads overlayOpen (FR-105.3 context-model EXTENDS, pure)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { resolveContext } = await loadSeamModule<ContextModule>('@ui/commands/context')
    const base = {
      activeElementTag: null as string | null,
      isContentEditable: false,
      inTimelineRegion: false,
      inTranscriptRegion: false,
      searchOpen: false,
      hasSelection: false,
    }
    expect(resolveContext({ ...base, overlayOpen: true }).overlayOpen, 'overlayOpen is carried into the context').toBe(true)
    expect(resolveContext({ ...base, overlayOpen: false }).overlayOpen, 'closed overlay reads back false').toBe(false)
    // The pre-existing context fields are unchanged by the EXTENDS (failure case).
    const ctx = resolveContext({ ...base, overlayOpen: true, activeElementTag: 'INPUT' })
    expect(ctx.focus, 'the pure focus model is untouched').toBe('input')
    expect(ctx.searchOpen, 'searchOpen is untouched').toBe(false)
    expect(ctx.selection, 'selection is untouched').toBeNull()
  })

  test('CC-116.6: registerOverlayOpenReader/isOverlayOpen mirror the search-open reader (no reader ⇒ gate closed)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const registry = (await import('@ui/commands/registry')) as unknown as {
      isOverlayOpen?: () => boolean
      registerOverlayOpenReader?: (read: () => boolean) => () => void
    }
    const isOverlayOpen = requireSeamApi(registry.isOverlayOpen, 'isOverlayOpen')
    const registerOverlayOpenReader = requireSeamApi(registry.registerOverlayOpenReader, 'registerOverlayOpenReader')
    expect(isOverlayOpen(), 'no reader mounted ⇒ the gate is CLOSED (search-open precedent)').toBe(false)
    let open = false
    const unsubscribe = registerOverlayOpenReader(() => open)
    expect(isOverlayOpen(), 'reader reports closed').toBe(false)
    open = true
    expect(isOverlayOpen(), 'reader reports open').toBe(true)
    unsubscribe()
    expect(isOverlayOpen(), 'unsubscribe restores the closed gate').toBe(false)
  })
})
