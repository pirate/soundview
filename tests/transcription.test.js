import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { captionText, Resampler, SAMPLE_RATE } from '../src/transcription/pcm.js';

for (const inputRate of [44100, 48000, 96000]) {
  test(`resamples ${inputRate} Hz across the worklet's 128-frame boundaries`, () => {
    const samples = new Float32Array(inputRate).fill(.25);
    const processor = new Resampler(inputRate);
    const output = [];
    for (let i = 0; i < samples.length; i += 128) {
      processor.push(samples.subarray(i, i + 128), value => output.push(value));
    }
    assert.equal(output.length, SAMPLE_RATE);
    assert.ok(output.every(x => Math.abs(x - .25) < 1e-8));
  });
}

test('adjacent windows take a boundary word only once without collapsing repeats', () => {
  const words = [
    { text: 'yes', start_time: 2.7, end_time: 2.9 },
    { text: 'yes', start_time: 2.9, end_time: 3.1 },
    { text: 'yes', start_time: 3.1, end_time: 3.3 },
  ];
  assert.equal(captionText(words, 0, 3), 'yes');
  assert.equal(captionText(words, 3, 6), 'yes yes');
});

test('capture emits continuous three-second windows with half a second of context', async () => {
  let capture;
  const windows = [];
  runInNewContext(await readFile(new URL('../src/transcription/capture.js', import.meta.url), 'utf8'), {
    sampleRate: 16000,
    AudioWorkletProcessor: class { port = { postMessage(data) { windows.push(data); } }; },
    registerProcessor(_name, Processor) { capture = new Processor(); },
  });

  for (let start = 0; start < 16000 * 10; start += 128) {
    capture.process([[Float32Array.from({ length: 128 }, (_, i) => start + i)]]);
  }

  assert.deepEqual(windows.map(({ pcm, start, end }) => [pcm[0], pcm.at(-1), start, end]), [
    [0, 55999, 0, 3],
    [40000, 103999, .5, 3.5],
    [88000, 151999, .5, 3.5],
  ]);
});
