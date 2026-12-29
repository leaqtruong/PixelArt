import sharp from 'sharp';

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function preparePalette(hexColors) {
  return hexColors.map((hex) => hexToRgb(hex));
}

function nearestColor(r, g, b, palette) {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let i = 0; i < palette.length; i += 1) {
    const [pr, pg, pb] = palette[i];
    const dr = r - pr;
    const dg = g - pg;
    const db = b - pb;
    const distance = dr * dr + dg * dg + db * db;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return palette[best];
}

function applyPaletteInPlace(data, width, height, hexColors, { dither = false } = {}) {
  if (!hexColors.length) return;
  const palette = preparePalette(hexColors);
  const strength = 40;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (data[offset + 3] === 0) continue;

      let r = data[offset];
      let g = data[offset + 1];
      let b = data[offset + 2];

      if (dither) {
        const shift = (BAYER_4X4[y % 4][x % 4] / 16 - 0.5) * strength;
        r = Math.max(0, Math.min(255, r + shift));
        g = Math.max(0, Math.min(255, g + shift));
        b = Math.max(0, Math.min(255, b + shift));
      }

      const [nr, ng, nb] = nearestColor(r, g, b, palette);
      data[offset] = nr;
      data[offset + 1] = ng;
      data[offset + 2] = nb;
    }
  }
}

async function readRgba(buffer) {
  const { data, info } = await sharp(buffer)
    .rotate()
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

function encodePng(data, width, height, channels) {
  return sharp(data, { raw: { width, height, channels } })
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/**
 * Downscale an image to a native pixel-art resolution.
 * `kernel: 'nearest'` keeps AI pixel output crisp; 'lanczos3' is better for photos.
 */
export async function pixelate(buffer, { width, height, palette = [], dither = false, kernel = 'lanczos3' }) {
  const resized = await sharp(buffer)
    .rotate()
    .resize(width, height, { kernel, fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { data, info } = resized;
  if (palette.length) applyPaletteInPlace(data, info.width, info.height, palette, { dither });
  return encodePng(data, info.width, info.height, info.channels);
}

/** Map an already native-size image onto a palette without resizing. */
export async function quantize(buffer, { palette = [], dither = false }) {
  if (!palette.length) return sharp(buffer).png({ compressionLevel: 9 }).toBuffer();
  const { data, width, height, channels } = await readRgba(buffer);
  applyPaletteInPlace(data, width, height, palette, { dither });
  return encodePng(data, width, height, channels);
}

/** Quantize to a fixed colour count using libvips' palette encoder. */
export async function reduceColors(buffer, colors = 16, dither = false) {
  const colours = Math.max(2, Math.min(256, Number(colors) || 16));
  return sharp(buffer)
    .png({ palette: true, colours, dither: dither ? 1 : 0, compressionLevel: 9 })
    .toBuffer();
}

/**
 * Remove a flat, border-connected background (common for SDXL sprite output).
 * Only pixels connected to the image edges are cleared, so interior colours stay.
 */
export async function removeFlatBackground(buffer, { tolerance = 10 } = {}) {
  const { data, width, height, channels } = await readRgba(buffer);
  if (channels !== 4) return buffer;

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  const sample = (x, y) => {
    const i = (y * width + x) * 4;
    if (data[i + 3] === 0) return;
    sumR += data[i];
    sumG += data[i + 1];
    sumB += data[i + 2];
    count += 1;
  };
  for (let x = 0; x < width; x += 1) {
    sample(x, 0);
    sample(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    sample(0, y);
    sample(width - 1, y);
  }
  if (!count) return encodePng(data, width, height, channels);

  const bgR = sumR / count;
  const bgG = sumG / count;
  const bgB = sumB / count;
  const maxDistance = tolerance * tolerance * 3;

  const visited = new Uint8Array(width * height);
  const stack = [];
  const push = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const index = y * width + x;
    if (visited[index]) return;
    visited[index] = 1;
    const offset = index * 4;
    if (data[offset + 3] === 0) {
      stack.push(index);
      return;
    }
    const dr = data[offset] - bgR;
    const dg = data[offset + 1] - bgG;
    const db = data[offset + 2] - bgB;
    if (dr * dr + dg * dg + db * db <= maxDistance) stack.push(index);
  };

  for (let x = 0; x < width; x += 1) {
    push(x, 0);
    push(x, height - 1);
  }
  for (let y = 0; y < height; y += 1) {
    push(0, y);
    push(width - 1, y);
  }

  while (stack.length) {
    const index = stack.pop();
    const x = index % width;
    const y = Math.floor(index / width);
    data[index * 4 + 3] = 0;
    push(x + 1, y);
    push(x - 1, y);
    push(x, y + 1);
    push(x, y - 1);
  }

  // Second pass: clear enclosed background gaps (between legs, under arms, etc.)
  // that the border flood-fill cannot reach. Only very flat, tightly bg-matched
  // components are removed so grey armour, shields and blade highlights survive.
  const holeDistance = Math.min(tolerance, 16) ** 2;
  const minHoleArea = Math.max(8, Math.round(width * height * 0.002));
  const holeSeen = new Uint8Array(width * height);
  const colorDistance = (index) => {
    const offset = index * 4;
    const dr = data[offset] - bgR;
    const dg = data[offset + 1] - bgG;
    const db = data[offset + 2] - bgB;
    return dr * dr + dg * dg + db * db;
  };

  for (let start = 0; start < width * height; start += 1) {
    if (holeSeen[start] || visited[start] || data[start * 4 + 3] === 0) continue;
    if (colorDistance(start) > holeDistance) continue;

    const component = [];
    const queue = [start];
    holeSeen[start] = 1;
    let minY = height;
    while (queue.length) {
      const index = queue.pop();
      component.push(index);
      const x = index % width;
      const y = Math.floor(index / width);
      if (y < minY) minY = y;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (holeSeen[next] || visited[next] || data[next * 4 + 3] === 0) continue;
        if (colorDistance(next) > holeDistance) continue;
        holeSeen[next] = 1;
        queue.push(next);
      }
    }
    if (component.length < minHoleArea) continue;
    // Guard: only lower-body gaps (between legs / feet). This keeps grey metal
    // highlights on hammers, shields and weapons that share the background tone.
    if (minY < height * 0.55) continue;

    let sum = 0;
    let sumSq = 0;
    for (const index of component) {
      const distance = colorDistance(index);
      sum += distance;
      sumSq += distance * distance;
    }
    const mean = sum / component.length;
    const std = Math.sqrt(Math.max(0, sumSq / component.length - mean * mean));
    if (mean > 36 || std > 25) continue;

    for (const index of component) data[index * 4 + 3] = 0;
  }

  return encodePng(data, width, height, channels);
}

export async function imageInfo(buffer) {
  const meta = await sharp(buffer).metadata();
  return { width: meta.width || 0, height: meta.height || 0, format: meta.format || 'png' };
}

/** Build a larger preview with hard pixel edges (used server-side only when needed). */
export async function upscaleNearest(buffer, factor = 8) {
  const meta = await sharp(buffer).metadata();
  const width = (meta.width || 1) * factor;
  const height = (meta.height || 1) * factor;
  return sharp(buffer)
    .resize(width, height, { kernel: 'nearest' })
    .png({ compressionLevel: 9 })
    .toBuffer();
}
