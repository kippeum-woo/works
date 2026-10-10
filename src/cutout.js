const OPAQUE_MIN = 80;
const OPAQUE_RATIO_MIN = 0.012;

export function removeBackground(data, width, height, options = {}) {
  const rgba = new Uint8ClampedArray(data);
  const total = width * height;
  if (width < 2 || height < 2 || rgba.length < total * 4) {
    return { ok: false, reason: "empty_cutout", opaque: 0, rgba, width, height };
  }

  const flat = options.flatThreshold ?? 48;
  const local = options.localThreshold ?? 18;
  const median = cornerMedian(rgba, width, height);
  const bg = new Uint8Array(total);
  const qx = new Int32Array(total);
  const qy = new Int32Array(total);
  let qe = 0;

  const push = (x, y) => {
    const i = y * width + x;
    if (bg[i]) return;
    bg[i] = 1;
    qx[qe] = x;
    qy[qe] = y;
    qe += 1;
  };

  for (let x = 0; x < width; x += 1) {
    considerSeed(x, 0);
    considerSeed(x, height - 1);
  }
  for (let y = 1; y < height - 1; y += 1) {
    considerSeed(0, y);
    considerSeed(width - 1, y);
  }

  function considerSeed(x, y) {
    const p = (y * width + x) * 4;
    if (dist(rgba[p], rgba[p + 1], rgba[p + 2], median) <= flat) push(x, y);
  }

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let qs = 0;
  while (qs < qe) {
    const x = qx[qs];
    const y = qy[qs];
    qs += 1;
    const bi = (y * width + x) * 4;
    for (const [dx, dy] of dirs) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const ni = ny * width + nx;
      if (bg[ni]) continue;
      const pi = ni * 4;
      const closeToMedian = dist(rgba[pi], rgba[pi + 1], rgba[pi + 2], median) <= flat;
      const closeToParent =
        dist(rgba[pi], rgba[pi + 1], rgba[pi + 2], [rgba[bi], rgba[bi + 1], rgba[bi + 2]]) <=
        local;
      if (closeToMedian || closeToParent) push(nx, ny);
    }
  }

  for (let pass = 0; pass < 2; pass += 1) {
    const extra = [];
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = y * width + x;
        if (bg[i]) continue;
        let touch = false;
        for (const [dx, dy] of dirs) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || bg[ny * width + nx]) {
            touch = true;
            break;
          }
        }
        if (!touch) continue;
        const pi = i * 4;
        if (dist(rgba[pi], rgba[pi + 1], rgba[pi + 2], median) <= flat * 0.7) extra.push(i);
      }
    }
    for (const i of extra) bg[i] = 1;
  }

  let opaque = 0;
  for (let i = 0; i < total; i += 1) {
    const p = i * 4;
    if (bg[i]) rgba[p + 3] = 0;
    else {
      rgba[p + 3] = 255;
      opaque += 1;
    }
  }

  if (opaque < OPAQUE_MIN || opaque / total < OPAQUE_RATIO_MIN) {
    return { ok: false, reason: "empty_cutout", opaque, rgba, width, height };
  }

  const trimmed = trimAlpha(rgba, width, height);
  if (!trimmed) return { ok: false, reason: "empty_cutout", opaque, rgba, width, height };
  return { ok: true, opaque, ...trimmed };
}

export function trimAlpha(rgba, width, height) {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (rgba[(y * width + x) * 4 + 3] < 16) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX || maxY < minY) return null;
  minX = Math.max(0, minX - 1);
  minY = Math.max(0, minY - 1);
  maxX = Math.min(width - 1, maxX + 1);
  maxY = Math.min(height - 1, maxY + 1);
  const tw = maxX - minX + 1;
  const th = maxY - minY + 1;
  const out = new Uint8ClampedArray(tw * th * 4);
  for (let y = 0; y < th; y += 1) {
    const src = ((y + minY) * width + minX) * 4;
    out.set(rgba.subarray(src, src + tw * 4), y * tw * 4);
  }
  return { rgba: out, width: tw, height: th };
}

export function maskFromRGBA(rgba, width, height, alpha = 128) {
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i += 1) {
    if (rgba[i * 4 + 3] >= alpha) mask[i] = 1;
  }
  return mask;
}

function cornerMedian(rgba, width, height) {
  const samples = [];
  const spots = [
    [0, 0],
    [width - 1, 0],
    [0, height - 1],
    [width - 1, height - 1],
    [1, 1],
    [width - 2, 1],
    [1, height - 2],
    [width - 2, height - 2],
  ];
  for (const [x, y] of spots) {
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const p = (y * width + x) * 4;
    samples.push([rgba[p], rgba[p + 1], rgba[p + 2]]);
  }
  const channels = [0, 1, 2].map((channel) => {
    const values = samples.map((sample) => sample[channel]).sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)] ?? 255;
  });
  return channels;
}

function dist(r, g, b, ref) {
  const dr = r - ref[0];
  const dg = g - ref[1];
  const db = b - ref[2];
  return Math.sqrt(dr * dr + dg * dg + db * db);
}
