// unit-117 (#64) — jsdom `HTMLDialogElement` shim, TEST SETUP ONLY.
//
// Measured (probe, jsdom 30.1.3 — the version pinned in package.json
// devDependencies): `HTMLDialogElement` exists and reflects `open`
// (prototype own keys `constructor,open`; the UA stylesheet keeps
// `dialog:not([open]) { display: none }`), but `showModal()` / `show()` /
// `close()` are NOT implemented — `el.showModal is not a function` — and
// there is no `inert`, no focus containment, no invoker/focus-return.
// `src/**` renders the REAL native `<dialog>`; this module simulates the
// browser modal mechanics IN THE TEST ENVIRONMENT ONLY, exactly as the
// unit-117 spec § Technical Specification sanctions ("if a jsdom version
// lacks them, polyfill minimally in the test setup only, never in
// `src/**`"). Registered via `vitest.config.ts` `setupFiles` next to
// `matchers.ts`; product code never imports it. Feature-detected: on a
// jsdom that DOES implement the dialog methods (or outside jsdom) this
// module installs nothing.
//
// Simulated (the minimal set the CC-117.2/.3 L2 criteria exercise):
//   showModal(): records document.activeElement as the invoker, opens the
//     element, inert-attributes every background element outside the
//     dialog's ancestor chain (the per-level sibling rule the browser
//     applies), and moves focus to `[autofocus]` → first focusable → the
//     dialog itself (the browser's initial-focus order).
//   close(): un-attributes the inert set, fires `close`, then returns
//     focus to the invoker when it is still connected.
// `returnValue` round-trips through a per-element slot (the attribute the
// spec models as an IDL value).

interface DialogLike extends Element {
  open: boolean
  showModal: () => void
  show: () => void
  close: (returnValue?: string) => void
  returnValue: string
}

interface ShimState {
  invoker: Element | null
  inerted: Element[]
  hadTabIndex: boolean
}

const DIALOG = (globalThis as { HTMLDialogElement?: { prototype: object } }).HTMLDialogElement
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

if (DIALOG !== undefined && typeof (DIALOG.prototype as { showModal?: unknown }).showModal !== 'function') {
  const states = new WeakMap<Element, ShimState>()
  const returnValues = new WeakMap<Element, string>()

  const focusFirst = (dialog: DialogLike): void => {
    const target = dialog.querySelector<HTMLElement>('[autofocus]') ?? dialog.querySelector<HTMLElement>(FOCUSABLE)
    if (target === null) {
      if (!dialog.hasAttribute('tabindex')) {
        states.set(dialog, { ...(states.get(dialog) ?? { invoker: null, inerted: [], hadTabIndex: false }), hadTabIndex: true })
        dialog.setAttribute('tabindex', '-1')
      }
      ;(dialog as unknown as HTMLElement).focus()
      return
    }
    target.focus()
  }

  const inertBackground = (dialog: DialogLike): Element[] => {
    const doc = dialog.ownerDocument
    if (doc?.body === null || doc.body === undefined) return []
    const keep = new Set<Node>([dialog])
    for (let node: Node | null = dialog; node !== null; node = node.parentNode) keep.add(node)
    const inerted: Element[] = []
    for (const element of Array.from(doc.body.querySelectorAll('*'))) {
      if (keep.has(element)) continue
      if (!element.hasAttribute('inert')) {
        element.setAttribute('inert', '')
        inerted.push(element)
      }
    }
    return inerted
  }

  const proto = DIALOG.prototype as unknown as Record<string, (this: DialogLike, ...args: never[]) => unknown>

  proto.showModal = function showModal(this: DialogLike): void {
    if (this.open) return
    const invoker = this.ownerDocument.activeElement
    const inerted = inertBackground(this)
    this.setAttribute('open', '')
    states.set(this, { invoker, inerted, hadTabIndex: false })
    focusFirst(this)
  }

  proto.show = function show(this: DialogLike): void {
    if (this.open) return
    this.setAttribute('open', '')
    states.set(this, { invoker: null, inerted: [], hadTabIndex: false })
  }

  proto.close = function close(this: DialogLike, returnValue?: string): void {
    if (!this.open) return
    if (returnValue !== undefined) returnValues.set(this, returnValue)
    const state = states.get(this)
    this.removeAttribute('open')
    for (const element of state?.inerted ?? []) element.removeAttribute('inert')
    if (state?.hadTabIndex === true) this.removeAttribute('tabindex')
    this.dispatchEvent(new Event('close'))
    const invoker = state?.invoker ?? null
    if (invoker !== null && invoker.isConnected && typeof (invoker as HTMLElement).focus === 'function') {
      ;(invoker as HTMLElement).focus()
    }
  }

  Object.defineProperty(proto, 'returnValue', {
    configurable: true,
    get(this: Element): string {
      return returnValues.get(this) ?? ''
    },
    set(this: Element, value: string): void {
      returnValues.set(this, String(value))
    },
  })
}

export {}
