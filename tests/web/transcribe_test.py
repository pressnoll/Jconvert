import os
import functools,http.server,json,pathlib,threading,time,sys,os
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(__file__).resolve().parents[2]
from server_headers import headers_for
class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,'.mjs':'text/javascript','.wasm':'application/wasm'}
    def end_headers(self):
        self.send_header("Cache-Control","no-store")
        for key,value in headers_for(self.path):self.send_header(key,value)
        super().end_headers()
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',4174),functools.partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
    browser=p.chromium.launch_persistent_context(str(ROOT/'tests/browser-profile'),executable_path=os.environ.get('CHROME_PATH',r'C:\Program Files\Google\Chrome\Application\chrome.exe'),headless=True,accept_downloads=True)
    page=browser.new_page()
    cdp=browser.new_cdp_session(page)
    cdp.send('Network.enable')
    cdp.send('Network.setCacheDisabled',{'cacheDisabled':True})
    page.on('worker',lambda w:print('WORKER',w.url,flush=True))
    requests=[]
    page.on('request',lambda r:requests.append((r.method,r.url)))
    page.on('console',lambda m:print(m.type,m.text[:700],flush=True) if m.type=='error' else None)
    page.on('pageerror',lambda e:print('PAGE_ERROR',str(e),flush=True))
    page.route('**/_vercel/insights/script.js',lambda route:route.fulfill(content_type='application/javascript',body=''))
    page.goto('http://127.0.0.1:4174/?build='+str(time.time()))
    page.locator('[data-mode="transcribe"]').click()
    page.locator('#file-input').set_input_files(str(ROOT/'tests/fixtures/speech.wav'))
    page.locator('#start-button:not([disabled]),#error-panel:not([hidden])').first.wait_for(state='visible',timeout=90000)
    if page.locator('#error-panel').is_visible():raise AssertionError(page.locator('#error-panel').inner_text())
    page.locator('#language').select_option('english')
    page.locator('#cache-model').check()
    page.locator('#start-button').click()
    started=time.monotonic();last=''
    while time.monotonic()-started<600:
        page.wait_for_timeout(1000)
        status=page.locator('#status-title').inner_text()
        if status!=last:print('STATUS',status,flush=True);last=status
        if page.locator('#error-panel').is_visible():raise AssertionError(page.locator('#error-panel').inner_text())
        if page.locator('#status-panel').is_hidden():break
    else:raise AssertionError('Transcription timed out after 10 minutes')
    text=page.locator('#transcript').input_value()
    assert len(text.strip())>20,text
    print('TRANSCRIPT',text,flush=True)
    assert all(method=='GET' for method,url in requests),requests
    for ext in ['txt','docx','pdf']:
        page.locator('[data-export="'+ext+'"]').click()
        page.locator('#download-link:not([hidden]),#error-panel:not([hidden])').first.wait_for(state='visible',timeout=90000)
        if page.locator('#error-panel').is_visible():raise AssertionError(page.locator('#error-panel').inner_text())
        page.locator('#status-panel').wait_for(state='hidden',timeout=90000)
        with page.expect_download() as event:page.locator('#download-link').click()
        event.value.save_as(str(ROOT/'tests'/('transcript.'+ext)))
        print('PASS transcript export',ext,flush=True)
    print('PASS real browser speech inference and exports; GET-only network',flush=True)
    browser.close()
server.shutdown()
