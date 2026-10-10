const NEIGHBORS = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

export function outlineVertices(mask, width, height) {
  const maxSide = 56;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const sw = Math.max(2, Math.round(width * scale));
  const sh = Math.max(2, Math.round(height * scale));
  const small = sw === width && sh === height ? mask : downsample(mask, width, height, sw, sh);
  let points = traceBoundary(small, sw, sh);
  if (points.length < 3) points = hullPoints(opaquePoints(small, sw, sh));
  points = rdp(points, 0.9);
  if (points.length > 32) points = rdp(points, 1.6);
  if (points.length < 3) points = hullPoints(opaquePoints(small, sw, sh));
  points = unique(points);
  const centered = points.map(([x, y]) => ({
    x: ((x + 0.5) / sw) * width - width / 2,
    y: ((y + 0.5) / sh) * height - height / 2,
  }));
  return wind(centered);
}

export function scaleVertices(vertices, imageW, imageH, displayW, displayH) {
  return vertices.map((vertex) => ({
    x: (vertex.x / imageW) * displayW,
    y: (vertex.y / imageH) * displayH,
  }));
}

export function centroid(vertices) {
  let x = 0;
  let y = 0;
  for (const vertex of vertices) {
    x += vertex.x;
    y += vertex.y;
  }
  const n = vertices.length || 1;
  return { x: x / n, y: y / n };
}

export function pointInPolygon(point, vertices) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].x;
    const yi = vertices[i].y;
    const xj = vertices[j].x;
    const yj = vertices[j].y;
    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function traceBoundary(mask, width, height) {
  const at = (x, y) =>
    x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  let sx = -1;
  let sy = -1;
  for (let y = 0; y < height && sx < 0; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (at(x, y)) {
        sx = x;
        sy = y;
        break;
      }
    }
  }
  if (sx < 0) return [];

  const points = [[sx, sy]];
  let cx = sx;
  let cy = sy;
  let prevDir = 4;
  const limit = width * height;
  for (let step = 0; step < limit; step += 1) {
    let found = false;
    for (let turn = 1; turn <= 8; turn += 1) {
      const dir = (prevDir + turn) % 8;
      const nx = cx + NEIGHBORS[dir][0];
      const ny = cy + NEIGHBORS[dir][1];
      if (!at(nx, ny)) continue;
      prevDir = (dir + 4) % 8;
      cx = nx;
      cy = ny;
      found = true;
      break;
    }
    if (!found || (cx === sx && cy === sy)) break;
    points.push([cx, cy]);
  }
  return points;
}

function downsample(mask, width, height, sw, sh) {
  const out = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y += 1) {
    for (let x = 0; x < sw; x += 1) {
      const x0 = Math.floor((x / sw) * width);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) / sw) * width));
      const y0 = Math.floor((y / sh) * height);
      const y1 = Math.max(y0 + 1, Math.floor(((y + 1) / sh) * height));
      let hits = 0;
      let total = 0;
      for (let py = y0; py < y1 && py < height; py += 1) {
        for (let px = x0; px < x1 && px < width; px += 1) {
          total += 1;
          hits += mask[py * width + px];
        }
      }
      if (hits > 0 && hits >= total * 0.35) out[y * sw + x] = 1;
    }
  }
  return out;
}

function rdp(points, epsilon) {
  if (points.length < 3) return points.slice();
  let max = 0;
  let index = 0;
  const start = points[0];
  const end = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i += 1) {
    const distance = lineDistance(points[i], start, end);
    if (distance > max) {
      max = distance;
      index = i;
    }
  }
  if (max <= epsilon) return [start, end];
  const left = rdp(points.slice(0, index + 1), epsilon);
  const right = rdp(points.slice(index), epsilon);
  return left.slice(0, -1).concat(right);
}

function lineDistance(point, start, end) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const length = Math.hypot(dx, dy);
  if (length === 0) return Math.hypot(point[0] - start[0], point[1] - start[1]);
  return Math.abs(dy * point[0] - dx * point[1] + end[0] * start[1] - end[1] * start[0]) / length;
}

function opaquePoints(mask, width, height) {
  const points = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (mask[y * width + x]) points.push([x, y]);
    }
  }
  return points;
}

function hullPoints(points) {
  if (points.length < 3) return points.slice();
  const sorted = points
    .slice()
    .sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) {
      lower.pop();
    }
    lower.push(point);
  }
  const upper = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const point = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) {
      upper.pop();
    }
    upper.push(point);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function unique(points) {
  const out = [];
  for (const point of points) {
    const prev = out[out.length - 1];
    if (prev && prev[0] === point[0] && prev[1] === point[1]) continue;
    out.push(point);
  }
  if (out.length > 1) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) out.pop();
  }
  return out;
}

function wind(vertices) {
  let area = 0;
  for (let i = 0; i < vertices.length; i += 1) {
    const next = vertices[(i + 1) % vertices.length];
    area += vertices[i].x * next.y - next.x * vertices[i].y;
  }
  if (area > 0) return vertices.slice().reverse();
  return vertices;
}
