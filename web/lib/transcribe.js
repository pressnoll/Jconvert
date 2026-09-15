import { speechOptions, isSilent } from './speech-options.js';
import { openMedia } from './media.js';
import { Output,StreamTarget,WavOutputFormat,Conversion } from 'mediabunny';
import { mergeTranscript } from './transcript.js';
import { LIMITS } from './formats.js';
export async function transcribe(file,options,context){
  const input=openMedia(file);let recognizer;
  try {
    const track=await input.getPrimaryAudioTrack();if(!track)throw new Error('This file has no audio track to transcribe.');
    if(!await track.canDecode())throw new Error('Your browser cannot decode this audio track. Try converting it to WAV with a compatible desktop tool first.');
    context.progress('Downloading the speech model — your file stays here',null);
    const {pipeline,env}=await import('@huggingface/transformers');
    env.allowLocalModels=false;env.useBrowserCache=Boolean(options.cache);env.useWasmCache=false;
    env.backends.onnx.wasm.numThreads=1;env.backends.onnx.wasm.wasmPaths='/onnx/';
    const {model,generation}=speechOptions(options);
    // Avoid ORT's extended QDQ fusion regression for tied Whisper embeddings.
    // https://github.com/microsoft/onnxruntime/issues/28306
    recognizer=await pipeline('automatic-speech-recognition',model,{device:'wasm',dtype:'q8',session_options:{graphOptimizationLevel:'basic'},progress_callback:event=>{
      if(event.status==='progress')context.progress(`Loading speech model: ${event.file} (${Math.round(event.progress||0)}%)`,null);
      else if(event.status==='initiate')context.progress('Preparing the local speech model',null);
    }});
    const duration=await input.computeDuration();let transcript='',buffer=new Float32Array(30*16000),used=0,processed=0,hasNew=false;
    const run=async()=>{
      context.progress('Transcribing on your device',Number.isFinite(duration)?Math.min(processed/duration,0.99):null);
      const samples=buffer.slice(0,used);
      if(isSilent(samples)){hasNew=false;return;}
      const result=await recognizer(samples,{return_timestamps:false,...generation});
      transcript=mergeTranscript(transcript,result.text);
      if(transcript.length>LIMITS.transcriptCharacters)throw new Error('The transcript exceeds the 2-million-character safety limit. Use a shorter recording.');
      context.transcript(transcript);hasNew=false;
    };
    const conversion=await Conversion.init({input,output:new Output({format:new WavOutputFormat({large:true}),target:new StreamTarget(new WritableStream({write(){}}))}),tracks:'primary',video:{discard:true},audio:{codec:'pcm-s16',sampleRate:16000,numberOfChannels:1,forceTranscode:true,process:async sample=>{
      const data=new Float32Array(sample.numberOfFrames);sample.copyTo(data,{planeIndex:0,format:'f32-planar'});
      for(let offset=0;offset<data.length;){const count=Math.min(data.length-offset,buffer.length-used);buffer.set(data.subarray(offset,offset+count),used);used+=count;offset+=count;processed+=count/16000;hasNew=true;
        if(used===buffer.length){await run();buffer.copyWithin(0,buffer.length-32000);used=32000;}}
      // Drain resampled PCM into a discard stream; never retain a whole recording.
      return sample;
    }},showWarnings:false});
    if(!conversion.isValid)throw new Error('This audio cannot be decoded for transcription on your browser.');
    context.setCancel(()=>conversion.cancel());await conversion.execute();if(used&&hasNew)await run();
    if(!transcript.trim())throw new Error('No speech was detected. Check that the recording contains clear spoken audio.');
    return transcript;
  }finally{input.dispose();await recognizer?.dispose();}
}
