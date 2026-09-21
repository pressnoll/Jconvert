"""Verify real PDF -> DOCX semantics without depending on the office renderer."""
import functools,http.server,os,pathlib,threading,zipfile
from docx import Document
from docx.oxml.ns import qn
from PIL import Image
import io
from playwright.sync_api import sync_playwright
from server_headers import headers_for
ROOT=pathlib.Path(__file__).resolve().parents[2]
class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        for k,v in headers_for(self.path):self.send_header(k,v)
        super().end_headers()
    def log_message(self,*args):pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',4189),functools.partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROME_PATH',r'C:\Program Files\Google\Chrome\Application\chrome.exe'),headless=True)
        page=browser.new_page(accept_downloads=True);errors=[];requests=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.on('request',lambda r:requests.append((r.method,r.url)))
        page.route('**/_vercel/insights/script.js',lambda r:r.fulfill(content_type='application/javascript',body=''))
        # A second PDF producer exercises embedded fonts and filled-rectangle table
        # rules rather than only the jsPDF fixture's simple stroked paths.
        fixture_page=browser.new_page()
        fixture_page.set_content('''<html><style>@page{size:A4;margin:40pt}body{font:12pt Arial}h1{font-size:22pt;color:#185abd}table{border-collapse:collapse;width:400pt}td,th{border:1pt solid black;padding:6pt;text-align:left}</style><h1>Browser generated report</h1><p>A normal paragraph with <b>bold words</b> and <i>italic words</i>.</p><table><tr><th>Product</th><th>Quantity</th></tr><tr><td>Books</td><td>12</td></tr><tr><td>Pens</td><td>30</td></tr></table></html>''')
        fixture_page.pdf(path=str(ROOT/'tests/fixtures/browser-layout.pdf'),prefer_css_page_size=True,print_background=True)
        fixture_page.close()
        page.goto('http://127.0.0.1:4189')
        def convert(name):
            page.locator('[data-mode="documents"]').click()
            page.locator('#file-input').set_input_files(str(ROOT/'tests/fixtures'/name))
            page.locator('#start-button:not([disabled]),#error-panel:not([hidden])').first.wait_for(timeout=60000)
            assert not page.locator('#error-panel').is_visible(),page.locator('#error-panel').inner_text()
            assert page.locator('#output-format').input_value()=='docx'
            assert page.locator('#document-mode').input_value()=='editable'
            page.locator('#direct-disk').uncheck();page.locator('#start-button').click()
            page.locator('#download-link:not([hidden]),#error-panel:not([hidden])').first.wait_for(timeout=60000)
        convert('editable-layout.pdf')
        assert not page.locator('#error-panel').is_visible(),page.locator('#error-panel').inner_text()
        with page.expect_download() as event:page.locator('#download-link').click()
        result=ROOT/'tests/converted-editable-layout.docx';event.value.save_as(str(result))
        doc=Document(result)
        text='\n'.join(p.text for p in doc.paragraphs)
        print('PARAGRAPHS',repr(text),flush=True)
        assert 'This paragraph begins on the first line and should remain editable when it continues on the second line' in text
        assert '1. First numbered item' in text and '2. Second numbered item' in text
        assert len(doc.tables)==1,len(doc.tables)
        assert [[c.text for c in row.cells] for row in doc.tables[0].rows]==[['Item','Amount'],['Design work','1200'],['Testing','300']]
        shading=doc.tables[0].cell(0,0)._tc.tcPr.find(qn('w:shd')).get(qn('w:fill'))
        assert all(abs(int(shading[i:i+2],16)-expected)<=2 for i,expected in zip([0,2,4],[225,235,245]))
        runs=[r for p in doc.paragraphs for r in p.runs]
        title=next(r for r in runs if 'Editable project report' in r.text)
        print('TITLE STYLE',title.bold,title.font.size.pt,str(title.font.color.rgb),flush=True)
        assert title.bold and title.font.size.pt==22 and str(title.font.color.rgb)=='185ABD'
        assert any(r.italic and 'italic words' in r.text for r in runs)
        assert any('Red text' in r.text and str(r.font.color.rgb)=='FF0000' for r in runs)
        assert any('blue text' in r.text and str(r.font.color.rgb)=='0000FF' for r in runs)
        assert len(doc.inline_shapes)==1,len(doc.inline_shapes)
        with zipfile.ZipFile(result) as archive:
            names=[n for n in archive.namelist() if n.startswith('word/media/') and not n.endswith('/')]
            picture=Image.open(io.BytesIO(archive.read(names[0]))).convert('RGB')
            r,g,b=picture.getpixel((picture.width//2,picture.height//2));assert r>180 and g<60 and b<80
        assert len(doc.sections)==2 and doc.sections[1].page_width>doc.sections[1].page_height
        # A native table cell and paragraph can be edited with a normal DOCX library.
        doc.tables[0].cell(1,1).text='1500';title.text='Revised report'
        changed=ROOT/'tests/converted-edited-proof.docx';doc.save(changed)
        reread=Document(changed);assert reread.tables[0].cell(1,1).text=='1500'
        print('PASS editable text, styles, table cells, image, page geometry, and editing',flush=True)
        convert('two-columns.pdf')
        assert not page.locator('#error-panel').is_visible(),page.locator('#error-panel').inner_text()
        with page.expect_download() as event:page.locator('#download-link').click()
        column_result=ROOT/'tests/converted-columns.docx';event.value.save_as(str(column_result));columns=Document(column_result)
        assert len(columns.tables)==1
        assert 'Left column line 1' in columns.tables[0].cell(0,0).text
        assert 'Right column line 1' in columns.tables[0].cell(0,1).text
        assert 'Right column' not in columns.tables[0].cell(0,0).text
        print('PASS two-column layout and reading order',flush=True)
        convert('browser-layout.pdf')
        assert not page.locator('#error-panel').is_visible(),page.locator('#error-panel').inner_text()
        with page.expect_download() as event:page.locator('#download-link').click()
        chromium_result=ROOT/'tests/converted-browser-layout.docx';event.value.save_as(str(chromium_result));chromium_doc=Document(chromium_result)
        assert len(chromium_doc.tables)==1,len(chromium_doc.tables)
        assert chromium_doc.tables[0].cell(1,0).text=='Books'
        assert chromium_doc.tables[0].cell(2,1).text=='30'
        assert any(r.bold and 'bold words' in r.text for para in chromium_doc.paragraphs for r in para.runs)
        print('PASS Chromium PDF producer, embedded fonts, and filled table rules',flush=True)
        convert('image-only.pdf');assert 'may be scanned' in page.locator('#error-panel').inner_text();assert page.locator('#download-link').is_hidden()
        convert('rotated-text.pdf');assert 'rotated or vertical' in page.locator('#error-panel').inner_text();assert page.locator('#download-link').is_hidden()
        convert('scan-overlay.pdf');assert 'full-page image' in page.locator('#error-panel').inner_text();assert page.locator('#download-link').is_hidden()
        assert not errors,errors
        assert all(method=='GET' and url.startswith(('http://127.0.0.1:4189/','blob:','data:')) for method,url in requests),requests
        print('PASS scanned-page rejection and no uploads',flush=True)
        browser.close()
finally:server.shutdown()
