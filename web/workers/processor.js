import { validateFile,category,extension,formats,LIMITS,needsCompat } from '../lib/formats.js';
const pending=new Map();let sequence=0,lastProgress=0;
const context={
  write:chunk=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});const data=chunk.data.slice();postMessage({type:'write',id,position:chunk.position,data},[data.buffer]);}),
  progress:(phase,value)=>{const now=performance.now();if(now-lastProgress>120||value===null||value===1){lastProgress=now;postMessage({type:'progress',phase,value});}},
  transcript:text=>postMessage({type:'transcript',text}),setCancel:()=>{}
};
self.onmessage=async({data:message})=>{
  if(message.type==='ack'){const item=pending.get(message.id);if(item){pending.delete(message.id);message.error?item.reject(new Error(message.error)):item.resolve();}return;}
  if(message.type!=='start')return;
  const {file,options,action}=message;
  try{
    if(action==='export'){const {exportText}=await import('../lib/documents.js');const blob=await exportText(message.text,options.format);postMessage({type:'done',blob,mime:blob.type});return;}
    const kind=validateFile(file,action==='transcribe'?'transcribe':'convert');
    if(action==='inspect'){
      let info={};if(kind==='media'&&needsCompat(file.name)){const {inspectCompat}=await import('../lib/compat-media.js');info=await inspectCompat(file);}
      else if(kind==='media'){const {inspectMedia}=await import('../lib/media.js');try{info=await inspectMedia(file);}catch(error){if(extension(file.name)!=='mp3')throw error;const {inspectCompat}=await import('../lib/compat-media.js');info=await inspectCompat(file);}}
      else if(kind==='image'){const {imageDimensions}=await import('../lib/images.js');info=await imageDimensions(file);}
      else if(extension(file.name)==='pdf'){const {inspectPdf}=await import('../lib/documents.js');info=await inspectPdf(file);}
      postMessage({type:'inspected',info});return;
    }
    if(action==='transcribe'){let recording=file;if(needsCompat(file.name)){const {convertCompat}=await import('../lib/compat-media.js');const audio=await convertCompat(file,{format:'wav',forTranscription:true},context.progress);recording=new File([audio],'decoded.wav',{type:'audio/wav'});}const {transcribe}=await import('../lib/transcribe.js');const text=await transcribe(recording,options,context);postMessage({type:'done',text});return;}
    context.progress('Preparing your conversion',null);
    if(kind==='media'){
      if(!needsCompat(file.name)&&!options.compatibility){
        const {convertMedia}=await import('../lib/media.js');
        try{const result=await convertMedia(file,options,context);postMessage({type:'done',...result});return;}
        catch(error){if(error.code!=='MEDIA_CODEC_UNSUPPORTED'){
          if(!/limit|exceed|disk|storage/i.test(error.message||''))error.message=(error.message||'Media conversion failed.')+' Try Compatibility mode and convert again.';
          throw error;
        }}
      }
      const {convertCompat}=await import('../lib/compat-media.js');const blob=await convertCompat(file,options,context.progress);
      postMessage({type:'done',blob,mime:blob.type,note:'Converted on your device with compatibility codecs. Compatibility output is limited to 256 MiB.'});return;
    }
    let blob;if(kind==='image'){const {convertImage}=await import('../lib/images.js');blob=await convertImage(file,options);}else{const {convertDocument}=await import('../lib/documents.js');blob=await convertDocument(file,options,context.progress);}
    if(blob.size>LIMITS.bufferedOutputBytes)throw new Error('This image or document result exceeds the 256 MiB output limit. Choose a smaller image width or a simpler output format.');
    const note=extension(file.name)==='pdf'&&options.format==='docx'?(options.documentMode==='text'?'Editable text; original layout removed.':options.documentMode==='appearance'?'Pages preserved as images; text is not editable.':'Editable paragraphs and basic formatting reconstructed. Review tables, reading order, and page breaks; complex graphics and layouts may differ.'):extension(file.name)==='docx'&&options.format==='pdf'?'Rendered with the local office engine. Review fonts and page layout.':undefined;
    postMessage({type:'done',blob,mime:formats[options.format].mime,note});
  }catch(error){const message=error?.message||'This file could not be processed. Try another file or output format.';postMessage({type:'error',message:message==='Failed to fetch'?'A required app or speech model asset could not be downloaded. Check your connection and retry. Your file has not been uploaded.':message});}
};
