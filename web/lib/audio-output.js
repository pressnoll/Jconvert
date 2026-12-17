import { LIMITS } from './formats.js';

export function estimateWavBytes(duration, sampleRate, channels) {
  if (![duration, sampleRate, channels].every(Number.isFinite) || duration < 0 || sampleRate <= 0 || channels <= 0) return null;
  // PCM16 payload plus space for headers and decoder padding.
  return Math.ceil(duration * sampleRate) * channels * 2 + 65536;
}

export function checkWavSize(info, { directDisk = false, compatibility = false } = {}) {
  const bytes = estimateWavBytes(info.duration, info.sampleRate, info.channels);
  if (bytes !== null && bytes > LIMITS.bufferedOutputBytes && (!directDisk || compatibility)) {
    throw new Error(compatibility
      ? 'This WAV would exceed the 256 MiB compatibility limit. Use a shorter recording or a compressed output such as MP3.'
      : 'This WAV would exceed the 256 MiB download limit. Desktop Chrome/Edge can save directly to disk automatically, or choose a shorter recording or compressed output.');
  }
  return bytes;
}
