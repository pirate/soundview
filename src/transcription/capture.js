class CaptionCapture extends AudioWorkletProcessor {
  constructor({ processorOptions } = {}) {
    super();
    this.core = Math.round((processorOptions?.streaming ? .08 : .75) * sampleRate);
    this.overlap = processorOptions?.streaming ? 0 : Math.round(.25 * sampleRate);
    this.window = new Float32Array(this.core + 2 * this.overlap);
    this.left = 0;
    this.used = 0;
  }

  process(inputs) {
    const mono = inputs[0][0];
    if (!mono) return true;
    for (let index = 0; index < mono.length; index++) {
      if (!this.used) this.windowFrame = currentFrame + index;
      this.window[this.used++] = mono[index];
      if (this.used !== this.left + this.core + this.overlap) continue;
      const pcm = this.window.slice(0, this.used);
      const start = this.left / sampleRate;
      const end = start + this.core / sampleRate;
      const windowTime = this.windowFrame / sampleRate;
      const advance = this.used - 2 * this.overlap;
      this.window.copyWithin(0, advance, this.used);
      this.windowFrame += advance;
      this.left = this.overlap;
      this.used = 2 * this.overlap;
      this.port.postMessage({ pcm, rate: sampleRate, start, end, windowTime }, [pcm.buffer]);
    }
    return true;
  }
}

registerProcessor('caption-capture', CaptionCapture);
