# Zipscribe user guide

Three journeys cover the core of the app: **intake → transcribe**,
**translate**, and **style → export**. Every control named below was verified
against the rendered app — the CI doc-lint leg parses the machine-readable
controls block at the bottom and fails the moment a documented control
vanishes or its name drifts, so the guide cannot rot into fiction.

Controls appear on screen under their visible label; the parenthesised
data-testid token is the stable hook the doc-lint leg and test scripts use to
find them.

## Journey 1 — Intake → transcribe

1. Open the app. The first-run screen is the drop zone
   (`data-testid="drop-zone"`) — “Drop a video or audio file to begin”.
2. Bring media in one of three ways:
   - drag a video or audio file onto the drop zone,
   - press **Choose file…** (`data-testid="media-intake-button"`) and pick
     media from your device (caption files may come along — they import as
     the source track),
   - or press **Try a sample clip** (`data-testid="sample-clip-button"`) to
     load the bundled sample.
3. The project opens on the **Subtitles** tab (`data-testid="tab-subtitles"`).
   The transcript pane is empty and honest about it: “No transcript yet —
   open Transcribe”. Press **Open Transcribe**
   (`data-testid="transcript-open-transcribe"`) — or the header’s
   **Transcribe** button (`data-testid="transcribe-button"`) — to open the
   Transcribe popover (`data-testid="transcribe-popover"`).
4. In the popover, choose the spoken language from the language select
   (`data-testid="transcribe-language-select"`; **Auto-detect** is the
   default — the engine reports what it heard). Pick a model, optionally
   tick **Diarize speakers (beta)**, then press **Start**
   (`data-testid="transcribe-start-button"`).
5. Transcript rows stream in as the run proceeds. If the media has no
   speech, the pane says “No speech detected” — that is the honest
   zero-speech state, not a failure.
6. The **Media** tab (`data-testid="tab-media"`) shows the loaded asset
   (duration, container, codecs, sample rate) and is where caption files
   can be added later.

> Re-running: the header **Transcribe** button serves every project. A
> project whose last transcription produced no rows — or whose rows were
> removed afterwards — says so plainly: “This project has no transcript
> rows — … Run Transcribe again to build a new transcript.”

## Journey 2 — Translate

Translation runs on-device (Chrome or Edge on desktop) and needs a source
language first.

1. On the **Subtitles** tab, find the **Languages** section. With no source
   language yet it says “Transcribe or set a source language to enable
   translation.” and offers **Open Transcribe**
   (`data-testid="languages-open-transcribe"`) — press it to jump straight
   to the Transcribe popover, where the spoken language is chosen (journey
   1, step 4).
2. Once a source language exists — detected when transcription ran, or set
   explicitly — the section lists the project’s tracks and shows the source
   beside **Source** (`data-testid="languages-source"`).
3. Press **Add language** (`data-testid="languages-add"`). The picker lists
   the target languages with a readiness badge — **Ready**, **Download**
   (the language pack downloads on first use) or **Unavailable**.
4. Choose a target: **Add** starts the run, **Download & translate**
   downloads the pack first. The track fills in row by row; the status
   column shows Downloading… / Translating… / Complete.
5. Press ⌘⇧L to cycle the transcript between source, translation and
   side-by-side views once a track is complete.

## Journey 3 — Style → export

Styling shapes how captions look; export delivers them. **Export** stays
disabled until the project has transcript rows — finish journey 1 (or
import captions) first.

1. Open the **Style** tab (`data-testid="tab-style"`). The style panel opens
   with the preset library — **Karaoke** (`data-testid="preset-karaoke"`),
   **Broadcast box** (`data-testid="preset-broadcast-box"`),
   **Bold lowercase** (`data-testid="preset-bold-lower"`) and
   **Minimal** (`data-testid="preset-minimal"`). A preset applies in one
   click and the applied one is marked.
2. Fine-tune below the gallery — Font, Weight, Case, Position, Alignment,
   Max lines, Highlight, Aspect and the colour pickers — every control
   commits as a single undo step. The contrast guard reports the caption
   contrast ratio and warns when it falls below WCAG AA.
3. Press **Export** (`data-testid="export-button"`) in the header. The
   export dialog opens with the sidecar formats, tracks and speaker-label
   options; confirm and the file saves through the browser’s save dialog.
   The progress row reports percent and elapsed/total seconds while the
   export runs.

## Controls (machine-readable contract)

One entry per line, `testid|accessible-name` (the name optional — asserted
when present). The CI doc-lint leg parses this block, walks the app through
every state the journeys traverse, and checks each entry against the live
DOM. Edit the prose and this block together — an unlisted data-testid token
in prose, or an entry that no longer exists, fails the leg.

```controls
drop-zone|Drop a video or audio file to begin
media-intake-button|Choose file…
sample-clip-button|Try a sample clip
transcribe-button|Transcribe
transcript-open-transcribe|Open Transcribe
transcribe-popover
transcribe-language-select|Auto-detect
transcribe-start-button|Start
tab-subtitles|Subtitles
tab-media|Media
tab-style|Style
languages-open-transcribe|Open Transcribe
languages-add|Add language
languages-source|Source
preset-karaoke|Karaoke
preset-broadcast-box|Broadcast box
preset-bold-lower|Bold lowercase
preset-minimal|Minimal
export-button|Export
```
