// Captions use audio time, but the image moves by actual drawn columns,
// which can vary with the speed slider, viewport, and render cadence.
export class SpectrogramTimeline {
  constructor(width) {
    this.times = new Float64Array(width);
    this.count = 0;
    this.next = 0;
  }

  at(index) {
    const { length } = this.times;
    return this.times[(this.next - this.count + index + length) % length];
  }

  get oldest() { return this.count ? this.at(0) : Infinity; }
  get newest() { return this.count ? this.at(this.count - 1) : -Infinity; }

  advance(time, columns) {
    if (!columns) return;
    const width = this.times.length;
    const previous = this.count ? this.newest : time;
    for (let i = Math.max(1, columns - width + 1); i <= columns; i++) {
      this.times[this.next] = previous + (time - previous) * i / columns;
      this.next = (this.next + 1) % width;
      this.count = Math.min(width, this.count + 1);
    }
  }

  xAt(time) {
    if (time < this.oldest || time > this.newest) return null;
    let lo = 0;
    let hi = this.count - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (this.at(mid) <= time) lo = mid;
      else hi = mid - 1;
    }
    const x = this.times.length - this.count + lo;
    if (lo === this.count - 1) return x;
    return x + (time - this.at(lo)) / (this.at(lo + 1) - this.at(lo));
  }
}

export function drawCaptionWords(ctx, words, timeline, top, height, dpr) {
  const width = timeline.times.length;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, width, Math.max(height, 51 * dpr));
  ctx.clip();
  ctx.font = `600 ${42 * dpr}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const rowHeight = 51 * dpr;
  const rowTop = top + Math.max(0, Math.round((height / 3 - rowHeight) / 2));
  const used = Array(Math.max(1, Math.min(3, Math.floor((top + height - rowTop) / rowHeight)))).fill(-Infinity);
  for (const { text, start, end } of words) {
    const x = timeline.xAt((start + end) / 2);
    if (x === null) continue;
    const left = timeline.xAt(Math.max(start, timeline.oldest)) ?? x;
    const right = timeline.xAt(Math.min(end, timeline.newest)) ?? x;
    const half = Math.min(width / 2, ctx.measureText(text).width / 2 + 8 * dpr);
    const center = Math.max(half, Math.min(width - half, x));
    const lane = used.findIndex(edge => edge + 3 * dpr <= center - half);
    if (lane < 0) continue;
    used[lane] = center + half;
    const y = rowTop + lane * rowHeight + 44 * dpr;
    ctx.fillStyle = '#8be7ff';
    ctx.fillRect(left, y + 5 * dpr, Math.max(dpr, right - left), dpr);
    // Only the word gets a backdrop; the spectrogram and its time marker
    // stay visible, including when text is nudged at the canvas edges.
    ctx.beginPath();
    ctx.roundRect(center - half, y - 42 * dpr, 2 * half, 46 * dpr, 6 * dpr);
    ctx.fillStyle = 'rgba(9, 13, 20, .88)';
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(text, center, y);
  }
  ctx.restore();
}


// A late Fluid Speech Pro result replaces the provisional words over that
// sound; a newer streaming guess must never replace an accepted correction.
export function mergeCaptionWords(previous, words, replaceFrom, confirmed) {
  const middle = word => (word.start + word.end) / 2;
  const overlaps = (a, b) =>
    (a.start < middle(b) && middle(b) < a.end) ||
    (b.start < middle(a) && middle(a) < b.end);
  let current;
  if (confirmed) {
    // The correction worker already assigns each word to one audio window.
    // Only replace guesses, not neighboring words accepted from another window.
    current = previous.filter(existing => existing.confirmed ||
      !words.some(word => overlaps(existing, word)));
    current.push(...words.map(word => ({ ...word, confirmed: true })));
  } else {
    current = previous.filter(word =>
      word.confirmed || replaceFrom === undefined || middle(word) < replaceFrom);
    const corrections = current.filter(word => word.confirmed);
    current.push(...words.filter(word => !corrections.some(existing => overlaps(existing, word))));
  }
  return current.sort((a, b) => a.start - b.start);
}
