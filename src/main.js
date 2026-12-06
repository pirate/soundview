// Boot sequence: audio engine -> feature store -> scene engine -> visual layers

import { captionHistorySeconds } from './transcription/timeline.js';
import { initCaptions } from './transcription/live.js';
import { initAudio } from './audio/engine.js';
import { createFilterbank } from './audio/filterbank.js';
import { initPitch } from './audio/pitch.js';
import { initFeatures, updateFeatures } from './audio/features.js';
import { initScene, addLayer, setPreRenderHook, renderLoop } from './scene/engine.js';
import { createSpectrumWall, setSensitivity, setScrollSpeed } from './scene/layers/spectrum-wall.js';

const overlay = document.getElementById('overlay');
const startBtn = document.getElementById('start-btn');

startBtn.addEventListener('click', async () => {
  try {
    // 1. Audio pipeline
    const { audioContext, inputGain, fullAnalyser, noteAnalyser } = await initAudio();
    createFilterbank(audioContext, inputGain);
    initPitch(audioContext.sampleRate);
    initFeatures(fullAnalyser, audioContext.sampleRate, noteAnalyser.fftSize);
    const noteSpectrum = new Float32Array(noteAnalyser.frequencyBinCount);

    // 2. Scene (no canvas needed — spectrogram creates its own)
    initScene();

    // 3. Pre-render hook: extract audio features each frame
    setPreRenderHook(() => {
      noteAnalyser.getFloatFrequencyData(noteSpectrum);
      for (let i = 0; i < noteSpectrum.length; i++) noteSpectrum[i] = Math.max(-150, noteSpectrum[i]);
      updateFeatures(noteSpectrum);
    });

    // 4. Visual layers
    const spectrumWall = createSpectrumWall(
      audioContext.sampleRate, fullAnalyser.fftSize, noteSpectrum, () => audioContext.currentTime,
    );
    addLayer(spectrumWall);

    // 5. Control sliders
    const sensSlider = document.getElementById('sensitivity');
    const sensVal = document.getElementById('sensitivity-val');
    sensSlider.addEventListener('input', () => {
      const v = Number(sensSlider.value);
      setSensitivity(v);
      sensVal.textContent = v;
    });

    const speedSlider = document.getElementById('scroll-speed');
    const speedVal = document.getElementById('scroll-speed-val');
    const speedUnit = document.getElementById('scroll-speed-unit');
    let captionsActive = false;
    function updateSpeed() {
      const v = Number(speedSlider.value);
      setScrollSpeed(v);
      speedVal.textContent = captionsActive ? Math.round(captionHistorySeconds(v)) : v;
      speedUnit.textContent = captionsActive ? 's' : 'px';
    }
    speedSlider.addEventListener('input', updateSpeed);
    initCaptions(audioContext, inputGain, {
      onActive(active) {
        captionsActive = active;
        spectrumWall.setCaptions(active);
        updateSpeed();
      },
      onWords: words => spectrumWall.addCaptionWords(words),
    });

    // 6. Go
    renderLoop();
    overlay.classList.add('hidden');
  } catch (err) {
    console.error('Failed to start:', err);
    startBtn.textContent = 'error: ' + err.message;
  }
});
