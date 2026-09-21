import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateWavBytes, checkWavSize } from '../../web/lib/audio-output.js';
import { validateFile, LIMITS } from '../../web/lib/formats.js';

test('WAV estimates account for source channels and rate, and unknown durations', () => {
  assert.equal(estimateWavBytes(60,22050,1),60*22050*2+65536);
  assert.equal(estimateWavBytes(Infinity,48000,2),null);
  assert.equal(estimateWavBytes(60,null,2),null);
});
test('large WAV needs direct disk output, and compatibility remains bounded', () => {
  const info={duration:3600,sampleRate:48000,channels:2};
  assert.throws(()=>checkWavSize(info),/directly to disk/);
  assert.ok(checkWavSize(info,{directDisk:true})>LIMITS.bufferedOutputBytes);
  assert.throws(()=>checkWavSize(info,{directDisk:true,compatibility:true}),/compatibility limit/);
  assert.ok(checkWavSize({duration:600,sampleRate:22050,channels:1})<LIMITS.bufferedOutputBytes);
});
test('workspace validation also rejects wrong files dropped onto the picker', () => {
  assert.equal(validateFile({name:'report.pdf',size:100},'documents'),'document');
  assert.equal(validateFile({name:'sound.mp3',size:100},'audio'),'media');
  assert.equal(validateFile({name:'picture.png',size:100},'images'),'image');
  assert.throws(()=>validateFile({name:'sound.mp3',size:100},'documents'),/Choose a document/);
  assert.throws(()=>validateFile({name:'report.pdf',size:100},'audio'),/audio or video/);
  assert.throws(()=>validateFile({name:'report.pdf',size:100},'images'),/Choose an image/);
});
