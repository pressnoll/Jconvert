import { Input, BlobSource, ALL_FORMATS, Output, StreamTarget, Conversion, WavOutputFormat, Mp3OutputFormat, Mp4OutputFormat, WebMOutputFormat, OggOutputFormat, canEncodeAudio } from 'mediabunny';
import { formats, GiB } from './formats.js';
import { checkWavSize } from './audio-output.js';
function codecError(message) { return Object.assign(new Error(message), { code: 'MEDIA_CODEC_UNSUPPORTED' }); }
export const openMedia = file => new Input({source:new BlobSource(file),formats:ALL_FORMATS});
export async function inspectMedia(file) {
  const input=openMedia(file);
  try {
    const [audio,video,duration]=await Promise.all([input.getPrimaryAudioTrack(),input.getPrimaryVideoTrack(),input.computeDuration()]);
    if(!audio&&!video)throw new Error('No supported audio or video track was found in this file.');
    return {duration,audio:audio?await audio.getCodec():null,sampleRate:audio?await audio.getSampleRate():null,channels:audio?await audio.getNumberOfChannels():null,video:video?await video.getCodec():null,width:video?await video.getSquarePixelWidth():null,height:video?await video.getSquarePixelHeight():null};
  } finally {input.dispose();}
}
export async function convertMedia(file, options, context) {
  const input=openMedia(file); let conversion;
  try {
    const audio=await input.getPrimaryAudioTrack(), video=await input.getPrimaryVideoTrack();
    const isVideo=['mp4','webm'].includes(options.format);
    if(!isVideo&&!audio)throw new Error('This file has no audio track to extract.');
    if(isVideo&&!video)throw new Error('This file has no video track. Choose an audio output.');
    if(!isVideo && audio && !await audio.canDecode())throw codecError('The browser cannot decode this audio.');
    if(options.format==='mp3'&&!await canEncodeAudio('mp3')){const {registerMp3Encoder}=await import('@mediabunny/mp3-encoder');registerMp3Encoder();}
    const duration=await input.computeDuration();
    const sampleRate=audio?await audio.getSampleRate():48000,channels=audio?await audio.getNumberOfChannels():2;
    const wavBytes=options.format==='wav'?checkWavSize({duration,sampleRate,channels},options):null;
    const large=options.format==='wav'&&(wavBytes===null||wavBytes>4*GiB);
    const outputFormats={mp3:()=>new Mp3OutputFormat(),wav:()=>new WavOutputFormat({large}),m4a:()=>new Mp4OutputFormat({fastStart:false}),mp4:()=>new Mp4OutputFormat({fastStart:false}),webm:()=>new WebMOutputFormat(),ogg:()=>new OggOutputFormat()};
    if(!outputFormats[options.format])throw new Error('Unsupported media output.');
    const target=new StreamTarget(new WritableStream({write:chunk=>context.write(chunk)}),{chunked:true,chunkSize:2*1024*1024});
    const output=new Output({format:outputFormats[options.format](),target});
    const codec={mp3:'mp3',wav:'pcm-s16',m4a:'aac',ogg:'opus',mp4:'aac',webm:'opus'}[options.format];
    conversion=await Conversion.init({input,output,tracks:'primary',tags:{},showWarnings:false,
      video:isVideo?{codec:options.format==='mp4'?'avc':'vp9'}:{discard:true},
      audio:{codec,...(!isVideo && options.format!=='wav'?{numberOfChannels:2, sampleRate:48000, bitrate:Number(options.bitrate||192)*1000}:{})}});
    context.setCancel(()=>conversion.cancel());
    if(!conversion.isValid || (audio&&!conversion.utilizedTracks.some(t=>t.type==='audio')) || (isVideo&&!conversion.utilizedTracks.some(t=>t.type==='video'))) {
      throw codecError('Your browser cannot decode or encode one of the required tracks.');
    }
    conversion.onProgress=(fraction)=>context.progress('Converting on your device',fraction);
    await conversion.execute();
    return {mime:formats[options.format].mime,note:large?'Saved as RF64 WAV for large-file support. Your audio editor must support RF64.':isVideo?'The primary video and audio tracks were saved. Additional tracks and subtitles are omitted.':'The primary audio track was saved.'};
  } finally {input.dispose();}
}
