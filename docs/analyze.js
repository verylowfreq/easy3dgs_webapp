// Reads a video inside the browser: evenly spaced frames, contact sheets and simple measurements. Nothing is uploaded.

export const FRAMES = 16;
const PER_SHEET = 4;
const PAIR_GAP = 0.5; // seconds between the two frames compared for motion

export const median = a => quantile(a, 0.5);
export function quantile(a, q) {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

export function toGray(rgba) {
  const g = new Float32Array(rgba.length / 4);
  for (let i = 0; i < g.length; i++) g[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  return g;
}

/** Variance of the Laplacian: low when the picture is blurred. */
export function sharpness(g, w, h) {
  let sum = 0, sq = 0, n = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
      sum += v; sq += v * v; n++;
    }
  return sq / n - (sum / n) ** 2;
}

/**
 * Block matching between two small gray frames. `move` is the median shift as a fraction of the width; `spread` is how
 * much the blocks disagree with the common shift (near 0 when the camera only turned: no parallax).
 */
export function motion(a, b, w, h, range = Math.round(w * 0.16)) {
  const size = 12, shifts = [];
  for (let by = range; by + size + range <= h; by += size)
    for (let bx = range; bx + size + range <= w; bx += size * 1.5) {
      let mean = 0, sq = 0;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const v = a[(by + y) * w + bx + x]; mean += v; sq += v * v; }
      mean /= size * size;
      if (sq / (size * size) - mean * mean < 60) continue; // a flat block matches anywhere
      let best = Infinity, dx = 0, dy = 0;
      for (let sy = -range; sy <= range; sy++)
        for (let sx = -range; sx <= range; sx++) {
          let cost = 0;
          for (let y = 0; y < size && cost < best; y += 2)
            for (let x = 0; x < size; x += 2) cost += Math.abs(a[(by + y) * w + bx + x] - b[(by + sy + y) * w + bx + sx + x]);
          if (cost < best) { best = cost; dx = sx; dy = sy; }
        }
      shifts.push([dx, dy]);
    }
  if (shifts.length < 4) return null;
  const mx = median(shifts.map(s => s[0])), my = median(shifts.map(s => s[1]));
  const size2 = median(shifts.map(s => Math.hypot(s[0], s[1])));
  const off = median(shifts.map(s => Math.hypot(s[0] - mx, s[1] - my)));
  return { move: size2 / w, spread: size2 >= 1 ? off / size2 : NaN };
}

const waitFor = (video, event, ms) => new Promise((resolve, reject) => {
  const done = fn => v => { clearTimeout(timer); video.removeEventListener(event, ok); video.removeEventListener('error', bad); fn(v); };
  const ok = done(resolve), bad = done(() => reject(new Error('decode')));
  const timer = setTimeout(bad, ms);
  video.addEventListener(event, ok);
  video.addEventListener('error', bad);
});

async function seek(video, t) {
  if (Math.abs(video.currentTime - t) < 0.001 && video.readyState >= 2) return;
  const seeked = waitFor(video, 'seeked', 15000);
  video.currentTime = t;
  await seeked;
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function grab(video, w) {
  const h = Math.max(2, Math.round(w * video.videoHeight / video.videoWidth));
  const ctx = canvas(w, h).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, w, h);
  return { g: toGray(ctx.getImageData(0, 0, w, h).data), w, h };
}

const stamp = t => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** Returns { metrics, sheets: Blob[], frames }. Throws Error('decode') when the browser can't read the video. */
export async function analyze(file, onProgress = () => {}, signal) {
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  video.muted = true; video.playsInline = true; video.preload = 'auto';
  try {
    const loaded = waitFor(video, 'loadeddata', 30000);
    video.src = url;
    video.load();
    await loaded;
    if (!video.videoWidth || !Number.isFinite(video.duration) || video.duration <= 0) throw new Error('decode');
    // Safari draws nothing until the video has played once
    try { await video.play(); video.pause(); } catch { /* autoplay refused: seeking still works elsewhere */ }

    const cellW = video.videoWidth >= video.videoHeight ? 768 : 512;
    const cellH = Math.round(cellW * video.videoHeight / video.videoWidth);
    const sharp = [], moves = [], spreads = [], lumas = [], sheets = [];
    let white = 0, black = 0, pixels = 0, sheet = null, ctx = null;
    for (let i = 0; i < FRAMES; i++) {
      if (signal?.aborted) throw new Error('aborted');
      const t = video.duration * (i + 0.5) / FRAMES;
      await seek(video, t);
      const slot = i % PER_SHEET;
      if (slot === 0) { sheet = canvas(cellW * 2, cellH * 2); ctx = sheet.getContext('2d'); }
      const x = (slot % 2) * cellW, y = Math.floor(slot / 2) * cellH;
      ctx.drawImage(video, x, y, cellW, cellH);
      ctx.font = 'bold 26px sans-serif';
      const label = stamp(t), lw = ctx.measureText(label).width + 20;
      ctx.fillStyle = 'rgba(0,0,0,.75)'; ctx.fillRect(x, y + cellH - 40, lw, 40);
      ctx.fillStyle = '#fff'; ctx.fillText(label, x + 10, y + cellH - 11);

      const big = grab(video, 640);
      sharp.push(sharpness(big.g, big.w, big.h));
      lumas.push(median(big.g));
      for (const v of big.g) { if (v >= 250) white++; else if (v <= 5) black++; }
      pixels += big.g.length;

      const small = grab(video, 160);
      const t2 = Math.min(t + PAIR_GAP, video.duration - 0.05);
      if (t2 - t > PAIR_GAP * 0.8) {
        await seek(video, t2);
        const next = grab(video, 160);
        const r = motion(small.g, next.g, small.w, small.h);
        if (r) { moves.push(r.move * 100); if (Number.isFinite(r.spread)) spreads.push(r.spread); }
      }
      if (slot === PER_SHEET - 1)
        sheets.push(await new Promise(res => sheet.toBlob(res, 'image/jpeg', 0.82)));
      onProgress((i + 1) / FRAMES);
    }
    return {
      frames: FRAMES,
      sheets,
      metrics: {
        duration: video.duration, width: video.videoWidth, height: video.videoHeight,
        sharpMedian: median(sharp), sharpLow: quantile(sharp, 0.1),
        motion: median(moves), spread: median(spreads),
        luma: median(lumas), white: white / pixels, black: black / pixels,
      },
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}
