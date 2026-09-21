import './styles.css';
import { inject } from '@vercel/analytics';
import { category,extension,formats,groups,outputsFor,validateFile,formatBytes,outputName,prettyDuration,LIMITS } from './lib/formats.js';
import { BoundedOutput } from './lib/output.js';
import { estimateWavBytes } from './lib/audio-output.js';

inject();

const $=id=>document.getElementById(id);
const diskSupported=typeof window.showSaveFilePicker==='function'&&window.isSecureContext;
let mode='documents',file=null,info=null,worker=null,inspection=null,busy=false,inspecting=false,url=null,fileStream=null,memory=null,resultSize=0,startTime=0,lastWriteUI=0,exporting=false;
const createWorker=()=>new Worker(new URL('./workers/processor.js',import.meta.url),{type:'module'});
function showError(message){$('error-panel').textContent=message;$('error-panel').hidden=false;}
function clearError(){$('error-panel').hidden=true;$('error-panel').textContent='';}
function releaseResult(){if(url){URL.revokeObjectURL(url);url=null;}$('result-panel').hidden=true;$('download-link').hidden=true;$('download-link').removeAttribute('href');$('preview').replaceChildren();$('transcript').value='';$('transcript-area').hidden=true;}
function updateControls(){
  document.querySelectorAll('[data-mode]').forEach(button=>{button.disabled=busy;const active=button.dataset.mode===mode;button.classList.toggle('active',active);if(active)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');});
  $('file-input').disabled=busy;$('clear-file').disabled=busy;
  $('start-button').disabled=busy||inspecting||!file;
  document.querySelectorAll('#convert-form input,#convert-form select').forEach(control=>control.disabled=busy||!file);
  $('direct-disk').disabled=busy||!diskSupported||!file;
  document.querySelectorAll('[data-export],#copy-transcript').forEach(button=>button.disabled=busy);
  $('transcript').readOnly=busy;$('clear-model-cache').disabled=busy;
}
function refreshOptions(){
  updateControls(); // Re-enable controls when their previously hidden section becomes relevant.
  const output=$('output-format').value,ext=file?extension(file.name):'',kind=file?category(file.name):null;
  $('format-hint').textContent=formats[output]?.detail||'Only compatible conversion options appear here.';
  $('audio-options').hidden=!(kind==='media'&&['mp3','m4a','ogg'].includes(output));
  $('media-options').hidden=kind!=='media'||mode==='transcribe';
  if(['mpeg','mpg','mpe','mp2'].includes(ext)&&output==='ogg')$('format-hint').textContent='OGG audio with Vorbis encoding for MPEG inputs.';
  $('image-options').hidden=kind!=='image';
  $('document-options').hidden=!(ext==='pdf'&&output==='docx');
  $('image-quality').disabled=busy||!['jpg','webp'].includes(output);
  $('page-options').hidden=!(ext==='pdf'&&['png','jpg'].includes(output));
  let note='';
  if(kind==='image')note='Animated files become one still image. Color profiles and metadata are not preserved; transparent areas become white in JPG/PDF.';
  if(kind==='document'&&['pdf','txt','docx'].includes(output))note='Text conversion: original page layout, images, and rich formatting are not preserved. Scanned PDFs need OCR, which is not included.';
  if(ext==='docx'&&output==='pdf')note='Preserves document structure using a local office renderer. First use downloads about 236 MiB. Missing fonts and advanced Word features may change the layout; review the PDF before sharing.';
  if(ext==='pdf'&&output==='docx')note=$('document-mode').value==='text'?'Editable text only: images, tables, and page layout are removed. Scans require OCR.':$('document-mode').value==='appearance'?'Preserves pages as images. Text and tables cannot be edited.':'Rebuilds editable paragraphs, basic font styling, simple ruled tables, and embedded pictures on your device. Review layout and page breaks. Scans need OCR; complex graphics and advanced layouts may not be retained.';
  if(output==='csv')note='Flat JSON objects only. Formula-like text gets an apostrophe prefix to prevent spreadsheet formula execution.';
  if(output==='wav'){
    const bytes=info?estimateWavBytes(info.duration,info.sampleRate,info.channels):null;
    note='WAV keeps the source sample rate and channel count, using uncompressed 16-bit audio.'+(bytes===null?'':` Estimated size: ${formatBytes(bytes)}.`)+' Downloads are limited to 256 MiB; use direct disk saving for larger outputs. Compatibility mode always has a 256 MiB limit.';
  }
  if(kind==='media'&&['mp4','webm'].includes(output))note='Only the primary video and audio tracks are saved. Extra tracks and subtitles are omitted.';
  if(['mpeg','mpg','mpe','mp2'].includes(ext))note+=' Uses additional local codecs (31 MiB download). Compatibility output is limited to 256 MiB, including when saving to disk.';
  $('conversion-note').textContent=note;$('conversion-note').hidden=!note;
  for(const id of ['audio-options','media-options','image-options','page-options','document-options','conversion-settings','transcription-settings'])if($(id).hidden)$(id).querySelectorAll('input,select').forEach(control=>control.disabled=true);
}
function setMode(next){
  if(busy)return;mode=next;inspection?.terminate();inspection=null;inspecting=false;file=null;info=null;$('file-input').value='';$('selected-file').hidden=true;releaseResult();clearError();
  const convert=mode!=='transcribe';
  $('page-title').replaceChildren();const title=document.createTextNode(convert?'Make your files':'Give your audio');const br=document.createElement('br');const em=document.createElement('em');em.textContent=convert?'work for you.':'a written voice.';$('page-title').append(title,br,em);
  $('eyebrow').textContent=convert?'SAME FILE. NEW POSSIBILITIES.':'FROM SPOKEN TO WRITTEN.';
  $('page-description').textContent=convert?'Video to audio. Images to documents. A format that fits, without your files leaving this device.':'Turn a recording into editable text, privately on your device. Review it, refine it, and save it in a format that fits.';
  $('categories').hidden=!convert;$('conversion-settings').hidden=!convert;$('transcription-settings').hidden=convert;
  $('settings-title').textContent=convert?'Choose your output.':'Make speech readable.';$('start-label').textContent=convert?'Convert file':'Transcribe audio';
  const workspace={documents:{title:'Convert your documents.',description:'Convert PDF, Word, and text documents. Choose the format you need.',help:'PDF, DOCX, TXT, Markdown, CSV, and JSON',extensions:groups.document},audio:{title:'Convert your audio.',description:'Convert audio formats or extract sound from a video, on your device.',help:'Audio and video files',extensions:groups.media},images:{title:'Convert your images.',description:'Change image formats, resize pictures, or save an image as PDF.',help:'JPG, PNG, WebP, AVIF, GIF, and BMP',extensions:groups.image}}[mode];
  if(workspace){$('page-title').textContent=workspace.title;$('page-description').textContent=workspace.description;}
  $('categories').hidden=true;
  $('drop-help').textContent=workspace?.help||'Audio and video with a spoken audio track';
  $('file-input').accept=(workspace?.extensions||groups.media).map(x=>'.'+x).join(',');
  $('size-note').textContent=mode==='audio'?'One file at a time. Large outputs can be saved directly to disk in supported browsers.':mode==='images'?'One image at a time. Up to 512 MiB input and 64 megapixels.':mode==='documents'?'One document at a time. PDF and Word inputs: up to 64 MiB.':'One file at a time. Media is read in sections; practical limits depend on your browser and device.';
  $('output-format').replaceChildren(new Option('Add a file to see formats',''));refreshOptions();updateControls();
}
async function selectFile(selected){
  if(busy)return;inspection?.terminate();inspection=null;inspecting=false;releaseResult();clearError();info=null;
  try{validateFile(selected,mode);}catch(error){file=null;$('selected-file').hidden=true;$('file-input').value='';showError(error.message);updateControls();return;}
  file=selected;$('selected-file').hidden=false;$('file-name').textContent=file.name;$('file-name').title=file.name;$('file-type').textContent=extension(file.name);$('file-meta').textContent=formatBytes(file.size);$('file-detail').textContent='Checking file…';
  $('output-format').replaceChildren(...outputsFor(file.name,mode).map(format=>new Option(formats[format].label,format)));
  $('document-mode').value='editable';
  $('image-width').value='';$('pdf-page').value='1';$('pdf-page').removeAttribute('max');
  inspecting=true;refreshOptions();updateControls();
  const current=createWorker();inspection=current;
  const timeout=setTimeout(()=>{if(inspection===current){current.terminate();inspection=null;inspecting=false;file=null;$('file-detail').textContent='File inspection timed out.';showError('The file could not be inspected in time. It may have an unsupported or damaged structure.');updateControls();}},60000);
  current.onmessage=({data})=>{
    if(inspection!==current)return;clearTimeout(timeout);current.terminate();inspection=null;inspecting=false;
    if(data.type==='error'){file=null;$('file-detail').textContent='Unable to read this file.';showError(data.message);}
    else{info=data.info;const details=[];if(info.duration)details.push(prettyDuration(info.duration));if(info.audio)details.push(info.audio.toUpperCase()+' audio');if(info.video)details.push(info.video.toUpperCase()+' video');if(info.width)details.push(`${info.width} × ${info.height}`);if(info.pages){details.push(`${info.pages} pages`);$('pdf-page').max=String(info.pages);}$('file-detail').textContent=details.join(' · ')||'Ready to convert';}
    updateControls();refreshOptions();
  };
  current.onerror=()=>{if(inspection!==current)return;clearTimeout(timeout);current.terminate();inspection=null;inspecting=false;file=null;showError('The processing engine could not load. Reload the page and try again.');updateControls();};
  current.postMessage({type:'start',action:'inspect',file,options:{}});
}
function selectedOptions(){return {compatibility:mode==='audio'&&(info?.compatibility||$('media-engine').value==='compatibility'),directDisk:$('direct-disk').checked&&diskSupported,documentMode:$('document-mode').value,format:$('output-format').value,bitrate:$('bitrate').value,width:$('image-width').value,quality:$('image-quality').value,page:$('pdf-page').value,model:$('model').value,language:$('language').value,cache:$('cache-model').checked};}
function status(phase,value){$('status-title').textContent=phase;if(Number.isFinite(value))$('progress').value=Math.max(0,Math.min(1,value));else $('progress').removeAttribute('value');}
async function abortOutput(){const stream=fileStream;fileStream=null;if(stream)try{await stream.abort();}catch{}memory=null;}
async function stop(error=null){const old=worker;worker=null;old?.terminate();await abortOutput();busy=false;exporting=false;$('status-panel').hidden=true;updateControls();refreshOptions();if($('transcript').value){$('result-title').textContent='Partial transcript';$('result-description').textContent='Processing stopped. You can review and export the text recovered so far.';}if(error)showError(error);}
async function start(action=mode==='transcribe'?'transcribe':'convert',format=null){
  if(busy||(!file&&action!=='export'))return;
  clearError();const options=selectedOptions();if(format)options.format=format;
  const name=outputName(file?.name||'transcript',options.format),text=action==='export'?$('transcript').value:undefined;
  if(action==='export'&&!text?.trim()){showError('There is no transcript to export.');return;}
  busy=true;exporting=action==='export';updateControls();
  const saveToDisk=action==='convert'&&$('direct-disk').checked&&diskSupported;
  try{
    if(saveToDisk){const mime=formats[options.format].mime.split(';')[0];const handle=await window.showSaveFilePicker({suggestedName:name,types:[{description:formats[options.format].label,accept:{[mime]:['.'+options.format]}}]});fileStream=await handle.createWritable();}
    else if(action==='convert'&&category(file.name)==='media')memory=new BoundedOutput();
    if(action!=='export')releaseResult();else $('download-link').hidden=true;
    resultSize=0;startTime=performance.now();$('status-panel').hidden=false;$('cancel-button').disabled=false;$('cancel-button').hidden=false;$('progress-detail').textContent=saveToDisk?'Output will be saved after conversion completes.':'Keep this tab open while processing.';status('Preparing your file',null);
    const current=createWorker();worker=current;
    current.onmessage=async({data})=>{
      if(worker!==current)return;
      try{
        if(data.type==='write'){
          if(fileStream)await fileStream.write({type:'write',position:data.position,data:data.data});else memory.write(data);
          if(worker!==current)return;
          resultSize=Math.max(resultSize,data.position+data.data.length);current.postMessage({type:'ack',id:data.id});
          if(performance.now()-lastWriteUI>500){lastWriteUI=performance.now();$('progress-detail').textContent=`${formatBytes(resultSize)} written · ${prettyDuration((performance.now()-startTime)/1000)} elapsed`;}
        }else if(data.type==='progress')status(data.phase,data.value);
        else if(data.type==='transcript'){$('result-panel').hidden=false;$('transcript-area').hidden=false;$('result-title').textContent='Your transcript is taking shape.';$('result-description').textContent='Draft text appears here as each section completes.';$('transcript').value=data.text;}
        else if(data.type==='error')await stop(data.message);
        else if(data.type==='done'){
          status('Finishing your file',1);$('cancel-button').disabled=true;
          if(data.text!==undefined){$('transcript').value=data.text;$('transcript-area').hidden=false;$('result-title').textContent='Your transcript is ready.';$('result-description').textContent='Review the text below, then save a copy.';}
          else{
            let blob=data.blob;if(fileStream){if(blob){await fileStream.write(blob);resultSize=blob.size;}await fileStream.close();fileStream=null;}
            else{blob ||= memory?.blob(data.mime);if(!blob)throw new Error('The converter did not produce an output file.');resultSize=blob.size;
              if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);$('download-link').href=url;$('download-link').download=name;$('download-link').hidden=false;
              if(action!=='export'){const preview=$('preview');preview.replaceChildren();let element;if(blob.type.startsWith('image/')){element=document.createElement('img');element.alt='Converted image preview';}else if(blob.type.startsWith('audio/')||blob.type.startsWith('video/')){element=document.createElement(blob.type.startsWith('audio/')?'audio':'video');element.controls=true;element.preload='metadata';}if(element){element.src=url;preview.append(element);}}
            }
            $('result-title').textContent=saveToDisk?'Saved to your device.':action==='export'?'Your export is ready.':'Your file is ready.';
            $('result-description').textContent=`${name} · ${formatBytes(resultSize)}${data.note?' · '+data.note:''}`;
          }
          memory=null;worker=null;current.terminate();busy=false;exporting=false;$('status-panel').hidden=true;$('result-panel').hidden=false;updateControls();refreshOptions();$('result-panel').scrollIntoView({behavior:'smooth',block:'nearest'});
        }
      }catch(error){await stop(error.message);}
    };
    current.onerror=()=>stop('The browser stopped the processing engine. Memory or codec support may be insufficient. Try a smaller file or another output format.');
    current.postMessage({type:'start',action,file,options,text});
  }catch(error){await stop(error.name==='AbortError'?null:error.message);}
}
$('convert-form').addEventListener('submit',event=>{event.preventDefault();start();});
$('file-input').addEventListener('change',event=>{if(event.target.files.length)selectFile(event.target.files[0]);});
$('clear-file').addEventListener('click',()=>setMode(mode));
$('output-format').addEventListener('change',refreshOptions);
$('document-mode').addEventListener('change',refreshOptions);
$('cancel-button').addEventListener('click',async()=>{$('cancel-button').disabled=true;await stop();$('status-panel').hidden=false;status('Cancelled. No conversion was saved.',0);$('cancel-button').hidden=true;$('progress-detail').textContent='You can choose another format or start again.';});
const zone=$('dropzone');for(const name of ['dragenter','dragover'])zone.addEventListener(name,event=>{event.preventDefault();if(!busy)zone.classList.add('dragging');});for(const name of ['dragleave','drop'])zone.addEventListener(name,event=>{event.preventDefault();zone.classList.remove('dragging');});
zone.addEventListener('drop',event=>{if(busy)return;if(event.dataTransfer.files.length!==1){showError('Please choose one file at a time.');return;}selectFile(event.dataTransfer.files[0]);});
window.addEventListener('dragover',event=>event.preventDefault());window.addEventListener('drop',event=>event.preventDefault());
document.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>setMode(button.dataset.mode)));
document.querySelectorAll('[data-export]').forEach(button=>button.addEventListener('click',()=>start('export',button.dataset.export)));
$('copy-transcript').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('transcript').value);$('copy-transcript').textContent='Copied';setTimeout(()=>$('copy-transcript').textContent='Copy text',2000);}catch{showError('Clipboard access was unavailable. Select and copy the transcript manually.');}});
for(const id of ['privacy-open','privacy-footer'])$(id).addEventListener('click',()=>$('privacy-dialog').showModal());
$('formats-open').addEventListener('click',()=>$('formats-dialog').showModal());
document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',()=>button.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('click',event=>{if(event.target===dialog){const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();}}));
$('clear-model-cache').addEventListener('click',async()=>{if(busy)return;try{if(!('caches'in window))throw new Error('Cache storage is unavailable in this browser.');const names=await caches.keys();const owned=names.filter(name=>name==='transformers-cache');await Promise.all(owned.map(name=>caches.delete(name)));$('cache-status').textContent=owned.length?'The speech model cache was cleared.':'No saved speech model cache was found.';}catch(error){$('cache-status').textContent=error.message;}});
window.addEventListener('beforeunload',event=>{if(busy){event.preventDefault();event.returnValue='';}});
$('direct-disk').checked=diskSupported;$('disk-hint').textContent=diskSupported?'Best for large media. Choose a destination before converting.':'Not available in this browser. Downloads have a 256 MiB output limit; desktop Chrome/Edge can save larger media directly to disk.';
setMode('documents');
if(!window.Worker||!window.WebAssembly)showError('This browser does not support the local processing engine. Please use a current desktop browser.');

// Move the same controls so selection, listeners and keyboard state are retained.
const workspaceNav = $('workspace-nav');
const mobileNavigation = window.matchMedia('(max-width: 800px)');
function placeWorkspaceNavigation() {
  const focused = workspaceNav.contains(document.activeElement) ? document.activeElement : null;
  const anchor = document.querySelector(mobileNavigation.matches ? '.hero' : '.nav-caption');
  anchor.after(workspaceNav);
  focused?.focus({ preventScroll: true });
}
mobileNavigation.addEventListener('change', placeWorkspaceNavigation);
placeWorkspaceNavigation();
