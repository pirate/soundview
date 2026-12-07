import { localModelAsset, modelDirectory } from './cache.js';

const ASSET_NAMES = [
  'encoder.int8.onnx',
  'decoder.onnx',
  'joiner.int8.onnx',
  'tokens.txt',
  'bpe.model',
  'sherpa-onnx-wasm-main-asr-v1.12.32.wasm',
  'sherpa-onnx-wasm-main-fa.wasm',
  'sherpa-onnx-wasm-main-fa.data',
];

export async function startFastCaptions(
  context,
  input,
  { capture, onWords, onDownload, onFailure, signal },
) {
  const assets = new URL('./assets/captions/', document.baseURI).href;
  const response = await fetch(new URL('manifest.json', assets), { signal });
  if (!response.ok) throw new Error('Fast English caption assets unavailable');
  const manifest = await response.json();
  const directory = await modelDirectory(manifest.revision);
  const files = {};
  let worker, node;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    signal.removeEventListener('abort', stop);
    worker?.terminate();
    if (node) {
      input.disconnect(node);
      node.disconnect();
      node.port.close();
    }
    for (const url of Object.values(files)) {
      if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    }
  };

  try {
    signal.throwIfAborted();
    signal.addEventListener('abort', stop, { once: true });
    for (const name of ASSET_NAMES) {
      const size = manifest.files[name];
      if (!Number.isSafeInteger(size) || size <= 0)
        throw new Error('Incomplete caption asset manifest');
      const url = await localModelAsset(
        directory,
        new URL(name, assets).href,
        size,
        onDownload,
      );
      if (stopped) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
        signal.throwIfAborted();
      }
      files[name] = url;
    }

    worker = new Worker(new URL('./fast-worker.js', import.meta.url));
    let started = false,
      busy = false,
      waiting = [];
    const pump = () => {
      if (busy || stopped || !waiting.length) return;
      const audio = waiting.shift();
      busy = true;
      worker.postMessage({ type: 'audio', ...audio }, [audio.pcm.buffer]);
    };
    await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), {
        once: true,
      });
      const fail = (message) => {
        const error = new Error(message);
        if (!started) reject(error);
        else {
          stop();
          onFailure(error);
        }
      };
      worker.onerror = (event) => fail(event.message);
      worker.onmessage = ({ data }) => {
        if (stopped) return;
        if (data.type === 'ready') resolve();
        else if (data.type === 'error') fail(data.message);
        else if (data.type === 'caption') onWords(data.words, data.replaceFrom);
        else if (data.type === 'audio-done') {
          busy = false;
          pump();
        }
      };
      worker.postMessage({ type: 'load', assets, files });
    });
    await capture();
    signal.throwIfAborted();
    node = new AudioWorkletNode(context, 'caption-capture', {
      processorOptions: { streaming: true },
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    node.port.onmessage = ({ data }) => {
      // A streaming model needs contiguous audio. If it falls behind, discard
      // the whole waiting segment so the worker can reset at the next gap.
      if (waiting.length >= 5) waiting = [];
      waiting.push(data);
      pump();
    };
    node.onprocessorerror = () => {
      stop();
      onFailure(new Error('Fast caption audio worklet stopped'));
    };
    input.connect(node);
    node.connect(context.destination);
    started = true;
    return stop;
  } catch (error) {
    stop();
    throw error;
  }
}
