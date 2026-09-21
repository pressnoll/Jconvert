export const MiB = 1024 ** 2;
export const GiB = 1024 ** 3;
export const LIMITS = Object.freeze({ documentBytes: 64 * MiB, textBytes: 32 * MiB, expandedDocxBytes: 128 * MiB, imageBytes: 512 * MiB, imagePixels: 64_000_000, bufferedOutputBytes: 256 * MiB, pdfPages: 1000, transcriptCharacters: 2_000_000 });
export const groups = Object.freeze({
  media: ['mpeg','mpg','mpe','mp2','mp4','mov','webm','mkv','mp3','wav','m4a','aac','flac','ogg','opus'],
  image: ['jpg','jpeg','png','webp','avif','gif','bmp'],
  document: ['pdf','docx','txt','md','csv','json'],
});
export const formats = Object.freeze({
  mp3: { label:'MP3 audio', mime:'audio/mpeg', detail:'Compressed stereo audio at your selected bitrate. Extracts the first audio track.' },
  wav: { label:'WAV audio', mime:'audio/wav', detail:'Uncompressed audio for editing. Files can be much larger than the original.' },
  m4a: { label:'M4A audio', mime:'audio/mp4', detail:'AAC audio. Requires a compatible audio encoder in your browser.' },
  ogg: { label:'OGG audio', mime:'audio/ogg', detail:'Opus audio in an OGG container. Compatibility mode uses Vorbis audio.' },
  mp4: { label:'MP4 video', mime:'video/mp4', detail:'MP4 video with compatible audio. Copies compatible tracks when possible.' },
  webm: { label:'WebM video', mime:'video/webm', detail:'WebM video for the web. Encoding support depends on your browser.' },
  png: { label:'PNG image', mime:'image/png', detail:'Lossless image with transparency. PDF conversion saves the selected page.' },
  jpg: { label:'JPG image', mime:'image/jpeg', detail:'Smaller image. Transparent areas become white.' },
  webp: { label:'WebP image', mime:'image/webp', detail:'Compact image with transparency.' },
  pdf: { label:'PDF document', mime:'application/pdf', detail:'Word documents use an office layout engine. Plain text is typeset into a new PDF.' },
  txt: { label:'Plain text', mime:'text/plain;charset=utf-8', detail:'UTF-8 text. Formatting, images, and tables are not preserved.' },
  docx: { label:'Word document', mime:'application/vnd.openxmlformats-officedocument.wordprocessingml.document', detail:'Editable Word content. PDF input offers basic formatting reconstruction, plain text, or non-editable page images.' },
  csv: { label:'CSV table', mime:'text/csv;charset=utf-8', detail:'A flat table. JSON input must be an array of objects with scalar values.' },
  json: { label:'JSON data', mime:'application/json', detail:'CSV rows become objects using the header row. Values remain text.' },
});
export function extension(name) { return name.includes('.') ? name.split('.').pop().toLowerCase() : ''; }
export function category(name) { const ext = extension(name); return Object.keys(groups).find(key => groups[key].includes(ext)) || null; }
export function outputsFor(name, mode='convert') {
  const ext=extension(name), type=category(name);
  if (mode==='transcribe') return type==='media' ? ['txt','docx','pdf'] : [];
  if (type==='media') return ['mp3','wav','m4a','ogg', ...(['mpeg','mpg','mpe','mp4','mov','webm','mkv'].includes(ext) ? ['mp4','webm'] : [])].filter(x=>x!==ext);
  if (type==='image') return ['png','jpg','webp','pdf'].filter(x=>x!==(ext==='jpeg'?'jpg':ext));
  if (ext==='pdf') return ['docx','txt','png','jpg'];
  if (ext==='docx') return ['txt','pdf'];
  if (type==='document') return ['txt','pdf','docx',...(ext==='csv'?['json']:ext==='json'?['csv']:[])].filter(x=>x!==ext);
  return [];
}
export function validateFile(file, mode='convert') {
  if (!file || !file.size) throw new Error('This file is empty. Choose a different file.');
  const type=category(file.name);
  if (!type) throw new Error('This format is not supported yet. See Supported formats for the available conversions.');
  if (mode==='transcribe' && type!=='media') throw new Error('Choose an audio or video file for transcription.');
  if (mode==='documents' && type!=='document') throw new Error('Choose a document here. Use Audio & video or Images for other files.');
  if (mode==='audio' && type!=='media') throw new Error('Choose an audio or video file here. Use Documents or Images for other files.');
  if (mode==='images' && type!=='image') throw new Error('Choose an image here. Use Documents or Audio & video for other files.');
  const cap = type==='image'?LIMITS.imageBytes:type==='document'?(['pdf','docx'].includes(extension(file.name))?LIMITS.documentBytes:LIMITS.textBytes):Infinity;
  if (file.size>cap) throw new Error(`This ${type} exceeds the ${formatBytes(cap)} processing limit. Media streaming has separate limits.`);
  return type;
}
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return 'Streaming';
  if (bytes>=GiB) return `${(bytes/GiB).toFixed(1)} GiB`;
  if (bytes>=MiB) return `${(bytes/MiB).toFixed(1)} MiB`;
  return `${Math.max(1,Math.round(bytes/1024))} KiB`;
}
export function outputName(name, format) { return (name.replace(/\.[^.]+$/,'').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').slice(0,140)||'converted')+'.'+format; }
export function prettyDuration(value) { return Number.isFinite(value) ? `${Math.floor(value/60)}:${String(Math.floor(value%60)).padStart(2,'0')}` : 'Unknown duration'; }
export function assertPixels(width,height) {
  if (!width || !height || width*height>LIMITS.imagePixels || width>32767 || height>32767) throw new Error('This image is too large to render safely. Maximum: 64 megapixels and 32,767 pixels per side.');
}

export const needsCompat = name => ['mpeg','mpg','mpe','mp2'].includes(extension(name));
