# JaiConvert — browser edition

A static, single-file converter and local audio transcription workspace. The web app runs on the visitor's device. It has no processing API, user database, account system, or content-upload endpoint. Website traffic is measured with Vercel Web Analytics; file processing stays on the visitor's device.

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
| MP4, MOV, WebM, MKV, MP3, WAV, M4A, AAC, FLAC, OGG, OPUS | MP3, WAV, M4A, OGG; video inputs also offer MP4/WebM |
| JPG, PNG, WebP, AVIF, GIF, BMP | PNG, JPG, WebP, single-page PDF |
| PDF | TXT, text-only DOCX, selected page as PNG/JPG |
| DOCX | TXT, reflowed text PDF |
| TXT, Markdown, CSV, JSON | TXT, reflowed PDF, text DOCX |
| CSV | JSON array of records; values remain strings |
| JSON array of flat objects | CSV; nested values are rejected |
| Audio/video with speech | Editable transcript with TXT/DOCX/PDF export |

Identical input/output extensions are omitted from the menu. Codec support depends on the actual track and browser, not only its extension. Encrypted media, legacy DOC, spreadsheets, presentations, OCR, batch queues, subtitle export, and full-fidelity Office conversion are not included. PDF rendering can reject advanced filters/masks. Documents with no extractable text report an error. Animated images become still images. Images lose metadata/color profiles. Text conversion does not reconstruct page layout, images, tables, or formatting; Markdown is treated as source text. The embedded PDF font covers common Latin/Greek/Cyrillic text; unsupported characters cause an explicit error suggesting DOCX/TXT instead of silently dropping them.

## Large files and memory

There is no blanket media input-byte limit. Mediabunny reads a Blob in sections and applies backpressure while output chunks are written. Desktop browsers with the File System Access picker can save to disk without retaining the complete output in memory. The original destination is committed only after successful completion; cancelling aborts the writable stream. This does not promise unlimited files: container indexing, codecs, browser memory, free disk space, device thermals, and conversion time still matter.

- Browsers without direct disk access: 256 MiB output buffer, checked before allocation.
- Images: 512 MiB input, 64 megapixels, maximum 32,767 pixels per side. Dimensions are checked before decoding and after decoding.
- PDF/DOCX: 64 MiB input; other text: 32 MiB UTF-8 input.
- DOCX archives: 128 MiB expanded data, 4,000 entries. Declared oversized entries are rejected before inflation.
- PDFs: 1,000 pages. PDF/DOCX text export: 2 million characters.
- Image/document output: 256 MiB. These conversions use memory; direct disk selection does not turn them into streaming decoders.
- Large WAV output uses RF64; the destination editor must support it.
- Only the primary video/audio tracks are retained. Extra audio tracks and subtitles are omitted.

A synthetic 5 GiB sparse MP4 fixture verifies seeking past 4 GiB and real filesystem-stream output. It contains a short media track and a large padding box; it does not simulate hours of video or prove sustained multi-gigabyte encoding performance.

## Transcription and privacy

Transcription downloads quantized Whisper model assets from Hugging Face and runs inference locally using Transformers.js/ONNX Runtime. It processes decoded audio in 30-second windows with overlap instead of decoding the whole recording into memory. Overlap matching is heuristic; review repetitions, missing words, names, numbers, and punctuation. This is transcription, not speaker diarization. Long recordings may take longer than playback, especially on mobile.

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
