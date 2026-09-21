"""Real MP3 decoding, WAV validation, compatibility fallback, and workspace isolation."""
import array
import io
import functools
import http.server
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import wave
from playwright.sync_api import sync_playwright
from server_headers import headers_for

ROOT=Path(__file__).resolve().parents[2]
force_decoder_failure=False

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        for key,value in headers_for(self.path): self.send_header(key,value)
        super().end_headers()
    def log_message(self,*args): pass
    def do_GET(self):
        if force_decoder_failure and self.path.startswith('/assets/processor-') and self.path.endswith('.js'):
            source=(ROOT/'dist'/self.path.lstrip('/')).read_bytes()
            prefix=b'if(typeof AudioDecoder!=="undefined")AudioDecoder.isConfigSupported=async config=>({supported:false,config});\n'
            self.send_response(200)
            self.send_header('Content-Type','text/javascript')
            self.end_headers()
            self.wfile.write(prefix+source)
        else: super().do_GET()

server=http.server.ThreadingHTTPServer(('127.0.0.1',4187),functools.partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    with tempfile.TemporaryDirectory(prefix='jconvert-audio-') as folder, sync_playwright() as p:
        folder=Path(folder)
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_PATH',r'C:\Program Files\Google\Chrome\Application\chrome.exe'),headless=True)
        page=browser.new_page(accept_downloads=True)
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.route('**/_vercel/insights/script.js',lambda route:route.fulfill(content_type='application/javascript',body=''))
        page.goto('http://127.0.0.1:4187')
        for name,rate,channels,encoding in [('stereo-cbr',44100,2,['-b:a','192k']),('mono-vbr',22050,1,['-q:a','4'])]:
            source=folder/(name+'.mp3')
            subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','sine=frequency=440:duration=3','-ar',str(rate),'-ac',str(channels),*encoding,str(source)],check=True)
            for engine in ['auto','compatibility','forced-fallback','direct-disk']:
                force_decoder_failure=engine=='forced-fallback'
                page.locator('[data-mode="audio"]').click()
                page.locator('#file-input').set_input_files(str(source))
                page.locator('#start-button:not([disabled]),#error-panel:not([hidden])').first.wait_for(timeout=90000)
                assert not page.locator('#error-panel').is_visible(),page.locator('#error-panel').inner_text()
                page.locator('#output-format').select_option('wav')
                page.locator('#media-engine').select_option('compatibility' if engine=='compatibility' else 'auto')
                if engine=='direct-disk':
                    page.evaluate('''async () => {
                        const root=await navigator.storage.getDirectory();
                        window.testOutput=await root.getFileHandle('audio-test.wav',{create:true});
                        window.showSaveFilePicker=async()=>window.testOutput;
                    }''')
                    page.locator('#direct-disk').check()
                else: page.locator('#direct-disk').uncheck()
                page.locator('#start-button').click()
                page.locator('#result-panel:not([hidden]),#error-panel:not([hidden])').first.wait_for(timeout=90000)
                assert not page.locator('#error-panel').is_visible(),page.locator('#error-panel').inner_text()
                if engine=='direct-disk':
                    assert 'Saved to your device' in page.locator('#result-title').inner_text()
                    payload=page.evaluate('async()=>Array.from(new Uint8Array(await (await testOutput.getFile()).arrayBuffer()))')
                    wav_source=io.BytesIO(bytes(payload))
                else:
                    with page.expect_download() as download: page.locator('#download-link').click()
                    destination=folder/(name+'-'+engine+'.wav')
                    download.value.save_as(str(destination))
                    wav_source=str(destination)
                with wave.open(wav_source) as wav:
                    assert wav.getframerate()==rate
                    assert wav.getnchannels()==channels
                    assert wav.getsampwidth()==2
                    assert abs(wav.getnframes()/rate-3)<0.2
                    samples=array.array('h',wav.readframes(wav.getnframes()))
                    assert max(abs(value) for value in samples)>500
                if engine in ['compatibility','forced-fallback']: assert 'compatibility codecs' in page.locator('#result-description').inner_text()
                print('PASS',name,engine,rate,channels,flush=True)
        force_decoder_failure=False
        page.locator('[data-mode="documents"]').click()
        page.locator('#file-input').set_input_files(str(source))
        assert 'Choose a document' in page.locator('#error-panel').inner_text()
        assert page.locator('#start-button').is_disabled()
        page.locator('[data-mode="transcribe"]').click()
        assert page.locator('#transcription-settings').is_visible()
        assert not page.locator('#media-options').is_visible()
        assert page.locator('#model').input_value()=='base'
        assert not errors,errors
        browser.close()
finally:
    server.shutdown()
