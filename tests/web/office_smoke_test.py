"""Focused Word-to-PDF smoke test with worker diagnostics on failure."""
import functools
import http.server
import os
from pathlib import Path
import sys
import threading
from playwright.sync_api import sync_playwright
from server_headers import headers_for

ROOT = Path(__file__).resolve().parents[2]

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        for key, value in headers_for(self.path):
            self.send_header(key, value)
        super().end_headers()

    def log_message(self, *args):
        pass

server = http.server.ThreadingHTTPServer(('127.0.0.1', 4190), functools.partial(Handler, directory=str(ROOT / 'dist')))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME_PATH', r'C:\Program Files\Google\Chrome\Application\chrome.exe'), headless=True)
        try:
            page = browser.new_page()
            messages = []
            page.on('console', lambda message: messages.append(message.text))
            page.on('pageerror', lambda error: messages.append(str(error)))
            page.route('**/_vercel/insights/script.js', lambda route: route.fulfill(content_type='application/javascript', body=''))
            page.goto('http://127.0.0.1:4190')
            for source in sys.argv[1:] or ['tests/fixtures/layout.docx', 'tests/converted-pages.docx']:
                page.locator('#file-input').set_input_files(str(ROOT / source))
                page.locator('#start-button:not([disabled])').wait_for()
                page.locator('#output-format').select_option('pdf')
                page.locator('#direct-disk').uncheck()
                page.locator('#start-button').click()
                page.locator('#download-link:not([hidden]),#error-panel:not([hidden])').first.wait_for(timeout=240000)
                if page.locator('#error-panel').is_visible():
                    print('\n'.join(messages[-80:]), flush=True)
                    raise AssertionError(page.locator('#error-panel').inner_text())
                print('PASS', source, '-> pdf', flush=True)
        finally:
            browser.close()
finally:
    server.shutdown()
