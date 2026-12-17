/* Run after npm run build. Requires Playwright, Chrome, and FFmpeg on PATH. */
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const dist = path.join(root, 'dist');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jconvert-auto-'));
const headers = require(path.join(root, 'vercel.json')).headers;
let forceDecoderFailure = false;
const server = createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const filename = path.resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname));
  if (!filename.startsWith(dist + path.sep)) { res.writeHead(403).end(); return; }
  if (!fs.existsSync(filename)) { res.writeHead(404).end(); return; }
  for (const group of headers) if (new RegExp('^' + group.source + '$').test(pathname)) {
    for (const h of group.headers) res.setHeader(h.key, h.value);
  }
  res.setHeader('Content-Type', ({'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.svg':'image/svg+xml','.ttf':'font/ttf'})[path.extname(filename)] || 'application/octet-stream');
  if (forceDecoderFailure && /\/assets\/processor-.*\.js$/.test(pathname)) {
    res.end('if(typeof AudioDecoder!=="undefined")AudioDecoder.isConfigSupported=async config=>({supported:false,config});\n' + fs.readFileSync(filename,'utf8'));
  } else fs.createReadStream(filename).pipe(res);
});
function fixture(name, codec, extra=[]) {
  const file=path.join(folder,name);
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=1','-ar','48000','-ac','1','-c:a',codec,...extra,file],{stdio:'pipe'});
  return file;
}
function verifyAudio(file) {
  const pcm=execFileSync('ffmpeg',['-v','error','-i',file,'-f','s16le','-ar','16000','-ac','1','pipe:1'],{maxBuffer:10*1024*1024});
  assert.ok(pcm.length>25000 && pcm.length<45000, `unexpected decoded length ${pcm.length}`);
  let peak=0; for(let i=0;i<pcm.length;i+=2)peak=Math.max(peak,Math.abs(pcm.readInt16LE(i)));
  assert.ok(peak>500, 'output must contain audible samples');
}
async function ready(page) {
  await page.locator('#start-button:not([disabled]),#error-panel:not([hidden])').first().waitFor({timeout:90000});
  assert.equal(await page.locator('#error-panel').isVisible(),false,await page.locator('#error-panel').textContent());
}
async function convert(page, source, target, workspace='audio') {
  await page.locator(`[data-mode="${workspace}"]`).click();
  await page.locator('#file-input').setInputFiles(source);
  await ready(page);
  await page.locator('#output-format').selectOption(target);
  await page.locator('#start-button').click();
  await page.locator('#result-panel:not([hidden]),#error-panel:not([hidden])').first().waitFor({timeout:90000});
  assert.equal(await page.locator('#error-panel').isVisible(),false,await page.locator('#error-panel').textContent());
}
(async()=>{
  let browser;
  try {
    await new Promise(resolve=>server.listen(4187,'127.0.0.1',resolve));
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true});
    const context=await browser.newContext({acceptDownloads:true,viewport:{width:1440,height:1000}});
    await context.addInitScript(()=>{window.showSaveFilePicker=undefined;});
    const page=await context.newPage();
    const errors=[],requests=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',req=>requests.push([req.method(),req.url()]));
    await page.route('**/_vercel/insights/script.js',route=>route.fulfill({contentType:'text/javascript',body:''}));
    await page.goto('http://127.0.0.1:4187');
    assert.equal(await page.locator('#convert-form select').count(),1);
    assert.equal(await page.locator('#convert-form input').count(),0);
    await page.screenshot({path:path.join(root,'tests/desktop.png'),fullPage:true});
    const opus=fixture('voice.opus','libopus');
    const sources=[opus,fixture('recording.wav','pcm_s16le'),fixture('music.mp3','libmp3lame'),fixture('music.flac','flac'),fixture('voice.oga','libvorbis'),fixture('voice.m4a','aac'),fixture('voice.aac','aac'),fixture('recording.aiff','pcm_s16be'),fixture('recording.wma','wmav2'),fixture('recording.caf','pcm_s16le'),fixture('recording.mp2','mp2'),fixture('recording.ac3','ac3'),fixture('phone.3gp','aac')];
    for(const name of ['WhatsApp Audio','voice.bin','voice.dat']){const file=path.join(folder,name);fs.copyFileSync(opus,file);sources.push(file);}
    for(const source of sources) {
      const target=source.endsWith('.mp3')?'wav':'mp3';
      await convert(page,source,target);
      const downloadPromise=page.waitForEvent('download');await page.locator('#download-link').click();
      const download=await downloadPromise;const output=path.join(folder,'output-'+path.basename(source)+'.'+target);await download.saveAs(output);
      verifyAudio(output); console.log('PASS',path.basename(source),'->',target);
    }
    // Force the native path to fail, then verify the fallback for every audio output.
    forceDecoderFailure=true;
    for(const target of ['mp3','wav','m4a','ogg']) {
      await convert(page,opus,target);
      assert.match(await page.locator('#result-description').textContent(),/supports outputs up to 256 MiB/);
      const downloaded=page.waitForEvent('download');await page.locator('#download-link').click();
      const output=path.join(folder,'fallback.'+target);await (await downloaded).saveAs(output);verifyAudio(output);
      console.log('PASS automatic fallback ->',target);
    }
    forceDecoderFailure=false;
    for(const [ext,video,audio] of [['mp4','libx264','aac'],['webm','libvpx','libopus'],['mkv','libx264','aac'],['avi','mpeg4','mp3'],['flv','flv','mp3'],['wmv','wmv2','wmav2'],['ts','mpeg2video','mp2']]) {
      const source=path.join(folder,'clip.'+ext);
      execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=64x64:d=1','-f','lavfi','-i','sine=frequency=440:duration=1','-c:v',video,'-c:a',audio,'-ar',audio==='libopus'?'48000':'44100','-shortest',source],{stdio:'pipe'});
      await convert(page,source,'mp3');
      const downloaded=page.waitForEvent('download');await page.locator('#download-link').click();
      const output=path.join(folder,ext+'-extracted.mp3');await (await downloaded).saveAs(output);verifyAudio(output);
      console.log('PASS',ext,'video -> mp3');
    }
    // Existing non-media workflows still produce usable files.
    const text=path.join(folder,'note.txt');fs.writeFileSync(text,'A simple document.');
    for(const target of ['pdf','docx']) {await convert(page,text,target,'documents');assert.ok(await page.locator('#download-link').getAttribute('href'));console.log('PASS TXT ->',target);}
    const picture=path.join(folder,'image.png');execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=c=blue:s=64x64','-frames:v','1',picture]);
    for(const target of ['jpg','webp','pdf']){await convert(page,picture,target,'images');console.log('PASS PNG ->',target);}
    const broken=path.join(folder,'broken.opus');fs.writeFileSync(broken,'this is not audio');
    await page.locator('[data-mode="audio"]').click();await page.locator('#file-input').setInputFiles(broken);
    await page.locator('#error-panel:not([hidden])').waitFor({timeout:90000});assert.ok(await page.locator('#start-button').isDisabled());
    await convert(page,opus,'wav');console.log('PASS damaged-file error and recovery');
    for(const width of [320,390,640,768,1024,1440]) {
      await page.setViewportSize({width,height:900});
      for(const mode of ['documents','audio','images','transcribe']) {
        await page.locator(`[data-mode="${mode}"]`).click();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${mode} overflow at ${width}`);
      }
    }
    await page.setViewportSize({width:390,height:844});await page.locator('[data-mode="audio"]').click();
    await page.screenshot({path:path.join(root,'tests/mobile.png'),fullPage:true});
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await page.locator('#start-button').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
    await page.locator('#formats-open').click();await page.keyboard.press('Escape');assert.equal(await page.locator('#formats-dialog').isVisible(),false);
    assert.deepEqual(errors,[]);
    assert.ok(requests.every(([method,url])=>method==='GET' && /^(http:\/\/127\.0\.0\.1:4187\/|blob:|data:)/.test(url)),JSON.stringify(requests.filter(([method])=>method!=='GET')));
    console.log('PASS responsive layout, reduced motion, dialogs, no uploads, no page errors');
    // Automatic direct saving must produce a clean file after fallback.
    const disk=await browser.newPage();
    await disk.route('**/_vercel/insights/script.js',route=>route.fulfill({body:''}));
    await disk.goto('http://127.0.0.1:4187');
    await disk.evaluate(async()=>{
      const root=await navigator.storage.getDirectory();window.testOutput=await root.getFileHandle('saved.wav',{create:true});
      const writable=await testOutput.createWritable();await writable.write(new Uint8Array(500000));await writable.close();
      window.showSaveFilePicker=async()=>testOutput;
    });
    forceDecoderFailure=true;await convert(disk,opus,'wav');
    assert.match(await disk.locator('#result-title').textContent(),/Saved/);
    const bytes=await disk.evaluate(async()=>Array.from(new Uint8Array(await (await testOutput.getFile()).arrayBuffer())));
    const saved=path.join(folder,'direct.wav');fs.writeFileSync(saved,Buffer.from(bytes));verifyAudio(saved);
    assert.ok(bytes.length<500000);console.log('PASS automatic fallback with direct disk saving');
    await disk.evaluate(async()=>{const w=await testOutput.createWritable();await w.write('previous file');await w.close();});
    await disk.locator('#start-button').click();await disk.locator('#cancel-button').click();
    await disk.locator('#start-button:not([disabled])').waitFor();
    assert.equal(await disk.evaluate(async()=>await (await testOutput.getFile()).text()),'previous file');
    console.log('PASS cancellation preserves the existing destination');
  } finally {
    await browser?.close();server.close();
    assert.ok(path.resolve(folder).startsWith(path.resolve(os.tmpdir())+path.sep+'jconvert-auto-'));
    fs.rmSync(folder,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
