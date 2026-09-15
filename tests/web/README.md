# Browser verification

Install Python Playwright (`py -m pip install playwright`) and a current Chrome.
Set CHROME_PATH to its executable if the default Windows path does not match.
Run `npm ci`, `npm run build`, and `node scripts/make-fixtures.mjs` first.

Create synthetic fixtures with FFmpeg:

```sh
ffmpeg -f lavfi -i color=c=red:s=320x240:d=2 -f lavfi -i sine=frequency=440:duration=2 -c:v libx264 -c:a aac -shortest tests/fixtures/sample.mp4
ffmpeg -f lavfi -i color=c=blue:s=640x480 -frames:v 1 tests/fixtures/sample.png
```

For speech, put a short synthetic spoken WAV at tests/fixtures/speech.wav. The
speech test downloads public model assets, uses opt-in model caching in its
isolated test browser profile, performs real inference, and exports three files.
No recording is sent to a processing service.

- `py tests/web/browser_test.py`: 14 real conversions, downloads, mobile width,
  dialog keyboard handling, page errors, GET-only same-origin request checks.
- `py tests/web/transcribe_test.py`: actual speech model inference and exports;
  allows 10 minutes for first model download. Needs internet access.
- `py scripts/make-large-fixture.py` then `py tests/web/large_file_test.py`:
  Windows-only 5 GiB sparse input test, actual FileSystemWritableFileStream output
  through a test picker substitute, and cancellation preserving existing output.
  This validates large offsets, not long-duration/high-bitrate stress behavior.

Scripts serve only dist, use local ports 4173/4174/4175, and apply vercel.json
headers. Tests do not cover real native picker UI interaction, Safari/iOS, every
codec, every Office/PDF structure, or a deployed Vercel origin. Generated files
and test profiles are ignored by Git.

- `py tests/web/fidelity_test.py`: requires Pillow and python-docx in addition to
  Playwright and FFmpeg. Generates a styled two-page DOCX with table, image,
  header/footer, and MPEG media; converts all MPEG output choices, checks text
  retention and image/color presence, compares both pages through PDF -> Word
  page images -> PDF, and verifies editable-text mode and cancellation.
  Uses port 4185 and path-specific production security headers.

The local analytics endpoint is mocked in browser tests. Analytics ingestion is
not tested. Transcription quality still requires representative recordings and
language-specific evaluation; a successful short inference is only a smoke test.
