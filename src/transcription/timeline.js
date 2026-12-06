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

// Keep real spectral columns for words that finish decoding after the
// live chart has moved on. This strip never controls the live scroll speed.
export class CaptionHistory {
  constructor(width, height, seconds = 10) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d');
    this.timeline = new SpectrogramTimeline(width);
    this.secondsPerColumn = seconds / width;
    this.time = null;
  }

  sample(source, sourceHeight, time) {
    this.time ??= time - this.secondsPerColumn;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const elapsedColumns = Math.floor((time - this.time) / this.secondsPerColumn);
    if (elapsedColumns <= 0) return;
    const columns = Math.min(width, elapsedColumns);
    this.ctx.drawImage(this.canvas, -columns, 0);
    this.ctx.clearRect(width - columns, 0, columns, height);
    this.ctx.drawImage(source, width - 1, 0, 1, sourceHeight, width - columns, 0, columns, height);
    this.time += elapsedColumns * this.secondsPerColumn;
    this.timeline.advance(this.time, columns);
  }

  draw(ctx, words, bottom, dpr) {
    const top = bottom - this.canvas.height;
    ctx.fillStyle = '#080a0c';
    ctx.fillRect(0, top, this.canvas.width, this.canvas.height);
    ctx.drawImage(this.canvas, 0, top);
    drawCaptionWords(ctx, words, this.timeline, bottom, dpr, top);
  }
}

export function drawCaptionWords(ctx, words, timeline, bottom, dpr, top = 0) {
  const width = timeline.times.length;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, top, width, bottom - top);
  ctx.clip();
  ctx.font = `600 ${14 * dpr}px system-ui, sans-serif`;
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
    const y = baseline - (3 + lane * 17) * dpr;
    ctx.strokeStyle = '#101219';
    ctx.lineWidth = 3 * dpr;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}
