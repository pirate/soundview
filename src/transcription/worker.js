import { loadModel } from './model.js';
import { captionWords, Resampler, SAMPLE_RATE } from './pcm.js';

let model;

async function decode({ pcm, rate, start, end, windowTime }) {
  try {
    let sum = 0;
    for (const sample of pcm) sum += sample * sample;
    if (sum / pcm.length < 1e-7) return;
    const audio = new Float32Array(Math.floor(pcm.length * SAMPLE_RATE / rate));
    let index = 0;
    new Resampler(rate).push(pcm, sample => { audio[index++] = sample; });
    const result = await model.transcribe(audio, SAMPLE_RATE, { returnTimestamps: true, enableProfiling: false });
    const words = captionWords(result.words, start, end, windowTime);
    if (words.length) self.postMessage({ type: 'caption', words });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message });
  } finally {
    self.postMessage({ type: 'audio-done' });
  }
}

self.onmessage = async ({ data }) => {
  if (data.type === 'load') {
    try {
      let downloading = false;
      model = await loadModel(() => {
        if (!downloading) self.postMessage({ type: 'download' });
        downloading = true;
      });
      self.postMessage({ type: 'ready' });
    } catch (error) {
      self.postMessage({ type: 'error', message: error.message });
    }
  } else if (data.type === 'audio') {
    await decode(data);
  }
};
