import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFile, outputsFor, needsCompat } from '../../web/lib/formats.js';
import { speechOptions, isSilent } from '../../web/lib/speech-options.js';
import { validateDocx } from '../../web/lib/documents.js';

test('MPEG video and MPEG audio enter the matching conversion paths', () => {
  for (const name of ['clip.MPEG', 'clip.mpg', 'clip.mpe', 'audio.mp2']) {
    assert.equal(validateFile({name, size: 1024}, 'transcribe'), 'media');
    assert.equal(needsCompat(name), true);
    assert.ok(outputsFor(name).includes('mp3'));
  }
  assert.ok(outputsFor('clip.mpeg').includes('mp4'));
  assert.ok(!outputsFor('audio.mp2').includes('mp4'));
  assert.equal(needsCompat('native.mp4'), false);
});

test('speech defaults to Base and only chooses English weights for explicit English', () => {
  assert.equal(speechOptions().model, 'onnx-community/whisper-base');
  assert.equal(speechOptions({language:'english'}).model, 'onnx-community/whisper-base.en');
  assert.equal(speechOptions({model:'tiny', language:'english'}).model, 'onnx-community/whisper-tiny.en');
  assert.deepEqual(speechOptions({language:'french'}).generation, {task:'transcribe',language:'french'});
  assert.deepEqual(speechOptions({language:'english'}).generation, {});
});

test('silence guard preserves quiet audio and rejects invalid samples', () => {
  assert.equal(isSilent(new Float32Array(16000)), true);
  assert.equal(isSilent(new Float32Array([0,0.0001,0])), false);
  assert.throws(() => isSilent(new Float32Array([NaN])), /invalid audio/);
});

test('office renderer retains archive validation before consuming DOCX', async () => {
  await assert.rejects(() => validateDocx(new Blob(['not a DOCX'])), /DOCX|zip|data/i);
});

import { boundFileWrites } from '../../web/lib/bounded-fs.js';
test('compatibility output refuses overflow before the underlying allocator and allows header rewrites', () => {
  const writes=[];
  const node={stream_ops:{write:(...args)=>writes.push(args)}};
  const fs={lookupPath:()=>({node}),ErrnoError:class extends Error {constructor(code){super(String(code));}}};
  const exceeded=boundFileWrites(fs,'/out',8);
  node.stream_ops.write(null,new Uint8Array(4),0,4,4,false);
  node.stream_ops.write(null,new Uint8Array(2),0,2,0,false);
  assert.equal(writes.length,2);
  assert.equal(exceeded(),false);
  assert.throws(()=>node.stream_ops.write(null,new Uint8Array(1),0,1,8,false));
  assert.equal(writes.length,2);
  assert.equal(exceeded(),true);
});
