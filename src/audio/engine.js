// Mic capture, AudioContext, and full-spectrum analyser

import { createPCMAnalyser } from './spectrum.js';

let audioContext = null;
let sourceNode = null;
let inputGain = null;
let fullAnalyser = null;

export async function initAudio() {
  audioContext = new AudioContext({ latencyHint: 'interactive' });

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });

  sourceNode = audioContext.createMediaStreamSource(stream);
  inputGain = audioContext.createGain();
  inputGain.gain.value = 1.0;
  sourceNode.connect(inputGain);

  // Read the newest waveform once the graph is running. Keep roughly 46 ms
  // of bass history at common device rates, including 96 kHz interfaces.
  const waveform = audioContext.createAnalyser();
  waveform.fftSize = 2 ** Math.round(Math.log2(audioContext.sampleRate * 2048 / 44100));
  inputGain.connect(waveform);
  fullAnalyser = createPCMAnalyser(target => waveform.getFloatTimeDomainData(target),
    audioContext.sampleRate, waveform.fftSize);

  // Close notes need narrower bins than the scrolling spectrum. Keep this
  // native FFT on the same input so chord recognition retains its resolution.
  const noteAnalyser = audioContext.createAnalyser();
  noteAnalyser.fftSize = Math.min(32768, 4 * waveform.fftSize);
  noteAnalyser.smoothingTimeConstant = 0;
  inputGain.connect(noteAnalyser);
  return { audioContext, inputGain, fullAnalyser, noteAnalyser };
}

export function getAudioContext() { return audioContext; }
export function getFullAnalyser() { return fullAnalyser; }
