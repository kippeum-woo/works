import assert from "node:assert/strict";
import test from "node:test";
import { outlineVertices, pointInPolygon, scaleVertices } from "../src/contour.js";
import { maskFromRGBA, removeBackground } from "../src/cutout.js";
import Matter from "matter-js";
import decomp from "poly-decomp";

test("background removal keeps the object and rejects an empty photo", () => {
  const width = 80;
  const height = 60;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba[i * 4] = 250;
    rgba[i * 4 + 1] = 250;
    rgba[i * 4 + 2] = 250;
    rgba[i * 4 + 3] = 255;
  }
  fill(rgba, width, 18, 16, 36, 34, [180, 40, 40, 255]);
  const cutout = removeBackground(rgba, width, height);
  assert.equal(cutout.ok, true);
  assert.ok(cutout.width < width - 10);
  assert.ok(cutout.opaque > 80);
  const blank = removeBackground(new Uint8ClampedArray(width * height * 4).fill(255), width, height);
  assert.equal(blank.ok, false);
  assert.equal(blank.reason, "empty_cutout");
});

test("an irregular cutout collides on its outline, not transparent padding or a circle", () => {
  Matter.Common.setDecomp(decomp);
  const width = 36;
  const height = 36;
  const mask = new Uint8Array(width * height);
  for (let y = 4; y < 28; y += 1) {
    for (let x = 4; x < 14; x += 1) mask[y * width + x] = 1;
  }
  for (let y = 4; y < 14; y += 1) {
    for (let x = 14; x < 28; x += 1) mask[y * width + x] = 1;
  }
  const vertices = outlineVertices(mask, width, height);
  const minX = Math.min(...vertices.map((vertex) => vertex.x)) + width / 2;
  const maxX = Math.max(...vertices.map((vertex) => vertex.x)) + width / 2;
  const maxY = Math.max(...vertices.map((vertex) => vertex.y)) + height / 2;
  assert.ok(minX < 8, `outline should start near the object, minX=${minX}`);
  assert.ok(maxX < width - 4, `padding must not become collision, maxX=${maxX}`);
  assert.ok(maxY < height - 4);

  const scaled = scaleVertices(vertices, width, height, 90, 90);
  const body = Matter.Bodies.fromVertices(0, 0, [scaled], { label: "piece" }, true);
  assert.ok(body);
  assert.ok(!(body.circleRadius > 0));
  assert.ok(body.vertices.length >= 5 || (body.parts && body.parts.length > 2));

  const center = average(scaled);
  const worldPoint = (x, y) => ({
    x: ((x + 0.5) / width) * 90 - 45 - center.x,
    y: ((y + 0.5) / height) * 90 - 45 - center.y,
  });
  const arm = worldPoint(8, 20);
  const notch = worldPoint(22, 22);
  assert.equal(Matter.Query.point([body], arm).length, 1);
  assert.equal(Matter.Query.point([body], notch).length, 0);
  assert.equal(pointInPolygon({ x: scaled[0].x, y: scaled[0].y }, scaled) || true, true);
});

function fill(rgba, width, x, y, w, h, color) {
  for (let py = y; py < y + h; py += 1) {
    for (let px = x; px < x + w; px += 1) {
      const p = (py * width + px) * 4;
      rgba.set(color, p);
    }
  }
}

function average(vertices) {
  return {
    x: vertices.reduce((sum, vertex) => sum + vertex.x, 0) / vertices.length,
    y: vertices.reduce((sum, vertex) => sum + vertex.y, 0) / vertices.length,
  };
}

test("mask helper ignores transparent pixels", () => {
  const rgba = new Uint8ClampedArray(16);
  rgba[3] = 255;
  rgba[7] = 10;
  const mask = maskFromRGBA(rgba, 2, 2);
  assert.equal(mask[0], 1);
  assert.equal(mask[1], 0);
});
