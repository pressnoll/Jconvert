export function speechOptions(options = {}) {
  const size = options.model === 'tiny' ? 'tiny' : 'base';
  const english = options.language === 'english';
  return {
    model: `onnx-community/whisper-${size}${english ? '.en' : ''}`,
    generation: english ? {} : {
      task: 'transcribe',
      ...(options.language && options.language !== 'auto' ? { language: options.language } : {}),
    },
  };
}

// Only reject digital/near-digital silence. This is deliberately not a speech
// detector: quiet speech, music and background noise still need recognition.
export function isSilent(samples) {
  let audible = false;
  for (const value of samples) {
    if (!Number.isFinite(value)) throw new Error('The decoded recording contains invalid audio samples.');
    if (Math.abs(value) > 0.00001) audible = true;
  }
  return !audible;
}
