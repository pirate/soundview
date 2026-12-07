let assets, files;
let initialized;
self.Module = {
  locateFile(name) {
    if (name === 'sherpa-onnx-wasm-main-asr.wasm')
      return files['sherpa-onnx-wasm-main-asr-v1.12.32.wasm'];
    return files[name] ?? new URL(name, assets).href;
  },
  onRuntimeInitialized() {
    initialized();
  },
  print(text) {
    console.log(text);
  },
  printErr(text) {
    if (/error/i.test(text)) console.log(text);
  },
};
let recog,
  stream,
  epoch,
  next,
  prior = '',
  history = [];
function toWords(result) {
  const words = [];
  let part;
  for (let i = 0; i < result.tokens.length; i++) {
    const tok = result.tokens[i],
      t = epoch + result.timestamps[i];
    if (!part || /^[ ▁]/.test(tok)) {
      if (part) words.push(part);
      part = { text: tok.trim().replace(/^▁/, ''), start: t, end: t + 0.04 };
    } else {
      part.text += tok;
      part.end = t + 0.04;
    }
  }
  if (part) words.push(part);
  return words.filter((w) => w.text);
}

let forceAlign;
function alignRequest(request, transfer) {
  return new Promise((resolve, reject) => {
    forceAlign.onmessage = ({ data }) =>
      data.type === 'error' ? reject(Error(data.message)) : resolve(data);
    forceAlign.onerror = (event) => reject(Error(event.message));
    forceAlign.postMessage(request, transfer);
  });
}
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      ({ assets, files } = data);
      Module.mainScriptUrlOrBlob = new URL(
        'sherpa-onnx-wasm-main-asr-v1.12.32.js',
        assets,
      ).href;
      forceAlign = new Worker(new URL('aligner-worker.js', self.location.href));
      const alignerReady = alignRequest({ type: 'load', assets, files });
      alignerReady.catch(() => {});
      const ready = new Promise((resolve) => {
        initialized = resolve;
      });
      importScripts(
        assets + 'sherpa-onnx-asr-v1.12.32.js',
        assets + 'sherpa-onnx-wasm-main-asr-v1.12.32.js',
      );
      await ready;
      const names = [
        'encoder.int8.onnx',
        'decoder.onnx',
        'joiner.int8.onnx',
        'tokens.txt',
        'bpe.model',
      ];
      await Promise.all(
        names.map(async (name) => {
          const r = await fetch(files[name]);
          if (!r.ok) throw Error(name + ' ' + r.status);
          Module.FS_createDataFile(
            '/',
            name,
            new Uint8Array(await r.arrayBuffer()),
            true,
            false,
            true,
          );
        }),
      );
      recog = createOnlineRecognizer(Module, {
        featConfig: { sampleRate: 16000, featureDim: 80 },
        modelConfig: {
          transducer: {
            encoder: '/encoder.int8.onnx',
            decoder: '/decoder.onnx',
            joiner: '/joiner.int8.onnx',
          },
          tokens: '/tokens.txt',
          modelingUnit: 'bpe',
          bpeVocab: '/bpe.model',
          provider: 'cpu',
          numThreads: 1,
        },
        decodingMethod: 'greedy_search',
        enableEndpoint: 1,
        rule1MinTrailingSilence: 2.4,
        rule2MinTrailingSilence: 1.4,
        rule3MinUtteranceLength: 30,
      });
      stream = recog.createStream();
      await alignerReady;
      postMessage({ type: 'ready' });
    } else if (data.type === 'audio') {
      if (next !== undefined && Math.abs(data.windowTime - next) > 0.001) {
        recog.reset(stream);
        epoch = data.windowTime;
        history = [];
        prior = '';
      }
      epoch ??= data.windowTime;
      next = data.windowTime + data.pcm.length / data.rate;
      stream.acceptWaveform(data.rate, data.pcm);
      while (recog.isReady(stream)) recog.decode(stream);
      history.push(data);
      while (history[0].windowTime < next - 8) history.shift();
      const result = recog.getResult(stream);
      // The recognizer's snapshots are cumulative. Bound them on pauses so a
      // long microphone session doesn't repeatedly copy its entire transcript.
      const ended = recog.isEndpoint(stream);
      if (prior !== result.text) {
        prior = result.text;
        const newest = toWords(result)
          .slice(-8)
          .map((w) => ({
            ...w,
            text: w.text.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''),
          }))
          .filter((w) => w.text);
        if (newest.length) {
          const availableStart = history[0].windowTime;
          const rate = data.rate;
          const startFrame = Math.max(
            0,
            Math.floor((newest[0].start - 0.8 - availableStart) * rate),
          );
          const count = Math.max(
            0,
            Math.round((next - availableStart) * rate) - startFrame,
          );
          const start = availableStart + startFrame / rate;
          const pcm = new Float32Array(count);
          for (const chunk of history) {
            const j = Math.round((chunk.windowTime - start) * rate);
            const n = Math.min(chunk.pcm.length, count - j);
            if (n > Math.max(0, -j))
              pcm.set(chunk.pcm.subarray(Math.max(0, -j), n), Math.max(0, j));
          }
          if (count > 0) {
            const aligned = await alignRequest(
              { type: 'align', words: newest, rate, pcm, start },
              [pcm.buffer],
            );
            if (aligned.words.length)
              postMessage({
                type: 'caption',
                words: aligned.words,
                replaceFrom: aligned.words[0].start - 0.1,
              });
          }
        }
      }
      if (ended) {
        recog.reset(stream);
        history = [];
        epoch = next;
        prior = '';
      }
      postMessage({ type: 'audio-done' });
    }
  } catch (e) {
    postMessage({ type: 'error', message: e.stack || e.message });
  }
};
