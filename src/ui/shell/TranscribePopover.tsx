// Transcribe popover (unit-101 slice C) — knowledge/design.md § Transcribe
// popover. Language (DEFAULT: Auto-detect — the unit-304 #63 ruling: the
// sweep found a browser-language preselect made the honest auto-detect story
// untestable from the popover; the engine detects), model (size +
// offline-ready badge, `modelOptions` from the jobs slice = registry × model
// cache) and the diarize toggle; Start dispatches the exact job payload
// through `jobs.startTranscribe` (FR-2.0.6 injectable engine — the frozen
// suite asserts the recorded requests). An uncached model is selectable — the
// engine's `model:confirm-required` gate renders the download confirmation
// (FR-2.0.2: never a disabled Start). With captions on the project the
// popover offers Replace vs Align instead of silently overwriting (US-2.0.4).
// Rows render FRIENDLY labels and HUMAN language names (unit-304 #63 — never
// raw registry ids, revision hashes or bare ISO codes; the `src/ui/
// language-labels.ts` module owns the copy).
//
// SECURITY-03: everything rendered here is canned/derived (ids, sizes, codes,
// language tags) — no transcript or file-name strings, and nothing is logged.
import { useState } from 'react'
import type { ReactNode } from 'react'
import type { ModelId } from '../../engine/protocol'
import { isPhantomAsrRow } from '../../engine/model/asr-adapter-support'
import { defaultModelForTier } from '../../state/jobs'
import type { JobsState, JobsStore } from '../../state/jobs'
import { languageLabel, modelLabel } from '../language-labels'

// BCP-47 primary tags offered for multilingual ('*') models. The frozen
// contract carries only per-model language support; the concrete offering is
// the UI's (design.md "language" row). Specific-support models (e.g. en-only)
// list exactly their own tags.
const CURATED_LANGUAGES: readonly string[] = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'sv', 'tr', 'ru', 'ar', 'hi', 'id', 'vi', 'ja', 'ko', 'zh']

export interface TranscribePopoverProps {
  jobs: JobsStore
  jobsState: JobsState
  /** US-2.0.4: ≥ 1 caption block on the project → Replace vs Align, no plain Start. */
  hasCaptions: boolean
  /**
   * FR-204.4 (unit-204): when the offline fast-fail fired (OFFLINE_MODEL_
   * MISSING notice), the popover honestly offers the Offline models panel
   * instead of a Start that would only fail again. Absent (frozen mounts) →
   * the block never renders.
   */
  offlineSuggestion?: { open(): void }
}

export function TranscribePopover({ jobs, jobsState, hasCaptions, offlineSuggestion }: TranscribePopoverProps): ReactNode {
  const [selectedModel, setSelectedModel] = useState<ModelId | null>(null)
  const [language, setLanguage] = useState<string | null>(null)
  const [diarize, setDiarize] = useState(false)

  // unit-114 (CC-114.5, #50-A ruling): registry rows whose engine has no
  // ASR adapter behind the worker (asr.worker.ts builds the whisper loader
  // for EVERY id → 404 silent hang) are filtered HERE — the popover never
  // offers a doomed run. `MODEL_REGISTRY` stays the untouched single source
  // (the Offline models panel remains the sole cache/size surface).
  const options = jobsState.modelOptions.filter((option) => !isPhantomAsrRow(option.id, option.sizeLabel))
  const selected = options.find((option) => option.id === selectedModel) ?? null
  const supported = selected?.languages ?? ['*']
  const offered = supported.includes('*') ? CURATED_LANGUAGES : [...supported]
  // CC-304.5 (#63): Auto-detect is the DEFAULT — a supported browser language
  // must not preselect (the engine reports what it heard, the jobs slice
  // records it as job output). A selection the offered set no longer carries
  // (model switched, e.g. en-only) falls back to Auto-detect, honestly.
  const effectiveLanguage = language !== null && offered.includes(language) ? language : ''

  function resolveModel(): ModelId {
    return selected?.id ?? options.find((option) => option.offlineReady)?.id ?? options[0]?.id ?? defaultModelForTier(jobsState.capability?.tier)
  }

  const dispatch = (mode: 'replace' | 'align'): void => {
    jobs.startTranscribe({
      language: effectiveLanguage === '' ? null : effectiveLanguage,
      modelId: resolveModel(),
      diarize,
      mode,
    })
  }

  const pendingConfirm = jobsState.pendingConfirmDownload
  return (
    <div data-testid="transcribe-popover" role="dialog" aria-label="Transcribe options" className="ws-popover">
      <label className="ws-popover-row">
        <span className="ws-popover-label">Language</span>
        <select data-testid="transcribe-language-select" value={effectiveLanguage} onChange={(event) => setLanguage(event.target.value)}>
          <option value="">Auto-detect</option>
          {offered.map((code) => (
            <option key={code} value={code}>
              {languageLabel(code)}
            </option>
          ))}
        </select>
      </label>
      <div className="ws-popover-row">
        <span className="ws-popover-label">Model</span>
        <div role="group" aria-label="Model" className="ws-model-list">
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              data-testid="transcribe-model-option"
              data-model-id={option.id}
              aria-pressed={option.id === resolveModel()}
              className="ws-model-option"
              onClick={() => {
                setSelectedModel(option.id)
              }}
            >
              <span className="ws-model-name">{modelLabel(option.id)}</span>
              <span className="ws-model-size">{option.sizeLabel}</span>
              {option.offlineReady && (
                <span data-testid="offline-badge" className="ws-offline-badge">
                  Offline ready
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      <label className="ws-popover-row">
        <input
          type="checkbox"
          data-testid="diarize-toggle"
          checked={diarize}
          onChange={(event) => {
            setDiarize(event.target.checked)
          }}
        />
        <span>Diarize speakers (beta)</span>
      </label>
      {hasCaptions ? (
        <>
          <button
            type="button"
            data-testid="replace-captions-button"
            className="ws-button"
            onClick={() => {
              dispatch('replace')
            }}
          >
            Replace captions
          </button>
          <button
            type="button"
            data-testid="align-captions-button"
            className="ws-button ws-button-primary"
            onClick={() => {
              dispatch('align')
            }}
          >
            Align existing captions to audio
          </button>
        </>
      ) : (
        <button
          type="button"
          data-testid="transcribe-start-button"
          className="ws-button ws-button-primary"
          disabled={jobsState.running !== null}
          onClick={() => {
            dispatch('replace')
          }}
        >
          Start
        </button>
      )}
      {/* unit-114 (FR-114.3, #60 "worker boot failure → silent Start"): the
          popover carries the coded failure (worker/boot failures included)
          while the run is retryable — codes only, never content (SECURITY-03). */}
      {(jobsState.error !== null || jobsState.bootError != null) && (
        <span data-testid="popover-error" className="ws-popover-error">
          {jobsState.bootError ?? jobsState.error?.code}
        </span>
      )}
      {offlineSuggestion !== undefined && jobsState.notices.some((notice) => notice.code === 'OFFLINE_MODEL_MISSING') && (
        <div data-testid="popover-offline-suggestion" className="ws-popover-offline">
          <span className="ws-popover-offline-copy">You're offline and this model isn't downloaded — no transcription will start without it.</span>
          <button
            type="button"
            className="ws-button"
            onClick={() => {
              offlineSuggestion.open()
            }}
          >
            Make available offline
          </button>
        </div>
      )}
      {pendingConfirm !== null && (
        <div data-testid="model-download-confirm" role="alertdialog" aria-label="Model download confirmation" className="ws-confirm">
          <p className="ws-confirm-copy">
            {pendingConfirm.model} is not cached yet — {Math.round(pendingConfirm.bytes / 1_000_000)} MB downloads on first use.
          </p>
          <button
            type="button"
            data-testid="model-download-confirm-button"
            className="ws-button ws-button-primary"
            onClick={() => {
              jobs.confirmModelDownload(pendingConfirm.model)
            }}
          >
            Download and continue
          </button>
        </div>
      )}
    </div>
  )
}
