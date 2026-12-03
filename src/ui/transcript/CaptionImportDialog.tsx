// FR-104.9 / design.md § Bring-your-own captions — the import dialog opened
// when a caption file is dropped on an OPEN project (Workbench drop intercept).
// The engine port `analyze`s the file WITHOUT touching the project: detected
// format/encoding/language + counts + adjustment codes render BEFORE the user
// confirms (design.md: "…report… before confirming"). Confirm dispatches
// EXACTLY ONE `captions-import` (replace:true) — one undo step (CC-104.7);
// Cancel dispatches nothing (no history entry).
//
// "Add as translation" is honestly DISABLED: translation-track intake is
// Intent 4 scope (caption-translation/unit-301+; the frozen unit-104 spec
// only pins Replace + report). The tooltip carries the CODE, not marketing
// copy. The encoding override re-analyzes through the same port (FR-07.1);
// format is the content-sniff truth (FR-07.2 — an editable format would
// contradict the pinned sniffing).
//
// SECURITY-03: everything rendered is report DATA (format/encoding/counts/
// codes) and canned labels — caption text never reaches this component.
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { EditorApp } from '../../state/history'
import type { CaptionsImportPayload, CommandReject } from '../../state/commands'
import type { CaptionAnalyzeOutcome, CaptionImportPort } from '../../state/services/caption-import'
import type { ImportReport } from '../../engine/captions/import'
import { sourceHash } from '../../engine/translate/track'

// UI-owned copy per adjustment code (design.md: the UI owns code → copy).
const ADJUSTMENT_COPY: Record<ImportReport['adjustments'][number]['code'], string> = {
  OVERLAP_CLAMPED: 'Overlapping cues clamped',
  ZERO_DURATION_FIXED: 'Zero durations fixed',
  TAGS_STRIPPED: 'Styling tags removed',
  POSITION_DROPPED: 'Positioning dropped',
  STYLE_DROPPED: 'Style blocks dropped',
  EMPTY_CUE_DROPPED: 'Empty cues dropped',
  CUE_UNMATCHED: 'Cues unmatched',
}

const ENCODINGS: readonly ('utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252')[] = ['utf-8', 'utf-16le', 'utf-16be', 'windows-1252']

interface FailureShape {
  code: string
}

function failureCode(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'code' in error) return String((error as FailureShape).code)
  return 'CAPTION_IMPORT_FAILED'
}

export interface CaptionImportDialogProps {
  file: File
  port: CaptionImportPort
  app: EditorApp
  onClose: () => void
  /**
   * EXTENDS (unit-112, FR-112.2 — optional, additive): called after a
   * SUCCESSFUL apply, alongside the close. The Workbench lands the sidebar
   * on the Subtitles tab there (#53: imported rows must be visible without
   * a hunt). Absent on every frozen mount path (unit-104/302 suites).
   */
  onImported?: () => void
  /**
   * EXTENDS (unit-118, #66 — optional, additive): the apply seam for the
   * `captions-import` payload. The Workbench wires the undo-scope service
   * (FR-118.2: a user import is job output — never an undo step); absent,
   * the dispatch keeps its frozen undoable behavior for every existing
   * mount path (unit-104/302 suites assert the command surface itself).
   */
  commit?: (payload: CaptionsImportPayload) => CommandReject | null
}

export function CaptionImportDialog({ file, port, app, onClose, onImported, commit }: CaptionImportDialogProps): ReactNode {
  const [analysis, setAnalysis] = useState<CaptionAnalyzeOutcome | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [prefixMode, setPrefixMode] = useState<'auto' | 'on' | 'off'>('auto')
  const [encodingOverride, setEncodingOverride] = useState<'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252' | null>(null)
  const [language, setLanguage] = useState('')
  // unit-112 review F-3 (US-301.4 explicit-wins): a nonce-driven re-analysis
  // (encoding/prefix override) re-runs `analyze` and re-fills the field with
  // the NEW detection — it must not clobber a language the user TYPED. The
  // flag is a ref, not state: reading it inside the async callback must not
  // join the effect deps (a keystroke must never re-trigger analysis).
  const languageTouched = useRef(false)
  const [pending, setPending] = useState(false)
  const [rejectCode, setRejectCode] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  // US-302.4 (unit-302): "Add as translation" intake — the analyzed cues map
  // onto the existing source blocks and land as an `imported`-origin track.
  const [useMode, setUseMode] = useState<'replace' | 'translation'>('replace')
  const [targetLang, setTargetLang] = useState('')
  const [unmatched, setUnmatched] = useState<number | null>(null)
  const [applied, setApplied] = useState(false)

  const name = file.name
  const [bytes, setBytes] = useState<Uint8Array | null>(null)

  useEffect(() => {
    let cancelled = false
    void file.arrayBuffer().then((buffer) => {
      if (!cancelled) setBytes(new Uint8Array(buffer))
    })
    return () => {
      cancelled = true
    }
  }, [file])

  useEffect(() => {
    if (bytes === null) return
    const project = app.project.getState().project
    if (project === null) {
      setFailure('NO_PROJECT')
      return
    }
    let cancelled = false
    setAnalysis(null)
    setFailure(null)
    void port
      .analyze(project, { name, bytes }, { speakerPrefixes: prefixMode, ...(encodingOverride === null ? {} : { encoding: encodingOverride }) })
      .then((outcome) => {
        if (cancelled) return
        setAnalysis(outcome)
        if (!languageTouched.current) setLanguage(outcome.report.detectedLanguage ?? '')
      })
      .catch((error: unknown) => {
        if (!cancelled) setFailure(failureCode(error))
      })
    return () => {
      cancelled = true
    }
    // `nonce` re-runs the analysis on an encoding/prefix override; `void nonce`
    // keeps the linter honest about the deliberate dependency.
  }, [app, port, name, bytes, prefixMode, encodingOverride, nonce])
  void nonce

  function confirm(): void {
    if (applied) {
      onClose()
      onImported?.()
      return
    }
    if (analysis === null || pending) return
    setPending(true)
    if (useMode === 'translation') {
      const language = targetLang.trim()
      if (language === '') {
        setPending(false)
        setRejectCode('TRANSLATION_LANGUAGE_REQUIRED')
        return
      }
      const source = app.project.getState().project?.blocks ?? []
      const addRejection = app.dispatch('translation-add-track', { language, origin: 'imported' })
      if (addRejection !== null) {
        setPending(false)
        setRejectCode(addRejection.code)
        return
      }
      // Map the analyzed cues onto source blocks by order (unit-07 mapping);
      // surplus cues beyond the source count are reported unmatched. Entries are
      // written as JOB OUTPUT against the just-added track (one undo step = the
      // track add), with a fresh sourceHash so they are not spuriously stale.
      const matched = Math.min(analysis.blocks.length, source.length)
      app.applyWithoutHistory((draft) => {
        if (draft.project === null) return
        const track = draft.project.translations.find((x) => x.language === language)
        if (track === undefined) return
        for (let i = 0; i < matched; i++) {
          const src = source[i]
          const cue = analysis.blocks[i]
          if (src === undefined || cue === undefined) continue
          track.entries[src.id] = { text: cue.text, status: 'translated', sourceHash: sourceHash(src.text) }
        }
      })
      const surplus = Math.max(0, analysis.blocks.length - source.length)
      setUnmatched(surplus)
      setPending(false)
      // US-302.4: keep the dialog open so surplus cues are REPORTED when present
      // (nothing is silently dropped); a clean import closes immediately.
      if (surplus > 0) setApplied(true)
      else {
        onClose()
        onImported?.()
      }
      return
    }
    const payload: CaptionsImportPayload = { blocks: analysis.blocks, speakers: [...analysis.speakers], replace: true }
    const rejection = commit !== undefined ? commit(payload) : app.dispatch('captions-import', payload)
    if (rejection !== null) {
      setPending(false)
      setRejectCode(rejection.code)
      return
    }
    // unit-112 (FR-112.3, US-07.2/US-301.4): a source import records the
    // Language field as JOB OUTPUT through the frozen-legal seam — the SAME
    // `applyWithoutHistory` doctrine unit-304 uses for the transcribe path
    // (never an undo step; `CaptionsImportPayload` stays byte-identical).
    // The FIELD is the truth: it carries the detection when untouched, so
    // the detected language persists too, and a user edit beats detection
    // (explicit-wins). An empty field records nothing (honest unknown).
    const chosen = language.trim()
    if (chosen !== '') {
      app.applyWithoutHistory((draft) => {
        if (draft.project !== null) draft.project.language = chosen
      })
    }
    onClose()
    onImported?.()
  }

  const report = analysis?.report ?? null
  return (
    <div className="ts-import-backdrop" data-testid="caption-import-backdrop">
      <div data-testid="caption-import-dialog" role="dialog" aria-modal="true" aria-label="Import captions" className="ts-import-dialog">
        <p className="ts-import-title">Import captions</p>
        {failure !== null && (
          <p className="ts-import-error" data-testid="caption-import-failure">
            {failure}
          </p>
        )}
        {rejectCode !== null && (
          <p className="ts-import-error" data-testid="caption-import-reject">
            {rejectCode}
          </p>
        )}
        {report !== null && (
          <div data-testid="caption-import-report" className="ts-import-report">
            <p className="ts-import-row">
              <span className="ts-import-key">Format</span>
              <span data-testid="caption-import-report-format">{report.format}</span>
            </p>
            <p className="ts-import-row">
              <span className="ts-import-key">Encoding</span>
              <span data-testid="caption-import-report-encoding">{report.encoding}</span>
              <label className="ts-import-override">
                <span className="ts-sr-only">Override encoding</span>
                <select
                  data-testid="caption-import-encoding-select"
                  aria-label="Override encoding"
                  value={encodingOverride ?? report.encoding}
                  onChange={(event) => {
                    const next = event.target.value as 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1252'
                    setEncodingOverride(next)
                    setNonce((n) => n + 1)
                  }}
                >
                  {ENCODINGS.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </label>
            </p>
            <p className="ts-import-row">
              <span className="ts-import-key">Cues</span>
              <span data-testid="caption-import-report-cues">{String(report.cues)}</span>
            </p>
            <p className="ts-import-row">
              <span className="ts-import-key">Blocks</span>
              <span data-testid="caption-import-report-blocks">{String(report.blocks)}</span>
            </p>
            <p className="ts-import-row">
              <span className="ts-import-key">Language</span>
              {/* unit-112 (US-07.2 / US-301.4, #54): the field is EDITABLE.
                  It pre-fills with the report's detected language (the
                  composition root wires the unit-304 detection seam into
                  `analyze`), the user can override it, and confirm persists
                  the field through `applyWithoutHistory` — the frozen-legal
                  job-output seam (unit-304 doctrine: the explicit choice
                  wins over detection; no frozen `CaptionsImportPayload`
                  edit). An empty field is an honest unknown and records
                  nothing. */}
              <input
                data-testid="caption-import-language"
                className="ts-import-language"
                value={language}
                aria-label="Caption language"
                placeholder="—"
                onChange={(event) => {
                  languageTouched.current = true
                  setLanguage(event.target.value)
                }}
              />
            </p>
            {report.adjustments.map((adjustment) => (
              <p key={adjustment.code} className="ts-import-adjustment" data-testid="caption-import-report-adjustment" data-code={adjustment.code}>
                {ADJUSTMENT_COPY[adjustment.code]} — {String(adjustment.count)}
              </p>
            ))}
          </div>
        )}
        <div className="ts-import-use" role="group" aria-label="Use as">
          <label>
            <input
              type="radio"
              data-testid="caption-import-use-replace"
              name="caption-import-use"
              checked={useMode === 'replace'}
              onChange={() => {
                setUseMode('replace')
              }}
            />
            Replace source captions
          </label>
          <label>
            <input
              type="radio"
              data-testid="caption-import-use-translation"
              name="caption-import-use"
              checked={useMode === 'translation'}
              onChange={() => {
                setUseMode('translation')
              }}
            />
            Add as translation
          </label>
        </div>
        {useMode === 'translation' && (
          <label className="ts-import-prefix">
            <span className="ts-sr-only">Target language</span>
            <input
              type="text"
              data-testid="caption-import-target-language"
              value={targetLang}
              placeholder="e.g. fr, es, zh-Hant"
              aria-label="Target language"
              onChange={(event) => {
                setTargetLang(event.target.value)
              }}
            />
          </label>
        )}
        {unmatched !== null && (
          <p className="ts-import-adjustment" data-testid="caption-import-unmatched">
            {String(unmatched)} cue(s) unmatched to a source block
          </p>
        )}
        <label className="ts-import-prefix">
          <input
            type="checkbox"
            data-testid="caption-import-prefix-toggle"
            checked={prefixMode !== 'off'}
            onChange={(event) => {
              setPrefixMode(event.target.checked ? 'auto' : 'off')
            }}
          />
          Read speaker prefixes from cue text
        </label>
        <div className="ts-import-actions">
          <button
            type="button"
            data-testid="caption-import-cancel"
            className="ts-popover-action"
            onClick={() => {
              onClose()
            }}
          >
            Cancel
          </button>
          <button type="button" data-testid="caption-import-confirm" className="ts-popover-action ts-popover-primary" disabled={applied ? false : analysis === null || pending} onClick={confirm}>
            {applied ? 'Done' : 'Import'}
          </button>
        </div>
      </div>
    </div>
  )
}
