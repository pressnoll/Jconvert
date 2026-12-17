# JaiConvert — browser edition

A static, single-file converter and local audio transcription workspace. The web app runs on the visitor's device. It has no processing API, user database, account system, or content-upload endpoint. Website traffic is measured with Vercel Web Analytics; file processing stays on the visitor's device.

The interface separates Documents, Audio & video, Images, and Transcribe audio. Each workspace accepts its own file types, including when files are dropped onto the page.

Conversion now asks only for the output format. Audio uses balanced 192 kbps encoding, images retain their original dimensions at balanced quality, and PDF-to-Word defaults to editable reconstruction. PDF-to-image saves the first page. Speech uses the Base model with automatic language detection and no persistent model caching. Existing engine APIs retain their advanced parameters for regression testing.

Media inspection and conversion automatically try the local FFmpeg engine when the browser cannot read or process a file. Partial output is cleared before a conversion retry; storage failures, cancellation, and size limits are not retried. Additional inputs include OGA, AMR, AIFF, WMA, AVI, 3GP/3G2, M4V, FLV, WMV, TS/MTS/M2TS, VOB, AC3, and CAF. Common extensionless or generic `.bin`/`.dat` audio attachments are recognized from their headers. Actual codec support still depends on the bundled decoders; damaged or encrypted files are rejected.

Media automatically saves through the native file picker when available; otherwise it produces a download. Image and document conversions produce downloads. Quality and compatibility controls are no longer exposed. The interface retains its four workspaces with the original warm theme, a horizontally scrollable mobile navigation bar, responsive spacing, clearer buttons, and reduced-motion support.

WAV export retains the source sample rate and channel count and writes 16-bit PCM. The interface estimates output size when metadata is available, and conversion rejects known oversized buffered WAV outputs before encoding. Compatibility output always remains limited to 256 MiB, even with direct disk saving. The streaming browser path can save larger outputs directly to disk. Unknown durations remain subject to runtime output limits.

## Run locally

Use Node.js 22.12 or newer (Node 24 recommended). From this directory:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open the local URL Vite prints (normally http://127.0.0.1:5173). Do not open `web/index.html` directly; the app needs module bundling, workers, and a secure context. To inspect the production build:

```powershell
npm.cmd run build
npm.cmd run preview
```

## Publish on Vercel

Import this repository and leave **Root Directory** at the repository root (`.`). Use the Vite preset, `npm run build`, and output directory `dist`. `vercel.json` supplies the static build settings and security headers. No environment variables, Python service, database, storage bucket, or serverless function is required.

Only publish `dist`. This repository contains the browser edition; the older Python backend, local recordings, logs, and downloaded models are not included.

After a deployment, check a real file, a direct disk save, and one speech transcription on the published HTTPS origin. Local testing cannot verify Vercel's actual project configuration or a user's device.

## Conversions in this release

| Input | Output |
| --- | --- |
| MPEG, MPG, MPE, MP2, MP4, MOV, WebM, MKV, MP3, WAV, M4A, AAC, FLAC, OGG, OPUS, OGA, AMR, AIFF, WMA, AVI, 3GP/3G2, M4V, FLV, WMV, TS/MTS/M2TS, VOB, AC3, CAF | MP3, WAV, M4A, OGG; video inputs also offer MP4/WebM |
| JPG, PNG, WebP, AVIF, GIF, BMP | PNG, JPG, WebP, single-page PDF |
| PDF | Editable DOCX with basic formatting, TXT, first page as PNG/JPG |
| DOCX | TXT, PDF rendered with LibreOffice WASM |
| TXT, Markdown, CSV, JSON | TXT, reflowed PDF, text DOCX |
| CSV | JSON array of records; values remain strings |
| JSON array of flat objects | CSV; nested values are rejected |
| Audio/video with speech | Editable transcript with TXT/DOCX/PDF export |

Identical input/output extensions are omitted from the menu. Codec support depends on the actual track and browser, not only its extension. Encrypted media, legacy DOC, spreadsheets, presentations, OCR, batch queues, subtitle export, and guaranteed pixel-identical editable Office conversion are not included. PDF rendering can reject advanced filters/masks. Text extraction from scanned documents reports an error. The internal PDF-to-Word page-image engine works without OCR but is not exposed in the simplified interface. Animated images become still images. Images lose metadata/color profiles. Text conversion does not reconstruct page layout, images, tables, or formatting; Markdown is treated as source text. The embedded PDF font covers common Latin/Greek/Cyrillic text; unsupported characters cause an explicit error suggesting DOCX/TXT instead of silently dropping them.

## Large files and memory

There is no blanket media input-byte limit. Mediabunny reads a Blob in sections and applies backpressure while output chunks are written. Desktop browsers with the File System Access picker can save to disk without retaining the complete output in memory. The original destination is committed only after successful completion; cancelling aborts the writable stream. This does not promise unlimited files: container indexing, codecs, browser memory, free disk space, device thermals, and conversion time still matter.

- Browsers without direct disk access: 256 MiB output buffer, checked before allocation.
- MPEG/MPG/MPE/MP2 use a local FFmpeg compatibility engine. Input is mounted with WORKERFS and read in slices; output is limited to 256 MiB even with direct disk saving. A write guard rejects overflow before allocation and no truncated result is offered. OGG/WebM use Vorbis audio on this path.
- Other media can use the same engine through automatic codec fallback; the same output limit applies.
- Images: 512 MiB input, 64 megapixels, maximum 32,767 pixels per side. Dimensions are checked before decoding and after decoding.
- PDF/DOCX: 64 MiB input; other text: 32 MiB UTF-8 input.
- DOCX archives: 128 MiB expanded data, 4,000 entries. Declared oversized entries are rejected before inflation.
- PDFs: 1,000 pages. PDF/DOCX text export: 2 million characters.
- PDF-to-Word page-image mode: 144 DPI, maximum 22 inches per page side, 128 MiB total PNG payload, and the existing pixel limit per page. The result preserves appearance, not editable/searchable text or vector detail.
- Image/document output: 256 MiB. These conversions use memory; direct disk selection does not turn them into streaming decoders.
- Large WAV output uses RF64; the destination editor must support it.
- Only the primary video/audio tracks are retained. Extra audio tracks and subtitles are omitted.

A synthetic 5 GiB sparse MP4 fixture verifies seeking past 4 GiB and real filesystem-stream output. It contains a short media track and a large padding box; it does not simulate hours of video or prove sustained multi-gigabyte encoding performance.

## Transcription and privacy

Transcription defaults to Whisper Base; Tiny remains available for lighter devices. Selecting English uses dedicated English weights. Other languages and automatic detection use multilingual weights. Near-digital silence is skipped, but this is not a voice-activity detector.

Transcription downloads quantized Whisper model assets from Hugging Face and runs inference locally using Transformers.js/ONNX Runtime. It processes decoded audio in 30-second windows with overlap instead of decoding the whole recording into memory on the native media path. MPEG inputs first decode locally to a bounded 16 kHz mono WAV, then follow the same speech pipeline. Overlap matching is heuristic; review repetitions, missing words, names, numbers, and punctuation. This is transcription, not speaker diarization. Long recordings may take longer than playback, especially on mobile.

Model caching is opt-in. Only model assets go into the `transformers-cache` Cache API store; recordings/transcripts are not persisted by the app. The privacy dialog clears that model cache. Downloaded files remain wherever the user saves them. Session data is discarded on refresh/close or when the user replaces it. Cached models do not guarantee offline availability of all app assets.

The web host and model providers receive ordinary network connection metadata such as IP addresses and may log requests. Local processing is not anonymous browsing. The UI discloses this distinction. No remote conversion fallback exists. A model download failure results in an error, never an upload of the recording.

## Development and verification

```powershell
npm.cmd test
npm.cmd run build
npm.cmd audit
```

Core tests cover format boundaries, seekable output writes, CSV parsing and spreadsheet escaping, transcript overlap, and oversized image headers. Browser test scripts under `tests/web` run built assets with the same security headers as Vercel. They require Python + Playwright and Chrome (set `CHROME_PATH` if needed). Fixtures are synthetic.

```powershell
node scripts/make-fixtures.mjs
# FFmpeg creates the media/image fixtures; see tests/web/README.md.
py tests/web/browser_test.py
py tests/web/transcribe_test.py
# Optional Windows sparse-file check:
py scripts/make-large-fixture.py
py tests/web/large_file_test.py
```

`predev` / `prebuild` copy required ONNX/PDF assets and upstream notices from pinned npm dependencies into `web/public`. Keep the lockfile checked in. The `sharp` and `adm-zip` overrides fix audited transitive packages used by the dependency's Node distribution; the browser uses its web build.

See `web/public/third-party-notices.txt` for the processing libraries and font attribution.

## Website analytics

The frontend initializes `@vercel/analytics` once through its vanilla JavaScript `inject()` API. This records website traffic, not successful file conversions. No custom events containing filenames, file contents, transcripts, or processing errors are sent.

Enable Web Analytics for this project in the Vercel dashboard, then deploy. The production script and collection routes are provided by Vercel under the site's origin, which is already allowed by the content security policy. A plain local static server does not provide those routes, so a missing analytics script there is expected; actual collection must be checked on the deployed site. Development mode uses the SDK's debug script.

The privacy dialog discloses analytics separately from local file processing. Basic analytics can include page URLs, referrers, browser/device information, and connection metadata. Do not put file contents or other private information into URLs or custom analytics events.

Setup reference: https://vercel.com/docs/analytics/quickstart

## Document appearance and local engines

Word-to-PDF uses `@matbee/libreoffice-converter` 2.7.2, preserving supported typography, tables, images, headers/footers, and pagination instead of extracting plain text. Missing fonts, unsupported Word features, fields, and differences between Word and LibreOffice can still alter the result. Review the output; this is not a guarantee of identical rendering for every document. No lossy text-only fallback is silently used.

PDF-to-Word now defaults to editable reconstruction, built from the existing PDF.js and DOCX libraries. No paid SDK, processing service, new account, or upload is involved. Text-based PDFs become native Word runs and flowing paragraphs with approximate font families, sizes, bold/italic styles, and text colors. Simple closed ruled grids become editable tables with basic cell fills and minimum row heights. Embedded pictures become separate images; straightforward two-column bands become borderless Word tables to retain their relative placement and reading order. Page dimensions and orientation are retained in Word sections. List markers and headers/footers remain editable body text, not automatically numbered lists or repeating Word headers/footers.

This is heuristic reconstruction, not a general PDF layout engine. Missing fonts, ambiguous paragraph boundaries, complex columns, merged/borderless tables, hyperlinks, vector drawings, floating elements, backgrounds, and unusual text encodings can change or lose structure/appearance. Line wrapping and page counts can change in Word. Scanned pages without text, full-page image backgrounds, rotated/vertical text, and right-to-left text are rejected in editable mode with an explanation; OCR is not included. Plain text remains available through TXT output. The engine retains non-editable page-image export internally for regression checks. Empty pages are retained.

The reconstruction adapter targets pinned PDF.js 6.3.289 operator formats. Upgrade it only alongside real-PDF regression checks. Limits include 20,000 text items, 200,000 operations, 100,000 path coordinates, 5,000 line segments, and 200 images per page, plus the existing document/text/image budgets. Unsupported complex content must not be interpreted as universally lossless conversion.

Run `node scripts/make-editable-fixtures.mjs`, `npm run build`, and `py tests/web/editable_word_test.py` for real browser conversion checks. They inspect DOCX paragraphs, run formatting, editable table cells, shading, embedded image pixels, two-column containers, page geometry, rejection of unsupported layouts, and GET-only file processing. These tests establish structural editability on synthetic fixtures, not pixel-identical rendering in Microsoft Word.

The office engine downloads about 236 MiB on first use and requires substantial memory and cross-origin isolation. Vite dev/preview and Vercel send COOP/COEP headers. A plain static server without these headers cannot run the office engine. Its classic workers alone receive a CSP allowing generated JavaScript; the app retains its stricter policy. The office worker cannot contact external origins. Each job terminates its worker and releases document state; conversion has a three-minute timeout and remains cancellable.

Known release blocker from final browser checks: repeated Word-to-PDF jobs can intermittently time out during engine initialization. A styled document and the full-page-image fixture each converted successfully in isolated checks, but the full fidelity sequence did not complete reliably. Word-to-PDF should not yet be treated as release-verified. Timeout errors now include the last reported engine stage to aid diagnosis.

`prepare-assets.mjs` copies pinned runtime assets from npm during the build. It patches the office JavaScript initialization to prestart twelve workers and constrain office parallelism; four workers deadlocked during image export in testing. The expected upstream hooks are checked before patching. Large engine assets are ignored by Git. Deploy via the connected Git repository so Vercel installs and builds them; do not commit the WASM binaries.

Run `py tests/web/fidelity_test.py` with Python Playwright, Pillow, python-docx, Chrome, and FFmpeg installed. It generates synthetic styled documents and MPEG media, checks actual downloads, compares rendered PDF round trips, tests cancellation, and checks that file contents are not uploaded. These tests do not establish universal Word compatibility or mobile memory capacity.
