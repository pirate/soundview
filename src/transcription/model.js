const MODEL = 'https://huggingface.co/FluidVoice-Labs/fluid-speech-pro-onnx/resolve/fa588e9f87f1b9ad0ca2e2d8f7eaf84dc3803581/';
const RUNTIME = 'https://esm.sh/parakeet.js@1.4.4/parakeet';
const encoder = 'encoder-model.int8.onnx';
const decoder = 'decoder_joint-model.int8.onnx';

export async function loadModel() {
  // Keep the branch-based Pages deployment usable without a build step.
  const { ParakeetModel } = await import(/* @vite-ignore */ RUNTIME);
  // This export uses 8-bit MatMulNBits; the WebGPU kernel supports only 4-bit weights.
  return ParakeetModel.fromUrls({
    backend: 'wasm',
    encoderUrl: MODEL + encoder,
    decoderUrl: MODEL + decoder,
    encoderDataUrl: MODEL + encoder + '.data',
    decoderDataUrl: MODEL + decoder + '.data',
    tokenizerUrl: MODEL + 'vocab.txt',
    filenames: { encoder, decoder },
    wasmPaths: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.1/dist/',
    cpuThreads: Math.min(navigator.hardwareConcurrency || 1, 4),
  });
}
