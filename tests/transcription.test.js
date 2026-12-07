import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { SpectrogramTimeline, drawCaptionWords } from '../src/transcription/timeline.js';
import { captionWords, latestAudioQueue, Resampler, SAMPLE_RATE } from '../src/transcription/pcm.js';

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
  assert.deepEqual(captionWords(words, 0, 3, 40), [
    { text: 'yes', start: 42.7, end: 42.9 },
  ]);
  assert.deepEqual(captionWords(words, 3, 6, 40), [
    { text: 'yes', start: 42.9, end: 43.1 },
    { text: 'yes', start: 43.1, end: 43.3 },
  ]);
});

test('capture emits continuous 750 ms windows with 250 ms of context', async () => {
  let capture;
  const windows = [];
  const globals = {
    sampleRate: 16000,
    currentFrame: 160000,
    AudioWorkletProcessor: class { port = { postMessage(data) { windows.push(data); } }; },
    registerProcessor(_name, Processor) { capture = new Processor(); },
  };
  runInNewContext(await readFile(new URL('../src/transcription/capture.js', import.meta.url), 'utf8'), globals);

  for (let start = 0; start < 16000 * 2.5; start += 128) {
    globals.currentFrame = 160000 + start;
    capture.process([[Float32Array.from({ length: 128 }, (_, i) => start + i)]]);
  }

  assert.deepEqual(windows.map(({ pcm, start, end, windowTime }) => [pcm[0], pcm.at(-1), start, end, windowTime]), [
    [0, 15999, 0, .75, 10],
    [8000, 27999, .25, 1, 10.5],
    [20000, 39999, .25, 1, 11.25],
  ]);
});

test('delayed words move by the same columns as the sound, even after a speed change', () => {
  const t = new SpectrogramTimeline(8);
  t.advance(9, 1);
  t.advance(11, 4);
  assert.equal(t.xAt(10.25), 5.5);
  t.advance(12, 2);
  assert.equal(t.xAt(10.25), 3.5);
  t.advance(14, 3);
  assert.equal(t.xAt(10.25), .5);
  t.advance(15, 1);
  assert.equal(t.xAt(10.25), null);
  assert.equal(t.xAt(15), 7);
  assert.equal(t.xAt(16), null);
});

test('the canvas label and underline use the original word interval', () => {
  const t = new SpectrogramTimeline(20);
  t.advance(10, 1);
  t.advance(13, 12);
  t.advance(14, 3);
  const calls = [];
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      if (key === 'measureText') return () => ({ width: 4 });
      return (...args) => calls.push([key, ...args]);
    },
  });
  drawCaptionWords(ctx, [{ text: 'hello', start: 11, end: 12 }], t, 100, 60, 1);
  assert.ok(calls.some(c => c.join() === 'fillRect,8,149,4,1'));
  assert.ok(calls.some(c => c.join() === 'fillText,hello,10,144'));
  assert.ok(calls.some(c => c.join() === 'roundRect,0,102,20,46,6'));
});

test('the sender keeps one in-flight window and replaces stale waiting audio', () => {
  const sent = [];
  const queue = latestAudioQueue(audio => sent.push(audio));
  for (const audio of [0, 1, 2, 3]) queue.push(audio);
  assert.deepEqual(sent, [0]);
  queue.done();
  assert.deepEqual(sent, [0, 3]);
  queue.push(4);
  assert.deepEqual(sent, [0, 3]);
  queue.done();
  queue.done();
  assert.deepEqual(sent, [0, 3, 4]);
  queue.push(5);
  assert.deepEqual(sent, [0, 3, 4, 5]);
});

test('a corrected word survives later provisional updates without duplication', async () => {
  const { mergeCaptionWords } = await import('../src/transcription/timeline.js');
  const before = { text: 'before', start: 8, end: 8.3 };
  const rough = { text: 'mill', start: 8.95, end: 9.2 };
  const refined = { text: 'meals', start: 9.0, end: 9.22 };
  const next = { text: 'are', start: 9.35, end: 9.52 };
  const provisional = mergeCaptionWords([before], [rough], 8.9, false);
  const confirmed = mergeCaptionWords(provisional, [refined], undefined, true);
  assert.deepEqual(
    mergeCaptionWords(confirmed, [rough, next], 8.9, false),
    [before, { ...refined, confirmed: true }, next],
  );
});

test('short adjacent corrections and subsequent words stay on the timeline', async () => {
  const { mergeCaptionWords } = await import('../src/transcription/timeline.js');
  const rough = { text: 'habit', start: 1.01, end: 1.18 };
  const a = { text: 'a', start: 1.00, end: 1.08 };
  const bit = { text: 'bit', start: 1.08, end: 1.19 };
  const more = { text: 'more', start: 1.19, end: 1.30 };
  const corrected = [{ ...a, confirmed: true }, { ...bit, confirmed: true }];
  assert.deepEqual(mergeCaptionWords([rough], [a, bit], undefined, true), corrected);
  assert.deepEqual(mergeCaptionWords([rough], [bit, a], undefined, true), corrected);
  const acrossBoundary = mergeCaptionWords([rough], [a], undefined, true);
  assert.deepEqual(mergeCaptionWords(acrossBoundary, [bit], undefined, true), corrected);
  assert.deepEqual(mergeCaptionWords(corrected, [rough, more], .9, false), [...corrected, more]);
});
