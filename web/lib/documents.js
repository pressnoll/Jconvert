import { LIMITS, assertPixels } from './formats.js';
import { parseCsv, toCsv } from './tables.js';
class WorkerCanvasFactory {
  create(width,height){assertPixels(width,height);const canvas=new OffscreenCanvas(width,height);return {canvas,context:canvas.getContext('2d')};}
  reset(target,width,height){assertPixels(width,height);target.canvas.width=width;target.canvas.height=height;}
  destroy(target){target.canvas.width=target.canvas.height=0;target.canvas=null;target.context=null;}
}
class WorkerFilterFactory {
  addFilter(map){if(map)throw new Error('This PDF uses advanced color filters that cannot be rendered here. Text extraction is still available.');return 'none';}
  addHCMFilter(){return 'none';}
  addAlphaFilter(map){return this.addFilter(map);}
  addLuminosityFilter(){throw new Error('This PDF uses a luminosity mask not supported by the image exporter. Text extraction is still available.');}
  addKnockoutFilter(){throw new Error('This PDF uses a knockout effect not supported by the image exporter.');}
  destroy(){}
}
let pdfModule; const pdfTasks=new WeakMap();
async function pdfLibrary(){if(!pdfModule){pdfModule=await import('pdfjs-dist');const worker=await import('pdfjs-dist/build/pdf.worker.min.mjs?url');pdfModule.GlobalWorkerOptions.workerPort=new Worker(worker.default,{type:'module'});}return pdfModule;}
async function openPdf(file){const lib=await pdfLibrary();const task=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useSystemFonts:false,disableFontFace:true,useWorkerFetch:true,CanvasFactory:WorkerCanvasFactory,FilterFactory:WorkerFilterFactory,maxImageSize:LIMITS.imagePixels,canvasMaxAreaInBytes:64*1024*1024,cMapUrl:new URL('/pdf/cmaps/',self.location.origin).href,cMapPacked:true,standardFontDataUrl:new URL('/pdf/standard_fonts/',self.location.origin).href,wasmUrl:new URL('/pdf/wasm/',self.location.origin).href});try{const pdf=await task.promise;pdfTasks.set(pdf,task);return pdf;}catch(error){await task.destroy();throw error;}}
export async function inspectPdf(file){const pdf=await openPdf(file);try{return {pages:pdf.numPages};}finally{await pdfTasks.get(pdf).destroy();}}
export async function validateDocx(file){
  const bytes=new Uint8Array(await file.arrayBuffer());
  // Validate expanded ZIP payloads BEFORE handing the archive to the DOCX parser.
  const {Unzip,UnzipInflate}=await import('fflate');let total=0,entries=0,xml=false,finished=0;
  const unzip=new Unzip(entry=>{if(++entries>4000)throw new Error('This DOCX contains too many archive entries.');if(entry.originalSize>LIMITS.expandedDocxBytes)throw new Error('This DOCX declares an unsafe expanded entry size.');if(entry.name==='word/document.xml')xml=true;entry.ondata=(error,data,final)=>{if(error)throw error;total+=data.length;if(total>LIMITS.expandedDocxBytes)throw new Error('This DOCX expands beyond the safe 128 MiB processing limit.');if(final)finished++;};entry.start();});
  unzip.register(UnzipInflate);
  for(let i=0;i<bytes.length;i+=65536)unzip.push(bytes.subarray(i,i+65536),i+65536>=bytes.length);
  if(!xml||finished!==entries)throw new Error('This is not a complete, supported DOCX document.');
  return bytes;
}
async function docxText(file){
  const bytes=await validateDocx(file);
  const mammoth=await import('mammoth/mammoth.browser.js');const result=await (mammoth.default||mammoth).extractRawText({arrayBuffer:bytes.buffer});return result.value;
}
export async function textPdf(text){
  if(text.length>LIMITS.transcriptCharacters)throw new Error('PDF export is limited to 2 million characters. Save as TXT instead.');
  const {jsPDF}=await import('jspdf');const pdf=new jsPDF({unit:'pt',format:'a4',compress:true});
  const fontResponse=await fetch('/fonts/NotoSans-Regular.ttf');if(!fontResponse.ok)throw new Error('The PDF font could not be loaded. Please reload the app.');
  const bytes=new Uint8Array(await fontResponse.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  pdf.addFileToVFS('NotoSans.ttf',btoa(binary));pdf.addFont('NotoSans.ttf','NotoSans','normal');pdf.setFont('NotoSans');pdf.setFontSize(11);
  // Fail explicitly for scripts not covered by the embedded font; never export
  // an apparently successful PDF full of missing glyphs.
  const cmap=pdf.internal.getFont().metadata.cmap.unicode.codeMap;
  for(const char of text){if(!/[\s\u200b-\u200f\u202a-\u202e\ufeff]/u.test(char)&&!cmap[char.codePointAt(0)])throw new Error('This text contains characters not supported by the PDF font. Export as DOCX or TXT to preserve them.');}
  let y=48,pages=1;for(const paragraph of text.replaceAll('\r\n','\n').split('\n')){
    const lines=pdf.splitTextToSize(paragraph||' ',499);for(const line of lines){if(y>790){if(++pages>LIMITS.pdfPages)throw new Error('The PDF would exceed 1,000 pages. Export as TXT instead.');pdf.addPage();y=48;}pdf.text(line,48,y);y+=15;}}
  return pdf.output('blob');
}
export async function exportText(text,format){
  if(format==='txt')return new Blob([text],{type:'text/plain;charset=utf-8'});
  if(format==='pdf')return textPdf(text);
  if(format==='docx'){if(text.length>LIMITS.transcriptCharacters)throw new Error('DOCX export is limited to 2 million characters. Save as TXT instead.');const {Document,Paragraph,TextRun,Packer}=await import('docx');return Packer.toBlob(new Document({sections:[{children:text.split(/\r?\n/).map(line=>new Paragraph({children:[new TextRun(line)]}))}]}));}
  throw new Error('Unsupported text export.');
}
export async function convertDocument(file,options,progress){
  const ext=file.name.split('.').pop().toLowerCase();let text='';
  if(ext==='pdf'){
    const pdf=await openPdf(file);
    try{
      if(pdf.numPages>LIMITS.pdfPages)throw new Error('PDF processing supports up to 1,000 pages.');
      if(options.format==='docx' && !['text','appearance'].includes(options.documentMode)){
        const {pdfEditableWord}=await import('./pdf-editable.js');return await pdfEditableWord(pdf,progress);
      }
      if(options.format==='docx' && options.documentMode==='appearance'){
        const {pdfPagesToWord}=await import('./pdf-word.js');return await pdfPagesToWord(pdf,progress);
      }
      if(['png','jpg'].includes(options.format)){
        const pageNo=Number(options.page||1);if(!Number.isInteger(pageNo)||pageNo<1||pageNo>pdf.numPages)throw new Error(`Choose a page between 1 and ${pdf.numPages}.`);
        const page=await pdf.getPage(pageNo),viewport=page.getViewport({scale:2});assertPixels(Math.ceil(viewport.width),Math.ceil(viewport.height));
        const canvas=new OffscreenCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'white'}).promise;
        return canvas.convertToBlob({type:options.format==='png'?'image/png':'image/jpeg',quality:0.9});
      }
      for(let i=1;i<=pdf.numPages;i++){
        progress('Extracting PDF text',i/pdf.numPages);const page=await pdf.getPage(i),content=await page.getTextContent();
        text+=content.items.map(item=>item.str?item.str+(item.hasEOL?'\n':' '):'').join('')+'\n\n';page.cleanup();
        if(text.length>LIMITS.transcriptCharacters)throw new Error('Extracted text exceeds 2 million characters. Split this PDF into smaller documents.');
      }
      if(!text.trim())throw new Error('This PDF has no extractable text. Scanned documents need OCR, which is not included yet.');
    }finally{await pdfTasks.get(pdf).destroy();}
  }else if(ext==='docx'){
    if(options.format==='pdf'){await validateDocx(file);const {wordPdf}=await import('./office.js');return wordPdf(file,progress);}
    text=await docxText(file);
  }
  else {try{text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}catch{throw new Error('This text file is not UTF-8. Save it as UTF-8 and try again.');}}
  if(options.format==='json')return new Blob([JSON.stringify(parseCsv(text),null,2)],{type:'application/json'});
  if(options.format==='csv')return new Blob([toCsv(JSON.parse(text))],{type:'text/csv;charset=utf-8'});
  return exportText(text,options.format);
}
