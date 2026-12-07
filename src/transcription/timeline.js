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

export function drawCaptionWords(ctx, words, timeline, bottom, dpr) {
  const width = timeline.times.length;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, bottom);
  ctx.clip();
  ctx.font = `600 ${16 * dpr}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.lineJoin = 'round';
  const used = [-Infinity, -Infinity, -Infinity, -Infinity];
  const baseline = bottom - 5 * dpr;
  for (const { text, start, end } of words) {
    const x = timeline.xAt((start + end) / 2);
    if (x === null) continue;
    const left = timeline.xAt(Math.max(start, timeline.oldest)) ?? x;
    const right = timeline.xAt(Math.min(end, timeline.newest)) ?? x;
    ctx.fillStyle = '#8be7ff';
    ctx.fillRect(left, baseline, Math.max(dpr, right - left), dpr);
    const half = ctx.measureText(text).width / 2;
    const lane = used.findIndex(edge => edge + 4 * dpr <= x - half);
    if (lane < 0) continue;
    used[lane] = x + half;
    const y = baseline - (3 + lane * 20) * dpr;
    ctx.strokeStyle = '#101219';
    ctx.lineWidth = 4 * dpr;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x, y);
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
