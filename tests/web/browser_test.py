import os
import functools, http.server, json, pathlib, threading, time, sys
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[2]
from server_headers import headers_for
class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.mjs':'text/javascript','.wasm':'application/wasm'}
    def end_headers(self):
        for key,value in headers_for(self.path):self.send_header(key,value)
        super().end_headers()
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',4173),functools.partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROME_PATH',r'C:\Program Files\Google\Chrome\Application\chrome.exe'),headless=True,args=['--disable-dev-shm-usage'])
    page=browser.new_page(viewport={'width':1440,'height':1100},accept_downloads=True)
    errors=[];requests=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.on('console',lambda m:print('CONSOLE',m.type,m.text[:500],flush=True) if m.type=='error' else None)
    page.on('request',lambda r:requests.append((r.method,r.url)))
    page.route('**/_vercel/insights/script.js',lambda route:route.fulfill(content_type='application/javascript',body=''))
    page.add_init_script("window.showSaveFilePicker = undefined;")
    page.goto('http://127.0.0.1:4173')
    page.screenshot(path=str(ROOT/'tests/desktop.png'),full_page=True)
    def convert(source,target):
        workspace='audio' if pathlib.Path(source).suffix in ['.mp4','.mp3','.wav'] else 'images' if pathlib.Path(source).suffix=='.png' else 'documents'
        page.locator('[data-mode="'+workspace+'"]').click()
        page.locator('#file-input').set_input_files(str(ROOT/'tests/fixtures'/source))
        page.locator('#start-button:not([disabled]), #error-panel:not([hidden])').first.wait_for(state='visible',timeout=90000)
        if page.locator('#error-panel').is_visible():raise AssertionError('INSPECT '+source+': '+page.locator('#error-panel').inner_text())
        page.locator('#output-format').select_option(target)
        page.locator('#start-button').click()
        # Let the office engine's own three-minute timeout surface its error.
        page.locator('#download-link:not([hidden]), #error-panel:not([hidden])').first.wait_for(state='visible',timeout=240000 if source.endswith('.docx') and target=='pdf' else 120000)
        if page.locator('#error-panel').is_visible():raise AssertionError(source+' -> '+target+': '+page.locator('#error-panel').inner_text())
        with page.expect_download() as event:page.locator('#download-link').click()
        download=event.value;destination=ROOT/'tests'/('converted-'+source+'.'+target);download.save_as(str(destination))
        assert destination.stat().st_size>0
        print('PASS',source,'->',target,destination.stat().st_size,flush=True)
    failures=[]
    for source,target in [('sample.mp4','mp3'),('speech.wav','mp3'),('sample.mp4','wav'),('sample.mp4','webm'),('sample.png','jpg'),('sample.png','webp'),('sample.png','pdf'),('sample.txt','pdf'),('sample.txt','docx'),('sample.docx','txt'),('sample.docx','pdf'),('sample.pdf','txt'),('sample.pdf','png'),('sample.csv','json'),('sample.json','csv')]:
        try:convert(source,target)
        except Exception as e:
            failures.append(source+' -> '+target+': '+str(e));print('FAIL',source,'->',target,e,flush=True)
            if page.locator('#cancel-button').is_visible() and page.locator('#cancel-button').is_enabled():
                page.locator('#cancel-button').click()
                page.locator('#start-button:not([disabled])').wait_for(timeout=20000)
    # Mobile keyboard/dialog/layout check.
    page.set_viewport_size({'width':390,'height':844});page.locator('[data-mode="documents"]').click();page.screenshot(path=str(ROOT/'tests/mobile.png'),full_page=True)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.locator('#formats-open').click();assert page.locator('#formats-dialog').is_visible();page.keyboard.press('Escape');assert not page.locator('#formats-dialog').is_visible()
    assert all(method=='GET' and url.startswith(('http://127.0.0.1:4173/','blob:','data:')) for method,url in requests),requests
    print('PAGE ERRORS',errors,flush=True);print('FAILURES',json.dumps(failures),flush=True)
    browser.close()
server.shutdown()
if failures or errors:sys.exit(1)
