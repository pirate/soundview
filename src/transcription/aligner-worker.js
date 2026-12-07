let assets, files;
const model = '/english-mfa-v3.1.0';
let onReady;
let aligner;
self.Module = {
  locateFile(name) {
    return files[name] ?? new URL(name, assets).href;
  },
  onRuntimeInitialized() {
    onReady();
  },
  printErr(text) {
    if (String(text).includes('Error')) console.error(text);
  },
};
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      ({ assets, files } = data);
      Module.mainScriptUrlOrBlob = new URL(
        'sherpa-onnx-wasm-main-fa.js',
        assets,
      ).href;
      const ready = new Promise((r) => {
        onReady = r;
      });
      importScripts(
        assets + 'sherpa-onnx-forced-aligner.js',
        assets + 'sherpa-onnx-wasm-main-fa.js',
      );
      await ready;
      aligner = new self.ForcedAligner(
        { modelDir: model, lexicon: model + '/lexicon.txt' },
        self.Module,
      );
      postMessage({ type: 'ready' });
      return;
    }
    const stream = aligner.createStream();
    try {
      stream.acceptWaveform(data.rate, data.pcm);
      const result = aligner.compute(
        stream,
        data.words.map((w) => w.text).join(' '),
      );
      const words = (
        result.tiers?.find((t) => t.name === 'words')?.intervals ?? []
      )
        .filter((w) => w.text)
        .map((w) => ({
          text: w.text,
          start: w.start + data.start,
          end: w.end + data.start,
        }));
      postMessage({ type: 'aligned', words });
    } finally {
      stream.free();
    }
  } catch (e) {
    postMessage({ type: 'error', message: e.stack || e.message });
  }
};
