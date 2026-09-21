import os
import functools,http.server,json,pathlib,threading,sys
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[2]
from server_headers import headers_for
class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.mjs':'text/javascript','.wasm':'application/wasm'}
    def end_headers(self):
        for key,value in headers_for(self.path):self.send_header(key,value)
        super().end_headers()
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',4175),functools.partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROME_PATH',r'C:\Program Files\Google\Chrome\Application\chrome.exe'),headless=True)
    page=browser.new_page();page.goto('http://127.0.0.1:4175')
    page.locator('[data-mode="audio"]').click()
    page.evaluate('''async () => {
      const root=await navigator.storage.getDirectory();
      window.testOutput=await root.getFileHandle('result.mp3',{create:true});
      window.showSaveFilePicker=async()=>window.testOutput;
    }''')
    page.locator('#file-input').set_input_files(str(ROOT/'tests/fixtures/large-sparse.mp4'))
    page.locator('#start-button:not([disabled]),#error-panel:not([hidden])').first.wait_for(state='visible',timeout=90000)
    if page.locator('#error-panel').is_visible():raise AssertionError(page.locator('#error-panel').inner_text())
    assert '5.0 GiB' in page.locator('#file-meta').inner_text()
    page.locator('#output-format').select_option('mp3');page.locator('#direct-disk').check();page.locator('#start-button').click()
    page.locator('#status-panel').wait_for(state='hidden',timeout=90000)
    if page.locator('#error-panel').is_visible():raise AssertionError(page.locator('#error-panel').inner_text())
    assert 'Saved to your device' in page.locator('#result-title').inner_text()
    size=page.evaluate('async () => (await testOutput.getFile()).size');assert size>10000
    print('PASS 5 GiB sparse MP4 input, random-access extraction, real filesystem stream:',size,'bytes',flush=True)
    # Cancel before any output commits: pre-existing destination survives.
    page.evaluate('''async () => {const w=await testOutput.createWritable();await w.write('existing content');await w.close();}''')
    page.locator('#start-button').click();page.locator('#cancel-button').click()
    page.locator('#start-button:not([disabled])').wait_for(state='visible',timeout=20000)
    assert page.evaluate('async () => await (await testOutput.getFile()).text()')=='existing content'
    print('PASS cancellation preserves an existing destination',flush=True)
    browser.close()
server.shutdown()
