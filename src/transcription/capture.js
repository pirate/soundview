class CaptionCapture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.core = 3 * sampleRate;
    this.overlap = Math.round(sampleRate / 2);
    this.window = new Float32Array(this.core + 2 * this.overlap);
    this.left = 0;
    this.used = 0;
  }

  process(inputs) {
    const mono = inputs[0][0];
    if (!mono) return true;
    for (const sample of mono) {
      this.window[this.used++] = sample;
      if (this.used !== this.left + this.core + this.overlap) continue;
      const pcm = this.window.slice(0, this.used);
      const start = this.left / sampleRate;
      const end = start + this.core / sampleRate;
      this.window.copyWithin(0, this.used - 2 * this.overlap, this.used);
      this.left = this.overlap;
      this.used = 2 * this.overlap;
      this.port.postMessage({ pcm, rate: sampleRate, start, end }, [pcm.buffer]);
    }
    return true;
  }
}

registerProcessor('caption-capture', CaptionCapture);
