import test from 'node:test';
import assert from 'node:assert/strict';
import { identifyFile, validateFile, outputsFor } from '../../web/lib/formats.js';
import { convertAutomatically } from '../../web/lib/media-routing.js';
import { BoundedOutput } from '../../web/lib/output.js';

test('recognizes extensionless and generic messaging attachments by content', async () => {
  for (const name of ['WhatsApp Audio', 'PTT-20261217.bin', 'voice.dat']) {
    const file = await identifyFile(new File(['OggS', new Uint8Array(60)], name));
    assert.equal(validateFile(file, 'audio'), 'media');
    assert.ok(outputsFor(file.name).includes('mp3'));
  }
  const unknown = new File(['unrecognized content'], 'notes.bin');
  assert.equal(await identifyFile(unknown), unknown);
  assert.throws(() => validateFile(unknown), /not supported/);
  for (const name of ['voice.opus','voice.oga','voice.amr','audio.aiff','audio.wma','video.3gp','video.avi']) {
    assert.equal(validateFile({name,size:10},'audio'),'media');
  }
});

test('native success does not load fallback codecs', async () => {
  const result = await convertAutomatically({}, {}, {}, {
    native: async () => ({mime:'audio/wav'}), fallback: () => assert.fail('unexpected fallback'),
  });
  assert.equal(result.mime,'audio/wav');
});

test('a late decoding failure clears partial output before automatic retry', async () => {
  let destination = new BoundedOutput();
  const order=[];
  const context={write: chunk=>destination.write(chunk), progress(){}, reset:async()=>{destination=new BoundedOutput();order.push('reset');}};
  const result=await convertAutomatically({}, {}, context, {
    native:async(_file,_options,ctx)=>{ctx.write({position:0,data:new Uint8Array(100)});throw new Error('Decoder failed mid-stream');},
    fallback:async()=>{order.push('fallback');assert.equal(destination.size,0);return new Blob(['complete'],{type:'audio/mpeg'});},
  });
  assert.deepEqual(order,['reset','fallback']);
  assert.equal(await result.blob.text(),'complete');
});

test('limits, cancellation, storage errors, and reset failures do not retry', async () => {
  for (const error of [new Error('output exceeds limit'),new Error('disk full'),Object.assign(new Error('cancelled'),{name:'AbortError'}),Object.assign(new Error('write failed'),{code:'OUTPUT_WRITE_FAILED'})]) {
    await assert.rejects(convertAutomatically({}, {}, {progress(){},reset:()=>assert.fail('unexpected reset')}, {
      native:async()=>{throw error;},fallback:()=>assert.fail('unexpected fallback'),
    }),error);
  }
  await assert.rejects(convertAutomatically({}, {}, {progress(){},reset:async()=>{throw new Error('truncate failed');}}, {
    native:async()=>{throw new Error('decode failed');},fallback:()=>assert.fail('unexpected fallback'),
  }),/truncate failed/);
});
