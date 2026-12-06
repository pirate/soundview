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

export function captionWords(words, start, end, windowTime) {
  // Assign overlapping words to one window by midpoint, then move their
  // timestamps from model input time to the shared AudioContext clock.
  return words.filter(word => {
    const midpoint = (word.start_time + word.end_time) / 2;
    return midpoint >= start && midpoint < end;
  }).map(word => ({
    text: word.text,
    start: windowTime + word.start_time,
    end: windowTime + word.end_time,
  }));
}

// Backpressure belongs on the sender: a busy WASM worker cannot drain
// already-posted messages to drop them.
export function latestAudioQueue(send) {
  let busy = false;
  let waiting;
  function push(audio) {
    if (busy) {
      waiting = audio;
      return;
    }
    busy = true;
    send(audio);
  }
  return {
    push,
    done() {
      busy = false;
      if (waiting === undefined) return;
      const audio = waiting;
      waiting = undefined;
      push(audio);
    },
  };
}
