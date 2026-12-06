import { localModelAsset, modelDirectory } from './cache.js';

const REVISION = 'fa588e9f87f1b9ad0ca2e2d8f7eaf84dc3803581';
const MODEL = `https://huggingface.co/FluidVoice-Labs/fluid-speech-pro-onnx/resolve/${REVISION}/`;
const RUNTIME = 'https://esm.sh/parakeet.js@1.4.4/parakeet';
const encoder = 'encoder-model.int8.onnx';
const decoder = 'decoder_joint-model.int8.onnx';

export async function loadModel(onDownload) {
  // Keep the branch-based Pages deployment usable without a build step.
  const { ParakeetModel } = await import(/* @vite-ignore */ RUNTIME);
  const directory = await modelDirectory(REVISION);
  const urls = [];
  async function asset(name, bytes) {
    const url = await localModelAsset(directory, MODEL + name, bytes, onDownload);
    urls.push(url);
    return url;
  }
  try {
    const encoderUrl = await asset(encoder, 955592);
    const decoderUrl = await asset(decoder, 8586);
    const encoderDataUrl = await asset(encoder + '.data', 745971712);
    const decoderDataUrl = await asset(decoder + '.data', 53817344);
    const tokenizerUrl = await asset('vocab.txt', 93939);
    // This export uses 8-bit MatMulNBits; the WebGPU kernel supports only 4-bit weights.
    return await ParakeetModel.fromUrls({
      backend: 'wasm', encoderUrl, decoderUrl, encoderDataUrl, decoderDataUrl, tokenizerUrl,
      filenames: { encoder, decoder },
      wasmPaths: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.1/dist/',
      cpuThreads: Math.min(navigator.hardwareConcurrency || 1, 4),
    });
  } finally {
    for (const url of urls) if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
}
