import functools,http.server,pathlib,threading,json,sys,os,tempfile
from playwright.sync_api import sync_playwright
ROOT=pathlib.Path(os.environ.get('JAICONVERT_ROOT',str(pathlib.Path(__file__).resolve().parents[2])))
OUT=pathlib.Path(tempfile.gettempdir())/'jconvert-mobile-fix';OUT.mkdir(exist_ok=True)
from server_headers import headers_for
class Handler(http.server.SimpleHTTPRequestHandler):
 def end_headers(self):
  for key,value in headers_for(self.path):self.send_header(key,value)
  super().end_headers()
 def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',4181),functools.partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROME_PATH',r'C:\Program Files\Google\Chrome\Application\chrome.exe'),headless=True)
 page=browser.new_page(is_mobile=True,has_touch=True,device_scale_factor=1)
 page.route('**/_vercel/insights/script.js',lambda r:r.fulfill(content_type='application/javascript',body=''))
 if '--fixed' in sys.argv:page.route('**/*.css',lambda route:route.fulfill(path=str(OUT/'styles.css'),content_type='text/css'))
 problems=[]
 for width in [320,360,375,390,430,580,600,768,1024,1440]:
  print('CHECK',width,flush=True)
  page.set_viewport_size({'width':width,'height':844});page.goto('http://127.0.0.1:4181')
  for mode in ['documents','audio','images','transcribe']:
   page.locator('[data-mode="'+mode+'"]').click()
   page.evaluate('''() => {
    document.querySelector('#selected-file').hidden=false;
    document.querySelector('#file-name').textContent='Very_long_recording_name_'.repeat(15)+'.mp4';
    document.querySelector('#file-type').textContent='MP4';
    document.querySelector('#output-format').replaceChildren(new Option('Word document with a very long format description','docx'));
    document.querySelector('#result-panel').hidden=false;
    document.querySelector('#result-description').textContent='very_long_converted_filename_'.repeat(15)+'.mp3';
    document.querySelector('#transcript-area').hidden=false;
    document.querySelector('#transcript').value='LongWord'.repeat(100);
    document.querySelector('#status-panel').hidden=false;
    document.querySelector('#status-title').textContent='Loading_speech_model_'.repeat(20);
    for(const tag of ['audio','video']){const media=document.createElement(tag);media.controls=true;document.querySelector('#preview').append(media);}
   }''')
   over=page.evaluate('''(width) => [...document.querySelectorAll('main *,aside *')].filter(el=>{const r=el.getBoundingClientRect();return r.width&&r.height&&(r.right>width+1||r.left< -1)&&getComputedStyle(el).position!=='fixed'}).map(el=>({tag:el.tagName,id:el.id,class:el.className,right:Math.round(el.getBoundingClientRect().right)}))''',width)
   assert page.evaluate('document.documentElement.scrollWidth')<=width+1, f'Page overflow at {width} in {mode}'
   if over:problems.append({'width':width,'mode':mode,'overflow':over[:8]})
   if '--fixed' in sys.argv and width in [320,390] and mode=='transcribe':page.screenshot(path=str(OUT/f'phone-{width}.png'),full_page=True)
  for dialog in ['formats','privacy']:
   page.locator('#formats-open' if dialog=='formats' else '#privacy-footer').dispatch_event('click')
   assert page.locator('#'+dialog+'-dialog').evaluate('(el)=>el.scrollWidth<=el.clientWidth+1'),dialog
   page.keyboard.press('Escape')
 print(json.dumps(problems,indent=2))
 browser.close()
server.shutdown()
if problems:sys.exit(1)
