export const SAMPLE_RATE = 16000;

// Integrate input samples over each output sample's interval, so a 48 kHz
// microphone isn't downsampled by just discarding two out of three samples.
export class Resampler {
  constructor(inputRate) {
    this.ratio = inputRate / SAMPLE_RATE;
    this.remaining = this.ratio;
    this.sum = 0;
  }

  push(input, emit) {
    for (const sample of input) {
      let width = 1;
      while (width > 0) {
        const used = Math.min(width, this.remaining);
        this.sum += sample * used;
        width -= used;
        this.remaining -= used;
        if (this.remaining < 1e-9) {
          emit(this.sum / this.ratio);
          this.remaining = this.ratio;
          this.sum = 0;
        }
      }
    }
  }
}

export function captionText(words, start, end) {
  // The encoder sees context on both sides of each window. Assign each
  // recognized word to one window by its audio position, not its spelling.
  return words.filter(word => {
    const midpoint = (word.start_time + word.end_time) / 2;
    return midpoint >= start && midpoint < end;
  }).map(word => word.text).join(' ');
}
