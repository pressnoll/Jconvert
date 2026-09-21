import { boundFileWrites } from './bounded-fs.js';
import { LIMITS, formats } from './formats.js';
import { checkWavSize } from './audio-output.js';

// MPEG program streams and MPEG Layer II need codecs the native browser path lacks.
// WORKERFS reads slices of the original Blob instead of copying the entire input.
async function engine(file, progress = () => {}) {
  progress('Loading additional local media codecs (31 MiB on first use)', null);
  const base = new URL('/compat/0.12.10/', self.location.origin).href;
  const { default: createCore } = await import(/* @vite-ignore */ base + 'ffmpeg-core.js');
  const core = await createCore({ locateFile: name => base + name });
  core.setLogger(() => {});
  core.FS.mkdir('/input');
  core.FS.mount(core.FS.filesystems.WORKERFS, { blobs: [{ name: 'source', data: file }] }, '/input');
  return core;
}

function probe(core) {
  core.ffprobe('-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,sample_rate,channels:format=duration', '-of', 'json', '-o', '/probe.json', '/input/source');
  // This core leaves ret at -1 on successful ffprobe; validate its JSON and streams below.
  if (core.ret > 0) throw new Error('This MPEG file could not be read. It may be damaged or unsupported.');
  const metadata = JSON.parse(core.FS.readFile('/probe.json', { encoding: 'utf8' }));
  core.reset();
  const audio = metadata.streams?.find(s => s.codec_type === 'audio');
  const video = metadata.streams?.find(s => s.codec_type === 'video');
  if (!audio && !video) throw new Error('No audio or video track was found in this file.');
  return { audio: audio?.codec_name, sampleRate: Number(audio?.sample_rate) || null, channels: audio?.channels, video: video?.codec_name, duration: Number(metadata.format?.duration) || null, width: video?.width, height: video?.height, compatibility: true };
}

export async function inspectCompat(file) {
  const core = await engine(file);
  try { return probe(core); }
  catch { throw new Error('This media file could not be read. It may be damaged, encrypted, or contain an unsupported stream.'); }
  finally { core.FS.unmount('/input'); }
}

export async function convertCompat(file, options, progress) {
  const core = await engine(file, progress);
  try {
    const video = ['mp4', 'webm'].includes(options.format);
    if(options.format==='wav' && !options.forTranscription)checkWavSize(probe(core),{compatibility:true});
    const codecs = {
      mp3: ['-c:a', 'libmp3lame', '-b:a', `${Number(options.bitrate || 192)}k`],
      wav: ['-c:a', 'pcm_s16le'],
      m4a: ['-c:a', 'aac', '-b:a', `${Number(options.bitrate || 192)}k`],
      // The bundled Opus encoder traps on this path; use Vorbis in OGG/WebM.
      ogg: ['-c:a', 'libvorbis', '-b:a', `${Number(options.bitrate || 192)}k`],
      mp4: ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac'],
      webm: ['-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '5', '-c:a', 'libvorbis'],
    };
    if (!codecs[options.format]) throw new Error('Unsupported media output format.');
    const output = '/output.' + options.format;
    core.FS.writeFile(output, new Uint8Array());
    const exceeded = boundFileWrites(core.FS, output, LIMITS.bufferedOutputBytes);
    core.setProgress(({ progress: fraction }) => progress('Converting with local compatibility codecs', Number.isFinite(fraction) ? Math.min(Math.max(fraction, 0), 0.99) : null));
    progress('Converting with local compatibility codecs', null);
    core.exec('-nostdin', '-y', '-i', '/input/source', '-map', video ? '0:v:0' : '0:a:0',
      ...(video ? ['-map', '0:a:0?'] : ['-vn']), '-map_metadata', '-1', '-sn', ...codecs[options.format],
      ...(options.forTranscription ? ['-ar','16000','-ac','1'] : !video && options.format!=='wav' ? ['-ar','48000','-ac','2'] : []), output);
    if (exceeded()) throw new Error('This conversion exceeds the 256 MiB compatibility output limit. Choose compressed audio such as MP3, or convert a shorter recording. No truncated output was saved.');
    if (core.ret !== 0) throw new Error('The local media engine could not complete this conversion. The file may be damaged or use an unsupported codec. Try another output format.');
    return new Blob([core.FS.readFile(output)], { type: formats[options.format].mime });
  } finally {
    core.FS.unmount('/input');
  }
}
