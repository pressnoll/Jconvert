"""Real conversion regressions. Requires Playwright, Chrome, python-docx, Pillow, FFmpeg."""
import functools
import http.server
import os
from pathlib import Path
import subprocess
import threading
import zipfile
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.section import WD_SECTION_START, WD_ORIENT
from PIL import Image, ImageChops, ImageStat
from playwright.sync_api import sync_playwright
from engine_options import install_engine_options, set_engine_options
from server_headers import headers_for

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / 'tests/fixtures'
FIXTURES.mkdir(exist_ok=True)
image = Image.new('RGB', (200, 80), (210, 30, 50))
image.save(FIXTURES / 'layout-image.png')
doc = Document()
section = doc.sections[0]
section.page_width = Inches(8.5)
section.page_height = Inches(11)
section.header.paragraphs[0].text = 'Formatting fixture header'
section.footer.paragraphs[0].text = 'Formatting fixture footer'
title = doc.add_paragraph().add_run('Formatting survives conversion')
title.bold = True
title.font.size = Pt(20)
title.font.color.rgb = RGBColor(24, 90, 189)
paragraph = doc.add_paragraph()
paragraph.add_run('Bold words').bold = True
paragraph.add_run(' and ')
paragraph.add_run('italic words').italic = True
table = doc.add_table(rows=2, cols=2)
table.style = 'Table Grid'
for row, values in zip(table.rows, [('Item', 'Amount'), ('Design work', '1200')]):
    for cell, value in zip(row.cells, values):
        cell.text = value
doc.add_picture(str(FIXTURES / 'layout-image.png'), width=Inches(2))
landscape = doc.add_section(WD_SECTION_START.NEW_PAGE)
landscape.orientation = WD_ORIENT.LANDSCAPE
landscape.page_width = Inches(11)
landscape.page_height = Inches(8.5)
doc.add_paragraph('Second page content')
doc.save(FIXTURES / 'layout.docx')
subprocess.run(['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i',
                'testsrc=size=160x120:rate=25', '-f', 'lavfi', '-i',
                'sine=frequency=700:sample_rate=44100', '-t', '2', '-c:v', 'mpeg1video',
                '-c:a', 'mp2', '-f', 'mpeg', str(FIXTURES / 'sample.mpeg')], check=True)

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        for key, value in headers_for(self.path):
            self.send_header(key, value)
        super().end_headers()
    def copyfile(self, source, outputfile):
        try:
            super().copyfile(source, outputfile)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            pass  # Expected when the cancellation test closes a downloading worker.
    def log_message(self, *args):
        pass

server = http.server.ThreadingHTTPServer(('127.0.0.1', 4185), functools.partial(Handler, directory=str(ROOT / 'dist')))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH', r'C:\Program Files\Google\Chrome\Application\chrome.exe'), headless=True)
        try:
            page = browser.new_page(accept_downloads=True)
            errors, requests, console_messages = [], [], []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('console', lambda message: console_messages.append(message.text))
            page.on('request', lambda r: requests.append((r.method, r.url)))
            page.route('**/_vercel/insights/script.js', lambda r: r.fulfill(content_type='application/javascript', body=''))
            install_engine_options(page)
            page.add_init_script("window.showSaveFilePicker = undefined;")
            page.goto('http://127.0.0.1:4185')
            assert page.evaluate('crossOriginIsolated')
            def convert(source, target, destination, mode=None, pdf_page=1):
                workspace='audio' if Path(source).suffix=='.mpeg' else 'images' if Path(source).suffix=='.png' else 'documents'
                page.locator('[data-mode="'+workspace+'"]').click()
                page.locator('#file-input').set_input_files(str(ROOT / source))
                page.locator('#start-button:not([disabled]),#error-panel:not([hidden])').first.wait_for(timeout=90000)
                assert not page.locator('#error-panel').is_visible(), page.locator('#error-panel').inner_text()
                page.locator('#output-format').select_option(target)
                set_engine_options(page, documentMode=mode or 'editable', page=pdf_page)
                page.locator('#start-button').click()
                page.locator('#download-link:not([hidden]),#error-panel:not([hidden])').first.wait_for(timeout=240000)
                if page.locator('#error-panel').is_visible():
                    print('\n'.join(console_messages[-80:]), flush=True)
                assert not page.locator('#error-panel').is_visible(), page.locator('#error-panel').inner_text()
                with page.expect_download() as download:
                    page.locator('#download-link').click()
                download.value.save_as(str(ROOT / destination))
                print('PASS', source, '->', target, flush=True)
            for target in ['mp3', 'wav', 'm4a', 'ogg', 'mp4', 'webm']:
                convert('tests/fixtures/sample.mpeg', target, f'tests/converted-mpeg.{target}')
            convert('tests/fixtures/layout.docx', 'pdf', 'tests/converted-layout.pdf')
            convert('tests/converted-layout.pdf', 'txt', 'tests/converted-layout.txt')
            contents = (ROOT / 'tests/converted-layout.txt').read_text(encoding='utf-8')
            for expected in ['Formatting survives conversion', 'Design work', '1200', 'Second page content', 'Formatting fixture header', 'Formatting fixture footer']:
                assert expected in contents, expected
            convert('tests/converted-layout.pdf', 'docx', 'tests/converted-pages.docx', mode='appearance')
            with zipfile.ZipFile(ROOT / 'tests/converted-pages.docx') as z:
                assert len([n for n in z.namelist() if n.startswith('word/media/') and not n.endswith('/')]) == 2
            convert('tests/converted-pages.docx', 'pdf', 'tests/converted-roundtrip.pdf')
            for number in [1, 2]:
                convert('tests/converted-layout.pdf', 'png', f'tests/converted-before-{number}.png', pdf_page=number)
                convert('tests/converted-roundtrip.pdf', 'png', f'tests/converted-after-{number}.png', pdf_page=number)
                before = Image.open(ROOT / f'tests/converted-before-{number}.png').convert('RGB')
                after = Image.open(ROOT / f'tests/converted-after-{number}.png').convert('RGB')
                assert before.size == after.size, (before.size, after.size)
                difference = sum(ImageStat.Stat(ImageChops.difference(before, after)).mean) / 3 / 255
                assert difference < 0.025, difference
                print('PASS page', number, 'round-trip pixel difference', difference, flush=True)
                if number == 1:
                    pixels = list(before.get_flattened_data() if hasattr(before, 'get_flattened_data') else before.getdata())
                    assert sum(r > 160 and g < 70 and b < 90 for r, g, b in pixels) > 5000, 'Document image lost'
                    assert sum(b > 100 and b > 1.3 * r for r, g, b in pixels) > 1000, 'Heading color lost'
            convert('tests/converted-layout.pdf', 'docx', 'tests/converted-editable.docx', mode='text')
            with zipfile.ZipFile(ROOT / 'tests/converted-editable.docx') as z:
                assert b'Formatting survives conversion' in z.read('word/document.xml')
                assert not any(n.startswith('word/media/') and not n.endswith('/') for n in z.namelist())
            # A cancel during engine startup must leave no downloadable partial file.
            page.locator('[data-mode="documents"]').click()
            page.locator('#file-input').set_input_files(str(FIXTURES / 'layout.docx'))
            page.locator('#start-button:not([disabled])').wait_for(timeout=30000)
            page.locator('#output-format').select_option('pdf')
            page.locator('#start-button').click()
            page.locator('#cancel-button').click()
            assert page.locator('#download-link').is_hidden()
            assert page.locator('#start-button').is_enabled()
            assert not errors, errors
            assert all(method == 'GET' and url.startswith(('http://127.0.0.1:4185/', 'blob:', 'data:')) for method, url in requests), requests
            print('PASS cancel, no JavaScript errors, and no content uploads', flush=True)
        finally:
            browser.close()
finally:
    server.shutdown()
